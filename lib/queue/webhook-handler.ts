import { getPool } from "@/lib/db/client";
import { publishEvent, TOPICS } from "@/lib/queue/kafka";
import { getPayoutById, updatePayoutStatus, type PayoutRecord } from "@/lib/payouts/service-db";

interface WebhookPayload {
  provider: string;
  providerReference: string;
  externalEventId: string;
  status: "SUCCESS" | "FAILED" | "PENDING";
  reason?: string;
}

export async function processWebhook(
  payload: WebhookPayload,
): Promise<{ received: boolean; idempotent?: boolean; payoutId?: string; payout?: PayoutRecord }> {
  const pool = getPool();

  try {
    const check = await pool.query(
      "SELECT * FROM webhook_events WHERE external_event_id = $1",
      [payload.externalEventId],
    );

    if (check.rows.length > 0) {
      console.log("Webhook event already processed, returning cached result");
      const existing = check.rows[0];
      return {
        received: true,
        idempotent: true,
        payoutId: existing.payout_id,
      };
    }

    const payoutResult = await pool.query(
      "SELECT id FROM payouts WHERE provider_reference = $1",
      [payload.providerReference],
    );

    if (payoutResult.rows.length === 0) {
      throw new Error(`Provider reference ${payload.providerReference} not found`);
    }

    const payoutId = payoutResult.rows[0].id;
    const payout = await getPayoutById(payoutId);

    if (payout.provider !== payload.provider) {
      throw new Error("Webhook provider does not match payout provider");
    }

    const eventId = `${payload.provider}_${payload.externalEventId}_${Date.now()}`;

    await pool.query(
      `INSERT INTO webhook_events (id, payout_id, provider, external_event_id, status, reason)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        eventId,
        payoutId,
        payload.provider,
        payload.externalEventId,
        payload.status,
        payload.reason || null,
      ],
    );

    await pool.query(
      "UPDATE payouts SET webhook_received_at = CURRENT_TIMESTAMP WHERE id = $1",
      [payoutId],
    );

    if (payload.status === "SUCCESS") {
      await updatePayoutStatus(payoutId, "SUCCESS", 
        `${payload.provider} webhook confirmed settlement`);
      await publishEvent(TOPICS.PAYOUT_COMPLETED, [
        {
          key: payoutId,
          value: JSON.stringify({
            payoutId,
            provider: payload.provider,
            status: "SUCCESS",
            source: "webhook",
            externalEventId: payload.externalEventId,
          }),
        },
      ]);
    } else if (payload.status === "FAILED") {
      const reason = payload.reason || "PSP webhook reported failure";
      const ppool = getPool();
      await ppool.query("UPDATE payouts SET last_error = $1 WHERE id = $2", [reason, payoutId]);
      await updatePayoutStatus(payoutId, "FAILED", reason);
      await publishEvent(TOPICS.PAYOUT_FAILED, [
        {
          key: payoutId,
          value: JSON.stringify({
            payoutId,
            provider: payload.provider,
            reason,
            source: "webhook",
            externalEventId: payload.externalEventId,
          }),
        },
      ]);
    } else if (payload.status === "PENDING") {
      await updatePayoutStatus(payoutId, "UNKNOWN", 
        `${payload.provider} webhook: still pending`);
    }

    const updated = await getPayoutById(payoutId);

    return {
      received: true,
      idempotent: false,
      payout: updated,
    };
  } catch (error) {
    console.error("Webhook processing error:", error);
    throw error;
  }
}
