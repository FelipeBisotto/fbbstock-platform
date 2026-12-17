import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** Inbox: ids of messages already handled, written in the same transaction as their effect. */
@Entity({ name: 'processed_messages' })
export class ProcessedMessage {
  @PrimaryColumn({ name: 'message_id', type: 'varchar', length: 100 })
  messageId!: string;

  @Column({ type: 'varchar', length: 100 })
  type!: string;

  @CreateDateColumn({ name: 'processed_at', type: 'timestamptz' })
  processedAt!: Date;
}
