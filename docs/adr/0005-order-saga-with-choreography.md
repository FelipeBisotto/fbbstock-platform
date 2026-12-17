# 0005. Order saga by choreography, with compensation

**Status:** accepted

## Context

Placing an order touches two databases: orders live in Order & Checkout (PostgreSQL), stock lives
in FbbStock (PostgreSQL). A distributed transaction (two-phase commit) across them is not an
option: it couples both services' availability and neither database is set up for it. The
customer still needs a clear answer: the order is either confirmed with its stock reserved, or
rejected with nothing reserved.

## Decision

- The order is a saga driven by events on the topic exchange `fbbstock.events`, without a central
  orchestrator: Order & Checkout publishes `order.placed`; the FbbStock worker answers
  `stock.reserved` (with prices and total) or `stock.rejected` (with a reason).
- An order is created as `pending` and answered with `201` at once; the client follows its status.
- Cancelling a confirmed order is the compensation: Order & Checkout publishes `order.cancelled`,
  FbbStock gives the stock back and answers `stock.released`.
- Reserving is all-or-nothing on the inventory side: every line is reserved in one local
  transaction, so there is no partial reservation to undo.
- Order transitions driven by messages are idempotent and ignore events that no longer apply
  (for example a reservation that arrives after a cancellation stays cancelled).

## Consequences

- Each service commits only to its own database and keeps working while the other is down;
  messages wait in the queue.
- The API is asynchronous: clients see `pending` first. Confirmation takes about 0.4 s locally.
- Two participants keep the flow easy to follow. If more steps are added (payment, shipping),
  an orchestrator becomes worth its cost and this record should be revisited.
- Prices are fixed by the inventory at reservation time, not by the client.
