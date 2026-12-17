import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config';

describe('loadConfig', () => {
  it('has defaults for local development', () => {
    const config = loadConfig({});
    expect(config).toMatchObject({
      port: 3001,
      exchange: 'fbbstock.events',
      queue: 'orders.inventory-events',
      maxRetries: 5,
      retryDelayMs: 5000,
      logPretty: false,
    });
  });

  it('reads overrides from the environment', () => {
    const config = loadConfig({ PORT: '8080', CONSUMER_MAX_RETRIES: '0', LOG_PRETTY: 'true' });
    expect(config.port).toBe(8080);
    expect(config.maxRetries).toBe(0);
    expect(config.logPretty).toBe(true);
  });

  it.each([
    ['PORT', 'abc'],
    ['PORT', '0'],
    ['CONSUMER_RETRY_DELAY_MS', '10'],
    ['OUTBOX_BATCH_SIZE', '1.5'],
  ])('rejects %s=%s', (name, value) => {
    expect(() => loadConfig({ [name]: value })).toThrow(name);
  });
});
