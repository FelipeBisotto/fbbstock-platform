import { metrics } from '@opentelemetry/api';

/**
 * Business metrics. No-ops until the OpenTelemetry SDK is started (src/telemetry.ts), so code
 * records values unconditionally.
 */
const meter = metrics.getMeter('fbbstock.orders');

export const ordersPlaced = meter.createCounter('fbbstock.orders.placed', {
  unit: '{order}',
  description: 'Orders placed.',
});

export const orderOutcomes = meter.createCounter('fbbstock.orders.outcomes', {
  unit: '{order}',
  description: 'Orders that reached a final state, by status (confirmed, rejected, cancelled).',
});

export const orderConfirmationDuration = meter.createHistogram(
  'fbbstock.order.confirmation.duration',
  {
    unit: 's',
    description: 'Time from placing an order to the inventory confirming it: the saga latency.',
    advice: { explicitBucketBoundaries: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30] },
  },
);

export const messagesHandled = meter.createCounter('fbbstock.messages.handled', {
  unit: '{message}',
  description:
    'Messages consumed, by type and result (processed, duplicate, retried, dead_lettered).',
});

export const outboxPublished = meter.createCounter('fbbstock.outbox.published', {
  unit: '{event}',
  description: 'Outbox events published to the broker.',
});
