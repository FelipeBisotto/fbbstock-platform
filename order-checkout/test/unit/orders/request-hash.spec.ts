import { describe, expect, it } from 'vitest';
import { CreateOrderDto } from '../../../src/orders/dto/create-order.dto';
import { requestHash } from '../../../src/orders/request-hash';

const dto = (items: [number, number][]): CreateOrderDto => ({
  items: items.map(([productId, quantity]) => ({ productId, quantity })),
});

describe('requestHash', () => {
  it('does not depend on the order of the lines', () => {
    expect(
      requestHash(
        dto([
          [1, 2],
          [3, 4],
        ]),
      ),
    ).toBe(
      requestHash(
        dto([
          [3, 4],
          [1, 2],
        ]),
      ),
    );
  });

  it('changes when a quantity or a product changes', () => {
    const base = requestHash(dto([[1, 2]]));
    expect(requestHash(dto([[1, 3]]))).not.toBe(base);
    expect(requestHash(dto([[2, 2]]))).not.toBe(base);
  });

  it('is a sha256 hex digest', () => {
    expect(requestHash(dto([[1, 1]]))).toMatch(/^[0-9a-f]{64}$/);
  });
});
