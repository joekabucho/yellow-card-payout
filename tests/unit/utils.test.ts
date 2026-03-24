import { describe, it, expect } from "vitest";
import {
  stableStringify,
  fingerprint,
  deterministicBucket,
  nowIso,
  createPayoutId,
  createProviderReference,
} from "@/lib/payouts/utils";

describe("payout utils", () => {
  it("stableStringify sorts object keys deterministically", () => {
    const value = {
      z: 1,
      a: { y: 2, b: [3, { k: "v" }] },
    };

    expect(stableStringify(value)).toBe('{"a":{"b":[3,{"k":"v"}],"y":2},"z":1}');
  });

  it("fingerprint is deterministic", () => {
    const payload = { b: 2, a: 1 };
    expect(fingerprint(payload)).toBe(fingerprint({ a: 1, b: 2 }));
  });

  it("deterministicBucket respects modulo", () => {
    const value = deterministicBucket("seed", 7);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(7);
  });

  it("nowIso returns valid ISO string", () => {
    const value = nowIso();
    expect(new Date(value).toISOString()).toBe(value);
  });

  it("createPayoutId returns po_ prefix with no dashes", () => {
    const id = createPayoutId();
    expect(id.startsWith("po_")).toBe(true);
    expect(id.includes("-")).toBe(false);
  });

  it("createProviderReference uses provider and deterministic suffix", () => {
    const ref = createProviderReference("paystack-ng", "po_abc");
    expect(ref.startsWith("paystack-ng-")).toBe(true);
    expect(ref.length).toBeGreaterThan("paystack-ng-".length);
  });
});
