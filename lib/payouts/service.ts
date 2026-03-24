import { pickProvider } from "@/lib/payouts/catalog";
import { getPayoutStore } from "@/lib/payouts/store";
import type {
  CreatePayoutRequest,
  CreatePayoutResult,
  PayoutHistoryEntry,
  PayoutListResponse,
  PayoutRecord,
  PayoutStatus,
  PspProvider,
  PspWebhookEvent,
} from "@/lib/payouts/types";
import {
  createPayoutId,
  createProviderReference,
  deterministicBucket,
  fingerprint,
  nowIso,
} from "@/lib/payouts/utils";

class ConflictError extends Error {}
class ValidationError extends Error {}
class NotFoundError extends Error {}

type ProviderOutcome =
  | { kind: "immediate_success" }
  | { kind: "immediate_failure"; reason: string }
  | { kind: "async"; finalStatus: "succeeded" | "failed"; delayMs: number }
  | { kind: "timeout_then_webhook"; finalStatus: "succeeded" | "failed"; delayMs: number }
  | { kind: "provider_unavailable"; reason: string };

function createHistoryEntry(status: PayoutStatus, message: string): PayoutHistoryEntry {
  return {
    at: nowIso(),
    status,
    message,
  };
}

function transition(record: PayoutRecord, status: PayoutStatus, message: string): void {
  record.status = status;
  record.updatedAt = nowIso();
  record.history.unshift(createHistoryEntry(status, message));
}

function deriveOutcome(provider: PspProvider, referenceId: string): ProviderOutcome {
  const bucket = deterministicBucket(`${provider}:${referenceId}`);

  if (bucket < 30) {
    return { kind: "immediate_success" };
  }

  if (bucket < 45) {
    return { kind: "async", finalStatus: "succeeded", delayMs: 2200 };
  }

  if (bucket < 60) {
    return { kind: "async", finalStatus: "failed", delayMs: 2200 };
  }

  if (bucket < 85) {
    return { kind: "timeout_then_webhook", finalStatus: "succeeded", delayMs: 3200 };
  }

  if (bucket < 93) {
    return { kind: "timeout_then_webhook", finalStatus: "failed", delayMs: 3200 };
  }

  return {
    kind: "provider_unavailable",
    reason: "PSP unavailable during submission",
  };
}

function scheduleWebhookUpdate(event: PspWebhookEvent, delayMs: number): void {
  setTimeout(() => {
    try {
      applyWebhookEvent(event);
    } catch {
      // Prototype scheduler keeps running even if a callback races with a reset.
    }
  }, delayMs);
}

function routeWithProvider(record: PayoutRecord, provider: PspProvider, allowFallback: boolean): void {
  record.provider = provider;
  record.providerReference = createProviderReference(provider, record.id);
  getPayoutStore().providerReferenceIndex.set(record.providerReference, record.id);

  transition(record, "submitted", `Submitted to ${provider}`);

  const outcome = deriveOutcome(provider, record.referenceId);

  if (outcome.kind === "provider_unavailable") {
    if (allowFallback) {
      transition(record, "routing", `${provider} unavailable, retrying via fallback PSP`);
      const routed = pickProvider(record);
      if (routed.fallback) {
        routeWithProvider(record, routed.fallback, false);
        return;
      }
    }

    record.lastError = outcome.reason;
    transition(record, "failed", outcome.reason);
    return;
  }

  if (outcome.kind === "immediate_success") {
    transition(record, "succeeded", `${provider} accepted and completed the payout synchronously`);
    return;
  }

  if (outcome.kind === "immediate_failure") {
    record.lastError = outcome.reason;
    transition(record, "failed", outcome.reason);
    return;
  }

  if (outcome.kind === "async") {
    record.asyncFlow = true;
    transition(record, "pending", `${provider} accepted the payout and will resolve asynchronously`);
    scheduleWebhookUpdate(
      {
        provider,
        providerReference: record.providerReference,
        externalEventId: `evt_${provider}_${record.id}`,
        status: outcome.finalStatus,
        reason: outcome.finalStatus === "failed" ? "PSP async validation failed" : undefined,
      },
      outcome.delayMs,
    );
    return;
  }

  record.asyncFlow = true;
  transition(record, "uncertain", `${provider} timed out after submission; awaiting reconciliation or webhook`);
  scheduleWebhookUpdate(
    {
      provider,
      providerReference: record.providerReference,
      externalEventId: `evt_${provider}_${record.id}`,
      status: outcome.finalStatus,
      reason: outcome.finalStatus === "failed" ? "PSP later confirmed the payout failed" : undefined,
    },
    outcome.delayMs,
  );
}

function normalizeRequest(payload: unknown): CreatePayoutRequest {
  const input = payload as Partial<CreatePayoutRequest> | null;
  const errors: string[] = [];

  if (!input || typeof input !== "object") {
    throw new ValidationError("Request body must be a JSON object");
  }

  const partnerId = input.partnerId?.trim();
  const referenceId = input.referenceId?.trim();
  const amount = Number(input.amount);
  const currency = input.currency?.toUpperCase() as CreatePayoutRequest["currency"] | undefined;
  const accountNumber = input.recipient?.accountNumber?.trim();
  const bankCode = input.recipient?.bankCode?.trim();
  const accountName = input.recipient?.accountName?.trim();

  if (!partnerId) {
    errors.push("partnerId is required");
  }

  if (!referenceId) {
    errors.push("referenceId is required");
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    errors.push("amount must be a positive number");
  }

  if (!currency || !["NGN", "KES", "GHS"].includes(currency)) {
    errors.push("currency must be one of NGN, KES, or GHS");
  }

  if (!accountNumber) {
    errors.push("recipient.accountNumber is required");
  }

  if (!bankCode) {
    errors.push("recipient.bankCode is required");
  }

  if (errors.length > 0) {
    throw new ValidationError(errors.join("; "));
  }

  return {
    partnerId,
    amount,
    currency,
    referenceId,
    recipient: {
      accountNumber,
      bankCode,
      accountName: accountName || undefined,
    },
  } as CreatePayoutRequest;
}

function createIdempotencyKey(request: CreatePayoutRequest, headerKey?: string | null): string {
  return (headerKey?.trim() || `${request.partnerId}:${request.referenceId}`).toLowerCase();
}

export function listPayouts(): PayoutListResponse {
  const payouts = Array.from(getPayoutStore().payouts.values()).sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  );

  return {
    payouts,
    summary: {
      total: payouts.length,
      pending: payouts.filter((item) => item.status === "pending").length,
      succeeded: payouts.filter((item) => item.status === "succeeded").length,
      failed: payouts.filter((item) => item.status === "failed").length,
      uncertain: payouts.filter((item) => item.status === "uncertain").length,
    },
  };
}

export function getPayoutById(payoutId: string): PayoutRecord {
  const payout = getPayoutStore().payouts.get(payoutId);

  if (!payout) {
    throw new NotFoundError(`Payout ${payoutId} was not found`);
  }

  return payout;
}

export function createPayout(payload: unknown, headerKey?: string | null): CreatePayoutResult {
  const store = getPayoutStore();
  const request = normalizeRequest(payload);
  const idempotencyKey = createIdempotencyKey(request, headerKey);
  const requestFingerprint = fingerprint(request);
  const existingId = store.idempotencyIndex.get(idempotencyKey);

  if (existingId) {
    const existing = getPayoutById(existingId);

    if (existing.requestFingerprint !== requestFingerprint) {
      throw new ConflictError(
        "Idempotency key already exists with a different payload. Reuse the original payload or send a new referenceId.",
      );
    }

    return {
      payout: existing,
      created: false,
      idempotentReplay: true,
    };
  }

  const routed = pickProvider(request);
  const timestamp = nowIso();
  const payout: PayoutRecord = {
    ...request,
    id: createPayoutId(),
    provider: routed.primary,
    providerReference: "pending-provider-reference",
    countryCode: routed.countryCode,
    status: "accepted",
    idempotencyKey,
    requestFingerprint,
    asyncFlow: false,
    createdAt: timestamp,
    updatedAt: timestamp,
    history: [createHistoryEntry("accepted", "Payout accepted and stored idempotently")],
  };

  store.payouts.set(payout.id, payout);
  store.idempotencyIndex.set(idempotencyKey, payout.id);

  transition(payout, "routing", `Routing payout for ${payout.currency} corridor ${payout.countryCode}`);
  routeWithProvider(payout, routed.primary, Boolean(routed.fallback));

  return {
    payout,
    created: true,
    idempotentReplay: false,
  };
}

export function applyWebhookEvent(event: PspWebhookEvent): PayoutRecord {
  const store = getPayoutStore();

  if (store.processedWebhookEvents.has(event.externalEventId)) {
    const payoutId = store.providerReferenceIndex.get(event.providerReference);
    if (!payoutId) {
      throw new NotFoundError(`Provider reference ${event.providerReference} was not found`);
    }

    return getPayoutById(payoutId);
  }

  const payoutId = store.providerReferenceIndex.get(event.providerReference);
  if (!payoutId) {
    throw new NotFoundError(`Provider reference ${event.providerReference} was not found`);
  }

  const payout = getPayoutById(payoutId);
  if (payout.provider !== event.provider) {
    throw new ConflictError("Webhook provider does not match the payout provider");
  }

  store.processedWebhookEvents.add(event.externalEventId);

  if (event.status === "pending") {
    transition(payout, "pending", `${event.provider} webhook confirmed payout is still pending`);
    return payout;
  }

  if (event.status === "failed") {
    payout.lastError = event.reason || "PSP webhook reported a failure";
    transition(payout, "failed", payout.lastError);
    return payout;
  }

  transition(payout, "succeeded", `${event.provider} webhook confirmed the payout settled successfully`);
  return payout;
}

export function isValidationError(error: unknown): error is ValidationError {
  return error instanceof ValidationError;
}

export function isConflictError(error: unknown): error is ConflictError {
  return error instanceof ConflictError;
}

export function isNotFoundError(error: unknown): error is NotFoundError {
  return error instanceof NotFoundError;
}
