import type { NextRequest } from "next/server";

interface Request extends NextRequest {
  clientIp?: string;
}

const clientLimiters = new Map<
  string,
  { count: number; resetAt: number }
>();

export function getRateLimiter(): (req: Request) => boolean {
  const windowMs =
    Number(process.env.RATE_LIMIT_WINDOW_MS) || 60000;
  const maxRequests =
    Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 100;

  return (req: Request) => {
    const ip = req.headers.get("x-forwarded-for") || "unknown";
    const now = Date.now();

    let limiter = clientLimiters.get(ip);

    if (!limiter || now > limiter.resetAt) {
      limiter = { count: 1, resetAt: now + windowMs };
      clientLimiters.set(ip, limiter);
      return true;
    }

    limiter.count++;

    if (limiter.count > maxRequests) {
      return false;
    }

    return true;
  };
}

export function checkRateLimit(req: NextRequest): { allowed: boolean; remaining: number } {
  const ip = req.headers.get("x-forwarded-for") || "unknown";
  const windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60000;
  const maxRequests = Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 100;
  const now = Date.now();

  let limiter = clientLimiters.get(ip);

  if (!limiter || now > limiter.resetAt) {
    limiter = { count: 1, resetAt: now + windowMs };
    clientLimiters.set(ip, limiter);
    return { allowed: true, remaining: maxRequests - 1 };
  }

  limiter.count++;
  const remaining = Math.max(0, maxRequests - limiter.count);

  return {
    allowed: limiter.count <= maxRequests,
    remaining,
  };
}
