import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { orderConfirmationDuration, orderOutcomes } from '../common/metrics';
import { findOrderForUpdate } from '../database/locks';
import { Order } from '../orders/order.entity';
import { OrderStatus } from '../orders/order-status';
import {
  Envelope,
  InvalidMessageError,
  parseStockRejected,
  parseStockReserved,
  STOCK_REJECTED,
  STOCK_RELEASED,
  STOCK_RESERVED,
} from './events';
import { ProcessedMessage } from './processed-message.entity';

export type HandleResult = 'processed' | 'duplicate' | 'ignored';

/**
 * Applies the inventory's answers to orders. Idempotent twice over: the message id is recorded
 * in the inbox in the same transaction as its effect, and order transitions ignore events that
 * no longer apply (for example a reservation arriving after a cancellation).
 */
@Injectable()
export class InventoryEventsHandler {
  private readonly logger = new Logger(InventoryEventsHandler.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async handle(event: Envelope): Promise<HandleResult> {
    return this.dataSource.transaction(async (manager) => {
      const inserted = await manager
        .createQueryBuilder()
        .insert()
        .into(ProcessedMessage)
        .values({ messageId: event.id, type: event.type })
        .orIgnore()
        .execute();
      if ((inserted.raw as unknown[]).length === 0) return 'duplicate';

      const orderId = event.data.order_id as string;
      const order = await findOrderForUpdate(manager, orderId);
      if (!order) throw new InvalidMessageError(`Unknown order ${orderId}.`);

      const changed = this.apply(order, event);
      if (!changed) {
        this.logger.log({
          msg: 'event does not apply to the order',
          orderId,
          eventType: event.type,
          status: order.status,
        });
        return 'ignored';
      }
      await this.save(manager, order);
      return 'processed';
    });
  }

  private apply(order: Order, event: Envelope): boolean {
    switch (event.type) {
      case STOCK_RESERVED: {
        const data = parseStockReserved(event.data);
        const lines = data.items.map((i) => ({
          productId: i.product_id,
          quantity: i.quantity,
          unitPrice: i.unit_price,
        }));
        const changed = order.confirm(lines, data.total);
        if (changed) {
          orderOutcomes.add(1, { status: OrderStatus.Confirmed });
          orderConfirmationDuration.record(
            (order.confirmedAt!.getTime() - order.createdAt.getTime()) / 1000,
          );
          this.logger.log({ msg: 'order confirmed', orderId: order.id, total: data.total });
        }
        return changed;
      }
      case STOCK_REJECTED: {
        const data = parseStockRejected(event.data);
        const changed = order.reject(data.reason_code, data.reason);
        if (changed) {
          orderOutcomes.add(1, { status: OrderStatus.Rejected });
          this.logger.log({
            msg: 'order rejected',
            orderId: order.id,
            reasonCode: data.reason_code,
          });
        }
        return changed;
      }
      case STOCK_RELEASED:
        return order.markStockReleased();
      default:
        throw new InvalidMessageError(`Unexpected event type '${event.type}'.`);
    }
  }

  private async save(manager: EntityManager, order: Order): Promise<void> {
    await manager.getRepository(Order).save(order);
  }
}
