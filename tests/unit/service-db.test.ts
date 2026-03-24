import { beforeEach, describe, expect, it, vi } from "vitest";
import { fingerprint } from "@/lib/payouts/utils";

const mockPool = {
  query: vi.fn(),
};

const publishEventMock = vi.hoisted(() => vi.fn());
const pickProviderMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db/client", () => ({
  getPool: () => mockPool,
}));

vi.mock("@/lib/queue/kafka", () => ({
  publishEvent: publishEventMock,
  TOPICS: {
    PAYOUT_CREATED: "payout.created",
    PAYOUT_COMPLETED: "payout.completed",
    PAYOUT_FAILED: "payout.failed",
  },
}));

vi.mock("@/lib/payouts/catalog", () => ({
  pickProvider: pickProviderMock,
}));

import {
  createPayoutAsync,
  getPayoutById,
  updatePayoutStatus,
  incrementRetryCount,
  listPayouts,
  isConflictError,
  isValidationError,
  isNotFoundError,
} from "@/lib/payouts/service-db";

describe("service-db", () => {
  beforeEach(() => {
    mockPool.query.mockReset();
    publishEventMock.mockReset();
    pickProviderMock.mockReset();

    pickProviderMock.mockReturnValue({
      primary: "paystack-ng",
      fallback: "flutterwave-ng",
      countryCode: "NG",
    });
  });

  it("validates request payload", async () => {
    await expect(createPayoutAsync(null)).rejects.toThrow("Request body must be a JSON object");

    const badPayload = {
      partnerId: "",
      referenceId: "",
      amount: -1,
      currency: "USD",
      recipient: { accountNumber: "", bankCode: "" },
    };

    await expect(createPayoutAsync(badPayload)).rejects.toThrow("partnerId is required");
    await expect(createPayoutAsync(badPayload)).rejects.toSatisfy((error) => isValidationError(error));
  });

  it("returns idempotent replay for matching fingerprint", async () => {
    const payload = {
      partnerId: "partner-a",
      referenceId: "ref-a",
      amount: 100,
      currency: "NGN",
      recipient: { accountNumber: "123", bankCode: "044" },
    };

    const fp = fingerprint({
      ...payload,
      recipient: {
        ...payload.recipient,
        accountName: undefined,
      },
    });
    const existing = {
      id: "po_existing",
      status: "PENDING",
    };

    mockPool.query
      .mockResolvedValueOnce({ rows: [{ id: "po_existing", request_fingerprint: fp }] })
      .mockResolvedValueOnce({ rows: [existing] });

    const result = await createPayoutAsync(payload);

    expect(result.created).toBe(false);
    expect(result.idempotentReplay).toBe(true);
    expect(result.payout.id).toBe("po_existing");
  });

  it("rejects idempotency key collision with different payload", async () => {
    const payload = {
      partnerId: "partner-a",
      referenceId: "ref-a",
      amount: 100,
      currency: "NGN",
      recipient: { accountNumber: "123", bankCode: "044" },
    };

    mockPool.query.mockResolvedValueOnce({ rows: [{ id: "po_existing", request_fingerprint: "different" }] });

    await expect(createPayoutAsync(payload)).rejects.toSatisfy((error) => isConflictError(error));
  });

  it("creates payout, history entry, and publishes event", async () => {
    const payload = {
      partnerId: "partner-a",
      referenceId: "ref-new",
      amount: 100,
      currency: "NGN",
      recipient: { accountNumber: "123", bankCode: "044", accountName: "Jane" },
    };

    const inserted = {
      id: "po_new",
      partner_id: payload.partnerId,
      reference_id: payload.referenceId,
      amount: payload.amount,
      currency: payload.currency,
      recipient_account_number: payload.recipient.accountNumber,
      recipient_bank_code: payload.recipient.bankCode,
      country_code: "NG",
      provider: "paystack-ng",
      provider_reference: "pending-po_new",
      status: "PENDING",
      idempotency_key: "custom-key",
      request_fingerprint: "f",
      async_flow: false,
      retry_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [inserted] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await createPayoutAsync(payload, "  CUSTOM-KEY ");

    expect(result.created).toBe(true);
    expect(result.idempotentReplay).toBe(false);
    expect(result.payout.id).toBe("po_new");
    expect(mockPool.query).toHaveBeenCalledTimes(3);
    expect(mockPool.query.mock.calls[1][1][11]).toBe("custom-key");
    expect(publishEventMock).toHaveBeenCalledTimes(1);
  });

  it("maps postgres duplicate error to conflict", async () => {
    const payload = {
      partnerId: "partner-a",
      referenceId: "ref-new",
      amount: 100,
      currency: "NGN",
      recipient: { accountNumber: "123", bankCode: "044" },
    };

    const pgError = Object.assign(new Error("duplicate"), { code: "23505" });

    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(pgError);

    await expect(createPayoutAsync(payload)).rejects.toSatisfy((error) => isConflictError(error));
  });

  it("getPayoutById returns payout or not-found", async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [{ id: "po_1" }] });
    await expect(getPayoutById("po_1")).resolves.toEqual({ id: "po_1" });

    mockPool.query.mockResolvedValueOnce({ rows: [] });
    await expect(getPayoutById("missing")).rejects.toSatisfy((error) => isNotFoundError(error));
  });

  it("updatePayoutStatus updates payout and appends history", async () => {
    const returned = { id: "po_2", status: "SUCCESS" };

    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [returned] });

    await expect(updatePayoutStatus("po_2", "SUCCESS", "done", true)).resolves.toEqual(returned);
    expect(mockPool.query).toHaveBeenCalledTimes(3);
  });

  it("incrementRetryCount and listPayouts query database", async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [] });
    await incrementRetryCount("po_r");

    mockPool.query.mockResolvedValueOnce({ rows: [{ id: "po_r" }] });
    await expect(listPayouts()).resolves.toEqual([{ id: "po_r" }]);
  });

  it("type guards return false for unknown errors", () => {
    const err = new Error("x");
    expect(isValidationError(err)).toBe(false);
    expect(isConflictError(err)).toBe(false);
    expect(isNotFoundError(err)).toBe(false);
  });
});
