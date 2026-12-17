import { Injectable } from '@nestjs/common';
import { context, propagation } from '@opentelemetry/api';
import { EntityManager } from 'typeorm';
import { envelope } from './events';
import { OutboxEvent } from './outbox-event.entity';

@Injectable()
export class OutboxService {
  /** Stores an event in the caller's transaction. The OutboxRelay publishes it after commit. */
  async add<T extends object>(manager: EntityManager, type: string, data: T): Promise<OutboxEvent> {
    const event = envelope(type, data);
    const headers: Record<string, string> = {};
    propagation.inject(context.active(), headers);
    return manager.getRepository(OutboxEvent).save(
      manager.getRepository(OutboxEvent).create({
        id: event.id,
        type,
        payload: event as unknown as Record<string, unknown>,
        headers,
        publishedAt: null,
      }),
    );
  }
}
