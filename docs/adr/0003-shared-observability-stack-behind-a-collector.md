# 0003. Shared observability stack behind an OpenTelemetry Collector

**Status:** accepted; the AI Service and the public deploy it mentions were dropped by
[ADR 0007](0007-close-the-scope-after-order-checkout.md)

## Context

A request will soon cross several processes: web app, FbbStock API, RabbitMQ, Order & Checkout
and the AI Service. Debugging that needs traces that follow the request, metrics for every
service and logs that can be found from a trace. FbbStock only exported traces, to a bundled
Jaeger.

## Decision

- Every service sends traces, metrics and logs over OTLP to **one OpenTelemetry Collector**. It is
  the only telemetry address a service knows.
- The collector routes each signal to an open source backend:

  | Signal | Backend | Why |
  |---|---|---|
  | Traces | Grafana Tempo | Cheap object storage, TraceQL, generates metrics from spans |
  | Metrics | Prometheus (native OTLP receiver) | De facto standard, PromQL, exemplars |
  | Logs | Grafana Loki (native OTLP endpoint) | Indexes labels only, keeps trace ids as metadata |
  | Visualization | Grafana | One UI with links between the three |

- Grafana datasources are provisioned as code and linked: metric exemplar to trace, span to logs,
  log line to trace.
- Locally, Grafana allows anonymous admin access. Before any public deploy (phase 5) this must be
  replaced by a login and the backend ports must stop being published.

## Consequences

- Backends can be replaced (for example by a managed vendor) by changing only the collector
  configuration, not the services.
- The collector adds one hop and one component to operate; it also gives batching, memory
  limits and a place to drop or redact data.
- Running five containers locally costs about 1 GB of RAM.
- Everything is open source and runs for free on a laptop.
