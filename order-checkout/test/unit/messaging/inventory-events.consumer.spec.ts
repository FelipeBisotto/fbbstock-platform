import { describe, expect, it } from 'vitest';
import { type Mock, vi } from 'vitest';
import { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { AppConfig, loadConfig } from '../../../src/config';
import { envelope, InvalidMessageError } from '../../../src/messaging/events';
import {
  InventoryEventsConsumer,
  RETRY_COUNT_HEADER,
} from '../../../src/messaging/inventory-events.consumer';
import { InventoryEventsHandler } from '../../../src/messaging/inventory-events.handler';
import { RabbitMqService } from '../../../src/messaging/rabbitmq.service';

const ORDER_ID = '0b3f4c3e-8a4b-4c1f-9b1e-2f7a9d1c5e10';

interface Sent {
  queue: string;
  content: Buffer;
  headers: Record<string, unknown>;
}

function fakeChannel(): { channel: ConfirmChannel; sent: Sent[]; acked: ConsumeMessage[] } {
  const sent: Sent[] = [];
  const acked: ConsumeMessage[] = [];
  const channel = {
    sendToQueue: (
      queue: string,
      content: Buffer,
      options: { headers: Record<string, unknown> },
      callback: (error: unknown) => void,
    ) => {
      sent.push({ queue, content, headers: options.headers });
      callback(null);
      return true;
    },
    ack: (message: ConsumeMessage) => acked.push(message),
  } as unknown as ConfirmChannel;
  return { channel, sent, acked };
}

function message(content: Buffer, headers: Record<string, unknown> = {}): ConsumeMessage {
  return {
    content,
    fields: { routingKey: 'stock.released' },
    properties: { headers, contentType: 'application/json' },
  } as unknown as ConsumeMessage;
}

function consumer(handle: Mock, config: Partial<AppConfig> = {}): InventoryEventsConsumer {
  return new InventoryEventsConsumer(
    {} as RabbitMqService,
    { handle } as unknown as InventoryEventsHandler,
    { ...loadConfig({}), maxRetries: 2, ...config },
  );
}

describe('InventoryEventsConsumer', () => {
  const valid = Buffer.from(JSON.stringify(envelope('stock.released', { order_id: ORDER_ID })));

  it('acks a handled message without copying it anywhere', async () => {
    const handle = vi.fn().mockResolvedValue('processed');
    const { channel, sent, acked } = fakeChannel();
    const msg = message(valid);

    await consumer(handle).onMessage(channel, msg);

    expect(handle).toHaveBeenCalledWith(expect.objectContaining({ type: 'stock.released' }));
    expect(sent).toEqual([]);
    expect(acked).toEqual([msg]);
  });

  it('parks a message that breaks the contract without calling the handler', async () => {
    const handle = vi.fn();
    const { channel, sent, acked } = fakeChannel();

    await consumer(handle).onMessage(channel, message(Buffer.from('not json')));

    expect(handle).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      queue: 'orders.inventory-events.dlq',
      headers: { 'x-original-routing-key': 'stock.released' },
    });
    expect(acked).toHaveLength(1);
  });

  it('parks a message the handler finds invalid, such as an unknown order', async () => {
    const handle = vi.fn().mockRejectedValue(new InvalidMessageError('Unknown order.'));
    const { channel, sent } = fakeChannel();

    await consumer(handle).onMessage(channel, message(valid));

    expect(sent[0]).toMatchObject({
      queue: 'orders.inventory-events.dlq',
      headers: { 'x-error': 'Unknown order.' },
    });
  });

  it('sends a failing message to the retry queue and counts the attempts', async () => {
    const handle = vi.fn().mockRejectedValue(new Error('database is down'));
    const { channel, sent, acked } = fakeChannel();

    await consumer(handle).onMessage(channel, message(valid));
    await consumer(handle).onMessage(channel, message(valid, { [RETRY_COUNT_HEADER]: 1 }));

    expect(sent.map((s) => [s.queue, s.headers[RETRY_COUNT_HEADER]])).toEqual([
      ['orders.inventory-events.retry', 1],
      ['orders.inventory-events.retry', 2],
    ]);
    expect(sent[0]!.content).toBe(valid);
    expect(acked).toHaveLength(2);
  });

  it('parks a message after the last retry', async () => {
    const handle = vi.fn().mockRejectedValue(new Error('still down'));
    const { channel, sent } = fakeChannel();

    await consumer(handle).onMessage(channel, message(valid, { [RETRY_COUNT_HEADER]: 2 }));

    expect(sent[0]).toMatchObject({
      queue: 'orders.inventory-events.dlq',
      headers: { 'x-error': 'still down' },
    });
  });

  it('does not ack when the broker refuses the copy, so the message is redelivered', async () => {
    const handle = vi.fn().mockRejectedValue(new Error('boom'));
    const acked: ConsumeMessage[] = [];
    const channel = {
      sendToQueue: (_q: string, _c: Buffer, _o: unknown, callback: (e: unknown) => void) =>
        callback(new Error('nack')),
      ack: (m: ConsumeMessage) => acked.push(m),
    } as unknown as ConfirmChannel;

    await expect(consumer(handle).onMessage(channel, message(valid))).rejects.toThrow('nack');
    expect(acked).toEqual([]);
  });
});
