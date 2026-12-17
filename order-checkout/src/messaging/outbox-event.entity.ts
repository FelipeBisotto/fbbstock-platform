import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Transactional outbox: an event is stored in the same transaction as the change that caused it,
 * then published by the OutboxRelay. A crash can delay an event but never lose it.
 */
@Entity({ name: 'outbox_events' })
@Index('ix_outbox_events_unpublished', ['createdAt'], { where: 'published_at IS NULL' })
export class OutboxEvent {
  /** Also the AMQP message id, so consumers can deduplicate. */
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 100 })
  type!: string;

  /** The full envelope, exactly as it will be published. */
  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>;

  /** W3C trace context of the request that created the event, so its trace continues. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  headers!: Record<string, string>;

  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;
}
