# Roadmap

The platform grows in phases. A phase is done only when its exit criterion is met, and each one
ends with working software, tests and docs.

| Phase | Scope | Exit criterion | Status |
|---|---|---|---|
| 1 | Study FbbStock end to end | The full flow of a stock movement can be explained, from the click to the database | in progress |
| 2 | Shared observability stack, FbbStock instrumented | A request to FbbStock shows up as a trace in Grafana, with its logs and metrics | done |
| 3 | Order & Checkout service | An order reserves stock, a failure releases it, duplicated messages change nothing, one trace crosses both services | done |
| 4 | AI Service | The assistant answers and acts with approval, evals run in CI, cost and latency show in Grafana | planned |
| 5 | Deploy | A public demo URL in each README, deployed by CI | planned |

## Phase 3: Order & Checkout

Done. See [order-checkout/README.md](../order-checkout/README.md),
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
- Follow-up: a k6 load test with p95 numbers in the README.

## Phase 4: AI Service

The AI Service replaces the rule based assistant of FbbStock with an LLM that calls the FbbStock
API through tool calling. The current interpreter stays as the fallback
(FbbStock [ADR 0006](https://github.com/FelipeBisotto/inventory-management-platform/blob/main/docs/adr/0006-rule-based-assistant-behind-an-interface.md)).

### Where the data comes from

The AI Service has no database and no direct access to PostgreSQL. It reads and changes data only
through the FbbStock REST API, with the token of the user who is chatting, so it can never see or
do more than that user can in the app. Actions that change stock need the user's confirmation.

### Cost protection

Whoever clones the repository does not get any API key: they bring their own, or run without the
LLM. The risk of an unexpected bill exists only on the public demo, and these controls are
requirements of phase 4:

| Control | How |
|---|---|
| Key only in the environment | The LLM key lives in `.env` or the server's secret store, never in git; `.env.example` ships it empty |
| Fallback without a key | With no key configured the rule based interpreter is used and the rest of the app works |
| Spend limit at the provider | Monthly hard limit set in the provider's console |
| Login required | Only authenticated users reach the AI Service |
| Rate limit per user | Messages per minute and per day per account |
| Token caps | Max input and output tokens per call, short conversation history |
| Cheap model by default | The cheapest model that passes the evals; a larger one only by configuration |
| Optional demo mode | Cached answers for the example questions on the public demo |
| Visibility | Tokens and cost per request exported as metrics, with an alert on daily spend |

## Phase 5: Deploy

- One server with Docker Compose is enough for the demo; ECS with Terraform is the alternative.
- HTTPS through a reverse proxy, secrets outside git, deploy from GitHub Actions, PostgreSQL
  backups.
- Grafana behind a login and only the reverse proxy exposed to the internet.

## Open questions

- AI Service language: TypeScript (core stack) or Python (same as FbbStock).
- Deploy target: a single server or AWS with Terraform.
