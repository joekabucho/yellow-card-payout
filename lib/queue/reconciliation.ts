import { getPool } from "@/lib/db/client";
import { getPSPAdapter } from "@/lib/psp/adapters";
import { updatePayoutStatus } from "@/lib/payouts/service-db";

export async function runReconciliationJob(): Promise<void> {
  const pool = getPool();

  console.log("Starting reconciliation job...");

  const uncertain = await pool.query(
    `SELECT * FROM payouts WHERE status = 'UNKNOWN' 
     AND updated_at < NOW() - INTERVAL '10 minutes'
     LIMIT 50`,
  );

  for (const payout of uncertain.rows) {
    try {
      console.log(`Reconciling payout ${payout.id}`);

      const adapter = getPSPAdapter(payout.provider);
      const status = await adapter.getStatus(payout.provider_reference);

      if (status === "success") {
        await updatePayoutStatus(payout.id, "SUCCESS", 
          `Reconciliation confirmed ${payout.provider} settled`);
      } else if (status === "failed") {
        await pool.query("UPDATE payouts SET last_error = $1 WHERE id = $2", [
          "Reconciliation confirmed failure",
          payout.id,
        ]);
        await updatePayoutStatus(payout.id, "FAILED", 
          `Reconciliation confirmed ${payout.provider} failed`);
      } else if (status === "pending") {
        console.log(`Payout ${payout.id} still pending with ${payout.provider}`);
      } else {
        console.log(`Payout ${payout.id} status unknown from ${payout.provider}`);
      }
    } catch (error) {
      console.error(`Failed to reconcile payout ${payout.id}:`, error);
    }
  }

  console.log(`Reconciliation job completed. Processed ${uncertain.rows.length} payouts.`);
}

export async function startReconciliationScheduler(): Promise<void> {
  const intervalMs = 5 * 60 * 1000; // Run every 5 minutes

  console.log(`Starting reconciliation scheduler (interval: ${intervalMs}ms)`);

  setInterval(async () => {
    try {
      await runReconciliationJob();
    } catch (error) {
      console.error("Reconciliation job error:", error);
    }
  }, intervalMs);
}

/* c8 ignore start */
if (require.main === module) {
  startReconciliationScheduler().catch((error) => {
    console.error("Scheduler error:", error);
    process.exit(1);
  });
}
/* c8 ignore stop */
