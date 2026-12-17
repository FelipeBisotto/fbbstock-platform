import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { context, propagation, ROOT_CONTEXT } from '@opentelemetry/api';
import { suppressTracing } from '@opentelemetry/core';
import { DataSource } from 'typeorm';
import { outboxPublished } from '../common/metrics';
import { APP_CONFIG, AppConfig } from '../config';
import { OutboxEvent } from './outbox-event.entity';
import { RabbitMqService } from './rabbitmq.service';

/**
 * Publishes outbox events in creation order, then marks them as published.
 *
 * Rows are claimed with FOR UPDATE SKIP LOCKED, so several instances of the service can run the
 * relay at the same time without publishing the same row twice. If the process dies after the
 * broker confirmed a message but before the row was marked, the event is published again:
 * delivery is at least once and consumers deduplicate by message id.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<number>;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly rabbit: RabbitMqService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.tick(), this.config.outboxPollIntervalMs);
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  /** One polling round; skipped while the previous one runs or the broker is down. */
  async tick(): Promise<number> {
    if (this.running || !this.rabbit.connected) return 0;
    // Polling itself is not traced (it would add a trace every interval); each publish still
    // gets a span in the trace of the request that created the event.
    this.running = context
      .with(suppressTracing(context.active()), () => this.publishBatch())
      .finally(() => (this.running = undefined));
    return this.running;
  }

  /** Publishes up to one batch of pending events and returns how many were published. */
  async publishBatch(): Promise<number> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const events = await manager
          .getRepository(OutboxEvent)
          .createQueryBuilder('event')
          .where('event.published_at IS NULL')
          .orderBy('event.created_at', 'ASC')
          .limit(this.config.outboxBatchSize)
          .setLock('pessimistic_write')
          .setOnLocked('skip_locked')
          .getMany();

        let published = 0;
        for (const event of events) {
          try {
            await this.publish(event);
            event.publishedAt = new Date();
            published += 1;
          } catch (error) {
            event.attempts += 1;
            await manager.getRepository(OutboxEvent).save(event);
            this.logger.warn({
              msg: 'outbox event not published; will retry',
              eventId: event.id,
              error: (error as Error).message,
            });
            break; // keep the order: later events wait for this one
          }
          await manager.getRepository(OutboxEvent).save(event);
        }
        if (published > 0) outboxPublished.add(published);
        return published;
      });
    } catch (error) {
      this.logger.error({ msg: 'outbox relay failed', error: (error as Error).message });
      return 0;
    }
  }

  private publish(event: OutboxEvent): Promise<void> {
    // Continue the trace of the request that created the event.
    const parent = propagation.extract(ROOT_CONTEXT, event.headers);
    return context.with(parent, () =>
      this.rabbit.publish(event.type, Buffer.from(JSON.stringify(event.payload)), {
        persistent: true,
        contentType: 'application/json',
        messageId: event.id,
        type: event.type,
        timestamp: Math.floor(event.createdAt.getTime() / 1000),
      }),
    );
  }
}
