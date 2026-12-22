# Architecture decision records

Short records of the decisions that shape the platform: the context, the decision and what it
costs. A new decision gets the next number; a reversed one is marked as superseded, never deleted.

| # | Decision | Status |
|---|---|---|
| [0001](0001-monolith-with-satellite-services.md) | Keep FbbStock as a monolith and add satellite services | accepted, partly superseded by 0007 |
| [0002](0002-monorepo-for-the-new-services.md) | One repository for the new services | accepted |
| [0003](0003-shared-observability-stack-behind-a-collector.md) | Shared observability stack behind an OpenTelemetry Collector | accepted |
| [0004](0004-red-metrics-derived-from-traces.md) | RED metrics derived from traces | accepted |
| [0005](0005-order-saga-with-choreography.md) | Order saga by choreography, with compensation | accepted |
| [0006](0006-transactional-outbox-and-inbox.md) | Transactional outbox and inbox for reliable messaging | accepted |
| [0007](0007-close-the-scope-after-order-checkout.md) | Close the scope after Order & Checkout | accepted |
