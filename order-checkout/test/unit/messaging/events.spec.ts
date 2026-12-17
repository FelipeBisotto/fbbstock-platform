import { describe, expect, it } from 'vitest';
import {
  envelope,
  InvalidMessageError,
  parseEnvelope,
  parseStockRejected,
  parseStockReserved,
} from '../../../src/messaging/events';

const ORDER_ID = '0b3f4c3e-8a4b-4c1f-9b1e-2f7a9d1c5e10';
const body = (value: unknown): Buffer => Buffer.from(JSON.stringify(value));

describe('event contracts', () => {
  it('builds a versioned envelope with a fresh id', () => {
    const a = envelope('order.placed', { order_id: ORDER_ID });
    const b = envelope('order.placed', { order_id: ORDER_ID });

    expect(a).toMatchObject({ type: 'order.placed', version: 1, data: { order_id: ORDER_ID } });
    expect(a.id).not.toBe(b.id);
    expect(new Date(a.occurred_at).toISOString()).toBe(a.occurred_at);
  });

  it('parses a valid envelope', () => {
    const event = envelope('stock.released', { order_id: ORDER_ID });
    expect(parseEnvelope(body(event))).toEqual(event);
  });

  it.each([
    ['not JSON', Buffer.from('{oops')],
    ['an array', body([])],
    ['no id', body({ type: 'stock.released', data: { order_id: ORDER_ID } })],
    ['no data', body({ id: 'x', type: 'stock.released' })],
    ['no order id', body({ id: 'x', type: 'stock.released', data: {} })],
    ['an order id that is not a UUID', body({ id: 'x', type: 't', data: { order_id: '42' } })],
  ])('rejects %s', (_case, content) => {
    expect(() => parseEnvelope(content)).toThrow(InvalidMessageError);
  });

  it('checks stock.reserved items and total', () => {
    const data = {
      order_id: ORDER_ID,
      items: [{ product_id: 1, quantity: 2, unit_price: '10.00' }],
      total: '20.00',
    };
    expect(parseStockReserved(data)).toEqual(data);
    expect(() => parseStockReserved({ ...data, total: 20 })).toThrow(InvalidMessageError);
    expect(() => parseStockReserved({ ...data, items: [{ product_id: 1, quantity: 2 }] })).toThrow(
      InvalidMessageError,
    );
  });

  it('checks stock.rejected reason', () => {
    const data = { order_id: ORDER_ID, reason_code: 'insufficient_stock', reason: 'No stock.' };
    expect(parseStockRejected(data)).toEqual(data);
    expect(() => parseStockRejected({ order_id: ORDER_ID })).toThrow(InvalidMessageError);
  });
});
