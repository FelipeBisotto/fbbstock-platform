/** Settings from environment variables, read once and validated at startup. */

function integer(env: NodeJS.ProcessEnv, name: string, fallback: number, min = 0): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${name} must be an integer >= ${min}, got "${raw}"`);
  }
  return value;
}

export interface AppConfig {
  port: number;
  databaseUrl: string;
  rabbitmqUrl: string;
  exchange: string;
  queue: string;
  prefetch: number;
  maxRetries: number;
  retryDelayMs: number;
  outboxPollIntervalMs: number;
  outboxBatchSize: number;
  logLevel: string;
  logPretty: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: integer(env, 'PORT', 3001, 1),
    databaseUrl: env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5433/orders',
    rabbitmqUrl: env.RABBITMQ_URL ?? 'amqp://guest:guest@localhost:5672',
    exchange: env.MESSAGING_EXCHANGE ?? 'fbbstock.events',
    queue: env.CONSUMER_QUEUE ?? 'orders.inventory-events',
    prefetch: integer(env, 'CONSUMER_PREFETCH', 10, 1),
    // A message that keeps failing is retried this many times, this far apart, then parked.
    maxRetries: integer(env, 'CONSUMER_MAX_RETRIES', 5),
    retryDelayMs: integer(env, 'CONSUMER_RETRY_DELAY_MS', 5000, 100),
    outboxPollIntervalMs: integer(env, 'OUTBOX_POLL_INTERVAL_MS', 500, 50),
    outboxBatchSize: integer(env, 'OUTBOX_BATCH_SIZE', 50, 1),
    logLevel: env.LOG_LEVEL ?? 'info',
    logPretty: env.LOG_PRETTY === 'true',
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
