import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { ConflictError } from '../common/errors';
import { OrderItem } from './order-item.entity';
import { OrderStatus } from './order-status';

export interface ReservedLine {
  productId: number;
  quantity: number;
  unitPrice: string;
}

/**
 * An order and its state machine:
 *
 *   pending ──stock.reserved──▶ confirmed ──cancel──▶ cancelled
 *      │ └────stock.rejected──▶ rejected
 *      └──────cancel──────────────────────────────▶ cancelled
 *
 * Transitions driven by messages return false when they do not apply (a duplicate or a late
 * message), so the consumer can ignore them. Transitions requested by a customer throw.
 */
@Entity({ name: 'orders' })
export class Order {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: OrderStatus;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: true, eager: true })
  items!: OrderItem[];

  /** Known once the inventory confirms the prices. NUMERIC, kept as a string to stay exact. */
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true })
  total!: string | null;

  @Column({ name: 'rejection_code', type: 'varchar', length: 50, nullable: true })
  rejectionCode!: string | null;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason!: string | null;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 255, nullable: true, unique: true })
  idempotencyKey!: string | null;

  @Column({ name: 'request_hash', type: 'varchar', length: 64, nullable: true })
  requestHash!: string | null;

  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true })
  confirmedAt!: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({ name: 'stock_released_at', type: 'timestamptz', nullable: true })
  stockReleasedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  /** Optimistic lock: two writers on the same order cannot both win. */
  @VersionColumn()
  version!: number;

  confirm(lines: ReservedLine[], total: string, at = new Date()): boolean {
    if (this.status !== OrderStatus.Pending) return false;
    for (const item of this.items) {
      const line = lines.find((l) => l.productId === item.productId);
      item.unitPrice = line ? line.unitPrice : null;
    }
    this.total = total;
    this.status = OrderStatus.Confirmed;
    this.confirmedAt = at;
    return true;
  }

  reject(code: string, reason: string): boolean {
    if (this.status !== OrderStatus.Pending) return false;
    this.status = OrderStatus.Rejected;
    this.rejectionCode = code;
    this.rejectionReason = reason;
    return true;
  }

  cancel(at = new Date()): void {
    if (this.status === OrderStatus.Rejected) {
      throw new ConflictError('order_rejected', 'A rejected order cannot be cancelled.');
    }
    if (this.status === OrderStatus.Cancelled) {
      throw new ConflictError('order_cancelled', 'The order is already cancelled.');
    }
    this.status = OrderStatus.Cancelled;
    this.cancelledAt = at;
  }

  markStockReleased(at = new Date()): boolean {
    if (this.status !== OrderStatus.Cancelled || this.stockReleasedAt) return false;
    this.stockReleasedAt = at;
    return true;
  }
}
