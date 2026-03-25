import { getPool } from "@/lib/db/client";
import { publishEvent, TOPICS } from "@/lib/queue/kafka";
import { fingerprint, createPayoutId, nowIso } from "@/lib/payouts/utils";
import { pickProvider } from "@/lib/payouts/catalog";
import type { CreatePayoutRequest } from "@/lib/payouts/types";
import { cacheGet, cacheSet, cacheDelete } from "@/lib/cache/redis";

export interface PayoutRecord {
  id: string;
  partner_id: string;
  reference_id: string;
  amount: number;
  currency: string;
  recipient_account_number: string;
  recipient_bank_code: string;
  recipient_account_name?: string;
  country_code: string;
  provider: string;
  provider_reference: string;
  status: "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "UNKNOWN";
  idempotency_key: string;
  request_fingerprint: string;
  async_flow: boolean;
  retry_count: number;
  last_error?: string;
  created_at: string;
  updated_at: string;
}

class ConflictError extends Error {}
class ValidationError extends Error {}
class NotFoundError extends Error {}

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

  if (!partnerId) errors.push("partnerId is required");
  if (!referenceId) errors.push("referenceId is required");
  if (!Number.isFinite(amount) || amount <= 0) errors.push("amount must be a positive number");
  if (!currency || !["NGN", "KES", "GHS"].includes(currency)) errors.push("currency must be NGN, KES, or GHS");
  if (!accountNumber) errors.push("recipient.accountNumber is required");
  if (!bankCode) errors.push("recipient.bankCode is required");

  if (errors.length > 0) {
    throw new ValidationError(errors.join("; "));
  }

  return {
    partnerId: partnerId!,
    amount,
    currency: currency!,
    referenceId: referenceId!,
    recipient: {
      accountNumber: accountNumber!,
      bankCode: bankCode!,
      accountName: input.recipient?.accountName?.trim(),
    },
  } as CreatePayoutRequest;
}

function createIdempotencyKey(
  request: CreatePayoutRequest,
  headerKey?: string | null,
): string {
  return (
    headerKey?.trim() ||
    `${request.partnerId}:${request.referenceId}`
  ).toLowerCase();
}

export async function createPayoutAsync(
  payload: unknown,
  headerKey?: string | null,
): Promise<{
  payout: PayoutRecord;
  created: boolean;
  idempotentReplay: boolean;
}> {
  const pool = getPool();
  const request = normalizeRequest(payload);
  const idempotencyKey = createIdempotencyKey(request, headerKey);
  const requestFingerprint = fingerprint(request);

  try {
    const check = await pool.query(
      "SELECT id, request_fingerprint FROM payouts WHERE idempotency_key = $1",
      [idempotencyKey],
    );

    if (check.rows.length > 0) {
      const [existing] = check.rows;
      if (existing.request_fingerprint !== requestFingerprint) {
        throw new ConflictError(
          "Idempotency key exists with different payload",
        );
      }

      const payout = await getPayoutById(existing.id);
      return {
        payout,
        created: false,
        idempotentReplay: true,
      };
    }

    const routed = pickProvider(request);
    const payoutId = createPayoutId();
    const timestamp = nowIso();

    const result = await pool.query(
      `INSERT INTO payouts (
        id, partner_id, reference_id, amount, currency,
        recipient_account_number, recipient_bank_code, recipient_account_name,
        country_code, provider, provider_reference, status,
        idempotency_key, request_fingerprint, async_flow,
        retry_count, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING',
        $12, $13, $14, 0, $15, $16
      ) RETURNING *`,
      [
        payoutId,
        request.partnerId,
        request.referenceId,
        request.amount,
        request.currency,
        request.recipient.accountNumber,
        request.recipient.bankCode,
        request.recipient.accountName || null,
        routed.countryCode,
        routed.primary,
        `pending-${payoutId}`,
        idempotencyKey,
        requestFingerprint,
        false,
        timestamp,
        timestamp,
      ],
    );

    const payout = result.rows[0];

    await pool.query(
      "INSERT INTO payout_history (payout_id, status, message) VALUES ($1, $2, $3)",
      [payoutId, "PENDING", "Payout accepted and stored"],
    );

    await publishEvent(TOPICS.PAYOUT_CREATED, [
      {
        key: payoutId,
        value: JSON.stringify({
          payoutId,
          provider: routed.primary,
          fallbackProvider: routed.fallback,
        }),
      },
    ]);

    return {
      payout: payout as PayoutRecord,
      created: true,
      idempotentReplay: false,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "23505"
    ) {
      throw new ConflictError("Duplicate partner + referenceId");
    }

    throw error;
  }
}

export async function getPayoutById(id: string): Promise<PayoutRecord> {
  // Try cache first
  const cacheKey = `payout:${id}`;
  const cached = await cacheGet<PayoutRecord>(cacheKey);
  if (cached) {
    return cached;
  }

  const pool = getPool();
  const result = await pool.query(
    "SELECT * FROM payouts WHERE id = $1",
    [id],
  );

  if (result.rows.length === 0) {
    throw new NotFoundError(`Payout ${id} not found`);
  }

  const payout = result.rows[0] as PayoutRecord;
  
  // Cache for 5 minutes
  await cacheSet(cacheKey, payout, 300);
  
  return payout;
}

export async function updatePayoutStatus(
  id: string,
  status: "PROCESSING" | "SUCCESS" | "FAILED" | "UNKNOWN",
  message: string,
  asyncFlow?: boolean,
): Promise<PayoutRecord> {
  const pool = getPool();

  await pool.query(
    `UPDATE payouts SET status = $1, updated_at = $2, async_flow = COALESCE($3, async_flow)
     WHERE id = $4`,
    [status, nowIso(), asyncFlow, id],
  );

  await pool.query(
    "INSERT INTO payout_history (payout_id, status, message) VALUES ($1, $2, $3)",
    [id, status, message],
  );

  // Invalidate cache on update
  await cacheDelete(`payout:${id}`);

  return getPayoutById(id);
}

export async function incrementRetryCount(id: string): Promise<void> {
  const pool = getPool();
  await pool.query("UPDATE payouts SET retry_count = retry_count + 1 WHERE id = $1", [id]);
}

export async function listPayouts(): Promise<PayoutRecord[]> {
  const pool = getPool();
  const result = await pool.query(
    "SELECT * FROM payouts ORDER BY created_at DESC LIMIT 100",
  );

  return result.rows as PayoutRecord[];
}

export function isConflictError(error: unknown): error is ConflictError {
  return error instanceof ConflictError;
}

export function isValidationError(error: unknown): error is ValidationError {
  return error instanceof ValidationError;
}

export function isNotFoundError(error: unknown): error is NotFoundError {
  return error instanceof NotFoundError;
}

export interface PayoutHistoryEntry {
  id: number;
  payout_id: string;
  status: string;
  message: string;
  created_at: string;
}

export async function getPayoutHistory(payoutId: string): Promise<PayoutHistoryEntry[]> {
  const pool = getPool();
  const result = await pool.query(
    "SELECT * FROM payout_history WHERE payout_id = $1 ORDER BY created_at ASC",
    [payoutId],
  );
  return result.rows as PayoutHistoryEntry[];
}
