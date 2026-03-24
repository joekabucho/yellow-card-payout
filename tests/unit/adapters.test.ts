import { beforeEach, describe, expect, it, vi } from "vitest";

const deterministicBucketMock = vi.hoisted(() => vi.fn());
const fingerprintMock = vi.hoisted(() => vi.fn(() => "abcdef1234567890fedcba"));

vi.mock("@/lib/payouts/utils", () => ({
  deterministicBucket: deterministicBucketMock,
  fingerprint: fingerprintMock,
}));

import { getPSPAdapter, getAvailableAdapters } from "@/lib/psp/adapters";

describe("psp adapters", () => {
  beforeEach(() => {
    deterministicBucketMock.mockReset();
    fingerprintMock.mockClear();
  });

  it("paystack supports success/async/failed/error branches", async () => {
    const adapter = getPSPAdapter("paystack-ng");

    deterministicBucketMock.mockReturnValueOnce(10);
    await expect(adapter.processPayout({
      referenceId: "a",
      amount: 1,
      currency: "NGN",
      recipient: { accountNumber: "1", bankCode: "044" },
    })).resolves.toEqual({ status: "success", reference: "paystack_abcdef1234567890" });

    deterministicBucketMock.mockReturnValueOnce(50);
    await expect(adapter.processPayout({
      referenceId: "a",
      amount: 1,
      currency: "NGN",
      recipient: { accountNumber: "1", bankCode: "044" },
    })).resolves.toEqual({ status: "async", reference: "paystack_async_abcdef1234567890" });

    deterministicBucketMock.mockReturnValueOnce(75);
    await expect(adapter.processPayout({
      referenceId: "a",
      amount: 1,
      currency: "NGN",
      recipient: { accountNumber: "1", bankCode: "044" },
    })).resolves.toEqual({ status: "failed", reason: "Insufficient funds" });

    deterministicBucketMock.mockReturnValueOnce(95);
    await expect(adapter.processPayout({
      referenceId: "a",
      amount: 1,
      currency: "NGN",
      recipient: { accountNumber: "1", bankCode: "044" },
    })).resolves.toEqual({ status: "error", reason: "PSP unavailable" });

    await expect(adapter.getStatus("ref")).resolves.toBe("success");
  });

  it("flutterwave supports success/async/failed/error branches", async () => {
    const adapter = getPSPAdapter("flutterwave-ng");

    deterministicBucketMock.mockReturnValueOnce(10);
    await expect(adapter.processPayout({
      referenceId: "b",
      amount: 1,
      currency: "NGN",
      recipient: { accountNumber: "1", bankCode: "044" },
    })).resolves.toEqual({ status: "success", reference: "flw_abcdef1234567890" });

    deterministicBucketMock.mockReturnValueOnce(50);
    await expect(adapter.processPayout({
      referenceId: "b",
      amount: 1,
      currency: "NGN",
      recipient: { accountNumber: "1", bankCode: "044" },
    })).resolves.toEqual({ status: "async", reference: "flw_async_abcdef1234567890" });

    deterministicBucketMock.mockReturnValueOnce(70);
    await expect(adapter.processPayout({
      referenceId: "b",
      amount: 1,
      currency: "NGN",
      recipient: { accountNumber: "1", bankCode: "044" },
    })).resolves.toEqual({ status: "failed", reason: "Invalid account" });

    deterministicBucketMock.mockReturnValueOnce(99);
    await expect(adapter.processPayout({
      referenceId: "b",
      amount: 1,
      currency: "NGN",
      recipient: { accountNumber: "1", bankCode: "044" },
    })).resolves.toEqual({ status: "error", reason: "Service temporarily unavailable" });

    await expect(adapter.getStatus("ref")).resolves.toBe("pending");
  });

  it("cellulant supports success/async/failed branches", async () => {
    const adapter = getPSPAdapter("cellulant-ke");

    deterministicBucketMock.mockReturnValueOnce(20);
    await expect(adapter.processPayout({
      referenceId: "c",
      amount: 1,
      currency: "KES",
      recipient: { accountNumber: "1", bankCode: "001" },
    })).resolves.toEqual({ status: "success", reference: "cell_abcdef1234567890" });

    deterministicBucketMock.mockReturnValueOnce(50);
    await expect(adapter.processPayout({
      referenceId: "c",
      amount: 1,
      currency: "KES",
      recipient: { accountNumber: "1", bankCode: "001" },
    })).resolves.toEqual({ status: "async", reference: "cell_async_abcdef1234567890" });

    deterministicBucketMock.mockReturnValueOnce(90);
    await expect(adapter.processPayout({
      referenceId: "c",
      amount: 1,
      currency: "KES",
      recipient: { accountNumber: "1", bankCode: "001" },
    })).resolves.toEqual({ status: "failed", reason: "Network error" });

    await expect(adapter.getStatus("ref")).resolves.toBe("unknown");
  });

  it("hubtel supports success/async/error branches", async () => {
    const adapter = getPSPAdapter("hubtel-gh");

    deterministicBucketMock.mockReturnValueOnce(20);
    await expect(adapter.processPayout({
      referenceId: "d",
      amount: 1,
      currency: "GHS",
      recipient: { accountNumber: "1", bankCode: "002" },
    })).resolves.toEqual({ status: "success", reference: "hubtel_abcdef1234567890" });

    deterministicBucketMock.mockReturnValueOnce(60);
    await expect(adapter.processPayout({
      referenceId: "d",
      amount: 1,
      currency: "GHS",
      recipient: { accountNumber: "1", bankCode: "002" },
    })).resolves.toEqual({ status: "async", reference: "hubtel_async_abcdef1234567890" });

    deterministicBucketMock.mockReturnValueOnce(90);
    await expect(adapter.processPayout({
      referenceId: "d",
      amount: 1,
      currency: "GHS",
      recipient: { accountNumber: "1", bankCode: "002" },
    })).resolves.toEqual({ status: "error", reason: "Maintenance window" });

    await expect(adapter.getStatus("ref")).resolves.toBe("pending");
  });

  it("returns available adapters and throws for unknown adapter", () => {
    expect(getAvailableAdapters()).toHaveLength(4);
    expect(() => getPSPAdapter("unknown")).toThrow("Unknown PSP adapter");
  });
});
