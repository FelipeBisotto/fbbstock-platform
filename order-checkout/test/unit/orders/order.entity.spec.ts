import { describe, expect, it } from 'vitest';
import { ConflictError } from '../../../src/common/errors';
import { Order } from '../../../src/orders/order.entity';
import { OrderItem } from '../../../src/orders/order-item.entity';
import { OrderStatus } from '../../../src/orders/order-status';

function pendingOrder(): Order {
  const order = new Order();
  order.id = '0b3f4c3e-8a4b-4c1f-9b1e-2f7a9d1c5e10';
  order.status = OrderStatus.Pending;
  order.createdAt = new Date('2026-12-17T10:00:00Z');
  order.items = [1, 2].map((productId) => {
    const item = new OrderItem();
    item.productId = productId;
    item.quantity = productId * 2;
    item.unitPrice = null;
    return item;
  });
  order.stockReleasedAt = null;
  return order;
}

describe('Order', () => {
  describe('confirm', () => {
    it('confirms a pending order with the reserved prices and total', () => {
      const order = pendingOrder();
      const at = new Date('2026-12-17T10:00:01Z');

      const changed = order.confirm(
        [
          { productId: 1, quantity: 2, unitPrice: '10.00' },
          { productId: 2, quantity: 4, unitPrice: '2.50' },
        ],
        '30.00',
        at,
      );

      expect(changed).toBe(true);
      expect(order.status).toBe(OrderStatus.Confirmed);
      expect(order.total).toBe('30.00');
      expect(order.confirmedAt).toBe(at);
      expect(order.items.map((i) => i.unitPrice)).toEqual(['10.00', '2.50']);
    });

    it.each([OrderStatus.Confirmed, OrderStatus.Rejected, OrderStatus.Cancelled])(
      'ignores a reservation when the order is %s',
      (status) => {
        const order = pendingOrder();
        order.status = status;

        expect(order.confirm([], '0.00')).toBe(false);
        expect(order.status).toBe(status);
      },
    );
  });

  describe('reject', () => {
    it('rejects a pending order and keeps the reason', () => {
      const order = pendingOrder();

      expect(order.reject('insufficient_stock', 'Not enough stock for product 1.')).toBe(true);
      expect(order.status).toBe(OrderStatus.Rejected);
      expect(order.rejectionCode).toBe('insufficient_stock');
      expect(order.rejectionReason).toBe('Not enough stock for product 1.');
    });

    it('ignores a rejection once the order left pending', () => {
      const order = pendingOrder();
      order.status = OrderStatus.Cancelled;

      expect(order.reject('insufficient_stock', 'late')).toBe(false);
      expect(order.status).toBe(OrderStatus.Cancelled);
    });
  });

  describe('cancel', () => {
    it.each([OrderStatus.Pending, OrderStatus.Confirmed])('cancels a %s order', (status) => {
      const order = pendingOrder();
      order.status = status;

      order.cancel();

      expect(order.status).toBe(OrderStatus.Cancelled);
      expect(order.cancelledAt).toBeInstanceOf(Date);
    });

    it.each([
      [OrderStatus.Rejected, 'order_rejected'],
      [OrderStatus.Cancelled, 'order_cancelled'],
    ])('refuses to cancel a %s order', (status, code) => {
      const order = pendingOrder();
      order.status = status;

      expect(() => order.cancel()).toThrow(ConflictError);
      expect(() => order.cancel()).toThrow(expect.objectContaining({ code }) as Error);
    });
  });

  describe('markStockReleased', () => {
    it('records the release once, and only for a cancelled order', () => {
      const order = pendingOrder();
      expect(order.markStockReleased()).toBe(false);

      order.cancel();
      expect(order.markStockReleased()).toBe(true);
      expect(order.stockReleasedAt).toBeInstanceOf(Date);
      expect(order.markStockReleased()).toBe(false);
    });
  });
});
