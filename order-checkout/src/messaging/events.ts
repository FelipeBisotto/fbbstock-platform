/**
 * Event contracts shared with the FbbStock inventory worker.
 *
 * Every message is a JSON envelope `{id, type, version, occurred_at, data}` on the topic exchange
 * `fbbstock.events`, with the type as routing key and the envelope id as AMQP message id.
 *
 * Published: order.placed     {order_id, items: [{product_id, quantity}]}
 *            order.cancelled  {order_id}
 * Consumed:  stock.reserved   {order_id, items: [{product_id, quantity, unit_price}], total}
 *            stock.rejected   {order_id, reason_code, reason}
 *            stock.released   {order_id}
 */
import { randomUUID } from 'node:crypto';

export const ORDER_PLACED = 'order.placed';
export const ORDER_CANCELLED = 'order.cancelled';
export const STOCK_RESERVED = 'stock.reserved';
export const STOCK_REJECTED = 'stock.rejected';
export const STOCK_RELEASED = 'stock.released';
export const CONSUMED_EVENTS = [STOCK_RESERVED, STOCK_REJECTED, STOCK_RELEASED] as const;

export interface Envelope<T = Record<string, unknown>> {
  id: string;
  type: string;
  version: number;
  occurred_at: string;
  data: T;
}

export function envelope<T>(type: string, data: T): Envelope<T> {
  return { id: randomUUID(), type, version: 1, occurred_at: new Date().toISOString(), data };
}

export interface StockReservedData {
  order_id: string;
  items: { product_id: number; quantity: number; unit_price: string }[];
  total: string;
}

export interface StockRejectedData {
  order_id: string;
  reason_code: string;
  reason: string;
}

export interface StockReleasedData {
  order_id: string;
}

/** A message that can never be processed; it goes straight to the dead letter queue. */
export class InvalidMessageError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parses and checks an incoming envelope; throws InvalidMessageError when the contract is broken. */
export function parseEnvelope(body: Buffer): Envelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString('utf8'));
  } catch {
    throw new InvalidMessageError('Body is not valid JSON.');
  }
  if (!isRecord(parsed) || typeof parsed.id !== 'string' || typeof parsed.type !== 'string') {
    throw new InvalidMessageError('Envelope must have a string id and type.');
  }
  if (!isRecord(parsed.data) || typeof parsed.data.order_id !== 'string') {
    throw new InvalidMessageError('Envelope data must have an order_id.');
  }
  if (!UUID.test(parsed.data.order_id)) {
    throw new InvalidMessageError('order_id must be a UUID.');
  }
  return parsed as unknown as Envelope;
}

export function parseStockReserved(data: Record<string, unknown>): StockReservedData {
  const items = data.items;
  if (
    !Array.isArray(items) ||
    typeof data.total !== 'string' ||
    !items.every(
      (i) =>
        isRecord(i) &&
        Number.isInteger(i.product_id) &&
        Number.isInteger(i.quantity) &&
        typeof i.unit_price === 'string',
    )
  ) {
    throw new InvalidMessageError('stock.reserved must have items with prices and a total.');
  }
  return data as unknown as StockReservedData;
}

export function parseStockRejected(data: Record<string, unknown>): StockRejectedData {
  if (typeof data.reason_code !== 'string' || typeof data.reason !== 'string') {
    throw new InvalidMessageError('stock.rejected must have a reason_code and a reason.');
  }
  return data as unknown as StockRejectedData;
}
