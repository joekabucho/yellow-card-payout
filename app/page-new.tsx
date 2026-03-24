"use client";

import { useDashboard } from "@/lib/contexts/DashboardContext";
import styles from "./page.module.css";

function SummaryTile({ label, value }: { label: string; value: number }) {
  return (
    <div className={styles.summaryTile}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export default function Dashboard() {
  const { data, isLoading } = useDashboard();

  return (
    <div className={styles.dashboardPage}>
      <h1>Dashboard</h1>
      <p className={styles.subtitle}>Real-time payout processing overview</p>

      {isLoading ? (
        <div className={styles.loading}>Loading...</div>
      ) : data ? (
        <div className={styles.summaryGrid}>
          <SummaryTile label="Total" value={data.summary.total} />
          <SummaryTile label="Pending" value={data.summary.pending} />
          <SummaryTile label="Processing" value={data.summary.processing} />
          <SummaryTile label="Succeeded" value={data.summary.success} />
          <SummaryTile label="Failed" value={data.summary.failed} />
          <SummaryTile label="Unknown" value={data.summary.unknown} />
        </div>
      ) : null}
    </div>
  );
}
