import { createHash } from 'node:crypto';
import { CreateOrderDto } from './dto/create-order.dto';

/**
 * Fingerprint of an order request, used to tell an honest retry (same Idempotency-Key, same
 * body) from a reused key (same key, different body). Line order does not matter.
 */
export function requestHash(dto: CreateOrderDto): string {
  const lines = dto.items
    .map((i) => [i.productId, i.quantity] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return createHash('sha256').update(JSON.stringify(lines)).digest('hex');
}
