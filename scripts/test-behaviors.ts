#!/usr/bin/env node

import { getPool, closePool } from "@/lib/db/client";
import { pickProvider } from "@/lib/payouts/catalog";
import { deterministicBucket } from "@/lib/payouts/utils";
import { runReconciliationJob } from "@/lib/queue/reconciliation";
import type { CreatePayoutRequest } from "@/lib/payouts/types";

type Status = "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "UNKNOWN";
type Provider = "paystack-ng" | "flutterwave-ng" | "cellulant-ke" | "hubtel-gh";
type Outcome = "success" | "async" | "failed" | "error";

type Payout = {
  id: string;
  partner_id: string;
  reference_id: string;
  amount: string;
  currency: "NGN" | "KES" | "GHS";
  recipient_account_number: string;
  recipient_bank_code: string;
  provider: Provider;
  provider_reference: string;
  status: Status;
  retry_count: number;
  async_flow: boolean;
  updated_at: string;
};

const API_BASE = process.env.API_BASE_URL || "http://localhost:3000";
const POLL_INTERVAL_MS = 1500;
const DEFAULT_TIMEOUT_MS = 45000;
const now = Date.now();

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function outcomeFor(provider: Provider, referenceId: string): Outcome {
  if (provider === "paystack-ng") {
    const bucket = deterministicBucket(`paystack:${referenceId}`);
    if (bucket < 30) return "success";
    if (bucket < 70) return "async";
    if (bucket < 80) return "failed";
    return "error";
  }

  if (provider === "flutterwave-ng") {
    const bucket = deterministicBucket(`flutterwave:${referenceId}`);
    if (bucket < 35) return "success";
    if (bucket < 65) return "async";
    if (bucket < 82) return "failed";
    return "error";
  }

  if (provider === "cellulant-ke") {
    const bucket = deterministicBucket(`cellulant:${referenceId}`);
    if (bucket < 25) return "success";
    if (bucket < 75) return "async";
    return "failed";
  }

  const bucket = deterministicBucket(`hubtel:${referenceId}`);
  if (bucket < 40) return "success";
  if (bucket < 80) return "async";
  return "error";
}

function buildRequest(referenceId: string, currency: "NGN" | "KES" | "GHS"): CreatePayoutRequest {
  const bankByCurrency = {
    NGN: "044",
    KES: "001",
    GHS: "002",
  } as const;

  return {
    partnerId: "partner-behavior-tests",
    referenceId,
    amount: 1234.56,
    currency,
    recipient: {
      accountNumber: "0123456789",
      bankCode: bankByCurrency[currency],
      accountName: "Behavior Test",
    },
  };
}

async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; headers: Headers; body: T }> {
  const response = await fetch(`${API_BASE}${path}`, init);
  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    const text = await response.text();
    throw new Error(`Expected JSON from ${path}, got status ${response.status}: ${text}`);
  }

  const body = (await response.json()) as T;
  return { status: response.status, headers: response.headers, body };
}

async function createPayout(
  request: CreatePayoutRequest,
  idempotencyKey?: string,
): Promise<{ status: number; headers: Headers; body: { payout: Payout; created: boolean; idempotentReplay: boolean } }> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };

  if (idempotencyKey) {
    headers["idempotency-key"] = idempotencyKey;
  }

  const result = await api<{ payout: Payout; created: boolean; idempotentReplay: boolean }>("/api/payouts", {
    method: "POST",
    headers,
    body: JSON.stringify(request),
  });

  return result;
}

async function getPayout(id: string): Promise<Payout> {
  const result = await api<Payout>(`/api/payouts/${id}`);
  assert(result.status === 200, `Expected payout fetch to return 200, got ${result.status}`);
  return result.body;
}

async function waitForStatus(
  payoutId: string,
  expected: Status[],
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Payout> {
  const deadline = Date.now() + timeoutMs;
  let latest: Payout | undefined;

  while (Date.now() < deadline) {
    latest = await getPayout(payoutId);
    if (expected.includes(latest.status)) {
      return latest;
    }
    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error(
    `Timed out waiting for payout ${payoutId} in statuses [${expected.join(", ")}], last status: ${latest?.status}`,
  );
}

function findReference(
  currency: "NGN" | "KES" | "GHS",
  predicate: (ctx: { referenceId: string; primary: Provider; fallback?: Provider; outcome: Outcome; fallbackOutcome?: Outcome }) => boolean,
  tag = "case",
): string {
  for (let i = 0; i < 100000; i += 1) {
    const referenceId = `${currency.toLowerCase()}-${tag}-${now}-${i}`;
    const req = buildRequest(referenceId, currency);
    const routed = pickProvider(req);
    const primary = routed.primary as Provider;
    const fallback = routed.fallback as Provider | undefined;
    const outcome = outcomeFor(primary, referenceId);
    const fallbackOutcome = fallback ? outcomeFor(fallback, referenceId) : undefined;

    if (predicate({ referenceId, primary, fallback, outcome, fallbackOutcome })) {
      return referenceId;
    }
  }

  throw new Error(`Could not find reference for ${currency} scenario`);
}

async function checkServiceUp(): Promise<void> {
  const health = await api<{ payouts: unknown[]; summary: Record<string, number> }>("/api/payouts");
  assert(health.status === 200, `API health check failed with status ${health.status}`);
}

async function testRouting(): Promise<void> {
  const ngnRef = `route-ngn-${now}`;
  const kesRef = `route-kes-${now}`;
  const ghsRef = `route-ghs-${now}`;

  const ngn = await createPayout(buildRequest(ngnRef, "NGN"));
  const kes = await createPayout(buildRequest(kesRef, "KES"));
  const ghs = await createPayout(buildRequest(ghsRef, "GHS"));

  assert([202, 200].includes(ngn.status), `NGN creation failed with ${ngn.status}`);
  assert([202, 200].includes(kes.status), `KES creation failed with ${kes.status}`);
  assert([202, 200].includes(ghs.status), `GHS creation failed with ${ghs.status}`);

  assert(
    ["paystack-ng", "flutterwave-ng"].includes(ngn.body.payout.provider),
    `NGN routed to unexpected provider: ${ngn.body.payout.provider}`,
  );
  assert(kes.body.payout.provider === "cellulant-ke", `KES routed incorrectly: ${kes.body.payout.provider}`);
  assert(ghs.body.payout.provider === "hubtel-gh", `GHS routed incorrectly: ${ghs.body.payout.provider}`);

  console.log("PASS routing: corridors route to expected PSP pools");
}

async function testIdempotency(): Promise<void> {
  const key = `idem-${now}`;
  const referenceId = `idem-ref-${now}`;
  const request = buildRequest(referenceId, "NGN");

  const first = await createPayout(request, key);
  assert(first.status === 202, `First idempotent create expected 202, got ${first.status}`);

  const replay = await createPayout(request, key);
  assert(replay.status === 200, `Idempotent replay expected 200, got ${replay.status}`);
  assert(replay.body.idempotentReplay === true, "Expected idempotentReplay=true on replay");
  assert(replay.body.payout.id === first.body.payout.id, "Replay should return same payout id");

  const changed = { ...request, amount: request.amount + 1 };
  const conflict = await api<{ error: string }>("/api/payouts", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
    },
    body: JSON.stringify(changed),
  });

  assert(conflict.status === 409, `Expected conflict (409) for changed payload, got ${conflict.status}`);

  console.log("PASS idempotency: replay returns original payout and changed payload is rejected");
}

async function testLifecycleAndStatusQuery(): Promise<void> {
  const referenceId = findReference(
    "NGN",
    ({ outcome }) => outcome === "success" || outcome === "failed",
    "lifecycle",
  );
  const created = await createPayout(buildRequest(referenceId, "NGN"));
  assert(created.status === 202, `Lifecycle create expected 202, got ${created.status}`);

  const byId = await getPayout(created.body.payout.id);
  assert(byId.id === created.body.payout.id, "Status query should return matching payout id");

  const terminal = await waitForStatus(created.body.payout.id, ["SUCCESS", "FAILED"]);
  assert(["SUCCESS", "FAILED"].includes(terminal.status), "Expected terminal status");

  console.log(`PASS lifecycle: payout moved to terminal status (${terminal.status}) and status query works`);
}

async function testAsyncAndWebhookIdempotency(): Promise<void> {
  const referenceId = findReference(
    "NGN",
    ({ primary, outcome }) => primary === "paystack-ng" && outcome === "async",
    "webhook",
  );
  const created = await createPayout(buildRequest(referenceId, "NGN"));
  assert(created.status === 202, `Async create expected 202, got ${created.status}`);

  const unknown = await waitForStatus(created.body.payout.id, ["UNKNOWN"]);
  assert(unknown.provider_reference.includes("async"), "Expected async provider reference");

  const externalEventId = `evt-${created.body.payout.id}`;
  const webhookPayload = {
    providerReference: unknown.provider_reference,
    externalEventId,
    status: "SUCCESS",
  };

  const webhook1 = await api<{ received: boolean; idempotent?: boolean; payout?: Payout }>(
    `/api/webhooks/psp/${unknown.provider}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(webhookPayload),
    },
  );

  assert(webhook1.status === 200, `Webhook call expected 200, got ${webhook1.status}`);
  assert(webhook1.body.received === true, "Webhook should be marked as received");
  assert(webhook1.body.idempotent === false, "First webhook should not be idempotent replay");

  const settled = await waitForStatus(created.body.payout.id, ["SUCCESS", "FAILED"]);
  assert(settled.status === "SUCCESS", `Expected webhook to settle SUCCESS, got ${settled.status}`);

  const webhookReplay = await api<{ received: boolean; idempotent?: boolean }>(
    `/api/webhooks/psp/${unknown.provider}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(webhookPayload),
    },
  );

  assert(webhookReplay.status === 200, `Webhook replay expected 200, got ${webhookReplay.status}`);
  assert(webhookReplay.body.idempotent === true, "Webhook replay should be idempotent");

  console.log("PASS async+webhook: UNKNOWN payout settled by webhook and replay was idempotent");
}

async function testFallbackAndReconciliation(): Promise<void> {
  const fallbackRef = findReference(
    "NGN",
    ({ fallback, outcome, fallbackOutcome }) =>
      Boolean(fallback) && outcome === "failed" && (fallbackOutcome === "success" || fallbackOutcome === "async"),
    "fallback",
  );

  const fallbackCreated = await createPayout(buildRequest(fallbackRef, "NGN"));
  assert(fallbackCreated.status === 202, `Fallback create expected 202, got ${fallbackCreated.status}`);

  await waitForStatus(fallbackCreated.body.payout.id, ["SUCCESS", "FAILED", "UNKNOWN"], 60000);

  const pool = getPool();
  const history = await pool.query(
    "SELECT message FROM payout_history WHERE payout_id = $1 ORDER BY id ASC",
    [fallbackCreated.body.payout.id],
  );

  const hadFallbackMessage = history.rows.some((row: { message: string }) => row.message.includes("trying"));
  assert(hadFallbackMessage, "Expected payout history to include fallback attempt message");

  const reconRef = findReference(
    "NGN",
    ({ primary, outcome }) => primary === "paystack-ng" && outcome === "async",
    "recon",
  );
  const reconCreated = await createPayout(buildRequest(reconRef, "NGN"));
  assert(reconCreated.status === 202, `Reconciliation create expected 202, got ${reconCreated.status}`);

  const unknown = await waitForStatus(reconCreated.body.payout.id, ["UNKNOWN"]);

  await pool.query("UPDATE payouts SET updated_at = NOW() - INTERVAL '11 minutes' WHERE id = $1", [unknown.id]);
  await runReconciliationJob();

  const reconciled = await getPayout(unknown.id);
  assert(reconciled.status === "SUCCESS", `Expected reconciliation to settle SUCCESS, got ${reconciled.status}`);

  console.log("PASS fallback+reconciliation: fallback path executed and UNKNOWN payout reconciled");
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  console.log(`Running behavior tests against ${API_BASE}`);

  try {
    await checkServiceUp();

    await testRouting();
    await testIdempotency();
    await testLifecycleAndStatusQuery();
    await testAsyncAndWebhookIdempotency();
    await testFallbackAndReconciliation();

    const duration = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`\nAll behavior tests passed in ${duration}s`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\nBehavior test failed: ${message}`);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}

void main();
