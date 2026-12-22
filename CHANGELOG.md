# Changelog

## 1.0.0 (2026-12)

First complete version: every planned phase is delivered.

### Added

- Order & Checkout (NestJS, PostgreSQL, RabbitMQ): asynchronous orders confirmed through a saga
  with the FbbStock inventory, transactional outbox, inbox, retries, dead letter queue and
  `Idempotency-Key` (ADR 0005, ADR 0006).
- RabbitMQ broker with the management UI and queue metrics.
- Shared observability stack: OpenTelemetry Collector, Tempo, Prometheus, Loki and Grafana,
  provisioned as code, with a smoke test (ADR 0003, ADR 0004).
- Business rules of Order & Checkout traced to the tests that verify them.

### Fixed

- Validation errors, malformed JSON and unknown routes of the order API used the framework's
  default body. They now use the documented `{"error": {"code", "message"}}` shape.

### Removed

- The planned AI Service and public deployment are out of scope (ADR 0007).
