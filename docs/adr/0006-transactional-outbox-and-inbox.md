# 0006. Transactional outbox and inbox for reliable messaging

**Status:** accepted

## Context

Writing to the database and publishing to RabbitMQ are two separate operations. If the service
commits an order and crashes before publishing, the order stays pending forever; if it publishes
first and the commit fails, the inventory reserves stock for an order that does not exist.
RabbitMQ also delivers at least once, so a consumer will see some messages twice.

## Decision

- **Outbox**: Order & Checkout writes each event to an `outbox_events` table in the same
  transaction as the order change. A relay polls the table, claims rows with
  `FOR UPDATE SKIP LOCKED` (several instances can run), publishes them with publisher confirms and
  marks them sent. Failures stop the batch so events keep their order. The trace context is stored
  with the event, so the publish joins the original request's trace.
- **Inbox**: every consumed message id is inserted into `processed_messages` in the same
  transaction as its effect. A duplicate hits the primary key and is acknowledged without effect.
- **Ack after commit**: a message is acknowledged only after its effect is committed or it was
  moved to the retry or dead letter queue.
- **Retries**: an unexpected error copies the message to `<queue>.retry`, which returns it to the
  main queue after a delay (TTL and dead lettering). After `CONSUMER_MAX_RETRIES` it goes to
  `<queue>.dlq`. A message that breaks the contract goes to the DLQ at once.
- **HTTP idempotency**: `POST /api/v1/orders` accepts an `Idempotency-Key`. A retry with the same
  body replays the original order (`200`, `Idempotent-Replayed: true`); the same key with another
  body is refused (`422`).

## Consequences

- No event is lost and no effect is applied twice, without distributed transactions.
- Events are delivered with a small delay (the poll interval, 500 ms by default) and may be
  published more than once, which the inbox on the other side absorbs.
- Two small tables to keep: sent outbox rows and old inbox rows can be purged by age.
- FbbStock applies the same ideas with its own tools: reservations are unique per order id.
