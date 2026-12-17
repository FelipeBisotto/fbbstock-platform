"""End-to-end check of the observability stack.

Sends one trace, one log record and one metric to the collector over OTLP/HTTP (JSON encoding,
standard library only), then waits until each backend can return it:

- the trace from Tempo, by id;
- the log line from Loki, by service and trace id;
- the metric from Prometheus, by service.

Usage: python scripts/smoke_test.py  (the stack must be running: make up)
"""

import json
import os
import secrets
import sys
import time
import urllib.parse
import urllib.request

COLLECTOR = os.environ.get("COLLECTOR_URL", "http://localhost:4318")
TEMPO = os.environ.get("TEMPO_URL", "http://localhost:3200")
LOKI = os.environ.get("LOKI_URL", "http://localhost:3100")
PROMETHEUS = os.environ.get("PROMETHEUS_URL", "http://localhost:9090")
TIMEOUT_SECONDS = int(os.environ.get("SMOKE_TIMEOUT_SECONDS", "90"))

SERVICE = "smoke-test"
RESOURCE = {"attributes": [{"key": "service.name", "value": {"stringValue": SERVICE}}]}


def post(path: str, body: dict[str, object]) -> None:
    request = urllib.request.Request(
        f"{COLLECTOR}{path}",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=10) as response:
        if response.status != 200:
            raise RuntimeError(f"collector answered {response.status} on {path}")


def get_json(url: str) -> dict[str, object] | None:
    try:
        with urllib.request.urlopen(url, timeout=10) as response:
            return json.loads(response.read()) if response.status == 200 else None
    except OSError:
        return None


def send(trace_id: str, span_id: str) -> None:
    now = time.time_ns()
    post(
        "/v1/traces",
        {
            "resourceSpans": [
                {
                    "resource": RESOURCE,
                    "scopeSpans": [
                        {
                            "spans": [
                                {
                                    "traceId": trace_id,
                                    "spanId": span_id,
                                    "name": "GET /smoke",
                                    "kind": 2,
                                    "startTimeUnixNano": str(now - 5_000_000),
                                    "endTimeUnixNano": str(now),
                                }
                            ]
                        }
                    ],
                }
            ]
        },
    )
    post(
        "/v1/logs",
        {
            "resourceLogs": [
                {
                    "resource": RESOURCE,
                    "scopeLogs": [
                        {
                            "logRecords": [
                                {
                                    "timeUnixNano": str(now),
                                    "severityNumber": 9,
                                    "severityText": "INFO",
                                    "body": {"stringValue": "smoke test log line"},
                                    "traceId": trace_id,
                                    "spanId": span_id,
                                }
                            ]
                        }
                    ],
                }
            ]
        },
    )
    post(
        "/v1/metrics",
        {
            "resourceMetrics": [
                {
                    "resource": RESOURCE,
                    "scopeMetrics": [
                        {
                            "metrics": [
                                {
                                    "name": "smoke.checks",
                                    "sum": {
                                        "aggregationTemporality": 2,
                                        "isMonotonic": True,
                                        "dataPoints": [
                                            {"asInt": "1", "timeUnixNano": str(now)}
                                        ],
                                    },
                                }
                            ]
                        }
                    ],
                }
            ]
        },
    )


def trace_found(trace_id: str) -> bool:
    return get_json(f"{TEMPO}/api/traces/{trace_id}") is not None


def log_found(trace_id: str) -> bool:
    query = urllib.parse.urlencode(
        {"query": f'{{service_name="{SERVICE}"}} | trace_id="{trace_id}"', "limit": "1"}
    )
    body = get_json(f"{LOKI}/loki/api/v1/query_range?{query}")
    return bool(body and body["data"]["result"])  # type: ignore[index]


def metric_found() -> bool:
    query = urllib.parse.urlencode({"query": f'smoke_checks_total{{service_name="{SERVICE}"}}'})
    body = get_json(f"{PROMETHEUS}/api/v1/query?{query}")
    return bool(body and body["data"]["result"])  # type: ignore[index]


def main() -> int:
    trace_id, span_id = secrets.token_hex(16), secrets.token_hex(8)
    send(trace_id, span_id)
    print(f"sent trace {trace_id}, one log record and one metric")

    checks = {
        "trace in Tempo": lambda: trace_found(trace_id),
        "log in Loki": lambda: log_found(trace_id),
        "metric in Prometheus": metric_found,
    }
    deadline = time.monotonic() + TIMEOUT_SECONDS
    pending = dict(checks)
    while pending and time.monotonic() < deadline:
        for name, check in list(pending.items()):
            if check():
                print(f"ok: {name}")
                del pending[name]
        if pending:
            time.sleep(3)

    for name in pending:
        print(f"FAILED: {name} not found after {TIMEOUT_SECONDS}s")
    return 1 if pending else 0


if __name__ == "__main__":
    sys.exit(main())
