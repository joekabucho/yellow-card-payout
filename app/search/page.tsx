"use client";

import { useState, useTransition } from "react";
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

export default function SearchPage() {
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResult, setSearchResult] = useState<PayoutRecord | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { data } = useDashboard();

  async function lookupTransaction() {
    const term = searchTerm.trim();
    setSearchError(null);
    setSearchResult(null);

    if (!term) {
      return;
    }

    try {
      const response = await fetch(`/api/payouts/${encodeURIComponent(term)}`, {
        cache: "no-store",
      });

      if (response.ok) {
        const payout = (await response.json()) as PayoutRecord;
        setSearchResult(payout);
        return;
      }
    } catch {
      // Continue with local filtering
    }

    const localMatch = data?.payouts.find((payout) => {
      const haystack = [
        payout.id,
        payout.reference_id,
        payout.partner_id,
        payout.provider_reference,
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(term.toLowerCase());
    });

    if (localMatch) {
      setSearchResult(localMatch);
      return;
    }

    setSearchError("No payout found matching your search");
  }

  return (
    <div>
      <h1>Reconciliation</h1>
      <p className={styles.subtitle}>Reconcile payouts by ID, reference, or partner</p>

      <div className={styles.panel}>
        <div className={styles.searchRow}>
          <input
            className={styles.searchInput}
            placeholder="Search by payout ID, reference ID, partner ID, or provider reference"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                startTransition(() => {
                  void lookupTransaction();
                });
              }
            }}
          />
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              startTransition(() => {
                void lookupTransaction();
              });
            }}
            disabled={isPending}
          >
            Search
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              setSearchTerm("");
              setSearchResult(null);
              setSearchError(null);
            }}
          >
            Clear
          </button>
        </div>

        {searchError ? <p className={styles.error}>{searchError}</p> : null}

        {searchResult ? (
          <article className={styles.payoutCard}>
            <div className={styles.payoutHeader}>
              <div>
                <h3>{searchResult.reference_id}</h3>
                <p>
                  {searchResult.amount} {searchResult.currency} via {searchResult.provider}
                </p>
              </div>
              <span className={`${styles.badge} ${styles[searchResult.status.toLowerCase()]}`}>
                {statusLabel[searchResult.status]}
              </span>
            </div>
            <dl className={styles.metaGrid}>
              <div>
                <dt>Payout ID</dt>
                <dd>{searchResult.id}</dd>
              </div>
              <div>
                <dt>Partner ID</dt>
                <dd>{searchResult.partner_id}</dd>
              </div>
              <div>
                <dt>Provider Reference</dt>
                <dd>{searchResult.provider_reference}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{statusLabel[searchResult.status]}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>{new Date(searchResult.created_at).toLocaleString()}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{new Date(searchResult.updated_at).toLocaleString()}</dd>
              </div>
            </dl>
          </article>
        ) : null}
      </div>
    </div>
  );
}
