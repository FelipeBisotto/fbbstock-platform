/**
 * OpenTelemetry bootstrap, loaded before anything else (`node -r ./dist/telemetry.js`) so the
 * auto-instrumentations can patch http, express, pg, amqplib and pino as they are required.
 *
 * Off unless OTEL_ENABLED=true. Endpoint and service name come from the standard variables
 * OTEL_EXPORTER_OTLP_ENDPOINT and OTEL_SERVICE_NAME.
 */
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';

if (process.env.OTEL_ENABLED === 'true') {
  process.env.OTEL_SERVICE_NAME ??= 'order-checkout';
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      'service.version': process.env.npm_package_version ?? '0.1.0',
      'deployment.environment': process.env.DEPLOYMENT_ENVIRONMENT ?? 'local',
    }),
    traceExporter: new OTLPTraceExporter(),
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter(),
        exportIntervalMillis: Number(process.env.OTEL_METRIC_EXPORT_INTERVAL ?? 15_000),
      }),
    ],
    logRecordProcessors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })],
    instrumentations: [
      getNodeAutoInstrumentations({
        // Noisy and not useful here.
        '@opentelemetry/instrumentation-fs': { enabled: false },
        '@opentelemetry/instrumentation-dns': { enabled: false },
        '@opentelemetry/instrumentation-net': { enabled: false },
        // Database spans only inside a request or a message, never as noise of their own.
        '@opentelemetry/instrumentation-pg': { requireParentSpan: true },
        '@opentelemetry/instrumentation-http': {
          ignoreIncomingRequestHook: (req) => (req.url ?? '').startsWith('/health'),
        },
      }),
    ],
  });
  sdk.start();
  const shutdown = (): void => {
    void sdk.shutdown().finally(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
