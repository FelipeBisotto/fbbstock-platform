export enum OrderStatus {
  /** Placed; waiting for the inventory to reserve the stock. */
  Pending = 'pending',
  /** The inventory reserved every line; prices and total are known. */
  Confirmed = 'confirmed',
  /** The inventory could not serve the order; nothing was reserved. */
  Rejected = 'rejected',
  /** Cancelled by the customer; any reserved stock is given back. */
  Cancelled = 'cancelled',
}
