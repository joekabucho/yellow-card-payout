# Yellow Card Payout Processing Service

Production-grade event-driven payout orchestration service with Postgres, Kafka, rate limiting, and reconciliation.

## Architecture

**Event-driven async flow:**

1. **API** (`POST /payouts`) validates, checks idempotency, inserts to Postgres, publishes `payout.created` event to Kafka, returns 202 Accepted
2. **Worker** (payout-processor) consumes event, routes to PSP adapter, handles sync/async/error outcomes, publishes completion event
3. **Webhook** handler processes PSP callbacks idempotently, updates payout status
4. **Reconciliation** job periodically queries PSPs for uncertain payouts and resolves ambiguity
5. **Dashboard** shows live payout summary (web UI at `http://localhost:3000`)

**State machine:**
```
PENDING → PROCESSING → SUCCESS
                    → FAILED
                    → UNKNOWN (then reconciliation → SUCCESS or FAILED)
```

## What's implemented

✅ **Postgres-backed**
- Durable payout ledger
- Idempotency via `(partnerId, referenceId)` UNIQUE constraint
- Request fingerprinting for conflict detection
- Payout history and webhook event log

✅ **Kafka event-driven**
- Async publisher-subscriber pattern
- Durable event log for replay and recovery
- Multiple workers can run in parallel
- Consumer group offset management

✅ **Rate limiting**
- Per-IP: 100 requests/60s (configurable)
- Returns 429 Too Many Requests
- `X-RateLimit-Remaining` header

✅ **State machine**
- PENDING → PROCESSING → SUCCESS/FAILED/UNKNOWN
- History tracking for audit trail
- Webhook idempotency via externalEventId

✅ **PSP adapters**
- Paystack, Flutterwave, Cellulant, Hubtel
- Deterministic mock outcomes (configurable by reference ID)
- Retry strategy: exponential backoff (1s, 3s, 9s), max 3 retries

✅ **Reconciliation job**
- Every 5 minutes, queries `UNKNOWN` payouts > 10 minutes old
- Calls PSP status API to resolve ambiguity
- Moves payouts to terminal state (SUCCESS/FAILED)

✅ **Webhook processing**
- Validates provider reference matches payout
- Detects replay via `externalEventId`
- Idempotent status updates

## Local runbook

### Prerequisites

- Node.js 20+
- Docker & Docker Compose
- npm

### Services you need running

To run the full app locally, you need all of these:

1. Docker containers
  Postgres, Zookeeper, Kafka, Kafka UI
2. App server
  Next.js web app and API routes on port 3000
3. Worker
  Consumes `payout.created` and advances payouts through processing
4. Reconciliation scheduler
  Periodically checks `UNKNOWN` payouts and resolves them

If the worker is not running, payouts will remain queued or appear stuck.

### 1. Install dependencies

```bash
npm install
```

### 2. Start infrastructure containers

```bash
docker-compose up -d
```

This starts:

1. Postgres on `localhost:5432`
2. Zookeeper on `localhost:2181`
3. Kafka on `localhost:9092`
4. Kafka UI on `http://localhost:8081`

If you want to follow container logs:

```bash
npm run docker:logs
```

### 3. Initialize the database

```bash
npm run init
```

This creates the schema and verifies database connectivity.

### 4. Start the app server

```bash
npm run dev
```

The app will be available at `http://localhost:3000`.

### 5. Start the payout worker in another terminal

```bash
npm run worker
```

This process is required for payout progression.

It consumes Kafka events, routes payouts to PSP adapters, retries failures, and simulates async webhook completion for demo flows.

### 6. Start reconciliation in another terminal

```bash
npm run reconciliation
```

This scheduler checks unresolved `UNKNOWN` payouts every 5 minutes.

### 7. Open the app and tooling

Use these URLs once everything is running:

1. App UI: `http://localhost:3000`
2. Kafka UI: `http://localhost:8081`
3. Postgres: `localhost:5432`
4. Kafka broker: `localhost:9092`

### Recommended terminal layout

Run the project in three terminals:

1. Terminal 1
  `npm run dev`
2. Terminal 2
  `npm run worker`
3. Terminal 3
  `npm run reconciliation`

Docker containers can be started separately with `docker-compose up -d` before those three terminals.

### Full startup sequence

If you want the shortest reliable path from a fresh checkout:

```bash
npm install
docker-compose up -d
npm run init
```

Then start these in separate terminals:

```bash
npm run dev
```

```bash
npm run worker
```

```bash
npm run reconciliation
```

### Verify the system is healthy

You should be able to confirm all of the following:

1. `http://localhost:3000` loads the dashboard
2. `http://localhost:8081` loads Kafka UI
3. Creating a payout from the UI inserts a new record
4. The worker logs show payout processing activity
5. The payout status changes away from `PENDING`

### Stopping the system

Stop the Node processes with `Ctrl+C` in each terminal.

Stop containers with:

```bash
docker-compose down
```

Or:

```bash
npm run docker:down
```

### Common issues

1. Payouts stay in `PENDING`
  The worker is not running, failed to start, or cannot reach Kafka.
2. Kafka UI is blank
  Ensure `docker-compose up -d` completed and the `kafka-ui` container is running.
3. App cannot connect to Postgres
  Make sure the `postgres` container is up and `npm run init` has completed successfully.
4. Reconciliation is not moving payouts
  It only works on `UNKNOWN` payouts and runs on a timer; keep the reconciliation process running.

### Environment variables

The app uses these defaults locally, so you usually do not need a `.env` file for local development:

```bash
DATABASE_URL=postgresql://yellowcard:password@localhost:5432/yellowcard
KAFKA_BROKERS=localhost:9092
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX_REQUESTS=100
NODE_ENV=development
```

## API examples

### Create a payout (202 Accepted, async)

```bash
curl -X POST http://localhost:3000/api/payouts \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: my-unique-key" \
  -d '{
    "partnerId": "partner-123",
    "amount": 500,
    "currency": "NGN",
    "recipient": {
      "accountNumber": "1234567890",
      "bankCode": "044",
      "accountName": "John Doe"
    },
    "referenceId": "tx-unique-ref"
  }'
```

**Response (202 Accepted):**
```json
{
  "payout": {
    "id": "po_abc123def456",
    "partner_id": "partner-123",
    "reference_id": "tx-unique-ref",
    "amount": 500,
    "currency": "NGN",
    "status": "PENDING",
    "provider": "paystack-ng",
    "provider_reference": "pending-...",
    "created_at": "2026-03-24T10:15:30.000Z"
  },
  "created": true,
  "idempotentReplay": false
}
```

### Replay idempotent request (same reference)

```bash
curl -X POST http://localhost:3000/api/payouts \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: my-unique-key" \
  -d '{...same payload...}'
```

**Response (200 OK):** Returns original payout

### Conflict: same key, different payload

```bash
curl -X POST http://localhost:3000/api/payouts \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: my-unique-key" \
  -d '{...different amount...}'
```

**Response (409 Conflict):** Error message

### List all payouts (with summary)

```bash
curl http://localhost:3000/api/payouts
```

**Response:**
```json
{
  "payouts": [...],
  "summary": {
    "total": 42,
    "pending": 5,
    "processing": 3,
    "success": 28,
    "failed": 6,
    "unknown": 0
  }
}
```

### Get payout by ID

```bash
curl http://localhost:3000/api/payouts/po_abc123def456
```

### Webhook: PSP confirms payout settled

```bash
curl -X POST http://localhost:3000/api/webhooks/psp/paystack-ng \
  -H "Content-Type: application/json" \
  -d '{
    "providerReference": "paystack-xyz789",
    "externalEventId": "evt_paystack_unique_001",
    "status": "SUCCESS",
    "reason": null
  }'
```

## Key design decisions

| Decision | Why | Tradeoff |
|----------|-----|----------|
| **Postgres + UNIQUE constraint** | Atomicity, prevents duplicates, queryable | Slower than cache |
| **Kafka event-driven** | Async processing, scalable workers, durable | More complex |
| **Rate limiting** | Fair resource use, prevent DoS | Rejects during spikes |
| **Explicit UNKNOWN state** | Handle ambiguity from timeouts | More states to manage |
| **Reconciliation job** | Resolves uncertain payouts after 10min | Extra operational overhead |
| **PSP adapter layer** | PSPs differ wildly, testable mocks | Abstraction layer |

## Failure scenarios covered

| Scenario | Handling |
|----------|----------|
| Partner retries same request | Idempotency key + fingerprint returns original |
| Worker crashes mid-processing | Kafka event replayed on restart |
| PSP timeout but already processed | Status `UNKNOWN` → reconciliation resolves |
| PSP returns error, fallback available | Retry with secondary provider |
| Max retries exceeded | Move to `FAILED`, publish event |
| Duplicate webhook | `externalEventId` UNIQUE prevents double-update |
| Webhook never arrives | Reconciliation queries PSP status API |
| Rate limit exceeded | Return 429, include `X-RateLimit-Remaining` |

## Project structure

```
.
├── app/
│   ├── api/payouts/           # POST/GET /payouts
│   ├── api/payouts/[id]/      # GET /payouts/:id
│   └── api/webhooks/psp/[provider]/  # POST /webhooks/psp/:provider
├── lib/
│   ├── db/
│   │   └── client.ts          # Postgres pool + migrations
│   ├── queue/
│   │   ├── kafka.ts           # Kafka producer/consumer
│   │   ├── webhook-handler.ts # Webhook processing
│   │   └── reconciliation.ts  # Reconciliation job
│   ├── middleware/
│   │   └── rateLimit.ts       # Rate limiter
│   ├── psp/
│   │   ├── types.ts           # PSP interface
│   │   └── adapters.ts        # PSP implementations
│   └── payouts/
│       ├── service-db.ts      # DB-backed payout logic
│       ├── types.ts           # Type definitions
│       ├── utils.ts           # Fingerprint, ID generation
│       └── catalog.ts         # PSP routing
├── workers/
│   └── payout-processor.ts    # Kafka consumer worker
├── scripts/
│   └── init.ts                # DB initialization
├── docs/
│   └── technical-design.md    # Architecture & decisions
└── docker-compose.yml         # Local Postgres + Kafka
```

## Testing the workflow

1. Open dashboard at `http://localhost:3000`
2. Click "Async demo" to pre-fill form with a reference that routes to async outcome
3. Click "Create payout"
4. Watch worker logs: payout routed, PSP called, result awaited
5. Webhook updates within ~2 seconds (or reconciliation after 10 minutes)
6. Dashboard refreshes every 2.5 seconds showing status changes
7. Check payout history in card to see full lifecycle

## Design highlights for interview

### Financial correctness
- ACID idempotency: `(partnerId, reference_id)` UNIQUE constraint
- No duplicate money movement even under network uncertainty

### Scalability
- Horizontal: add more workers to consume Kafka backlog
- Worker throughput: independent of API request rate

### Reliability
- PSP failures: retry with exponential backoff
- Timeouts: explicit UNKNOWN state, reconciliation resolves
- Worker crashes: Kafka replay, DB state is source of truth

### Observability
- Payout history: full lifecycle in DB
- Status machine: clear states for debugging
- Rate limiting: prevent resource exhaustion

## Next steps for production

1. **Postgres replication** for HA
2. **Kafka cluster** for durability
3. **Webhook signature validation** (HMAC)
4. **Circuit breakers** for failing PSPs
5. **Structured logging** to ELK/Splunk
6. **Distributed tracing** (OpenTelemetry)
7. **Compliance**: data retention, audit logs
8. **Monitoring dashboard**: real-time metrics

