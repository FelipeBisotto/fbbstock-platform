import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { connect, ChannelModel, ConfirmChannel, Options, RecoveringChannelModel } from 'amqplib';
import { APP_CONFIG, AppConfig } from '../config';

type Setup = (model: ChannelModel) => Promise<void>;

/**
 * One RabbitMQ connection for the service, with automatic recovery: after every (re)connect the
 * publish channel and each registered consumer are set up again.
 */
@Injectable()
export class RabbitMqService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RabbitMqService.name);
  private readonly setups: Setup[] = [];
  private connection?: RecoveringChannelModel;
  private publishChannel?: ConfirmChannel;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get connected(): boolean {
    return this.publishChannel !== undefined;
  }

  /** Registers topology and consumers; called by consumers during module init. */
  onConnect(setup: Setup): void {
    this.setups.push(setup);
  }

  async onApplicationBootstrap(): Promise<void> {
    this.connection = await connect(this.config.rabbitmqUrl, {
      recovery: {
        initialDelay: 500,
        maxDelay: 15_000,
        waitForConnect: false,
        setup: async (model: ChannelModel) => {
          const channel = await model.createConfirmChannel();
          await channel.assertExchange(this.config.exchange, 'topic', { durable: true });
          for (const setup of this.setups) await setup(model);
          this.publishChannel = channel;
          this.logger.log({ msg: 'connected to RabbitMQ', exchange: this.config.exchange });
        },
      },
    });
    this.connection.on('disconnect', (error: Error) => {
      this.publishChannel = undefined;
      this.logger.warn({ msg: 'disconnected from RabbitMQ; reconnecting', error: error.message });
    });
    this.connection.on('error', (error: Error) => {
      this.logger.warn({ msg: 'RabbitMQ connection error', error: error.message });
    });
  }

  /** Publishes to the events exchange and resolves once the broker has confirmed the message. */
  publish(routingKey: string, body: Buffer, options: Options.Publish): Promise<void> {
    const channel = this.publishChannel;
    if (!channel) return Promise.reject(new Error('Not connected to RabbitMQ.'));
    return new Promise((resolve, reject) => {
      channel.publish(this.config.exchange, routingKey, body, options, (error: unknown) =>
        error ? reject(error instanceof Error ? error : new Error('Message nacked')) : resolve(),
      );
    });
  }

  async onApplicationShutdown(): Promise<void> {
    this.publishChannel = undefined;
    await this.connection?.close().catch(() => undefined);
  }
}
