import { describe, it, expect } from "vitest";
import { corridorByCurrency, pickProvider } from "@/lib/payouts/catalog";
import type { CreatePayoutRequest } from "@/lib/payouts/types";

function req(currency: "NGN" | "KES" | "GHS", referenceId: string): CreatePayoutRequest {
  return {
    partnerId: "p1",
    referenceId,
    amount: 100,
    currency,
    recipient: {
      accountNumber: "123",
      bankCode: "044",
    },
  };
}

describe("payout catalog", () => {
  it("defines currency to corridor mapping", () => {
    expect(corridorByCurrency.NGN).toBe("NG");
    expect(corridorByCurrency.KES).toBe("KE");
    expect(corridorByCurrency.GHS).toBe("GH");
  });

  it("routes NGN to one of NG providers and sets fallback", () => {
    const routed = pickProvider(req("NGN", "ref-a"));
    expect(["paystack-ng", "flutterwave-ng"]).toContain(routed.primary);
    expect(["paystack-ng", "flutterwave-ng", undefined]).toContain(routed.fallback);
    expect(routed.countryCode).toBe("NG");
  });

  it("routes KES to cellulant with no fallback", () => {
    const routed = pickProvider(req("KES", "ref-b"));
    expect(routed.primary).toBe("cellulant-ke");
    expect(routed.fallback).toBeUndefined();
    expect(routed.countryCode).toBe("KE");
  });

  it("routes GHS to hubtel with no fallback", () => {
    const routed = pickProvider(req("GHS", "ref-c"));
    expect(routed.primary).toBe("hubtel-gh");
    expect(routed.fallback).toBeUndefined();
    expect(routed.countryCode).toBe("GH");
  });
});
