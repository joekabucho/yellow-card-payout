import { getConsumer, publishEvent, TOPICS } from "@/lib/queue/kafka";
import { processWebhook } from "@/lib/queue/webhook-handler";
import { getPayoutById, updatePayoutStatus, incrementRetryCount } from "@/lib/payouts/service-db";
import { getPSPAdapter } from "@/lib/psp/adapters";
import type { PSPPayoutRequest } from "@/lib/psp/types";
import { deterministicBucket } from "@/lib/payouts/utils";

const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 3000, 9000]; // exponential backoff

function scheduleSimulatedWebhook(args: {
  payoutId: string;
  provider: string;
  providerReference: string;
}): void {
  const { payoutId, provider, providerReference } = args;
  const eventId = `sim-${providerReference}`;
  const bucket = deterministicBucket(`${providerReference}:webhook-final-status`);
  const delay = 4000 + deterministicBucket(`${providerReference}:webhook-delay`, 4000);
  const finalStatus = bucket < 78 ? "SUCCESS" : "FAILED";
  const reason = finalStatus === "FAILED" ? `${provider} async settlement rejected by PSP` : undefined;

  setTimeout(() => {
    processWebhook({
      provider,
      providerReference,
      externalEventId: eventId,
      status: finalStatus,
      reason,
    })
      .then(() => {
        console.log(
          `Simulated webhook applied for ${payoutId}: ${finalStatus} (${providerReference})`,
        );
      })
      .catch((error) => {
        console.error(`Failed to process simulated webhook for ${payoutId}:`, error);
      });
  }, delay);

  console.log(
    `Scheduled simulated ${finalStatus} webhook for ${payoutId} in ${delay}ms (${providerReference})`,
  );
}

export async function recoverInFlightPayouts(): Promise<void> {
  const { getPool } = await import("@/lib/db/client");
  const pool = getPool();

  const pendingResult = await pool.query(
    `SELECT id, provider
     FROM payouts
     WHERE status IN ('PENDING', 'PROCESSING')
       AND provider_reference LIKE 'pending-%'
     ORDER BY created_at ASC
     LIMIT 100`,
  );

  for (const payout of pendingResult.rows) {
    console.log(`Recovering queued payout ${payout.id}`);
    await publishEvent(TOPICS.PAYOUT_CREATED, [
      {
        key: `recover-${payout.id}`,
        value: JSON.stringify({
          payoutId: payout.id,
          provider: payout.provider,
        }),
      },
    ]);
  }

  const unknownResult = await pool.query(
    `SELECT p.id, p.provider, p.provider_reference
     FROM payouts p
     LEFT JOIN webhook_events w ON w.payout_id = p.id
     WHERE p.status = 'UNKNOWN'
       AND p.async_flow = TRUE
       AND w.payout_id IS NULL
     ORDER BY p.updated_at DESC
     LIMIT 100`,
  );

  for (const payout of unknownResult.rows) {
    scheduleSimulatedWebhook({
      payoutId: payout.id,
      provider: payout.provider,
      providerReference: payout.provider_reference,
    });
  }

  console.log(
    `Recovered ${pendingResult.rows.length} queued payout(s) and ${unknownResult.rows.length} async payout(s)`,
  );
}

export async function processPayoutCreated(message: {
  payoutId: string;
  provider: string;
  fallbackProvider?: string;
}): Promise<void> {
  const { payoutId, provider, fallbackProvider } = message;

  try {
    const payout = await getPayoutById(payoutId);

    await updatePayoutStatus(payoutId, "PROCESSING", `Routing to ${provider}`);

    const adapter = getPSPAdapter(provider);

    const pspRequest: PSPPayoutRequest = {
      referenceId: payout.reference_id,
      amount: payout.amount,
      currency: payout.currency,
      recipient: {
        accountNumber: payout.recipient_account_number,
        bankCode: payout.recipient_bank_code,
        accountName: payout.recipient_account_name,
      },
    };

    const outcome = await adapter.processPayout(pspRequest);

    if (outcome.status === "success") {
      const providerRef = outcome.reference;
      const { getPool } = await import("@/lib/db/client");
      const pool = getPool();
      await pool.query(
        "UPDATE payouts SET provider_reference = $1 WHERE id = $2",
        [providerRef, payoutId],
      );

      await updatePayoutStatus(payoutId, "SUCCESS", `${provider} completed synchronously`);
      await publishEvent(TOPICS.PAYOUT_COMPLETED, [
        {
          key: payoutId,
          value: JSON.stringify({ payoutId, provider, status: "SUCCESS" }),
        },
      ]);
      return;
    }

    if (outcome.status === "async") {
      const providerRef = outcome.reference;
      const { getPool } = await import("@/lib/db/client");
      const pool = getPool();
      await pool.query(
        "UPDATE payouts SET provider_reference = $1, async_flow = true WHERE id = $2",
        [providerRef, payoutId],
      );

      await updatePayoutStatus(payoutId, "UNKNOWN", `${provider} accepted asynchronously`);
      scheduleSimulatedWebhook({
        payoutId,
        provider,
        providerReference: providerRef,
      });
      console.log(
        `Payout ${payoutId} awaiting webhook from ${provider} (ref: ${providerRef})`,
      );
      return;
    }

    if (outcome.status === "failed") {
      const { getPool } = await import("@/lib/db/client");
      const pool = getPool();
      await pool.query("UPDATE payouts SET last_error = $1 WHERE id = $2", [
        outcome.reason,
        payoutId,
      ]);

      if (fallbackProvider && payout.retry_count < 1) {
        await incrementRetryCount(payoutId);
        await updatePayoutStatus(payoutId, "PROCESSING", `${provider} failed, trying ${fallbackProvider}`);

        await publishEvent(TOPICS.PAYOUT_CREATED, [
          {
            key: `${payoutId}-retry`,
            value: JSON.stringify({
              payoutId,
              provider: fallbackProvider,
              fallbackProvider: undefined,
            }),
          },
        ]);
        return;
      }

      await updatePayoutStatus(payoutId, "FAILED", `${provider} rejected: ${outcome.reason}`);
      await publishEvent(TOPICS.PAYOUT_FAILED, [
        {
          key: payoutId,
          value: JSON.stringify({ payoutId, provider, reason: outcome.reason }),
        },
      ]);
      return;
    }

    if (outcome.status === "error") {
      if (payout.retry_count < MAX_RETRIES) {
        const delay = RETRY_DELAYS[payout.retry_count] || 10000;
        await incrementRetryCount(payoutId);

        console.log(`Scheduling retry for ${payoutId} in ${delay}ms`);
        setTimeout(() => {
          publishEvent(TOPICS.PAYOUT_CREATED, [
            {
              key: `${payoutId}-retry-${payout.retry_count + 1}`,
              value: JSON.stringify({
                payoutId,
                provider,
                fallbackProvider,
              }),
            },
          ]).catch((err) => console.error("Failed to publish retry event:", err));
        }, delay);

        await updatePayoutStatus(
          payoutId,
          "PROCESSING",
          `${provider} error, will retry (attempt ${payout.retry_count + 1}/${MAX_RETRIES})`,
        );
        return;
      }

      const { getPool } = await import("@/lib/db/client");
      const pool = getPool();
      await pool.query("UPDATE payouts SET last_error = $1 WHERE id = $2", [
        `Max retries exceeded: ${outcome.reason}`,
        payoutId,
      ]);

      await updatePayoutStatus(
        payoutId,
        "FAILED",
        `Max retries exceeded after ${MAX_RETRIES} attempts`,
      );
      await publishEvent(TOPICS.PAYOUT_FAILED, [
        {
          key: payoutId,
          value: JSON.stringify({
            payoutId,
            provider,
            reason: `Max retries: ${outcome.reason}`,
          }),
        },
      ]);
    }
  } catch (error) {
    console.error(`Error processing payout ${payoutId}:`, error);
    throw error;
  }
}

export async function startPayoutWorker(): Promise<void> {
  const consumer = await getConsumer("payout-processing-worker");

  await recoverInFlightPayouts();

  await consumer.subscribe({ topic: TOPICS.PAYOUT_CREATED, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) {
        console.warn("Received empty message");
        return;
      }

      try {
        const payload = JSON.parse(message.value.toString());
        console.log(`Processing payout event:`, payload);
        await processPayoutCreated(payload);
      } catch (error) {
        console.error("Failed to process message:", error);
        throw error;
      }
    },
  });

  console.log("✓ Payout worker started");
}

if (require.main === module) {
  startPayoutWorker().catch((error) => {
    console.error("Worker error:", error);
    process.exit(1);
  });
}
