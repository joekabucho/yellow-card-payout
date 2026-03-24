"use client";

import { useEffect, useState } from "react";
import type { PayoutRecord } from "@/lib/payouts/service-db";
import { useDashboard } from "@/lib/contexts/DashboardContext";
import styles from "@/app/page.module.css";

const statusLabel: Record<string, string> = {
  PENDING: "Pending",
  PROCESSING: "Processing",
  SUCCESS: "Succeeded",
  FAILED: "Failed",
  UNKNOWN: "Unknown",
};

type PayoutStatus = "ALL" | "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "UNKNOWN";

interface PayoutWithHistory extends PayoutRecord {
  history?: Array<{
    id: string;
    status: string;
    created_at: string;
    details?: string;
  }>;
  showHistory?: boolean;
}

function PayoutTimeline({ payout }: { payout: PayoutWithHistory }) {
  const [showHistory, setShowHistory] = useState(false);

  return (
    <article className={styles.payoutCard}>
      <div className={styles.payoutHeader}>
        <div>
          <h3>{payout.reference_id}</h3>
          <p>
            {payout.amount} {payout.currency} via {payout.provider}
          </p>
        </div>
        <span className={`${styles.badge} ${styles[payout.status.toLowerCase()]}`}>
          {statusLabel[payout.status]}
        </span>
      </div>

      <dl className={styles.metaGrid}>
        <div>
          <dt>Payout ID</dt>
          <dd>{payout.id}</dd>
        </div>
        <div>
          <dt>Partner ID</dt>
          <dd>{payout.partner_id}</dd>
        </div>
        <div>
          <dt>Provider Reference</dt>
          <dd>{payout.provider_reference}</dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{new Date(payout.created_at).toLocaleString()}</dd>
        </div>
      </dl>

      {payout.history && payout.history.length > 0 ? (
        <div className={styles.historySection}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setShowHistory(!showHistory)}
          >
            {showHistory ? "Hide" : "Show"} History ({payout.history.length})
          </button>

          {showHistory ? (
            <div className={styles.timeline}>
              {payout.history.map((event) => (
                <div key={event.id} className={styles.timelineEvent}>
                  <div className={styles.timelineMarker} />
                  <div className={styles.timelineContent}>
                    <strong>{event.status}</strong>
                    <p>{new Date(event.created_at).toLocaleString()}</p>
                    {event.details ? <p className={styles.details}>{event.details}</p> : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export default function PayoutsPage() {
  const { data, isLoading, refresh } = useDashboard();
  const [statusFilter, setStatusFilter] = useState<PayoutStatus>("ALL");

  const payouts = data?.payouts || [];
  const hasInFlightPayouts = payouts.some((payout) =>
    ["PENDING", "PROCESSING", "UNKNOWN"].includes(payout.status),
  );

  useEffect(() => {
    if (!hasInFlightPayouts) {
      return;
    }

    const interval = window.setInterval(() => {
      void refresh();
    }, 5000);

    return () => window.clearInterval(interval);
  }, [hasInFlightPayouts, refresh]);

  const filteredPayouts =
    statusFilter === "ALL" ? payouts : payouts.filter((p) => p.status === statusFilter);

  return (
    <div>
      <h1>Payouts</h1>
      <p className={styles.subtitle}>View all payouts and their transaction history</p>

      <div className={styles.panel}>
        <div className={styles.filterRow}>
          <button type="button" className={styles.secondaryButton} onClick={() => void refresh()}>
            Refresh now
          </button>
          {(["ALL", "PENDING", "PROCESSING", "SUCCESS", "FAILED", "UNKNOWN"] as PayoutStatus[]).map(
            (status) => (
              <button
                key={status}
                type="button"
                className={`${styles.secondaryButton} ${
                  statusFilter === status ? styles.activFilter : ""
                }`}
                onClick={() => setStatusFilter(status)}
              >
                {status === "ALL" ? "All" : statusLabel[status]}
              </button>
            )
          )}
        </div>

        {isLoading ? (
          <p className={styles.loadingText}>Loading payouts...</p>
        ) : filteredPayouts.length > 0 ? (
          <div className={styles.payoutsContainer}>
            {filteredPayouts.map((payout) => (
              <PayoutTimeline
                key={payout.id}
                payout={{
                  ...payout,
                  showHistory: false,
                }}
              />
            ))}
          </div>
        ) : (
          <p className={styles.emptyState}>
            No payouts found for status: {statusFilter === "ALL" ? "filtering" : statusLabel[statusFilter]}
          </p>
        )}
      </div>
    </div>
  );
}
