import { DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { APP_CONFIG, AppConfig, loadConfig } from './config';
import { dataSourceOptions } from './database/data-source';
import { HealthController } from './health/health.controller';
import { InventoryEventsConsumer } from './messaging/inventory-events.consumer';
import { InventoryEventsHandler } from './messaging/inventory-events.handler';
import { OutboxRelay } from './messaging/outbox.relay';
import { OutboxService } from './messaging/outbox.service';
import { RabbitMqService } from './messaging/rabbitmq.service';
import { OrdersController } from './orders/orders.controller';
import { OrdersService } from './orders/orders.service';

@Module({})
export class AppModule {
  static register(config: AppConfig = loadConfig()): DynamicModule {
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot({
          pinoHttp: {
            level: config.logLevel,
            transport: config.logPretty ? { target: 'pino-pretty' } : undefined,
            // Health probes would drown the access log.
            autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/health') },
            redact: ['req.headers.authorization', 'req.headers.cookie'],
          },
        }),
        TypeOrmModule.forRoot(dataSourceOptions(config.databaseUrl)),
      ],
      controllers: [OrdersController, HealthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        OrdersService,
        OutboxService,
        OutboxRelay,
        RabbitMqService,
        InventoryEventsHandler,
        InventoryEventsConsumer,
      ],
    };
  }
}
