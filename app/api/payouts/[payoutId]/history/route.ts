import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/middleware/rateLimit";
import { getPayoutHistory } from "@/lib/payouts/service-db";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ payoutId: string }> },
) {
  const rateCheck = checkRateLimit(request);
  if (!rateCheck.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const { payoutId } = await context.params;
  const history = await getPayoutHistory(payoutId);

  return NextResponse.json(history, {
    headers: { "x-ratelimit-remaining": String(rateCheck.remaining) },
  });
}
