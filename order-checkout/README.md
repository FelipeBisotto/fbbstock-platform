# Order & Checkout

Orders for [FbbStock](https://github.com/FelipeBisotto/inventory-management-platform). A customer
places an order, the inventory reserves the stock through RabbitMQ, and the order is confirmed
with its prices and total, or rejected with the reason. Cancelling gives the stock back.

**Stack:** NestJS 12, TypeScript, PostgreSQL (TypeORM), RabbitMQ (amqplib), OpenTelemetry,
Vitest and Testcontainers.

## How an order flows

```mermaid
sequenceDiagram
    participant C as Client
    participant O as Order & Checkout
    participant ODB as orders DB
    participant MQ as RabbitMQ
    participant W as FbbStock worker
    participant IDB as inventory DB

    C->>O: POST /api/v1/orders (Idempotency-Key)
    O->>ODB: insert order (pending) + outbox event, one transaction
    O-->>C: 201 pending
    O->>MQ: outbox relay publishes order.placed
    MQ->>W: order.placed
    W->>IDB: reserve every line, one transaction
    W->>MQ: stock.reserved (prices, total) or stock.rejected (reason)
    MQ->>O: stock.reserved
    O->>ODB: inbox + order confirmed, one transaction
    C->>O: GET /api/v1/orders/{id}
    O-->>C: 200 confirmed, total
```

| Order status | Meaning                                                                    |
| ------------ | -------------------------------------------------------------------------- |
| `pending`    | Placed; waiting for the inventory                                          |
| `confirmed`  | Every line reserved; prices and total known                                |
| `rejected`   | The inventory could not serve it; nothing was reserved                     |
| `cancelled`  | Cancelled by the customer; `stockReleasedAt` is set once the stock is back |

## Reliability

| Problem                                                    | How it is handled                                                                                                                                  |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Crash between the database commit and the publish          | Transactional outbox: the event is stored with the order and published by a relay ([ADR 0006](../docs/adr/0006-transactional-outbox-and-inbox.md)) |
| Client retries a request                                   | `Idempotency-Key`: same body replays the order (`200`, `Idempotent-Replayed: true`), another body is refused (`422`)                               |
| Message delivered twice                                    | Inbox table keyed by message id, in the same transaction as the effect                                                                             |
| Late message (reservation after a cancellation)            | Order transitions ignore events that no longer apply                                                                                               |
| Temporary failure (database down)                          | Retry queue with a delay, then a dead letter queue after `CONSUMER_MAX_RETRIES`                                                                    |
| Message that breaks the contract or names an unknown order | Straight to the dead letter queue                                                                                                                  |
| Two requests cancel the same order                         | Row lock and an optimistic version column                                                                                                          |
| Broker restarts                                            | The connection recovers and declares its topology again; `/health/ready` reports `503` meanwhile                                                   |

## API

Interactive docs at http://localhost:3001/docs (Swagger).

| Method | Path                            | Description                                                    |
| ------ | ------------------------------- | -------------------------------------------------------------- |
| `POST` | `/api/v1/orders`                | Place an order: `{"items": [{"productId": 1, "quantity": 2}]}` |
| `GET`  | `/api/v1/orders`                | List orders, newest first (`limit`, `offset`, `status`)        |
| `GET`  | `/api/v1/orders/{id}`           | Get an order                                                   |
| `POST` | `/api/v1/orders/{id}/cancel`    | Cancel a pending or confirmed order                            |
| `GET`  | `/health/live`, `/health/ready` | Liveness; readiness checks the database and the broker         |

Errors use one shape: `{"error": {"code": "order_rejected", "message": "..."}}`.

| Status | Code                                | When                                                       |
| ------ | ----------------------------------- | ---------------------------------------------------------- |
| `400`  | `validation_error`                  | Invalid body, id or query (1 to 50 lines, 1 to 1000 units) |
| `404`  | `not_found`                         | Unknown order or route                                     |
| `409`  | `order_rejected`, `order_cancelled` | The order is in a state that cannot be cancelled           |
| `422`  | `idempotency_key_reused`            | `Idempotency-Key` already used with another body           |

## Events

Envelope `{id, type, version, occurred_at, data}` on the topic exchange `fbbstock.events`, with the
type as routing key.

| Direction | Type              | Data                                                             |
| --------- | ----------------- | ---------------------------------------------------------------- |
| Publishes | `order.placed`    | `order_id`, `items[{product_id, quantity}]`                      |
| Publishes | `order.cancelled` | `order_id`                                                       |
| Consumes  | `stock.reserved`  | `order_id`, `items[{product_id, quantity, unit_price}]`, `total` |
| Consumes  | `stock.rejected`  | `order_id`, `reason_code`, `reason`                              |
| Consumes  | `stock.released`  | `order_id`                                                       |

Queues: `orders.inventory-events`, `orders.inventory-events.retry`, `orders.inventory-events.dlq`.

## Observability

Traces, metrics and logs go to the platform's OpenTelemetry Collector. The trace context travels
in message headers, so one trace covers the HTTP request, the outbox publish, the FbbStock worker
and the confirmation. Metrics: `fbbstock.orders.placed`, `fbbstock.orders.outcomes{status}`,
`fbbstock.order.confirmation.duration`, `fbbstock.messages.handled`, `fbbstock.outbox.published`.
They appear in the "Orders and messaging" row of the Grafana dashboard.

## Testing

| Suite       | What it covers                                                                                   | Numbers  |
| ----------- | ------------------------------------------------------------------------------------------------ | -------- |
| Unit        | Order state machine, event contracts, request hash, configuration, retry rules, error mapping    | 43 tests |
| Integration | The whole service over HTTP with real PostgreSQL and RabbitMQ, the inventory's answers simulated | 9 tests  |

Line coverage is 93%. Every business rule and the tests that verify it are listed in
[docs/requirements.md](docs/requirements.md).

## Running it

From the repository root, `make up` starts the service with its database, RabbitMQ and the
observability stack. Start the FbbStock API and worker as described in its README
(`docker compose --profile messaging up`) so orders get answered.

To work on the service itself (Node.js 22):

```bash
npm ci
npm run build && npm start        # needs PostgreSQL on 5433 and RabbitMQ on 5672
npm test                          # unit tests
npm run test:integration          # PostgreSQL and RabbitMQ in Testcontainers (needs Docker)
npm run test:all                  # both, with coverage
npm run lint && npm run typecheck
```

| Variable                                           | Default                                              | Description                                                |
| -------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------- |
| `PORT`                                             | `3001`                                               | HTTP port                                                  |
| `DATABASE_URL`                                     | `postgres://postgres:postgres@localhost:5433/orders` | Orders database; migrations run on startup                 |
| `RABBITMQ_URL`                                     | `amqp://guest:guest@localhost:5672`                  | Broker                                                     |
| `MESSAGING_EXCHANGE`                               | `fbbstock.events`                                    | Topic exchange shared with FbbStock                        |
| `CONSUMER_QUEUE`                                   | `orders.inventory-events`                            | Queue for the inventory's answers                          |
| `CONSUMER_MAX_RETRIES` / `CONSUMER_RETRY_DELAY_MS` | `5` / `5000`                                         | Retries before the dead letter queue                       |
| `OUTBOX_POLL_INTERVAL_MS` / `OUTBOX_BATCH_SIZE`    | `500` / `50`                                         | Outbox relay                                               |
| `OTEL_ENABLED`                                     | `false`                                              | Export telemetry over OTLP (`OTEL_EXPORTER_OTLP_ENDPOINT`) |

## Code layout

```text
src/orders/       entity and state machine, service, controller, DTOs, request hash
src/messaging/    event contracts, outbox and relay, consumer with retries and DLQ, inbox handler
src/database/     data source, migrations, row locks
src/common/       errors and their HTTP mapping, metrics, route naming for traces
src/health/       liveness and readiness
src/telemetry.ts  OpenTelemetry SDK, loaded before the app (node -r)
test/unit/        state machine, contracts, config, consumer retry rules, error mapping
test/integration/ the whole service against real PostgreSQL and RabbitMQ
docs/             requirements, business rules and traceability to tests
```
