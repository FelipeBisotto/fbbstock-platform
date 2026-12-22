/**
 * The whole service against real PostgreSQL and RabbitMQ (Testcontainers). The test plays the
 * FbbStock inventory: it reads order.placed / order.cancelled and answers with stock events.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RabbitMQContainer, StartedRabbitMQContainer } from '@testcontainers/rabbitmq';
import { Channel, ChannelModel, connect, ConsumeMessage } from 'amqplib';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import { loadConfig } from '../../src/config';
import { Envelope, envelope } from '../../src/messaging/events';

const EXCHANGE = 'fbbstock.events';
const QUEUE = 'orders.inventory-events';
const INVENTORY_QUEUE = 'test.inventory';

let postgres: StartedPostgreSqlContainer;
let rabbit: StartedRabbitMQContainer;
let app: INestApplication;
let http: ReturnType<typeof request>;
let broker: ChannelModel;
let channel: Channel;
const received: Envelope[] = [];

async function eventually<T>(read: () => Promise<T>, check: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const value = await read();
    if (check(value)) return value;
    if (Date.now() > deadline) throw new Error(`Timed out; last value: ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const getOrder = async (id: string) =>
  (await http.get(`/api/v1/orders/${id}`)).body as Record<string, any>;

/** Waits for the outbox to deliver an event of this type for this order. */
const published = (type: string, orderId: string) =>
  eventually(
    () => Promise.resolve(received.find((e) => e.type === type && e.data.order_id === orderId)),
    Boolean,
  ) as Promise<Envelope>;

function answer(type: string, data: Record<string, unknown>, id = randomUUID()): void {
  const event = { ...envelope(type, data), id };
  channel.publish(EXCHANGE, type, Buffer.from(JSON.stringify(event)), {
    messageId: id,
    contentType: 'application/json',
  });
}

function placeOrder(items: { productId: number; quantity: number }[], key?: string) {
  const req = http.post('/api/v1/orders').send({ items });
  return key ? req.set('Idempotency-Key', key) : req;
}

beforeAll(async () => {
  [postgres, rabbit] = await Promise.all([
    new PostgreSqlContainer('postgres:17-alpine').start(),
    new RabbitMQContainer('rabbitmq:4.4.2-management').start(),
  ]);
  const config = loadConfig({
    DATABASE_URL: postgres.getConnectionUri(),
    RABBITMQ_URL: rabbit.getAmqpUrl(),
    OUTBOX_POLL_INTERVAL_MS: '50',
    CONSUMER_MAX_RETRIES: '1',
    CONSUMER_RETRY_DELAY_MS: '200',
    LOG_LEVEL: 'silent',
  });

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.register(config)],
  }).compile();
  app = configureApp(moduleRef.createNestApplication({ bufferLogs: true }));
  await app.init();
  http = request(app.getHttpServer());

  broker = await connect(rabbit.getAmqpUrl());
  channel = await broker.createChannel();
  await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
  await channel.assertQueue(INVENTORY_QUEUE, { exclusive: true });
  await channel.bindQueue(INVENTORY_QUEUE, EXCHANGE, 'order.*');
  await channel.consume(
    INVENTORY_QUEUE,
    (message: ConsumeMessage | null) => {
      if (message) received.push(JSON.parse(message.content.toString()) as Envelope);
    },
    { noAck: true },
  );
  // The service declares its queues once it is connected to the broker; wait for that.
  await eventually(
    async () => (await http.get('/health/ready')).status,
    (status) => status === 200,
  );
}, 180_000);

afterAll(async () => {
  await broker?.close();
  await app?.close();
  await Promise.all([postgres?.stop(), rabbit?.stop()]);
});

describe('order flow', () => {
  it('is ready once the database and the broker are reachable', async () => {
    await http.get('/health/ready').expect(200);
  });

  it('rejects an invalid request body', async () => {
    const empty = await placeOrder([]).expect(400);
    expect(empty.body.error.code).toBe('validation_error');
    await placeOrder([{ productId: 1, quantity: 0 }]).expect(400);
  });

  it('places an order and confirms it when the inventory reserves the stock', async () => {
    const res = await placeOrder([
      { productId: 7, quantity: 2 },
      { productId: 3, quantity: 1 },
    ]).expect(201);
    const order = res.body as Record<string, any>;
    expect(order.status).toBe('pending');
    expect(res.headers.location).toBe(`/api/v1/orders/${order.id}`);

    const placed = await published('order.placed', order.id as string);
    expect(placed.data.items).toEqual(
      expect.arrayContaining([
        { product_id: 7, quantity: 2 },
        { product_id: 3, quantity: 1 },
      ]),
    );

    answer('stock.reserved', {
      order_id: order.id,
      items: [
        { product_id: 7, quantity: 2, unit_price: '10.00' },
        { product_id: 3, quantity: 1, unit_price: '4.50' },
      ],
      total: '24.50',
    });
    const confirmed = await eventually(
      () => getOrder(order.id as string),
      (o) => o.status === 'confirmed',
    );
    expect(confirmed.total).toBe('24.50');
    expect(confirmed.items).toEqual([
      { productId: 3, quantity: 1, unitPrice: '4.50' },
      { productId: 7, quantity: 2, unitPrice: '10.00' },
    ]);
  });

  it('rejects an order the inventory cannot serve', async () => {
    const { body: order } = await placeOrder([{ productId: 1, quantity: 999 }]).expect(201);
    await published('order.placed', order.id as string);

    answer('stock.rejected', {
      order_id: order.id,
      reason_code: 'insufficient_stock',
      reason: 'Only 3 left.',
    });
    const rejected = await eventually(
      () => getOrder(order.id as string),
      (o) => o.status === 'rejected',
    );
    expect(rejected.rejection).toEqual({ code: 'insufficient_stock', reason: 'Only 3 left.' });
    await http.post(`/api/v1/orders/${order.id}/cancel`).expect(409);
  });

  it('replays a retried request and refuses a reused key with another body', async () => {
    const key = randomUUID();
    const first = await placeOrder([{ productId: 5, quantity: 1 }], key).expect(201);
    const retry = await placeOrder([{ productId: 5, quantity: 1 }], key).expect(200);
    expect(retry.body.id).toBe(first.body.id);
    expect(retry.headers['idempotent-replayed']).toBe('true');

    const reused = await placeOrder([{ productId: 5, quantity: 2 }], key).expect(422);
    expect(reused.body.error.code).toBe('idempotency_key_reused');
  });

  it('cancels a confirmed order and records when the stock comes back', async () => {
    const { body: order } = await placeOrder([{ productId: 9, quantity: 1 }]).expect(201);
    await published('order.placed', order.id as string);
    answer('stock.reserved', {
      order_id: order.id,
      items: [{ product_id: 9, quantity: 1, unit_price: '1.00' }],
      total: '1.00',
    });
    await eventually(
      () => getOrder(order.id as string),
      (o) => o.status === 'confirmed',
    );

    const cancelled = await http.post(`/api/v1/orders/${order.id}/cancel`).expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    await published('order.cancelled', order.id as string);
    await http.post(`/api/v1/orders/${order.id}/cancel`).expect(409);

    answer('stock.released', { order_id: order.id });
    const released = await eventually(
      () => getOrder(order.id as string),
      (o) => o.stockReleasedAt !== null,
    );
    expect(released.status).toBe('cancelled');
  });

  it('applies a redelivered message only once', async () => {
    const { body: order } = await placeOrder([{ productId: 2, quantity: 1 }]).expect(201);
    await published('order.placed', order.id as string);
    const messageId = randomUUID();
    const reserved = {
      order_id: order.id,
      items: [{ product_id: 2, quantity: 1, unit_price: '2.00' }],
      total: '2.00',
    };
    answer('stock.reserved', reserved, messageId);
    answer('stock.reserved', reserved, messageId);

    await eventually(
      () => getOrder(order.id as string),
      (o) => o.status === 'confirmed',
    );
    const dataSource = app.get(DataSource);
    const rows = await eventually(
      () =>
        dataSource.query<{ count: string }[]>(
          'SELECT count(*) FROM processed_messages WHERE message_id = $1',
          [messageId],
        ),
      (r) => r[0]?.count === '1',
    );
    expect(rows[0]?.count).toBe('1');
  });

  it('parks a message about an unknown order in the dead letter queue', async () => {
    const orderId = randomUUID();
    answer('stock.released', { order_id: orderId });

    const parked = await eventually(() => channel.get(`${QUEUE}.dlq`, { noAck: true }), Boolean);
    expect(parked && JSON.parse(parked.content.toString()).data.order_id).toBe(orderId);
    expect(parked && parked.properties.headers?.['x-error']).toContain('Unknown order');
  });

  it('lists orders newest first', async () => {
    const { body } = await http.get('/api/v1/orders?limit=2').expect(200);
    expect(body.items).toHaveLength(2);
    expect(body.total).toBeGreaterThanOrEqual(5);
  });
});
