import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/middleware/rateLimit";
import {
  createPayoutAsync,
  listPayouts,
  isValidationError,
  isConflictError,
} from "@/lib/payouts/service-db";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const rateCheck = checkRateLimit(request);
  if (!rateCheck.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const payouts = await listPayouts();
    return NextResponse.json(
      {
        payouts,
        summary: {
          total: payouts.length,
          pending: payouts.filter((p) => p.status === "PENDING").length,
          processing: payouts.filter((p) => p.status === "PROCESSING").length,
          success: payouts.filter((p) => p.status === "SUCCESS").length,
          failed: payouts.filter((p) => p.status === "FAILED").length,
          unknown: payouts.filter((p) => p.status === "UNKNOWN").length,
        },
      },
      {
        headers: {
          "x-ratelimit-remaining": String(rateCheck.remaining),
        },
      },
    );
  } catch (error) {
    console.error("GET /payouts error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const rateCheck = checkRateLimit(request);
  if (!rateCheck.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const payload = await request.json();
    const result = await createPayoutAsync(payload, request.headers.get("idempotency-key"));

    return NextResponse.json(result, {
      status: result.created ? 202 : 200,
      headers: {
        "x-idempotent-replay": String(result.idempotentReplay),
        "x-ratelimit-remaining": String(rateCheck.remaining),
      },
    });
  } catch (error) {
    if (isValidationError(error)) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    if (isConflictError(error)) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }

    console.error("POST /payouts error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
