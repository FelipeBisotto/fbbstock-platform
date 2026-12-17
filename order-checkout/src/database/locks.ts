import { EntityManager } from 'typeorm';
import { Order } from '../orders/order.entity';

/**
 * Loads an order with a row lock (SELECT ... FOR UPDATE on the orders row only), so concurrent
 * changes to the same order, from an HTTP request or a message, run one after the other.
 */
export async function findOrderForUpdate(
  manager: EntityManager,
  id: string,
): Promise<Order | null> {
  const locked: unknown[] = await manager.query('SELECT id FROM orders WHERE id = $1 FOR UPDATE', [
    id,
  ]);
  if (locked.length === 0) return null;
  return manager.getRepository(Order).findOneOrFail({ where: { id } });
}
