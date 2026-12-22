# 0007. Close the scope after Order & Checkout

**Status:** accepted. Supersedes the AI Service part of
[ADR 0001](0001-monolith-with-satellite-services.md)

## Context

The original plan had two more phases: an AI Service, an LLM assistant calling the FbbStock API,
and a public deployment. With Order & Checkout done, the platform already shows what it was built
for: a well structured monolith, an event driven service beside it, and observability across both.

- The assistant only needs a small, well defined set of commands, which the rule based interpreter
  of FbbStock covers for free, instantly and with predictable answers
  (FbbStock [ADR 0006](https://github.com/FelipeBisotto/inventory-management-platform/blob/main/docs/adr/0006-rule-based-assistant-behind-an-interface.md)).
  An LLM would add cost, latency, a secret to protect and a test suite of its own, without solving
  an inventory problem.
- This is a personal portfolio project with no real users, so a server would add cost and
  maintenance for no one.

## Decision

- The platform ends at phase 3: observability and Order & Checkout around FbbStock.
- No LLM in this platform. Work with LLMs belongs in a separate project, designed around a
  problem that needs one.
- No public deployment. The supported way to run it is Docker Compose on one machine.

## Consequences

- Everything described in the documentation exists and can be run and tested by whoever clones the
  repository, with no API key and no cost.
- Settings that are safe only on a laptop stay as they are: default credentials, anonymous Grafana
  admin, published backend ports, no authentication on the order API. They must be revisited
  before any deployment.
- The boundaries of ADR 0001 still allow a new service to be added later without changing the
  existing ones.
