import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Channel, ChannelModel, ConfirmChannel, ConsumeMessage, Options } from 'amqplib';
import { messagesHandled } from '../common/metrics';
import { APP_CONFIG, AppConfig } from '../config';
import { CONSUMED_EVENTS, InvalidMessageError, parseEnvelope } from './events';
import { InventoryEventsHandler } from './inventory-events.handler';
import { RabbitMqService } from './rabbitmq.service';

export const RETRY_COUNT_HEADER = 'x-retry-count';

/**
 * Consumes the inventory's answers.
 *
 * - Acked only after the effect is committed (or the message was moved), so nothing is lost.
 * - An unexpected error sends the message to `<queue>.retry`, which returns it to the main queue
 *   after CONSUMER_RETRY_DELAY_MS; after CONSUMER_MAX_RETRIES it is parked in `<queue>.dlq`.
 * - A message that breaks the contract is parked at once.
 */
@Injectable()
export class InventoryEventsConsumer implements OnModuleInit {
  private readonly logger = new Logger(InventoryEventsConsumer.name);
  readonly retryQueue: string;
  readonly deadLetterQueue: string;

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly handler: InventoryEventsHandler,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.retryQueue = `${config.queue}.retry`;
    this.deadLetterQueue = `${config.queue}.dlq`;
  }

  onModuleInit(): void {
    this.rabbit.onConnect((model) => this.setup(model));
  }

  async setup(model: ChannelModel): Promise<void> {
    const channel = await model.createConfirmChannel();
    await this.declareTopology(channel);
    await channel.prefetch(this.config.prefetch);
    await channel.consume(this.config.queue, (message) => {
      if (message) void this.consume(channel, message);
    });
  }

  /** Never lets a failure escape: if even moving the message failed, it goes back to the queue. */
  private async consume(channel: ConfirmChannel, message: ConsumeMessage): Promise<void> {
    try {
      await this.onMessage(channel, message);
    } catch (error) {
      this.logger.error({
        msg: 'could not move a failed message; requeueing it',
        routingKey: message.fields.routingKey,
        error: (error as Error).message,
      });
      try {
        channel.nack(message, false, true);
      } catch {
        // The channel is gone; the broker redelivers unacked messages on its own.
      }
    }
  }

  async declareTopology(channel: Channel): Promise<void> {
    const { exchange, queue } = this.config;
    await channel.assertExchange(exchange, 'topic', { durable: true });
    await channel.assertQueue(queue, { durable: true });
    for (const routingKey of CONSUMED_EVENTS) await channel.bindQueue(queue, exchange, routingKey);
    await channel.assertQueue(this.retryQueue, {
      durable: true,
      messageTtl: this.config.retryDelayMs,
      deadLetterExchange: '',
      deadLetterRoutingKey: queue,
    });
    await channel.assertQueue(this.deadLetterQueue, { durable: true });
  }

  async onMessage(channel: ConfirmChannel, message: ConsumeMessage): Promise<void> {
    const routingKey = message.fields.routingKey;
    try {
      const event = parseEnvelope(message.content);
      const result = await this.handler.handle(event);
      messagesHandled.add(1, { 'message.type': event.type, result });
    } catch (error) {
      if (error instanceof InvalidMessageError) {
        this.logger.error({
          msg: 'invalid message sent to the dead letter queue',
          routingKey,
          error: error.message,
        });
        await this.moveTo(channel, this.deadLetterQueue, message, {
          'x-original-routing-key': routingKey,
          'x-error': error.message,
        });
        messagesHandled.add(1, { 'message.type': routingKey, result: 'dead_lettered' });
      } else {
        await this.retryOrPark(channel, message, error as Error);
      }
    }
    channel.ack(message);
  }

  private async retryOrPark(
    channel: ConfirmChannel,
    message: ConsumeMessage,
    error: Error,
  ): Promise<void> {
    const routingKey = message.fields.routingKey;
    const headers = message.properties.headers ?? {};
    const attempt = Number(headers[RETRY_COUNT_HEADER] ?? 0) + 1;
    if (attempt > this.config.maxRetries) {
      this.logger.error({
        msg: 'message failed after every retry; sent to the dead letter queue',
        routingKey,
        attempts: attempt,
        error: error.message,
      });
      await this.moveTo(channel, this.deadLetterQueue, message, {
        'x-original-routing-key': routingKey,
        'x-error': error.message.slice(0, 1000),
      });
      messagesHandled.add(1, { 'message.type': routingKey, result: 'dead_lettered' });
      return;
    }
    this.logger.warn({
      msg: 'message failed; retrying later',
      routingKey,
      attempt,
      error: error.message,
    });
    await this.moveTo(channel, this.retryQueue, message, { [RETRY_COUNT_HEADER]: attempt });
    messagesHandled.add(1, { 'message.type': routingKey, result: 'retried' });
  }

  /** Copies the message to a queue through the default exchange and waits for the confirm. */
  private moveTo(
    channel: ConfirmChannel,
    queue: string,
    message: ConsumeMessage,
    extraHeaders: Record<string, unknown>,
  ): Promise<void> {
    const options: Options.Publish = {
      persistent: true,
      contentType: message.properties.contentType as string | undefined,
      messageId: message.properties.messageId as string | undefined,
      type: message.properties.type as string | undefined,
      headers: { ...(message.properties.headers ?? {}), ...extraHeaders },
    };
    return new Promise((resolve, reject) => {
      channel.sendToQueue(queue, message.content, options, (error: unknown) =>
        error ? reject(error instanceof Error ? error : new Error('Message nacked')) : resolve(),
      );
    });
  }
}
