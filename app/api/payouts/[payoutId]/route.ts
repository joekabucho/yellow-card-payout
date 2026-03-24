import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/middleware/rateLimit";
import { getPayoutById, isNotFoundError } from "@/lib/payouts/service-db";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ payoutId: string }> },
) {
  const rateCheck = checkRateLimit(request);
  if (!rateCheck.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const { payoutId } = await context.params;
    const payout = await getPayoutById(payoutId);

    return NextResponse.json(payout, {
      headers: {
        "x-ratelimit-remaining": String(rateCheck.remaining),
      },
    });
  } catch (error) {
    if (isNotFoundError(error)) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }

    console.error("GET /payouts/:id error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
