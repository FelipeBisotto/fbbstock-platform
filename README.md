# FbbStock Platform

[![CI](https://github.com/FelipeBisotto/fbbstock-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/FelipeBisotto/fbbstock-platform/actions/workflows/ci.yml)
![OpenTelemetry](https://img.shields.io/badge/OpenTelemetry-Collector-425CC7?logo=opentelemetry&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-Tempo%20%C2%B7%20Loki%20%C2%B7%20Prometheus-F46800?logo=grafana&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)
![RabbitMQ](https://img.shields.io/badge/RabbitMQ-4.4-FF6600?logo=rabbitmq&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

The services around [FbbStock](https://github.com/FelipeBisotto/inventory-management-platform), an
inventory management system. FbbStock stays a well structured monolith; this repository adds the
pieces that have a real reason to live apart from it:

- **Observability**: one OpenTelemetry pipeline for every service, with traces, metrics and logs
  linked to each other in Grafana.
- **Order & Checkout**: orders that reserve stock through RabbitMQ, with an outbox, idempotency
  and a saga with compensation.

**Status:** complete. The planned scope is delivered and tested; the platform is a portfolio
project that runs locally with one command and is not deployed
([ADR 0007](docs/adr/0007-close-the-scope-after-order-checkout.md)).

![Grafana service overview](docs/images/grafana-service-overview.png)

## Architecture

```mermaid
flowchart LR
    subgraph apps[Services]
        INV["FbbStock API<br/>(monolith, FastAPI)"]
        ORD["Order & Checkout<br/>(NestJS)"]
    end
    ORD <-- "events" --> MQ[(RabbitMQ)]
    MQ <-- "events" --> INV

    INV & ORD -- "OTLP" --> COL[OpenTelemetry Collector]
    COL -- traces --> TEMPO[(Tempo)]
    COL -- metrics --> PROM[(Prometheus)]
    COL -- logs --> LOKI[(Loki)]
    TEMPO -- "span and service graph metrics" --> PROM
    TEMPO & PROM & LOKI --> GRAF[Grafana]
```

- Services only know the collector address. Where the data is stored is decided in
  [one config file](observability/otel-collector/config.yaml).
- Request rate, errors and latency come from the traces themselves
  ([ADR 0004](docs/adr/0004-red-metrics-derived-from-traces.md)), so any new service appears on the
  dashboard as soon as it sends spans.
- In Grafana you can go from a latency spike (exemplar) to its trace, from a span to the logs
  written during it, and from a log line back to its trace.

An order is a saga between Order & Checkout and FbbStock over RabbitMQ
([ADR 0005](docs/adr/0005-order-saga-with-choreography.md)). Events leave through a transactional
outbox and are applied once thanks to an inbox, with retries and a dead letter queue
([ADR 0006](docs/adr/0006-transactional-outbox-and-inbox.md)). One trace follows the order from
the HTTP request through the broker to the inventory and back. Details in
[order-checkout/README.md](order-checkout/README.md).

| Trace of a sale: HTTP request, row lock, stock update and ledger insert |
|---|
| ![Trace in Grafana](docs/images/grafana-trace.png) |

## Getting started

Requirements: Docker with Compose, `make` and Python 3 (only for `make smoke`). Everything here is open source and runs locally for
free.

```bash
make up      # observability stack, RabbitMQ, Order & Checkout and its database
make smoke   # sends a trace, a log and a metric and checks that each backend stores it
```

Open Grafana at http://localhost:3000 (no login locally). The **FbbStock service overview**
dashboard is the home page.

To see real data, run FbbStock with telemetry on. In the FbbStock repository:

```bash
OTEL_ENABLED=true docker compose up --build -d db api web seed
```

Its API exports to `host.docker.internal:4318` by default, which is this collector. Use the web app
at http://localhost:8080 and watch the dashboard fill. Add `--profile messaging` to also start the
inventory worker, which answers the orders placed at http://localhost:3001/docs.

| Service | URL |
|---|---|
| Grafana | http://localhost:3000 |
| OTLP (gRPC / HTTP) | localhost:4317 / localhost:4318 |
| Prometheus | http://localhost:9090 |
| Tempo API | http://localhost:3200 |
| Loki API | http://localhost:3100 |
| Order & Checkout API (Swagger) | http://localhost:3001/docs |
| RabbitMQ management | http://localhost:15672 (guest / guest) |

Other commands: `make help`.

## Repository layout

```text
observability/     OpenTelemetry Collector, Tempo, Prometheus, Loki and Grafana (as code)
messaging/         RabbitMQ broker
order-checkout/    Order & Checkout service (NestJS)
scripts/           smoke test of the telemetry pipeline
docs/              roadmap, architecture decision records
```

## Documentation

- [Roadmap](docs/roadmap.md): what each phase delivered, its exit criterion and what is out of scope.
- [Architecture decision records](docs/adr): why a monolith plus satellite services, why one
  repository, why a collector in front of the backends, why metrics from traces, how the order
  saga and the outbox work, why the scope is closed.
- [Order & Checkout](order-checkout/README.md): order flow, reliability, API, events and tests.
- [Order & Checkout requirements](order-checkout/docs/requirements.md): business rules and the
  tests that verify them.
- [Observability stack](observability/README.md): signals, dashboards and how to instrument a new
  service.
- [Changelog](CHANGELOG.md)

## Author

Designed and built by **Felipe Bento Bisotto**: [GitHub](https://github.com/FelipeBisotto) ·
[felipebisotto.com](https://felipebisotto.com)

## License

[MIT](LICENSE)
