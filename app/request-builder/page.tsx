"use client";

import { useState, useTransition } from "react";
import type { CreatePayoutRequest } from "@/lib/payouts/types";
import { useDashboard } from "@/lib/contexts/DashboardContext";
import type { PayoutRecord } from "@/lib/payouts/service-db";
import styles from "@/app/page.module.css";

const initialForm: CreatePayoutRequest = {
  partnerId: "assessment-partner",
  amount: 100,
  currency: "NGN",
  recipient: {
    accountNumber: "1234567890",
    bankCode: "044",
    accountName: "Ada Lovelace",
  },
  referenceId: "partner-unique-id",
};

export default function RequestBuilderPage() {
  const [form, setForm] = useState<CreatePayoutRequest>(initialForm);
  const [latestResult, setLatestResult] = useState<{
    payout: PayoutRecord;
    created: boolean;
    idempotentReplay: boolean;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { refresh } = useDashboard();

  async function submitPayout() {
    setErrorMessage(null);
    const response = await fetch("/api/payouts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(form),
    });

    const payload = await response.json();
    if (!response.ok) {
      setErrorMessage(payload.error || "Request failed");
      return;
    }

    setLatestResult(payload);
    await refresh();
  }

  function applyScenario(kind: "default" | "async" | "timeout") {
    if (kind === "default") {
      setForm(initialForm);
      return;
    }

    if (kind === "async") {
      setForm({
        partnerId: "assessment-partner",
        amount: 650,
        currency: "NGN",
        recipient: {
          accountNumber: "2034567890",
          bankCode: "058",
          accountName: "Grace Hopper",
        },
        referenceId: "async-resolution-demo",
      });
      return;
    }

    setForm({
      partnerId: "assessment-partner",
      amount: 880,
      currency: "KES",
      recipient: {
        accountNumber: "99887766",
        bankCode: "001",
        accountName: "Kiptoo Arap",
      },
      referenceId: "timeout-reconciliation-demo",
    });
  }

  return (
    <div>
      <h1>Create Payout</h1>
      <p className={styles.subtitle}>Send payments through the system</p>

      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Request Builder</span>
            <h2>New Payout</h2>
          </div>
          <div className={styles.actions}>
            <button type="button" onClick={() => applyScenario("default")}>
              Default
            </button>
            <button type="button" onClick={() => applyScenario("async")}>
              Async demo
            </button>
            <button type="button" onClick={() => applyScenario("timeout")}>
              Timeout demo
            </button>
          </div>
        </div>

        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(() => {
              void submitPayout();
            });
          }}
        >
          <label>
            <span>Partner ID</span>
            <input
              value={form.partnerId}
              onChange={(e) => setForm({ ...form, partnerId: e.target.value })}
            />
          </label>

          <label>
            <span>Reference ID</span>
            <input
              value={form.referenceId}
              onChange={(e) => setForm({ ...form, referenceId: e.target.value })}
            />
          </label>

          <label>
            <span>Amount</span>
            <input
              type="number"
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: parseFloat(e.target.value) })}
            />
          </label>

          <label>
            <span>Currency</span>
            <select
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value as "NGN" | "KES" | "GHS" })}
            >
              <option value="NGN">NGN</option>
              <option value="KES">KES</option>
              <option value="GHS">GHS</option>
            </select>
          </label>

          <label>
            <span>Account Number</span>
            <input
              value={form.recipient.accountNumber}
              onChange={(e) =>
                setForm({
                  ...form,
                  recipient: { ...form.recipient, accountNumber: e.target.value },
                })
              }
            />
          </label>

          <label>
            <span>Bank Code</span>
            <input
              value={form.recipient.bankCode}
              onChange={(e) =>
                setForm({
                  ...form,
                  recipient: { ...form.recipient, bankCode: e.target.value },
                })
              }
            />
          </label>

          <label>
            <span>Account Name</span>
            <input
              value={form.recipient.accountName}
              onChange={(e) =>
                setForm({
                  ...form,
                  recipient: { ...form.recipient, accountName: e.target.value },
                })
              }
            />
          </label>

          <button type="submit" disabled={isPending}>
            {isPending ? "Submitting..." : "Create Payout"}
          </button>
        </form>

        {errorMessage && <p className={styles.error}>{errorMessage}</p>}

        {latestResult ? (
          <div className={styles.resultCard}>
            <h3>Response</h3>
            <dl className={styles.metaGrid}>
              <div>
                <dt>Payout ID</dt>
                <dd>{latestResult.payout.id}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{latestResult.payout.status}</dd>
              </div>
              <div>
                <dt>Created (replay?)</dt>
                <dd>{latestResult.created ? "Yes" : "No (idempotent)"}</dd>
              </div>
              <div>
                <dt>Provider</dt>
                <dd>{latestResult.payout.provider}</dd>
              </div>
            </dl>
          </div>
        ) : null}
      </div>
    </div>
  );
}
