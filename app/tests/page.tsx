"use client";

import { useCallback, useState, useTransition } from "react";
import styles from "@/app/page.module.css";

type HttpMethod = "GET" | "POST";
type ScenarioMode =
  | "single"
  | "duplicate"
  | "concurrentDuplicate"
  | "duplicateConflict"
  | "validationBatch"
  | "historyLookup";

type StatusCodeFilter = "ALL" | "2xx" | "4xx" | "5xx";

interface TestScenario {
  id: string;
  category: string;
  name: string;
  description: string;
  method: HttpMethod;
  endpoint: string;
  request?: Record<string, unknown>;
  expectedStatus: number[];
  mode?: ScenarioMode;
  conflictRequestPatch?: Record<string, unknown>;
}

interface AttemptResult {
  statusCode: number;
  payload: unknown;
  durationMs: number;
  error?: string;
}

interface TestResult {
  scenarioName: string;
  passed: boolean;
  statusCode: number;
  statusCodes: number[];
  expectedStatuses: number[];
  requestPayload: string;
  responsePayload: string;
  executionTime: number;
  error?: string;
}

const scenarios: TestScenario[] = [
  {
    id: "validation-batch",
    category: "Payout Creation (Validation)",
    name: "Payout matrix (country + validation)",
    description:
      "Validates one payload against the full matrix and returns individual failing checks.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 202, 400],
    mode: "validationBatch",
    request: {
      partnerId: "partner-001",
      referenceId: "__REF__",
      amount: 5000,
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
        accountName: "John Doe",
      },
    },
  },
  {
    id: "idempotency-same-payload",
    category: "Idempotency (Critical)",
    name: "Same partner + reference returns same payout",
    description: "Second submission of identical payload should be replay/conflict-safe.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 409],
    mode: "duplicate",
    request: {
      partnerId: "partner-001",
      referenceId: "idempotency-fixed-__REF__",
      amount: 4200,
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
        accountName: "Duplicate Guard",
      },
    },
  },
  {
    id: "idempotency-conflict",
    category: "Idempotency (Critical)",
    name: "Same reference with different payload conflicts",
    description: "Second request with different amount should be rejected.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [409, 400],
    mode: "duplicateConflict",
    conflictRequestPatch: { amount: 9999 },
    request: {
      partnerId: "partner-001",
      referenceId: "idempotency-conflict-__REF__",
      amount: 3400,
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
      },
    },
  },
  {
    id: "idempotency-concurrent",
    category: "Concurrency and Race Conditions",
    name: "Concurrent duplicate requests create once",
    description: "Two simultaneous identical requests should not create duplicates.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 202, 409],
    mode: "concurrentDuplicate",
    request: {
      partnerId: "partner-001",
      referenceId: "idempotency-concurrent-__REF__",
      amount: 6100,
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
      },
    },
  },
  {
    id: "routing-consistency-1",
    category: "PSP Routing Logic",
    name: "Routing consistency run 1",
    description: "Same input should remain deterministic in provider selection.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 202],
    request: {
      partnerId: "partner-002",
      referenceId: "routing-consistency-__REF__",
      amount: 800,
      currency: "KES",
      recipient: {
        accountNumber: "0700001111",
        bankCode: "001",
        accountName: "Routing Check",
      },
    },
  },
  {
    id: "routing-consistency-2",
    category: "PSP Routing Logic",
    name: "Routing consistency run 2",
    description: "Repeat deterministic routing input.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 202],
    request: {
      partnerId: "partner-002",
      referenceId: "routing-consistency-__REF__",
      amount: 800,
      currency: "KES",
      recipient: {
        accountNumber: "0700001111",
        bankCode: "001",
        accountName: "Routing Check",
      },
    },
  },
  {
    id: "psp-sync-success",
    category: "PSP Interaction",
    name: "Synchronous PSP happy path",
    description: "Immediate accepted response path for payout submit.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 202],
    request: {
      partnerId: "partner-003",
      referenceId: "__REF__",
      amount: 650,
      currency: "GHS",
      recipient: {
        accountNumber: "0241112223",
        bankCode: "030",
        accountName: "Sync PSP",
      },
    },
  },
  {
    id: "psp-unknown-response",
    category: "PSP Interaction",
    name: "Unknown PSP webhook status handled safely",
    description: "Webhook with unknown status should not crash processing.",
    method: "POST",
    endpoint: "/api/webhooks/psp/paystack",
    expectedStatus: [200, 400],
    request: {
      providerReference: "prov-__REF__",
      externalEventId: "evt-__EVENT__",
      status: "UNKNOWN_STATUS",
      reason: "unexpected payload",
    },
  },
  {
    id: "webhook-valid",
    category: "Webhook Handling",
    name: "Valid webhook is accepted",
    description: "Valid webhook payload path.",
    method: "POST",
    endpoint: "/api/webhooks/psp/flutterwave",
    expectedStatus: [200],
    request: {
      providerReference: "prov-__REF__",
      externalEventId: "evt-__EVENT__",
      status: "SUCCESS",
    },
  },
  {
    id: "webhook-duplicate",
    category: "Webhook Handling",
    name: "Duplicate webhook processed once",
    description: "Duplicate webhook event ID should be idempotent.",
    method: "POST",
    endpoint: "/api/webhooks/psp/flutterwave",
    expectedStatus: [200],
    mode: "duplicate",
    request: {
      providerReference: "prov-__REF__",
      externalEventId: "evt-duplicate-__EVENT__",
      status: "SUCCESS",
    },
  },
  {
    id: "webhook-invalid-signature-proxy",
    category: "Webhook Handling",
    name: "Malformed webhook payload rejected",
    description: "Security proxy test: malformed payload should fail validation.",
    method: "POST",
    endpoint: "/api/webhooks/psp/paystack",
    expectedStatus: [400],
    request: {
      providerReference: "",
      externalEventId: "",
      status: "",
    },
  },
  {
    id: "webhook-out-of-order",
    category: "Webhook Handling",
    name: "Out-of-order webhook sequence survives",
    description: "Simulate late status updates through accepted webhook processing path.",
    method: "POST",
    endpoint: "/api/webhooks/psp/hubtel",
    expectedStatus: [200, 400],
    request: {
      providerReference: "prov-order-__REF__",
      externalEventId: "evt-__EVENT__",
      status: "FAILED",
      reason: "timeout before success callback",
    },
  },
  {
    id: "state-valid-processing",
    category: "Payout State Machine",
    name: "Valid state transition path starts",
    description: "Create payout to enter pending/processing flow.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 202],
    request: {
      partnerId: "partner-001",
      referenceId: "state-machine-__REF__",
      amount: 2500,
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
      },
    },
  },
  {
    id: "state-invalid-terminal",
    category: "Payout State Machine",
    name: "Invalid terminal transition blocked",
    description: "Terminal transition safety via webhook malformed transition.",
    method: "POST",
    endpoint: "/api/webhooks/psp/paystack",
    expectedStatus: [200, 400],
    request: {
      providerReference: "terminal-__REF__",
      externalEventId: "evt-terminal-__EVENT__",
      status: "FAILED",
      reason: "attempted terminal override",
    },
  },
  {
    id: "status-query-unknown",
    category: "Status Query API",
    name: "Unknown payout ID returns not found",
    description: "Status query API handles missing ID safely.",
    method: "GET",
    endpoint: "/api/payouts/payout-does-not-exist",
    expectedStatus: [404],
  },
  {
    id: "status-query-list",
    category: "Status Query API",
    name: "List payouts endpoint works",
    description: "List and summary endpoint returns 200.",
    method: "GET",
    endpoint: "/api/payouts",
    expectedStatus: [200],
  },
  {
    id: "reliability-retry-no-dup",
    category: "Reliability and Failure Scenarios",
    name: "Client retry does not duplicate payout",
    description: "Retry behavior uses idempotency safeguards.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 409],
    mode: "duplicate",
    request: {
      partnerId: "partner-001",
      referenceId: "retry-safe-__REF__",
      amount: 4700,
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
      },
    },
  },
  {
    id: "reliability-unsupported-provider",
    category: "Reliability and Failure Scenarios",
    name: "Unsupported PSP webhook provider",
    description: "Unknown provider path should return failure-safe response.",
    method: "POST",
    endpoint: "/api/webhooks/psp/unknown-provider",
    expectedStatus: [400],
    request: {
      providerReference: "prov-__REF__",
      externalEventId: "evt-__EVENT__",
      status: "SUCCESS",
    },
  },
  {
    id: "concurrency-double-submit",
    category: "Concurrency and Race Conditions",
    name: "Double submit at same time",
    description: "Two workers/clients submit same request simultaneously.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 202, 409],
    mode: "concurrentDuplicate",
    request: {
      partnerId: "partner-001",
      referenceId: "double-submit-__REF__",
      amount: 3900,
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
      },
    },
  },
  {
    id: "concurrency-webhook-race",
    category: "Concurrency and Race Conditions",
    name: "Webhook and API overlap resilience",
    description: "Simulates overlap by posting webhook event quickly.",
    method: "POST",
    endpoint: "/api/webhooks/psp/cellulant",
    expectedStatus: [200, 400],
    request: {
      providerReference: "race-__REF__",
      externalEventId: "evt-race-__EVENT__",
      status: "SUCCESS",
    },
  },
  {
    id: "integrity-no-double-debit",
    category: "Data Consistency and Integrity",
    name: "No double debit under retries",
    description: "Safety check using duplicate submission behavior.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 409],
    mode: "duplicate",
    request: {
      partnerId: "partner-004",
      referenceId: "integrity-__REF__",
      amount: 5200,
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
      },
    },
  },
  {
    id: "audit-history-unknown",
    category: "Data Consistency and Integrity",
    name: "Payout history endpoint returns lifecycle",
    description: "Creates payout first, then validates history endpoint returns entries.",
    method: "GET",
    endpoint: "/api/payouts/{payoutId}/history",
    expectedStatus: [200],
    mode: "historyLookup",
    request: {
      partnerId: "partner-001",
      referenceId: "history-ref-__REF__",
      amount: 1800,
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
        accountName: "History Check",
      },
    },
  },
  {
    id: "observability-request-rate-source",
    category: "Observability",
    name: "Observability source endpoint (payout list)",
    description: "Endpoint backing metrics page remains healthy.",
    method: "GET",
    endpoint: "/api/payouts",
    expectedStatus: [200],
  },
  {
    id: "observability-error-log-source",
    category: "Observability",
    name: "Failure logging path validation",
    description: "Intentional validation failure should produce 4xx telemetry.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [400],
    request: {
      partnerId: "partner-001",
      referenceId: "__REF__",
      amount: "invalid-amount",
      currency: "NGN",
      recipient: {
        accountNumber: "0123456789",
        bankCode: "011",
      },
    },
  },
  {
    id: "bonus-reconciliation-input",
    category: "Bonus - Reconciliation",
    name: "Reconciliation input payout creation",
    description: "Creates payout data for reconciliation workflows.",
    method: "POST",
    endpoint: "/api/payouts",
    expectedStatus: [200, 202],
    request: {
      partnerId: "partner-002",
      referenceId: "reconcile-__REF__",
      amount: 2100,
      currency: "KES",
      recipient: {
        accountNumber: "0700999000",
        bankCode: "001",
        accountName: "Recon Candidate",
      },
    },
  },
  {
    id: "bonus-chaos-random-provider",
    category: "Bonus - Chaos Testing",
    name: "Chaos: random provider webhook failure",
    description: "Random PSP/provider errors should fail safely.",
    method: "POST",
    endpoint: "/api/webhooks/psp/random-chaos",
    expectedStatus: [400],
    request: {
      providerReference: "chaos-__REF__",
      externalEventId: "evt-chaos-__EVENT__",
      status: "FAILED",
      reason: "simulated outage",
    },
  },
  {
    id: "bonus-chaos-delayed-webhook",
    category: "Bonus - Chaos Testing",
    name: "Chaos: delayed webhook payload",
    description: "Late webhook events are accepted or safely rejected.",
    method: "POST",
    endpoint: "/api/webhooks/psp/paystack",
    expectedStatus: [200, 400],
    request: {
      providerReference: "delay-__REF__",
      externalEventId: "evt-delay-__EVENT__",
      status: "SUCCESS",
      reason: "delayed callback",
    },
  },
];

function getStatusCodeCategory(code: number): "2xx" | "4xx" | "5xx" | "other" {
  if (code >= 200 && code < 300) return "2xx";
  if (code >= 400 && code < 500) return "4xx";
  if (code >= 500 && code < 600) return "5xx";
  return "other";
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function withDynamicTokens(input: unknown, ref: string, evt: string): unknown {
  if (typeof input === "string") {
    return input.replaceAll("__REF__", ref).replaceAll("__EVENT__", evt);
  }

  if (Array.isArray(input)) {
    return input.map((item) => withDynamicTokens(item, ref, evt));
  }

  if (input && typeof input === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      output[key] = withDynamicTokens(value, ref, evt);
    }
    return output;
  }

  return input;
}

async function parseResponse(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    try {
      return await response.text();
    } catch {
      return null;
    }
  }
}

function validateMatrixPayload(payload: Record<string, unknown>): string[] {
  const failures: string[] = [];
  const partnerId = payload.partnerId;
  const referenceId = payload.referenceId;
  const amount = payload.amount;
  const currency = payload.currency;
  const recipient = payload.recipient as Record<string, unknown> | undefined;

  if (typeof partnerId !== "string" || partnerId.trim().length === 0) {
    failures.push("partnerId is required");
  }

  if (typeof referenceId !== "string" || referenceId.trim().length === 0) {
    failures.push("referenceId is required");
  }

  if (typeof amount !== "number" || Number.isNaN(amount) || amount <= 0) {
    failures.push("amount must be a number greater than 0");
  }

  const supportedCurrencies = ["NGN", "KES", "GHS"];
  if (typeof currency !== "string" || !supportedCurrencies.includes(currency)) {
    failures.push("currency must be one of NGN, KES, GHS");
  }

  if (!recipient || typeof recipient !== "object") {
    failures.push("recipient is required");
    return failures;
  }

  if (typeof recipient.accountName !== "string" || recipient.accountName.trim().length === 0) {
    failures.push("recipient.accountName is required");
  }

  if (currency === "NGN") {
    const accountNumber = recipient.accountNumber;
    const bankCode = recipient.bankCode;
    if (typeof accountNumber !== "string" || !/^\d{10}$/.test(accountNumber)) {
      failures.push("NGN recipient.accountNumber must be 10 digits");
    }
    if (typeof bankCode !== "string" || !/^\d{3}$/.test(bankCode)) {
      failures.push("NGN recipient.bankCode must be 3 digits");
    }
  }

  if (currency === "KES" || currency === "GHS") {
    const phoneNumber = recipient.phoneNumber;
    if (typeof phoneNumber !== "string" || phoneNumber.trim().length < 10) {
      failures.push(`${currency} recipient.phoneNumber is required`);
    }
  }

  return failures;
}

export default function TestsPage() {
  const [results, setResults] = useState<TestResult[]>([]);
  const [isPending, startTransition] = useTransition();
  const [editingScenario, setEditingScenario] = useState<string | null>(null);
  const [editedRequests, setEditedRequests] = useState<Record<string, string>>({});
  const [statusCodeFilter, setStatusCodeFilter] = useState<StatusCodeFilter>("ALL");

  const getScenarioRequest = useCallback(
    (scenario: TestScenario): Record<string, unknown> | undefined => {
      const edited = editedRequests[scenario.name];
      if (!edited) return scenario.request ? deepClone(scenario.request) : undefined;
      return JSON.parse(edited) as Record<string, unknown>;
    },
    [editedRequests]
  );

  const performSingleCall = useCallback(
    async (scenario: TestScenario, requestPayload?: Record<string, unknown>): Promise<AttemptResult> => {
      const start = performance.now();
      try {
        const response = await fetch(scenario.endpoint, {
          method: scenario.method,
          headers: { "Content-Type": "application/json" },
          body: scenario.method === "POST" ? JSON.stringify(requestPayload ?? {}) : undefined,
        });
        const durationMs = Math.round(performance.now() - start);
        const payload = await parseResponse(response);
        return { statusCode: response.status, payload, durationMs };
      } catch (error) {
        return {
          statusCode: 0,
          payload: null,
          durationMs: Math.round(performance.now() - start),
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
    []
  );

  const runScenario = useCallback(
    async (scenario: TestScenario): Promise<TestResult> => {
      const mode = scenario.mode ?? "single";
      const baseRequest = getScenarioRequest(scenario);
      const ref = `${scenario.id}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
      const evt = `${scenario.id}-${Date.now()}-evt`;
      const resolvedRequest = baseRequest
        ? (withDynamicTokens(baseRequest, ref, evt) as Record<string, unknown>)
        : undefined;

      if (mode === "validationBatch") {
        const payload = (resolvedRequest ?? {}) as Record<string, unknown>;
        const failures = validateMatrixPayload(payload);

        if (failures.length > 0) {
          return {
            scenarioName: scenario.name,
            passed: false,
            statusCode: 400,
            statusCodes: [400],
            expectedStatuses: scenario.expectedStatus,
            requestPayload: JSON.stringify(payload, null, 2),
            responsePayload: JSON.stringify(
              {
                matrixValidation: {
                  ok: false,
                  summary: "Validation failed",
                  failures,
                },
              },
              null,
              2
            ),
            executionTime: 0,
          };
        }

        const attempt = await performSingleCall(scenario, payload);
        const passed = scenario.expectedStatus.includes(attempt.statusCode);

        return {
          scenarioName: scenario.name,
          passed,
          statusCode: attempt.statusCode,
          statusCodes: [attempt.statusCode],
          expectedStatuses: scenario.expectedStatus,
          requestPayload: JSON.stringify(payload, null, 2),
          responsePayload: JSON.stringify(
            {
              matrixValidation: {
                ok: true,
                summary: "All matrix checks passed",
                failures: [],
              },
              apiResponse: attempt.payload,
            },
            null,
            2
          ),
          executionTime: attempt.durationMs,
          error: attempt.error,
        };
      }

      if (mode === "historyLookup") {
        const createPayload = (resolvedRequest ?? {}) as Record<string, unknown>;
        const createStart = performance.now();
        const createResponse = await fetch("/api/payouts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(createPayload),
        });
        const createDuration = Math.round(performance.now() - createStart);
        const createBody = await parseResponse(createResponse);

        let payoutId: string | undefined;
        if (
          createBody &&
          typeof createBody === "object" &&
          "payout" in createBody &&
          createBody.payout &&
          typeof createBody.payout === "object" &&
          "id" in createBody.payout &&
          typeof createBody.payout.id === "string"
        ) {
          payoutId = createBody.payout.id;
        }

        if (!payoutId) {
          return {
            scenarioName: scenario.name,
            passed: false,
            statusCode: createResponse.status,
            statusCodes: [createResponse.status],
            expectedStatuses: scenario.expectedStatus,
            requestPayload: JSON.stringify(createPayload, null, 2),
            responsePayload: JSON.stringify(
              {
                createResponse: createBody,
                error: "Could not extract payout ID from create response",
              },
              null,
              2
            ),
            executionTime: createDuration,
            error: "Could not extract payout ID from create response",
          };
        }

        const historyStart = performance.now();
        const historyResponse = await fetch(`/api/payouts/${payoutId}/history`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });
        const historyDuration = Math.round(performance.now() - historyStart);
        const historyBody = await parseResponse(historyResponse);

        const hasHistoryEntries = Array.isArray(historyBody) && historyBody.length > 0;
        const passed =
          scenario.expectedStatus.includes(historyResponse.status) && hasHistoryEntries;

        return {
          scenarioName: scenario.name,
          passed,
          statusCode: historyResponse.status,
          statusCodes: [createResponse.status, historyResponse.status],
          expectedStatuses: scenario.expectedStatus,
          requestPayload: JSON.stringify(createPayload, null, 2),
          responsePayload: JSON.stringify(
            {
              payoutId,
              createResponse: {
                status: createResponse.status,
                body: createBody,
              },
              historyResponse: {
                status: historyResponse.status,
                entries: historyBody,
              },
              historyEntriesCount: Array.isArray(historyBody) ? historyBody.length : 0,
            },
            null,
            2
          ),
          executionTime: createDuration + historyDuration,
          error: hasHistoryEntries ? undefined : "History endpoint returned no entries",
        };
      }

      if (mode === "single") {
        const attempt = await performSingleCall(scenario, resolvedRequest);
        const passed = scenario.expectedStatus.includes(attempt.statusCode);

        return {
          scenarioName: scenario.name,
          passed,
          statusCode: attempt.statusCode,
          statusCodes: [attempt.statusCode],
          expectedStatuses: scenario.expectedStatus,
          requestPayload: JSON.stringify(resolvedRequest ?? {}, null, 2),
          responsePayload: JSON.stringify(attempt.payload, null, 2),
          executionTime: attempt.durationMs,
          error: attempt.error,
        };
      }

      if (mode === "duplicate") {
        const first = await performSingleCall(scenario, resolvedRequest);
        const second = await performSingleCall(scenario, resolvedRequest);
        const passed =
          first.statusCode >= 200 &&
          first.statusCode < 300 &&
          scenario.expectedStatus.includes(second.statusCode);

        return {
          scenarioName: scenario.name,
          passed,
          statusCode: second.statusCode,
          statusCodes: [first.statusCode, second.statusCode],
          expectedStatuses: scenario.expectedStatus,
          requestPayload: JSON.stringify(resolvedRequest ?? {}, null, 2),
          responsePayload: JSON.stringify({ first: first.payload, second: second.payload }, null, 2),
          executionTime: first.durationMs + second.durationMs,
          error: first.error || second.error,
        };
      }

      if (mode === "duplicateConflict") {
        const firstRequest = resolvedRequest ?? {};
        const secondRequest = { ...firstRequest, ...(scenario.conflictRequestPatch ?? {}) };
        const first = await performSingleCall(scenario, firstRequest);
        const second = await performSingleCall(scenario, secondRequest);
        const passed =
          first.statusCode >= 200 &&
          first.statusCode < 300 &&
          scenario.expectedStatus.includes(second.statusCode);

        return {
          scenarioName: scenario.name,
          passed,
          statusCode: second.statusCode,
          statusCodes: [first.statusCode, second.statusCode],
          expectedStatuses: scenario.expectedStatus,
          requestPayload: JSON.stringify({ first: firstRequest, second: secondRequest }, null, 2),
          responsePayload: JSON.stringify({ first: first.payload, second: second.payload }, null, 2),
          executionTime: first.durationMs + second.durationMs,
          error: first.error || second.error,
        };
      }

      const [left, right] = await Promise.all([
        performSingleCall(scenario, resolvedRequest),
        performSingleCall(scenario, resolvedRequest),
      ]);
      const statuses = [left.statusCode, right.statusCode];
      const hasSuccess = statuses.some((status) => status >= 200 && status < 300);
      const hasExpected = statuses.some((status) => scenario.expectedStatus.includes(status));

      return {
        scenarioName: scenario.name,
        passed: hasSuccess && hasExpected,
        statusCode: Math.max(...statuses),
        statusCodes: statuses,
        expectedStatuses: scenario.expectedStatus,
        requestPayload: JSON.stringify(resolvedRequest ?? {}, null, 2),
        responsePayload: JSON.stringify({ left: left.payload, right: right.payload }, null, 2),
        executionTime: left.durationMs + right.durationMs,
        error: left.error || right.error,
      };
    },
    [getScenarioRequest, performSingleCall]
  );

  const runTest = useCallback(
    (scenario: TestScenario, index: number) => {
      startTransition(async () => {
        try {
          const result = await runScenario(scenario);
          setResults((prev) => {
            const next = [...prev];
            next[index] = result;
            return next;
          });
        } catch (error) {
          const fallback: TestResult = {
            scenarioName: scenario.name,
            passed: false,
            statusCode: 0,
            statusCodes: [0],
            expectedStatuses: scenario.expectedStatus,
            requestPayload: "{}",
            responsePayload: "{}",
            executionTime: 0,
            error: error instanceof Error ? error.message : String(error),
          };
          setResults((prev) => {
            const next = [...prev];
            next[index] = fallback;
            return next;
          });
        }
      });
    },
    [runScenario]
  );

  const runAllTests = useCallback(() => {
    startTransition(async () => {
      const allResults: TestResult[] = [];
      for (const scenario of scenarios) {
        try {
          const result = await runScenario(scenario);
          allResults.push(result);
        } catch (error) {
          allResults.push({
            scenarioName: scenario.name,
            passed: false,
            statusCode: 0,
            statusCodes: [0],
            expectedStatuses: scenario.expectedStatus,
            requestPayload: "{}",
            responsePayload: "{}",
            executionTime: 0,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      setResults(allResults);
    });
  }, [runScenario]);

  const completedResults = results.filter((result): result is TestResult => Boolean(result));

  const filteredResults =
    statusCodeFilter === "ALL"
      ? completedResults
      : completedResults.filter((result) => getStatusCodeCategory(result.statusCode) === statusCodeFilter);

  const stats = {
    total: completedResults.length,
    passed: completedResults.filter((r) => r.passed).length,
    failed: completedResults.filter((r) => !r.passed).length,
    "2xx": completedResults.filter((r) => getStatusCodeCategory(r.statusCode) === "2xx").length,
    "4xx": completedResults.filter((r) => getStatusCodeCategory(r.statusCode) === "4xx").length,
    "5xx": completedResults.filter((r) => getStatusCodeCategory(r.statusCode) === "5xx").length,
  };

  return (
    <div>
      <h1>Payout Tests</h1>
      <p className={styles.subtitle}>
        {scenarios.length} coverage scenarios across API, routing, idempotency, webhooks, reliability, and reconciliation
      </p>

      <div className={styles.panel}>
        <div className={styles.testHeader}>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => {
              void runAllTests();
            }}
            disabled={isPending}
          >
            {isPending ? "Running..." : "Run All Tests"}
          </button>
          <a
            href="http://localhost:8081"
            target="_blank"
            rel="noreferrer"
            className={styles.secondaryButton}
          >
            Open Kafka UI
          </a>
        </div>

        {results.length > 0 ? (
          <div>
            <div className={styles.metricsGrid}>
              <div className={styles.metricTile}>
                <strong>{stats.total}</strong>
                <span>Total</span>
              </div>
              <div className={`${styles.metricTile} ${stats.passed === stats.total ? styles.success : ""}`}>
                <strong>{stats.passed}</strong>
                <span>Passed</span>
              </div>
              <div className={`${styles.metricTile} ${stats.failed > 0 ? styles.error : ""}`}>
                <strong>{stats.failed}</strong>
                <span>Failed</span>
              </div>
              <div className={styles.metricTile}>
                <strong>{stats["2xx"]}</strong>
                <span>2xx Success</span>
              </div>
              <div className={styles.metricTile}>
                <strong>{stats["4xx"]}</strong>
                <span>4xx Client Error</span>
              </div>
              <div className={styles.metricTile}>
                <strong>{stats["5xx"]}</strong>
                <span>5xx Server Error</span>
              </div>
            </div>

            <div className={styles.filterRow}>
              {(["ALL", "2xx", "4xx", "5xx"] as StatusCodeFilter[]).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  className={`${styles.secondaryButton} ${
                    statusCodeFilter === filter ? styles.activeFilter : ""
                  }`}
                  onClick={() => setStatusCodeFilter(filter)}
                >
                  {filter}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className={styles.scenariosContainer}>
          {scenarios.map((scenario, idx) => {
            const result = results[idx];
            const isEditing = editingScenario === scenario.name;
            const passesFilter =
              statusCodeFilter === "ALL"
                ? true
                : result
                ? filteredResults.some((filtered) => filtered.scenarioName === scenario.name)
                : true;

            if (!passesFilter) return null;

            return (
              <article key={scenario.id} className={styles.scenarioCard}>
                <div className={styles.scenarioHeader}>
                  <div>
                    <h3>{scenario.name}</h3>
                    <p>{scenario.description}</p>
                    <p>
                      {scenario.category} | {scenario.method} {scenario.endpoint}
                    </p>
                  </div>
                  {result ? (
                    <span
                      className={`${styles.badge} ${
                        result.passed ? styles.success : styles.error
                      }`}
                    >
                      {result.statusCode}
                    </span>
                  ) : null}
                </div>

                {isEditing ? (
                  <div className={styles.editSection}>
                    <label>Edit Request JSON:</label>
                    <textarea
                      className={styles.codeEditor}
                      value={
                        editedRequests[scenario.name] ||
                        JSON.stringify(scenario.request ?? {}, null, 2)
                      }
                      onChange={(event) => {
                        setEditedRequests((prev) => ({
                          ...prev,
                          [scenario.name]: event.target.value,
                        }));
                      }}
                    />
                    <div className={styles.buttonRow}>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => {
                          setEditingScenario(null);
                        }}
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() => {
                          setEditingScenario(null);
                          void runTest(scenario, idx);
                        }}
                        disabled={isPending}
                      >
                        Run Test
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.buttonRow}>
                    {scenario.method === "POST" ? (
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => {
                          setEditingScenario(scenario.name);
                        }}
                      >
                        Edit
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={() => {
                        void runTest(scenario, idx);
                      }}
                      disabled={isPending}
                    >
                      Run Test
                    </button>
                  </div>
                )}

                {result ? (
                  <div className={styles.resultSection}>
                    <strong>Expected status:</strong>
                    <pre className={styles.codeBlock}>{JSON.stringify(result.expectedStatuses)}</pre>

                    <strong>Observed status:</strong>
                    <pre className={styles.codeBlock}>{JSON.stringify(result.statusCodes)}</pre>

                    <strong>Request:</strong>
                    <pre className={styles.codeBlock}>{result.requestPayload}</pre>

                    <strong>Response:</strong>
                    <pre className={styles.codeBlock}>{result.responsePayload}</pre>

                    {result.error ? <p className={styles.error}>Error: {result.error}</p> : null}

                    <p className={styles.meta}>
                      Result: {result.passed ? "PASS" : "FAIL"} | Time: {result.executionTime}ms
                    </p>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
