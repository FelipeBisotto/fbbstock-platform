# Roadmap

The platform grew in phases. A phase is done only when its exit criterion is met, and each one
ended with working software, tests and docs. All planned phases are complete.

| Phase | Scope | Exit criterion | Status |
|---|---|---|---|
| 1 | Inventory core: [FbbStock](https://github.com/FelipeBisotto/inventory-management-platform) 2.0 | Stock changes only through an auditable ledger, concurrent sales never oversell, every business rule has a test | done |
| 2 | Shared observability stack, FbbStock instrumented | A request to FbbStock shows up as a trace in Grafana, with its logs and metrics | done |
| 3 | Order & Checkout service | An order reserves stock, a failure releases it, duplicated messages change nothing, one trace crosses both services | done |

## Phase 1: inventory core

- FastAPI, PostgreSQL and React, in the FbbStock repository, with its own
  [requirements](https://github.com/FelipeBisotto/inventory-management-platform/blob/main/docs/requirements.md),
  [architecture](https://github.com/FelipeBisotto/inventory-management-platform/blob/main/docs/architecture.md)
  and [ADRs](https://github.com/FelipeBisotto/inventory-management-platform/tree/main/docs/adr).

## Phase 2: observability

See [observability/README.md](../observability/README.md),
[ADR 0003](adr/0003-shared-observability-stack-behind-a-collector.md) and
[ADR 0004](adr/0004-red-metrics-derived-from-traces.md).

- One OpenTelemetry Collector in front of Tempo, Prometheus and Loki; Grafana provisioned as code.
- Request rate, errors and latency derived from traces, so a new service needs no metric code.
- A smoke test sends one trace, one log and one metric and checks each backend, in CI too.

## Phase 3: Order & Checkout

See [order-checkout/README.md](../order-checkout/README.md),
[ADR 0005](adr/0005-order-saga-with-choreography.md) and
[ADR 0006](adr/0006-transactional-outbox-and-inbox.md).

- NestJS, PostgreSQL and RabbitMQ, in `order-checkout/`; the inventory side is a worker inside
  FbbStock (FbbStock [ADR 0009](https://github.com/FelipeBisotto/inventory-management-platform/blob/main/docs/adr/0009-inventory-worker-inside-the-monolith.md)).
- Transactional outbox for publishing, an inbox keyed by message id, retries with a delay and a
  dead letter queue, `Idempotency-Key` on order creation.
- Saga with compensation: an order is confirmed only after the inventory reserves the stock;
  otherwise it is rejected with the reason. Cancelling gives the stock back.
- Trace context propagated through message headers: one trace covers HTTP, the queue and both
  databases. Order outcomes, time to confirm and queue depth are on the Grafana dashboard.
- Unit tests and Testcontainers integration tests run in CI.

## Out of scope

Decided in [ADR 0007](adr/0007-close-the-scope-after-order-checkout.md):

- **An LLM assistant.** FbbStock keeps its rule based assistant.
- **A public deployment.** The platform runs locally with `make up`.

## Possible improvements

Not planned, listed so the current limits are explicit:

- A load test (k6) with p95 numbers for placing and confirming orders.
- Authentication on the order API.
- A job that purges sent outbox rows and old inbox rows.
