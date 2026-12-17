import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, QueryFailedError } from 'typeorm';
import { DomainError, NotFoundError } from '../common/errors';
import { orderOutcomes, ordersPlaced } from '../common/metrics';
import { findOrderForUpdate } from '../database/locks';
import { ORDER_CANCELLED, ORDER_PLACED } from '../messaging/events';
import { OutboxService } from '../messaging/outbox.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersQuery } from './dto/list-orders.query';
import { OrderItem } from './order-item.entity';
import { Order } from './order.entity';
import { OrderStatus } from './order-status';
import { requestHash } from './request-hash';

export interface PlaceOrderResult {
  order: Order;
  /** True when an earlier request with the same Idempotency-Key already created this order. */
  replayed: boolean;
}

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
  ) {}

  async place(dto: CreateOrderDto, idempotencyKey?: string): Promise<PlaceOrderResult> {
    const hash = requestHash(dto);
    if (idempotencyKey) {
      const existing = await this.findByIdempotencyKey(idempotencyKey, hash);
      if (existing) return { order: existing, replayed: true };
    }

    try {
      const order = await this.dataSource.transaction(async (manager) => {
        const order = manager.getRepository(Order).create({
          id: randomUUID(),
          status: OrderStatus.Pending,
          items: dto.items.map((i) =>
            manager.getRepository(OrderItem).create({
              productId: i.productId,
              quantity: i.quantity,
              unitPrice: null,
            }),
          ),
          total: null,
          rejectionCode: null,
          rejectionReason: null,
          idempotencyKey: idempotencyKey ?? null,
          requestHash: hash,
          confirmedAt: null,
          cancelledAt: null,
          stockReleasedAt: null,
        });
        await manager.getRepository(Order).save(order);
        // Same transaction as the order: the event exists if and only if the order does.
        await this.outbox.add(manager, ORDER_PLACED, {
          order_id: order.id,
          items: dto.items.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
        });
        return order;
      });
      ordersPlaced.add(1);
      this.logger.log({ msg: 'order placed', orderId: order.id, lines: order.items.length });
      return { order: await this.get(order.id), replayed: false };
    } catch (error) {
      // Two requests with the same key raced; the loser returns the winner's order.
      if (idempotencyKey && isUniqueViolation(error)) {
        const existing = await this.findByIdempotencyKey(idempotencyKey, hash);
        if (existing) return { order: existing, replayed: true };
      }
      throw error;
    }
  }

  async get(id: string): Promise<Order> {
    const order = await this.dataSource.getRepository(Order).findOne({ where: { id } });
    if (!order) throw new NotFoundError(`Order ${id} not found.`);
    return order;
  }

  async list(query: ListOrdersQuery): Promise<[Order[], number]> {
    return this.dataSource.getRepository(Order).findAndCount({
      where: query.status ? { status: query.status } : {},
      order: { createdAt: 'DESC' },
      take: query.limit,
      skip: query.offset,
    });
  }

  /** Cancels the order; if stock was reserved, the inventory gives it back (compensation). */
  async cancel(id: string): Promise<Order> {
    await this.dataSource.transaction(async (manager) => {
      const order = await findOrderForUpdate(manager, id);
      if (!order) throw new NotFoundError(`Order ${id} not found.`);
      order.cancel();
      await manager.getRepository(Order).save(order);
      await this.outbox.add(manager, ORDER_CANCELLED, { order_id: order.id });
    });
    orderOutcomes.add(1, { status: OrderStatus.Cancelled });
    this.logger.log({ msg: 'order cancelled', orderId: id });
    return this.get(id);
  }

  private async findByIdempotencyKey(key: string, hash: string): Promise<Order | null> {
    const order = await this.dataSource
      .getRepository(Order)
      .findOne({ where: { idempotencyKey: key } });
    if (order && order.requestHash !== hash) {
      throw new DomainError(
        'idempotency_key_reused',
        'This Idempotency-Key was already used with a different request body.',
      );
    }
    return order;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code === UNIQUE_VIOLATION
  );
}
