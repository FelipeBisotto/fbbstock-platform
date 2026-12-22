# 0002. One repository for the new services

**Status:** accepted; `ai-service/` was dropped by
[ADR 0007](0007-close-the-scope-after-order-checkout.md)

## Context

The new parts (observability stack, Order & Checkout, AI Service) are developed by one person,
change together often (a new event needs a producer, a consumer and a dashboard) and are started
together for a demo. FbbStock already has its own repository, history and CI.

## Decision

- `fbbstock-platform` is a monorepo with one top level folder per part: `observability/`,
  `order-checkout/`, `ai-service/`.
- Each folder has its own `compose.yaml`, README and, when it has code, its own CI job filtered by
  path. The root `compose.yaml` only includes them.
- FbbStock stays in its own repository and joins the platform through configuration only
  (`OTEL_EXPORTER_OTLP_ENDPOINT`, and later the RabbitMQ URL).

## Consequences

- One pull request can change an event contract and both of its ends.
- One place to start the whole platform and one place for cross cutting docs (roadmap, ADRs).
- Services must not import each other's code: they only share contracts (HTTP and event schemas).
