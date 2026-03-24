import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPool = {
  query: vi.fn(),
};

const getPSPAdapterMock = vi.hoisted(() => vi.fn());
const updatePayoutStatusMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db/client", () => ({
  getPool: () => mockPool,
}));

vi.mock("@/lib/psp/adapters", () => ({
  getPSPAdapter: getPSPAdapterMock,
}));

vi.mock("@/lib/payouts/service-db", () => ({
  updatePayoutStatus: updatePayoutStatusMock,
}));

import { runReconciliationJob, startReconciliationScheduler } from "@/lib/queue/reconciliation";

describe("reconciliation", () => {
  beforeEach(() => {
    mockPool.query.mockReset();
    getPSPAdapterMock.mockReset();
    updatePayoutStatusMock.mockReset();
  });

  it("handles no uncertain payouts", async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [] });

    await expect(runReconciliationJob()).resolves.toBeUndefined();
    expect(mockPool.query).toHaveBeenCalledTimes(1);
  });

  it("processes success, failed, pending and unknown statuses", async () => {
    const rows = [
      { id: "po_s", provider: "paystack-ng", provider_reference: "r1" },
      { id: "po_f", provider: "paystack-ng", provider_reference: "r2" },
      { id: "po_p", provider: "paystack-ng", provider_reference: "r3" },
      { id: "po_u", provider: "paystack-ng", provider_reference: "r4" },
    ];

    mockPool.query
      .mockResolvedValueOnce({ rows })
      .mockResolvedValueOnce({ rows: [] });

    let index = 0;
    getPSPAdapterMock.mockImplementation(() => ({
      getStatus: vi.fn(async () => {
        const values = ["success", "failed", "pending", "unknown"] as const;
        const value = values[index];
        index += 1;
        return value;
      }),
    }));

    await runReconciliationJob();

    expect(updatePayoutStatusMock).toHaveBeenCalledWith(
      "po_s",
      "SUCCESS",
      "Reconciliation confirmed paystack-ng settled",
    );
    expect(mockPool.query).toHaveBeenCalledWith(
      "UPDATE payouts SET last_error = $1 WHERE id = $2",
      ["Reconciliation confirmed failure", "po_f"],
    );
    expect(updatePayoutStatusMock).toHaveBeenCalledWith(
      "po_f",
      "FAILED",
      "Reconciliation confirmed paystack-ng failed",
    );
  });

  it("continues processing when a payout reconciliation throws", async () => {
    mockPool.query.mockResolvedValueOnce({
      rows: [{ id: "po_e", provider: "paystack-ng", provider_reference: "r1" }],
    });

    getPSPAdapterMock.mockImplementation(() => ({
      getStatus: vi.fn(async () => {
        throw new Error("psp error");
      }),
    }));

    await expect(runReconciliationJob()).resolves.toBeUndefined();
    expect(updatePayoutStatusMock).not.toHaveBeenCalled();
  });

  it("starts reconciliation scheduler at 5-minute interval", async () => {
    mockPool.query.mockResolvedValue({ rows: [] });

    const setIntervalSpy = vi.spyOn(globalThis, "setInterval").mockImplementation((fn: TimerHandler) => {
      if (typeof fn === "function") {
        void fn();
      }
      return 1 as unknown as NodeJS.Timeout;
    });

    await startReconciliationScheduler();

    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(setIntervalSpy.mock.calls[0][1]).toBe(5 * 60 * 1000);

    setIntervalSpy.mockRestore();
  });

  it("scheduler catches reconciliation errors", async () => {
    mockPool.query.mockRejectedValueOnce(new Error("db down"));

    const setIntervalSpy = vi.spyOn(globalThis, "setInterval").mockImplementation((fn: TimerHandler) => {
      if (typeof fn === "function") {
        void fn();
      }
      return 1 as unknown as NodeJS.Timeout;
    });

    await expect(startReconciliationScheduler()).resolves.toBeUndefined();

    setIntervalSpy.mockRestore();
  });
});
