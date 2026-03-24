import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/middleware/rateLimit";
import { processWebhook } from "@/lib/queue/webhook-handler";

export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ provider: string }> },
) {
  const rateCheck = checkRateLimit(request);
  if (!rateCheck.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const { provider } = await context.params;
    const payload = await request.json();

    const result = await processWebhook({
      provider,
      providerReference: String(payload.providerReference || ""),
      externalEventId: String(payload.externalEventId || ""),
      status: payload.status,
      reason: payload.reason ? String(payload.reason) : undefined,
    });

    return NextResponse.json(result, {
      status: 200,
      headers: {
        "x-ratelimit-remaining": String(rateCheck.remaining),
      },
    });
  } catch (error) {
    console.error("POST /webhooks/psp/:provider error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Webhook processing failed" },
      { status: 400 },
    );
  }
}
