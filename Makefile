.PHONY: help up down logs ps smoke validate clean test

help: ## List the available commands
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  %-10s %s\n", $$1, $$2}'

up: ## Start the platform: observability, RabbitMQ and Order & Checkout
	docker compose up -d
	@echo "Grafana:    http://localhost:3000"
	@echo "OTLP:       grpc localhost:4317, http localhost:4318"
	@echo "RabbitMQ:   http://localhost:15672 (guest / guest)"
	@echo "Orders API: http://localhost:3001/docs"

down: ## Stop the platform and keep the data
	docker compose down

clean: ## Stop the platform and delete all stored telemetry
	docker compose down -v

logs: ## Follow the logs of every container
	docker compose logs -f

ps: ## Show container status
	docker compose ps

validate: ## Check the compose, collector and Prometheus configuration files
	docker compose config --quiet
	docker run --rm -v ./observability/otel-collector/config.yaml:/config.yaml:ro \
		otel/opentelemetry-collector-contrib:0.167.0 validate --config=/config.yaml
	docker run --rm --entrypoint promtool -v ./observability/prometheus/prometheus.yml:/prometheus.yml:ro \
		prom/prometheus:v3.17.0 check config /prometheus.yml

smoke: ## Send a trace, a log and a metric and check that each backend stores it
	python3 scripts/smoke_test.py

test: ## Run the Order & Checkout tests (unit and integration; needs Docker)
	cd order-checkout && npm test && npm run test:integration
