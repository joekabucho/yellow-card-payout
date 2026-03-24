# Yellow Card Payout Processing Service Technical Design

## 1. Purpose

This document captures the current technical design of the payout processing platform implemented in this repository. It covers:

1. Core architecture
2. Runtime components and implementation responsibilities
3. Data flow diagrams
4. Sequence flows
5. Process flow diagrams
6. State machine
7. Module and class diagrams
8. Data model
9. Design decisions and why they were made

The system is a payout orchestration platform built with Next.js, Postgres, Kafka, and a worker-based async processing model.

## 2. Goals

The design optimizes for:

1. Safe payout creation with strong idempotency guarantees
2. Durable, observable asynchronous processing
3. Explicit handling of ambiguous provider outcomes
4. Operational recovery after worker outages or delayed callbacks
5. Clear audit history for every payout status transition
6. Simple local operability for demos and development

## 3. Scope

This document covers the implementation currently present in the codebase, including:

1. API routes under `app/api`
2. Postgres-backed payout service under `lib/payouts/service-db.ts`
3. Kafka integration under `lib/queue/kafka.ts`
4. Worker processing in `workers/payout-processor.ts`
5. Webhook processing in `lib/queue/webhook-handler.ts`
6. Reconciliation scheduling in `lib/queue/reconciliation.ts`
7. Frontend dashboard and payout visibility via `DashboardContext`

## 4. Implementation inventory

### 4.1 Runtime components

| Component | Implementation | Responsibility |
|---|---|---|
| Web app and API | `app/` | UI, API routes, dashboard, tests UI |
| Shared frontend state | `lib/contexts/DashboardContext.tsx` | Polls payout summary and exposes data to pages |
| Payout domain service | `lib/payouts/service-db.ts` | Validation, idempotency, persistence, history, listing |
| Routing policy | `lib/payouts/catalog.ts` | Maps currency corridor to PSP selection |
| Kafka transport | `lib/queue/kafka.ts` | Producer, consumer, topic publishing |
| Worker | `workers/payout-processor.ts` | Consumes `payout.created`, routes to PSPs, retries, async completion |
| Webhook processor | `lib/queue/webhook-handler.ts` | Idempotent PSP callback handling and terminal-state updates |
| Reconciliation scheduler | `lib/queue/reconciliation.ts` | Resolves aged `UNKNOWN` payouts |
| PSP abstraction | `lib/psp/types.ts`, `lib/psp/adapters.ts` | Uniform provider contract and deterministic adapters |
| Database bootstrap | `lib/db/client.ts`, `scripts/init.ts` | Connection pool and migrations |

### 4.2 API surface

| Route | Method | Responsibility |
|---|---|---|
| `/api/payouts` | `POST` | Accept payout creation request |
| `/api/payouts` | `GET` | Return payouts and summary |
| `/api/payouts/[payoutId]` | `GET` | Return a single payout |
| `/api/payouts/[payoutId]/history` | `GET` | Return payout status history |
| `/api/webhooks/psp/[provider]` | `POST` | Accept PSP callback updates |

## 5. Architecture overview

### 5.1 Core system architecture

```mermaid
flowchart LR
    Partner[Partner / Internal User]
    UI[Next.js UI]
    API[Next.js API Routes]
    RL[Rate Limiter]
    Service[Payout Service]
    DB[(Postgres)]
    Kafka[(Kafka)]
    Worker[Payout Worker]
    PSP[PSP Adapters]
    Webhook[Webhook Handler]
    Recon[Reconciliation Scheduler]
    KafkaUI[Kafka UI]

    Partner --> UI
    Partner --> API
    UI --> API
    API --> RL
    RL --> Service
    Service --> DB
    Service --> Kafka
    Worker --> Kafka
    Worker --> PSP
    Worker --> DB
    PSP --> Webhook
    Webhook --> DB
    Webhook --> Kafka
    Recon --> DB
    Recon --> PSP
    KafkaUI --> Kafka
    UI --> API
    API --> DB
```

### 5.2 Deployment view

```mermaid
flowchart TB
    subgraph ClientTier[Client Tier]
        Browser[Browser]
    end

    subgraph AppTier[Application Tier]
        NextApp[Next.js App Server]
        WorkerProc[Worker Process]
        ReconProc[Reconciliation Process]
    end

    subgraph DataTier[Data and Messaging Tier]
        Postgres[(Postgres)]
        Kafka[(Kafka Broker)]
        KafkaUI[Kafka UI]
        ZooKeeper[ZooKeeper]
    end

    Browser --> NextApp
    NextApp --> Postgres
    NextApp --> Kafka
    WorkerProc --> Kafka
    WorkerProc --> Postgres
    ReconProc --> Postgres
    ReconProc --> WorkerProc
    WorkerProc --> Kafka
    KafkaUI --> Kafka
    Kafka --> ZooKeeper
```

## 6. Data flow diagrams

### 6.1 DFD Level 0

```mermaid
flowchart LR
    Partner[Partner]
    PayoutSystem[Payout Processing System]
    PSPs[External PSPs]
    Ops[Operations / Support]

    Partner -->|Payout requests| PayoutSystem
    PayoutSystem -->|Status responses| Partner
    PayoutSystem -->|Payout submissions| PSPs
    PSPs -->|Webhook callbacks / status| PayoutSystem
    Ops -->|Monitoring / investigation| PayoutSystem
    PayoutSystem -->|Audit history / metrics| Ops
```

### 6.2 DFD Level 1

```mermaid
flowchart TD
    Partner[Partner]
    P1[1. Payout API]
    P2[2. Validation + Idempotency]
    P3[3. Event Publication]
    P4[4. Worker Processing]
    P5[5. Webhook Processing]
    P6[6. Reconciliation]

    D1[(payouts)]
    D2[(payout_history)]
    D3[(webhook_events)]
    D4[(Kafka topics)]

    PSP[PSPs]
    UI[Dashboard / Payout UI]

    Partner --> P1
    P1 --> P2
    P2 --> D1
    P2 --> D2
    P2 --> P3
    P3 --> D4
    D4 --> P4
    P4 --> PSP
    P4 --> D1
    P4 --> D2
    PSP --> P5
    P5 --> D3
    P5 --> D1
    P5 --> D2
    P5 --> D4
    P6 --> D1
    P6 --> PSP
    P6 --> D1
    P6 --> D2
    UI --> P1
    P1 --> UI
```

## 7. Module and class diagram

The codebase is primarily functional rather than object-heavy. The only true runtime classes are the PSP adapters and infrastructure clients, so the class diagram below is intentionally module-oriented and interface-driven.

```mermaid
classDiagram
    class PayoutApiRoute {
      +GET()
      +POST()
    }

    class PayoutDetailRoute {
      +GET()
    }

    class PayoutHistoryRoute {
      +GET()
    }

    class WebhookRoute {
      +POST()
    }

    class DashboardProvider {
      +refresh()
      +data
      +isLoading
      +error
    }

    class ServiceDB {
      +createPayoutAsync()
      +getPayoutById()
      +updatePayoutStatus()
      +incrementRetryCount()
      +listPayouts()
      +getPayoutHistory()
    }

    class KafkaModule {
      +getProducer()
      +getConsumer()
      +publishEvent()
      +disconnectKafka()
    }

    class Worker {
      +startPayoutWorker()
      +recoverInFlightPayouts()
      +processPayoutCreated()
    }

    class WebhookHandler {
      +processWebhook()
    }

    class Reconciliation {
      +runReconciliationJob()
      +startReconciliationScheduler()
    }

    class PSPAdapter {
      <<interface>>
      +processPayout()
      +getStatus()
    }

    class PaystackAdapter {
      +name
      +processPayout()
      +getStatus()
    }

    class FlutterwaveAdapter {
      +name
      +processPayout()
      +getStatus()
    }

    class CellulantAdapter {
      +name
      +processPayout()
      +getStatus()
    }

    class HubtelAdapter {
      +name
      +processPayout()
      +getStatus()
    }

    class PayoutRecord {
      +id
      +partner_id
      +reference_id
      +amount
      +currency
      +provider
      +provider_reference
      +status
      +async_flow
      +retry_count
      +last_error
      +created_at
      +updated_at
    }

    class DatabaseClient {
      +getPool()
      +initializeDatabase()
      +runMigrations()
      +closePool()
    }

    PayoutApiRoute --> ServiceDB
    PayoutApiRoute --> DashboardProvider
    PayoutDetailRoute --> ServiceDB
    PayoutHistoryRoute --> ServiceDB
    WebhookRoute --> WebhookHandler
    DashboardProvider --> PayoutApiRoute
    ServiceDB --> KafkaModule
    ServiceDB --> DatabaseClient
    Worker --> KafkaModule
    Worker --> ServiceDB
    Worker --> WebhookHandler
    Worker --> PSPAdapter
    WebhookHandler --> ServiceDB
    WebhookHandler --> KafkaModule
    WebhookHandler --> DatabaseClient
    Reconciliation --> ServiceDB
    Reconciliation --> PSPAdapter
    PaystackAdapter ..|> PSPAdapter
    FlutterwaveAdapter ..|> PSPAdapter
    CellulantAdapter ..|> PSPAdapter
    HubtelAdapter ..|> PSPAdapter
    ServiceDB --> PayoutRecord
```

## 8. Sequence flow

### 8.1 Numbered payout creation path

1. Client submits `POST /api/payouts`.
2. API route applies rate limiting.
3. API route delegates to `createPayoutAsync`.
4. Service validates and normalizes the request payload.
5. Service derives idempotency key and request fingerprint.
6. Service checks Postgres for existing `idempotency_key`.
7. If same fingerprint exists, service returns existing payout.
8. If different fingerprint exists, service throws conflict.
9. Service selects primary and fallback PSP using corridor routing.
10. Service inserts a new payout row with status `PENDING`.
11. Service appends a `PENDING` history row.
12. Service publishes `payout.created` to Kafka.
13. API returns `202` for newly created payout or `200` for idempotent replay.
14. Worker consumer receives `payout.created`.
15. Worker updates payout to `PROCESSING`.
16. Worker calls the selected PSP adapter.
17. Worker branches on outcome:
    - sync success -> set `SUCCESS`, publish `payout.completed`
    - async accepted -> set `UNKNOWN`, store provider reference, schedule webhook simulation
    - provider rejection -> attempt fallback or mark `FAILED`
    - transient error -> retry with backoff or mark `FAILED`
18. If PSP callback arrives, webhook handler validates, persists event, updates payout, and publishes terminal Kafka event.
19. If callback never arrives, reconciliation inspects aged `UNKNOWN` payouts and resolves them via PSP status check.
20. Dashboard and payouts page poll `GET /api/payouts` and render updated state.

### 8.2 Sequence diagram

```mermaid
sequenceDiagram
    participant C as Client
    participant API as API Route
    participant S as ServiceDB
    participant DB as Postgres
    participant K as Kafka
    participant W as Worker
    participant P as PSP Adapter
    participant WH as Webhook Handler
    participant R as Reconciliation

    C->>API: POST /api/payouts
    API->>S: createPayoutAsync(payload, idempotency-key)
    S->>DB: SELECT by idempotency_key
    alt matching idempotent request
        S->>DB: SELECT payout by id
        S-->>API: existing payout
        API-->>C: 200 OK
    else new request
        S->>DB: INSERT payout (PENDING)
        S->>DB: INSERT payout_history
        S->>K: publish payout.created
        S-->>API: created payout
        API-->>C: 202 Accepted
        K-->>W: payout.created
        W->>DB: update status PROCESSING
        W->>P: processPayout()
        alt sync success
            W->>DB: update provider ref + SUCCESS
            W->>K: publish payout.completed
        else async accepted
            W->>DB: update provider ref + UNKNOWN + async_flow
            W->>WH: simulated webhook after delay
            WH->>DB: INSERT webhook_events
            WH->>DB: update SUCCESS or FAILED
            WH->>K: publish payout.completed or payout.failed
        else transient error
            W->>DB: increment retry_count
            W->>K: delayed republish payout.created
        else terminal failure
            W->>DB: update FAILED
            W->>K: publish payout.failed
        end
        opt webhook absent for too long
            R->>DB: query UNKNOWN older than 10m
            R->>P: getStatus(provider_reference)
            R->>DB: update SUCCESS or FAILED
        end
    end
```

## 9. Process flow diagrams

### 9.1 Payout intake and execution process

```mermaid
flowchart TD
    Start([Start]) --> Receive[Receive payout request]
    Receive --> RateLimit{Within rate limit?}
    RateLimit -- No --> Reject429[Return 429]
    RateLimit -- Yes --> Validate{Payload valid?}
    Validate -- No --> Reject400[Return 400]
    Validate -- Yes --> Idempotency{Existing idempotency key?}
    Idempotency -- Same fingerprint --> Replay[Return existing payout]
    Idempotency -- Different fingerprint --> Reject409[Return 409]
    Idempotency -- No --> Route[Pick PSP corridor and provider]
    Route --> Persist[Insert payout and history]
    Persist --> Publish[Publish payout.created]
    Publish --> Return202[Return 202]
    Return202 --> Worker[Worker consumes event]
    Worker --> PSPCall[Call PSP adapter]
    PSPCall --> Outcome{PSP outcome}
    Outcome -- success --> Success[Update SUCCESS and publish completion]
    Outcome -- async --> Unknown[Update UNKNOWN and await webhook]
    Outcome -- failed --> Fallback{Fallback available?}
    Outcome -- error --> Retry{Retry budget left?}
    Fallback -- Yes --> RetryFallback[Republish with fallback provider]
    Fallback -- No --> Failed[Update FAILED and publish failure]
    Retry -- Yes --> DelayRetry[Delayed retry publish]
    Retry -- No --> Failed
    Unknown --> WebhookOrRecon{Webhook or reconciliation?}
    WebhookOrRecon --> Finalize[Update terminal status]
    Success --> End([End])
    Failed --> End
    Finalize --> End
    Replay --> End
    Reject400 --> End
    Reject409 --> End
    Reject429 --> End
```

### 9.2 Recovery process for stuck payouts

```mermaid
flowchart TD
    Boot([Worker startup]) --> Recover[Run in-flight recovery]
    Recover --> FindPending[Find PENDING/PROCESSING rows with placeholder provider reference]
    Recover --> FindUnknown[Find UNKNOWN async rows with no webhook event]
    FindPending --> Requeue[Republish payout.created]
    FindUnknown --> Reschedule[Schedule simulated webhook]
    Requeue --> Consume[Consumer starts normal processing]
    Reschedule --> Consume
    Consume --> Done([Steady state])
```

## 10. State machine

The platform uses an explicit payout state machine persisted in the `payouts.status` column.

```mermaid
stateDiagram-v2
    [*] --> PENDING: payout inserted
    PENDING --> PROCESSING: worker picks event
    PROCESSING --> SUCCESS: synchronous PSP success
    PROCESSING --> FAILED: provider rejection / max retries / terminal error
    PROCESSING --> UNKNOWN: async acceptance / callback pending
    UNKNOWN --> SUCCESS: webhook confirms settlement
    UNKNOWN --> FAILED: webhook confirms failure
    UNKNOWN --> UNKNOWN: webhook says still pending
    UNKNOWN --> SUCCESS: reconciliation confirms settled
    UNKNOWN --> FAILED: reconciliation confirms failed
    SUCCESS --> [*]
    FAILED --> [*]
```

### 10.1 State definitions

| State | Meaning |
|---|---|
| `PENDING` | Request accepted and stored, awaiting worker pickup |
| `PROCESSING` | Worker is actively routing or retrying the payout |
| `SUCCESS` | Terminal settled state |
| `FAILED` | Terminal rejected or exhausted-retry state |
| `UNKNOWN` | Provider accepted asynchronously or outcome is ambiguous |

### 10.2 Why `UNKNOWN` exists

`UNKNOWN` is a deliberate financial-safety state. It prevents the system from lying about terminal outcome when the PSP accepted asynchronously or timed out. That uncertainty is later resolved by webhook or reconciliation.

## 11. Data model

### 11.1 Tables

```sql
CREATE TABLE payouts (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  currency TEXT NOT NULL,
  recipient_account_number TEXT NOT NULL,
  recipient_bank_code TEXT NOT NULL,
  recipient_account_name TEXT,
  country_code TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_reference TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  idempotency_key TEXT NOT NULL UNIQUE,
  request_fingerprint TEXT NOT NULL,
  async_flow BOOLEAN DEFAULT FALSE,
  retry_count INT DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  webhook_received_at TIMESTAMP WITH TIME ZONE,
  UNIQUE (partner_id, reference_id)
);

CREATE TABLE payout_history (
  id SERIAL PRIMARY KEY,
  payout_id TEXT NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE webhook_events (
  id TEXT PRIMARY KEY,
  payout_id TEXT NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  processed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (provider, external_event_id)
);
```

### 11.2 Entity relationships

```mermaid
erDiagram
    PAYOUTS ||--o{ PAYOUT_HISTORY : has
    PAYOUTS ||--o{ WEBHOOK_EVENTS : receives

    PAYOUTS {
        text id PK
        text partner_id
        text reference_id
        numeric amount
        text currency
        text provider
        text provider_reference
        text status
        boolean async_flow
        int retry_count
        text idempotency_key
        text request_fingerprint
        timestamptz created_at
        timestamptz updated_at
    }

    PAYOUT_HISTORY {
        int id PK
        text payout_id FK
        text status
        text message
        timestamptz created_at
    }

    WEBHOOK_EVENTS {
        text id PK
        text payout_id FK
        text provider
        text external_event_id
        text status
        text reason
        timestamptz processed_at
    }
```

## 12. Observability and runtime behavior

### 12.1 What is observable in the current design

1. Payout status distribution via `GET /api/payouts`
2. Per-payout audit trail via `payout_history`
3. Webhook ingestion history via `webhook_events`
4. Kafka topics:
   - `payout.created`
   - `payout.completed`
   - `payout.failed`
5. Consumer group visibility through Kafka UI
6. Dashboard polling and payouts page refresh behavior through `DashboardContext`

### 12.2 UI behavior

1. Shared dashboard data refreshes every 30 seconds
2. The payouts page adds faster local refresh when in-flight items exist
3. The UI is read-through from API routes rather than directly from Kafka

## 13. Design decisions and rationale

### 13.1 Use Next.js route handlers for both UI and API

Decision:
Keep UI and API in one deployable application.

Why:
1. Faster iteration and simpler local development
2. Shared TypeScript types and validation model
3. Reduced operational surface for this stage of the product

Tradeoff:
Less isolation than splitting frontend and backend into separate services.

### 13.2 Use Postgres as the system of record

Decision:
Persist payouts, history, webhook events, idempotency keys, and retry metadata in Postgres.

Why:
1. Strong consistency for duplicate prevention
2. Durable audit trail
3. Easy querying for reconciliation and dashboards
4. Simpler correctness story than cache-first designs

Tradeoff:
Higher write latency than an in-memory-only approach.

### 13.3 Use Kafka for asynchronous work dispatch

Decision:
Publish payout lifecycle events and let a worker consume them.

Why:
1. Keeps API responses fast
2. Supports replay and recovery after failures
3. Decouples request acceptance from PSP execution
4. Enables future horizontal scaling of workers

Tradeoff:
Adds operational complexity and eventual consistency.

### 13.4 Enforce idempotency in the application and database

Decision:
Use `idempotency_key` plus `request_fingerprint`.

Why:
1. Detect safe replays versus dangerous payload mismatch
2. Prevent accidental duplicate payout creation
3. Support retry-safe clients and API tests

Tradeoff:
Extra normalization and comparison logic is required.

### 13.5 Model uncertainty explicitly with `UNKNOWN`

Decision:
Do not collapse ambiguous provider outcomes into `FAILED`.

Why:
1. Financial systems must not fabricate terminal states
2. Async PSPs and timeout cases are real business scenarios
3. Reconciliation and webhooks require a non-terminal holding state

Tradeoff:
More state transitions and operational handling.

### 13.6 Keep PSP-specific behavior behind adapters

Decision:
Define a single provider contract via `PSPAdapter`.

Why:
1. Isolates provider-specific logic
2. Simplifies worker orchestration
3. Makes deterministic test doubles easy
4. Supports corridor-specific provider routing

Tradeoff:
Adds an abstraction layer that must stay aligned with provider capabilities.

### 13.7 Retry asynchronously with exponential backoff

Decision:
Use delayed republish for transient errors with delays of 1s, 3s, and 9s.

Why:
1. Avoids blocking API or worker loop synchronously
2. Handles temporary provider instability
3. Keeps retry state explicit in the payout row

Tradeoff:
Needs careful idempotency and event handling.

### 13.8 Use webhook idempotency keyed by external event identity

Decision:
Persist webhook events and reject duplicates logically.

Why:
1. PSP callbacks are often at-least-once delivered
2. Duplicate terminal updates must not mutate payout state repeatedly
3. It provides a durable callback audit log

Tradeoff:
Extra table and write path.

### 13.9 Add startup recovery inside the worker

Decision:
Recover old `PENDING`, `PROCESSING`, and unresolved async `UNKNOWN` payouts when the worker starts.

Why:
1. Earlier worker outages can leave the system with stranded records
2. Replay-only logic is insufficient if state is already persisted but processing stopped midstream
3. Recovery makes the system self-healing during local restarts and demo use

Tradeoff:
Startup is slightly more complex and does more database scanning.

### 13.10 Simulate async webhooks in the worker for demo completeness

Decision:
Schedule synthetic webhook callbacks for async PSP outcomes.

Why:
1. The local demo environment has no real PSP callback infrastructure
2. Async payouts need to converge to terminal states automatically
3. Kafka UI and payout pages should show progression without manual intervention

Tradeoff:
This is environment-oriented simulation logic rather than production PSP integration.

### 13.11 Use in-memory rate limiting at the edge of each route

Decision:
Track request counts by IP in process memory.

Why:
1. Lightweight and dependency-free for local/prototype stage
2. Protects the API from accidental test overloads

Tradeoff:
Not horizontally consistent across multiple app instances.

### 13.12 Use UI polling rather than push-based UI updates

Decision:
Refresh via API polling instead of WebSockets or SSE.

Why:
1. Much simpler architecture for current scale
2. Good enough for prototype observability and payouts pages
3. Lower implementation overhead than real-time push transport

Tradeoff:
Status changes are visible with small delay rather than instantly.

## 14. Failure handling model

| Failure scenario | Current handling |
|---|---|
| Duplicate client submission | Idempotency key + fingerprint replay |
| Same key, different payload | Conflict response |
| Worker down during payout processing | Startup recovery republish |
| Async PSP never calls back | Reconciliation resolves aged `UNKNOWN` |
| Duplicate webhook | Existing webhook event short-circuits processing |
| PSP transient error | Delayed retry with retry count |
| PSP hard failure | Fallback or terminal failure |
| UI stale view | Dashboard polling + payouts page local refresh |

## 15. Known constraints and next-stage evolution

### 15.1 Current constraints

1. Rate limiting is single-process memory based
2. Webhook simulation is local-demo logic, not a real external callback channel
3. Reconciliation only runs on a timer and not as a distributed scheduler
4. Kafka topics currently focus on payout lifecycle rather than full request audit events
5. The system is modular but not yet split into separately deployable services

### 15.2 Natural next design moves

1. Move rate limiting to Redis or gateway-level enforcement
2. Add dedicated audit topics such as `payout.request.received` and `payout.status.changed`
3. Split worker, API, and reconciliation into independent deployables
4. Add structured logging and metrics export
5. Add dead-letter topic strategy for poison messages
6. Introduce stronger schema validation at API boundary

## 16. Summary

The implemented design is an event-driven payout orchestration system with:

1. Postgres as source of truth
2. Kafka as the async execution backbone
3. A worker responsible for PSP interaction, retries, and recovery
4. Webhook and reconciliation paths for uncertain outcomes
5. Explicit state transitions and payout history for auditability
6. A polling-based UI for operational visibility

The central design choice is to prioritize payout correctness and recoverability over minimal complexity. That is why the system uses durable persistence, explicit idempotency, an `UNKNOWN` state, lifecycle events, audit history, and recovery flows instead of relying on optimistic synchronous assumptions.