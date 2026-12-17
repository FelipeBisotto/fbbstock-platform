# 0004. RED metrics derived from traces

**Status:** accepted

## Context

Every service needs the same golden signals: request rate, error rate and latency per endpoint.
Writing and keeping these metrics consistent in Python, TypeScript and every future service is
repetitive and easy to get wrong.

## Decision

- Tempo's metrics generator derives `traces_spanmetrics_*` (calls, latency histogram) and
  `traces_service_graph_*` from the spans it receives and writes them to Prometheus.
- The shared Grafana dashboard reads RED metrics from these series, so a new service shows up on
  it as soon as it sends traces, with no metric code.
- Services still export their own metrics for what traces cannot express, such as business
  counters (`fbbstock.stock_movement.units`) or queue depth.

## Consequences

- One definition of "request rate" and "error rate" for all services, in any language.
- Metrics follow sampling: if traces are ever sampled, span metrics must be generated before
  sampling (in the collector) instead of in Tempo.
- An error is a span with error status (HTTP 5xx on servers); 4xx responses are client errors and
  do not count against the error rate.
