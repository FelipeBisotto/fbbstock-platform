# 0001. Keep FbbStock as a monolith and add satellite services

**Status:** accepted; the AI Service part is superseded by
[ADR 0007](0007-close-the-scope-after-order-checkout.md)

## Context

[FbbStock](https://github.com/FelipeBisotto/inventory-management-platform) is a well structured
modular monolith (FastAPI, PostgreSQL, React). The platform will grow in two directions with very
different needs:

- **Orders and checkout**: a new business flow that must keep working when the inventory is slow
  or down, and must never sell the same unit twice.
- **An AI assistant** backed by an LLM: its own release cycle, cost, latency and failure modes.

Splitting the monolith itself into microservices would add network calls, distributed
transactions and operational work without solving a real problem today.

## Decision

- FbbStock stays a monolith and remains the source of truth for products and stock.
- New capabilities are separate services around it:
  - **Order & Checkout** (NestJS, PostgreSQL) talks to the inventory through RabbitMQ events.
  - **AI Service** uses the public FbbStock REST API as its tools, with the caller's own token.
- Every service exports telemetry to one shared observability stack ([ADR 0003](0003-shared-observability-stack-behind-a-collector.md)).

## Consequences

- Each new service is separated for a reason that can be explained: failure isolation for orders,
  cost and release isolation for the LLM.
- The AI Service can never do more than the user it acts for, because it only goes through the API.
- Orders and stock become eventually consistent; this is handled explicitly with an outbox,
  idempotent consumers, retries and a dead letter queue (phase 3).
- More moving parts to run locally, mitigated by one `docker compose up` at the root.
