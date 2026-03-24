import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPool = {
  query: vi.fn(),
};

const getPayoutByIdMock = vi.hoisted(() => vi.fn());
const updatePayoutStatusMock = vi.hoisted(() => vi.fn());
const publishEventMock = vi.hoisted(() => vi.fn());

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

vi.mock("@/lib/payouts/service-db", () => ({
  getPayoutById: getPayoutByIdMock,
  updatePayoutStatus: updatePayoutStatusMock,
}));

import { processWebhook } from "@/lib/queue/webhook-handler";

describe("webhook handler", () => {
  beforeEach(() => {
    mockPool.query.mockReset();
    getPayoutByIdMock.mockReset();
    updatePayoutStatusMock.mockReset();
    publishEventMock.mockReset();
  });

  it("returns idempotent replay for existing webhook event", async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [{ payout_id: "po_1" }] });

    const result = await processWebhook({
      provider: "paystack-ng",
      providerReference: "ref",
      externalEventId: "evt-1",
      status: "SUCCESS",
    });

    expect(result).toEqual({ received: true, idempotent: true, payoutId: "po_1" });
  });

  it("throws when provider reference is unknown", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(processWebhook({
      provider: "paystack-ng",
      providerReference: "missing",
      externalEventId: "evt-2",
      status: "SUCCESS",
    })).rejects.toThrow("Provider reference missing not found");
  });

  it("throws when webhook provider does not match payout provider", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "po_2" }] });

    getPayoutByIdMock.mockResolvedValueOnce({ id: "po_2", provider: "flutterwave-ng" });

    await expect(processWebhook({
      provider: "paystack-ng",
      providerReference: "ref",
      externalEventId: "evt-3",
      status: "SUCCESS",
    })).rejects.toThrow("Webhook provider does not match payout provider");
  });

  it("processes SUCCESS webhook and returns updated payout", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "po_3" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    getPayoutByIdMock
      .mockResolvedValueOnce({ id: "po_3", provider: "paystack-ng" })
      .mockResolvedValueOnce({ id: "po_3", status: "SUCCESS" });

    updatePayoutStatusMock.mockResolvedValueOnce(undefined);

    const result = await processWebhook({
      provider: "paystack-ng",
      providerReference: "ref",
      externalEventId: "evt-4",
      status: "SUCCESS",
    });

    expect(updatePayoutStatusMock).toHaveBeenCalledWith(
      "po_3",
      "SUCCESS",
      "paystack-ng webhook confirmed settlement",
    );
    expect(publishEventMock).toHaveBeenCalledWith("payout.completed", [
      {
        key: "po_3",
        value: JSON.stringify({
          payoutId: "po_3",
          provider: "paystack-ng",
          status: "SUCCESS",
          source: "webhook",
          externalEventId: "evt-4",
        }),
      },
    ]);
    expect(result).toEqual({
      received: true,
      idempotent: false,
      payout: { id: "po_3", status: "SUCCESS" },
    });
  });

  it("processes FAILED webhook and persists last error", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "po_4" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    getPayoutByIdMock
      .mockResolvedValueOnce({ id: "po_4", provider: "paystack-ng" })
      .mockResolvedValueOnce({ id: "po_4", status: "FAILED" });

    await processWebhook({
      provider: "paystack-ng",
      providerReference: "ref",
      externalEventId: "evt-5",
      status: "FAILED",
      reason: "account blocked",
    });

    expect(mockPool.query).toHaveBeenCalledWith(
      "UPDATE payouts SET last_error = $1 WHERE id = $2",
      ["account blocked", "po_4"],
    );
    expect(updatePayoutStatusMock).toHaveBeenCalledWith("po_4", "FAILED", "account blocked");
    expect(publishEventMock).toHaveBeenCalledWith("payout.failed", [
      {
        key: "po_4",
        value: JSON.stringify({
          payoutId: "po_4",
          provider: "paystack-ng",
          reason: "account blocked",
          source: "webhook",
          externalEventId: "evt-5",
        }),
      },
    ]);
  });

  it("uses default reason for FAILED webhook when reason is omitted", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "po_4b" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    getPayoutByIdMock
      .mockResolvedValueOnce({ id: "po_4b", provider: "paystack-ng" })
      .mockResolvedValueOnce({ id: "po_4b", status: "FAILED" });

    await processWebhook({
      provider: "paystack-ng",
      providerReference: "ref",
      externalEventId: "evt-5b",
      status: "FAILED",
    });

    expect(mockPool.query).toHaveBeenCalledWith(
      "UPDATE payouts SET last_error = $1 WHERE id = $2",
      ["PSP webhook reported failure", "po_4b"],
    );
    expect(updatePayoutStatusMock).toHaveBeenCalledWith(
      "po_4b",
      "FAILED",
      "PSP webhook reported failure",
    );
    expect(publishEventMock).toHaveBeenCalledWith("payout.failed", [
      {
        key: "po_4b",
        value: JSON.stringify({
          payoutId: "po_4b",
          provider: "paystack-ng",
          reason: "PSP webhook reported failure",
          source: "webhook",
          externalEventId: "evt-5b",
        }),
      },
    ]);
  });

  it("processes PENDING webhook as UNKNOWN", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "po_5" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    getPayoutByIdMock
      .mockResolvedValueOnce({ id: "po_5", provider: "paystack-ng" })
      .mockResolvedValueOnce({ id: "po_5", status: "UNKNOWN" });

    await processWebhook({
      provider: "paystack-ng",
      providerReference: "ref",
      externalEventId: "evt-6",
      status: "PENDING",
    });

    expect(updatePayoutStatusMock).toHaveBeenCalledWith(
      "po_5",
      "UNKNOWN",
      "paystack-ng webhook: still pending",
    );
    expect(publishEventMock).not.toHaveBeenCalled();
  });

  it("rethrows unexpected processing errors", async () => {
    mockPool.query.mockRejectedValueOnce(new Error("db unavailable"));

    await expect(processWebhook({
      provider: "paystack-ng",
      providerReference: "ref",
      externalEventId: "evt-7",
      status: "SUCCESS",
    })).rejects.toThrow("db unavailable");
  });

  it("returns updated payout for unknown status without status transition", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "po_8" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    getPayoutByIdMock
      .mockResolvedValueOnce({ id: "po_8", provider: "paystack-ng" })
      .mockResolvedValueOnce({ id: "po_8", status: "UNKNOWN" });

    const result = await processWebhook({
      provider: "paystack-ng",
      providerReference: "ref",
      externalEventId: "evt-8",
      status: "OTHER" as unknown as "SUCCESS",
    });

    expect(updatePayoutStatusMock).not.toHaveBeenCalled();
    expect(publishEventMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      received: true,
      idempotent: false,
      payout: { id: "po_8", status: "UNKNOWN" },
    });
  });
});
