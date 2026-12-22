# Requirements and business rules

The specification of the Order & Checkout service. Each rule has an id (`OR-xx`) and is traced to
the automated tests that exercise it. The inventory's side of the same flow is specified in FbbStock as
[BR-26 to BR-29](https://github.com/FelipeBisotto/inventory-management-platform/blob/main/docs/requirements.md#orders-from-the-order--checkout-service).

## Functional requirements

| Id    | Requirement                                                                |
| ----- | -------------------------------------------------------------------------- |
| FR-01 | Place an order with one or more products and quantities.                   |
| FR-02 | Follow an order's status, prices and total, or the reason it was rejected. |
| FR-03 | List orders, newest first, filtered by status, with pagination.            |
| FR-04 | Cancel an order that is pending or confirmed.                              |

## Business rules

| Id    | Rule                                                                                                          | Enforced in                              |
| ----- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| OR-01 | An order has 1 to 50 lines, each with 1 to 1000 units of a product.                                           | Request DTO                              |
| OR-02 | A new order is `pending`. It is confirmed only after the inventory reserves every line.                       | Order state machine                      |
| OR-03 | Prices and total come from the inventory at reservation time, never from the client.                          | Request DTO, order state machine         |
| OR-04 | An order the inventory cannot serve is `rejected` with a code and a reason.                                   | Order state machine                      |
| OR-05 | Only pending and confirmed orders can be cancelled.                                                           | Order state machine                      |
| OR-06 | Cancelling asks the inventory to give the stock back; the order records when that happened.                   | Orders service, inventory events handler |
| OR-07 | Repeating a request with the same `Idempotency-Key` and body returns the same order; another body is refused. | Orders service, unique constraint        |
| OR-08 | An order and its event are saved together or not at all.                                                      | Transactional outbox                     |
| OR-09 | A message changes an order at most once, however many times it is delivered.                                  | Inbox, order state machine               |
| OR-10 | A message that no longer applies, such as a reservation after a cancellation, is ignored.                     | Order state machine                      |
| OR-11 | A message that fails is retried after a delay, then parked. One that can never succeed is parked at once.     | Inventory events consumer                |

## Traceability

Tests are in `test/unit` and `test/integration`.

| Rule  | Tests                                                                                                                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OR-01 | `order-flow.spec.ts`: "rejects an invalid request body"                                                                                                                                                                   |
| OR-02 | `order-flow.spec.ts`: "places an order and confirms it when the inventory reserves the stock"                                                                                                                             |
| OR-03 | `order.entity.spec.ts`: "confirms a pending order with the reserved prices and total"                                                                                                                                     |
| OR-04 | `order-flow.spec.ts`: "rejects an order the inventory cannot serve"; `order.entity.spec.ts`: "rejects a pending order and keeps the reason"                                                                               |
| OR-05 | `order.entity.spec.ts`: `cancel`; `order-flow.spec.ts`: "rejects an order the inventory cannot serve"                                                                                                                     |
| OR-06 | `order-flow.spec.ts`: "cancels a confirmed order and records when the stock comes back"; `order.entity.spec.ts`: "records the release once, and only for a cancelled order"                                               |
| OR-07 | `order-flow.spec.ts`: "replays a retried request and refuses a reused key with another body"; `request-hash.spec.ts`                                                                                                      |
| OR-08 | `order-flow.spec.ts`: "places an order and confirms it when the inventory reserves the stock" (the event leaves through the outbox; atomicity comes from the shared transaction)                                          |
| OR-09 | `order-flow.spec.ts`: "applies a redelivered message only once"                                                                                                                                                           |
| OR-10 | `order.entity.spec.ts`: "ignores a reservation when the order is …", "ignores a rejection once the order left pending"                                                                                                    |
| OR-11 | `inventory-events.consumer.spec.ts`: "sends a failing message to the retry queue and counts the attempts", "parks a message after the last retry", "parks a message that breaks the contract without calling the handler" |
