import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPool = {
  query: vi.fn(),
};

const publishEventMock = vi.hoisted(() => vi.fn());
const getConsumerMock = vi.hoisted(() => vi.fn());
const processWebhookMock = vi.hoisted(() => vi.fn());
const getPayoutByIdMock = vi.hoisted(() => vi.fn());
const updatePayoutStatusMock = vi.hoisted(() => vi.fn());
const incrementRetryCountMock = vi.hoisted(() => vi.fn());
const getPSPAdapterMock = vi.hoisted(() => vi.fn());
const deterministicBucketMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db/client", () => ({
  getPool: () => mockPool,
}));

vi.mock("@/lib/queue/kafka", () => ({
  getConsumer: getConsumerMock,
  publishEvent: publishEventMock,
  TOPICS: {
    PAYOUT_CREATED: "payout.created",
    PAYOUT_COMPLETED: "payout.completed",
    PAYOUT_FAILED: "payout.failed",
  },
}));

vi.mock("@/lib/queue/webhook-handler", () => ({
  processWebhook: processWebhookMock,
}));

vi.mock("@/lib/payouts/service-db", () => ({
  getPayoutById: getPayoutByIdMock,
  updatePayoutStatus: updatePayoutStatusMock,
  incrementRetryCount: incrementRetryCountMock,
}));

vi.mock("@/lib/psp/adapters", () => ({
  getPSPAdapter: getPSPAdapterMock,
}));

vi.mock("@/lib/payouts/utils", () => ({
  deterministicBucket: deterministicBucketMock,
}));

import { processPayoutCreated, recoverInFlightPayouts, startPayoutWorker } from "@/workers/payout-processor";

describe("payout processor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockPool.query.mockReset();
    publishEventMock.mockReset();
    publishEventMock.mockResolvedValue(undefined);
    getConsumerMock.mockReset();
    processWebhookMock.mockReset();
    getPayoutByIdMock.mockReset();
    updatePayoutStatusMock.mockReset();
    incrementRetryCountMock.mockReset();
    getPSPAdapterMock.mockReset();
    deterministicBucketMock.mockReset();
    deterministicBucketMock.mockReturnValue(0);
  });

  it("completes synchronous payouts and publishes completion", async () => {
    getPayoutByIdMock.mockResolvedValueOnce({
      id: "po_1",
      reference_id: "ref-1",
      amount: 100,
      currency: "NGN",
      recipient_account_number: "1234567890",
      recipient_bank_code: "011",
      recipient_account_name: "Jane",
      retry_count: 0,
    });
    getPSPAdapterMock.mockReturnValue({
      processPayout: vi.fn().mockResolvedValue({ status: "success", reference: "paystack_123" }),
    });
    mockPool.query.mockResolvedValue({ rows: [] });

    await processPayoutCreated({ payoutId: "po_1", provider: "paystack-ng" });

    expect(updatePayoutStatusMock).toHaveBeenNthCalledWith(1, "po_1", "PROCESSING", "Routing to paystack-ng");
    expect(updatePayoutStatusMock).toHaveBeenNthCalledWith(2, "po_1", "SUCCESS", "paystack-ng completed synchronously");
    expect(publishEventMock).toHaveBeenCalledWith("payout.completed", [
      {
        key: "po_1",
        value: JSON.stringify({ payoutId: "po_1", provider: "paystack-ng", status: "SUCCESS" }),
      },
    ]);
  });

  it("schedules simulated webhook for async payouts", async () => {
    getPayoutByIdMock.mockResolvedValueOnce({
      id: "po_2",
      reference_id: "ref-2",
      amount: 100,
      currency: "NGN",
      recipient_account_number: "1234567890",
      recipient_bank_code: "011",
      recipient_account_name: "Jane",
      retry_count: 0,
    });
    getPSPAdapterMock.mockReturnValue({
      processPayout: vi.fn().mockResolvedValue({ status: "async", reference: "flw_async_123" }),
    });
    deterministicBucketMock
      .mockReturnValueOnce(10)
      .mockReturnValueOnce(1500);
    mockPool.query.mockResolvedValue({ rows: [] });
    processWebhookMock.mockResolvedValue(undefined);

    await processPayoutCreated({ payoutId: "po_2", provider: "flutterwave-ng" });

    expect(updatePayoutStatusMock).toHaveBeenNthCalledWith(1, "po_2", "PROCESSING", "Routing to flutterwave-ng");
    expect(updatePayoutStatusMock).toHaveBeenNthCalledWith(2, "po_2", "UNKNOWN", "flutterwave-ng accepted asynchronously");

    await vi.advanceTimersByTimeAsync(5500);

    expect(processWebhookMock).toHaveBeenCalledWith({
      provider: "flutterwave-ng",
      providerReference: "flw_async_123",
      externalEventId: "sim-flw_async_123",
      status: "SUCCESS",
      reason: undefined,
    });
  });

  it("retries with fallback provider when PSP rejects and fallback exists", async () => {
    getPayoutByIdMock.mockResolvedValueOnce({
      id: "po_3",
      reference_id: "ref-3",
      amount: 100,
      currency: "NGN",
      recipient_account_number: "1234567890",
      recipient_bank_code: "011",
      recipient_account_name: "Jane",
      retry_count: 0,
    });
    getPSPAdapterMock.mockReturnValue({
      processPayout: vi.fn().mockResolvedValue({ status: "failed", reason: "Insufficient funds" }),
    });
    mockPool.query.mockResolvedValue({ rows: [] });

    await processPayoutCreated({
      payoutId: "po_3",
      provider: "paystack-ng",
      fallbackProvider: "flutterwave-ng",
    });

    expect(incrementRetryCountMock).toHaveBeenCalledWith("po_3");
    expect(updatePayoutStatusMock).toHaveBeenCalledWith(
      "po_3",
      "PROCESSING",
      "paystack-ng failed, trying flutterwave-ng",
    );
    expect(publishEventMock).toHaveBeenCalledWith("payout.created", [
      {
        key: "po_3-retry",
        value: JSON.stringify({
          payoutId: "po_3",
          provider: "flutterwave-ng",
          fallbackProvider: undefined,
        }),
      },
    ]);
  });

  it("schedules retry after transient PSP errors", async () => {
    getPayoutByIdMock.mockResolvedValueOnce({
      id: "po_4",
      reference_id: "ref-4",
      amount: 100,
      currency: "NGN",
      recipient_account_number: "1234567890",
      recipient_bank_code: "011",
      recipient_account_name: "Jane",
      retry_count: 1,
    });
    getPSPAdapterMock.mockReturnValue({
      processPayout: vi.fn().mockResolvedValue({ status: "error", reason: "PSP unavailable" }),
    });

    await processPayoutCreated({ payoutId: "po_4", provider: "paystack-ng" });

    expect(incrementRetryCountMock).toHaveBeenCalledWith("po_4");
    expect(updatePayoutStatusMock).toHaveBeenCalledWith(
      "po_4",
      "PROCESSING",
      "paystack-ng error, will retry (attempt 2/3)",
    );

    await vi.advanceTimersByTimeAsync(3000);

    expect(publishEventMock).toHaveBeenCalledWith("payout.created", [
      {
        key: "po_4-retry-2",
        value: JSON.stringify({
          payoutId: "po_4",
          provider: "paystack-ng",
          fallbackProvider: undefined,
        }),
      },
    ]);
  });

  it("marks payout failed after max retries exceeded", async () => {
    getPayoutByIdMock.mockResolvedValueOnce({
      id: "po_5",
      reference_id: "ref-5",
      amount: 100,
      currency: "NGN",
      recipient_account_number: "1234567890",
      recipient_bank_code: "011",
      recipient_account_name: "Jane",
      retry_count: 3,
    });
    getPSPAdapterMock.mockReturnValue({
      processPayout: vi.fn().mockResolvedValue({ status: "error", reason: "PSP unavailable" }),
    });
    mockPool.query.mockResolvedValue({ rows: [] });

    await processPayoutCreated({ payoutId: "po_5", provider: "paystack-ng" });

    expect(updatePayoutStatusMock).toHaveBeenCalledWith(
      "po_5",
      "FAILED",
      "Max retries exceeded after 3 attempts",
    );
    expect(publishEventMock).toHaveBeenCalledWith("payout.failed", [
      {
        key: "po_5",
        value: JSON.stringify({
          payoutId: "po_5",
          provider: "paystack-ng",
          reason: "Max retries: PSP unavailable",
        }),
      },
    ]);
  });

  it("requeues pending payouts and reschedules unknown async payouts during recovery", async () => {
    mockPool.query
      .mockResolvedValueOnce({
        rows: [{ id: "po_pending", provider: "paystack-ng" }],
      })
      .mockResolvedValueOnce({
        rows: [{
          id: "po_unknown",
          provider: "flutterwave-ng",
          provider_reference: "flw_async_456",
        }],
      });
    deterministicBucketMock
      .mockReturnValueOnce(90)
      .mockReturnValueOnce(2500);
    processWebhookMock.mockResolvedValue(undefined);

    await recoverInFlightPayouts();

    expect(publishEventMock).toHaveBeenCalledWith("payout.created", [
      {
        key: "recover-po_pending",
        value: JSON.stringify({ payoutId: "po_pending", provider: "paystack-ng" }),
      },
    ]);

    await vi.advanceTimersByTimeAsync(6500);

    expect(processWebhookMock).toHaveBeenCalledWith({
      provider: "flutterwave-ng",
      providerReference: "flw_async_456",
      externalEventId: "sim-flw_async_456",
      status: "FAILED",
      reason: "flutterwave-ng async settlement rejected by PSP",
    });
  });

  it("starts worker, performs recovery, subscribes, and processes messages", async () => {
    const subscribe = vi.fn().mockResolvedValue(undefined);
    const run = vi.fn().mockResolvedValue(undefined);
    getConsumerMock.mockResolvedValue({ subscribe, run });
    mockPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await startPayoutWorker();

    expect(subscribe).toHaveBeenCalledWith({ topic: "payout.created", fromBeginning: false });
    expect(run).toHaveBeenCalledTimes(1);
  });
});