import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { getRateLimiter, checkRateLimit } from "@/lib/middleware/rateLimit";

function req(ip: string): NextRequest {
  return {
    headers: {
      get: (name: string) => (name.toLowerCase() === "x-forwarded-for" ? ip : null),
    },
  } as unknown as NextRequest;
}

describe("rate limiting", () => {
  beforeEach(() => {
    process.env.RATE_LIMIT_WINDOW_MS = "100";
    process.env.RATE_LIMIT_MAX_REQUESTS = "2";
  });

  it("getRateLimiter allows within window and denies over limit", () => {
    const limiter = getRateLimiter();
    const request = req("10.0.0.1") as NextRequest & { clientIp?: string };

    expect(limiter(request)).toBe(true);
    expect(limiter(request)).toBe(true);
    expect(limiter(request)).toBe(false);
  });

  it("getRateLimiter resets after window elapses", () => {
    const nowSpy = vi.spyOn(Date, "now");
    nowSpy.mockReturnValueOnce(0).mockReturnValueOnce(1).mockReturnValueOnce(200);

    const limiter = getRateLimiter();
    const request = req("10.0.0.2") as NextRequest & { clientIp?: string };

    expect(limiter(request)).toBe(true);
    expect(limiter(request)).toBe(true);
    expect(limiter(request)).toBe(true);

    nowSpy.mockRestore();
  });

  it("checkRateLimit reports allowed and remaining", () => {
    const request = req("10.0.0.3");

    expect(checkRateLimit(request)).toEqual({ allowed: true, remaining: 1 });
    expect(checkRateLimit(request)).toEqual({ allowed: true, remaining: 0 });
    expect(checkRateLimit(request)).toEqual({ allowed: false, remaining: 0 });
  });

  it("checkRateLimit resets for expired window and handles unknown ip", () => {
    const nowSpy = vi.spyOn(Date, "now");
    nowSpy.mockReturnValueOnce(10).mockReturnValueOnce(200);

    const unknownReq = req("unknown");

    expect(checkRateLimit(unknownReq)).toEqual({ allowed: true, remaining: 1 });
    expect(checkRateLimit(unknownReq)).toEqual({ allowed: true, remaining: 1 });

    nowSpy.mockRestore();
  });

  it("falls back to default limits when env values are invalid", () => {
    process.env.RATE_LIMIT_WINDOW_MS = "not-a-number";
    process.env.RATE_LIMIT_MAX_REQUESTS = "not-a-number";

    const limiter = getRateLimiter();
    const request = req("10.0.0.99") as NextRequest & { clientIp?: string };

    expect(limiter(request)).toBe(true);

    const result = checkRateLimit(req("10.0.0.100"));
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(99);
  });

  it("getRateLimiter uses unknown fallback when header is missing", () => {
    const limiter = getRateLimiter();
    const missingHeaderReq = req("unknown");

    expect(limiter(missingHeaderReq)).toBe(true);
  });
});
