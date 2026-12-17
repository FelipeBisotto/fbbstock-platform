import 'reflect-metadata';
import { DataSource, DataSourceOptions } from 'typeorm';
import { loadConfig } from '../config';
import { OutboxEvent } from '../messaging/outbox-event.entity';
import { ProcessedMessage } from '../messaging/processed-message.entity';
import { OrderItem } from '../orders/order-item.entity';
import { Order } from '../orders/order.entity';
import { InitialSchema1797480000000 } from './migrations/1797480000000-initial-schema';

export function dataSourceOptions(databaseUrl = loadConfig().databaseUrl): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    entities: [Order, OrderItem, OutboxEvent, ProcessedMessage],
    migrations: [InitialSchema1797480000000],
    // The schema only changes through migrations, which run at startup.
    synchronize: false,
    migrationsRun: true,
  };
}

/** Used by the TypeORM CLI: npx typeorm -d dist/database/data-source.js migration:show */
export default new DataSource(dataSourceOptions());
