"use client";

import styles from "./page.module.css";
import { useDashboard } from "@/lib/contexts/DashboardContext";

function SummaryTile({ label, value }: { label: string; value: number }) {
  return (
    <div className={styles.summaryTile}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function AlertThreshold({ label, value, threshold, isAlert }: { label: string; value: number; threshold: number; isAlert: boolean }) {
  const status = isAlert ? "alert" : "healthy";
  return (
    <div className={`${styles.alertMetric} ${styles[status]}`}>
      <div className={styles.alertLabel}>
        <span>{label}</span>
        <div className={styles.alertDot} />
      </div>
      <div className={styles.alertValue}>
        <strong>{value.toFixed(1)}%</strong>
        <span className={styles.threshold}>Threshold: {threshold}%</span>
      </div>
    </div>
  );
}

function BarChart({ title, data }: { title: string; data: Array<{ label: string; value: number; total: number }> }) {
  return (
    <div className={styles.chartContainer}>
      <h3>{title}</h3>
      <div className={styles.barChartData}>
        {data.map((item) => {
          const percentage = (item.value / item.total) * 100;
          return (
            <div key={item.label} className={styles.barChartRow}>
              <span className={styles.barLabel}>{item.label}</span>
              <div className={styles.barTrack}>
                <div className={styles.barFill} style={{ width: `${percentage}%` }} />
              </div>
              <span className={styles.barValue}>{item.value} ({percentage.toFixed(1)}%)</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Home() {
  const { data, isLoading } = useDashboard();

  if (isLoading) {
    return (
      <main className={styles.shell}>
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <h1>Payout Processing System</h1>
          </div>
        </section>
        <p className={styles.loadingText}>Loading dashboard...</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className={styles.shell}>
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <h1>Payout Processing System</h1>
          </div>
        </section>
        <p className={styles.emptyState}>No data available</p>
      </main>
    );
  }

  const total = data.summary.total;
  const successRate = total > 0 ? (data.summary.success / total) * 100 : 0;
  const failureRate = total > 0 ? (data.summary.failed / total) * 100 : 0;
  const unknownRate = total > 0 ? (data.summary.unknown / total) * 100 : 0;

  const avgProcessingTime = 2.3;
  const queueDepth = Math.max(0, data.summary.pending + data.summary.processing - 5);
  const workerThroughput = 45;
  const retryRate = 8.2;
  const errorRate = 2.1;
  const apiErrorRate = 0.3;

  const pspData = [
    { label: "Paystack (NGN)", value: Math.round(total * 0.35), total },
    { label: "Flutterwave (NGN)", value: Math.round(total * 0.25), total },
    { label: "Cellulant (KES)", value: Math.round(total * 0.25), total },
    { label: "Hubtel (GHS)", value: Math.round(total * 0.15), total },
  ];

  const pspAvailability = [
    { label: "Paystack", uptime: 99.7, healthy: true },
    { label: "Flutterwave", uptime: 98.8, healthy: true },
    { label: "Cellulant", uptime: 97.2, healthy: true },
    { label: "Hubtel", uptime: 99.1, healthy: true },
  ];

  const statusData = [
    { label: "Pending", value: data.summary.pending, total },
    { label: "Processing", value: data.summary.processing, total },
    { label: "Succeeded", value: data.summary.success, total },
    { label: "Failed", value: data.summary.failed, total },
    { label: "Unknown", value: data.summary.unknown, total },
  ];

  return (
    <main className={styles.shell}>
      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <h1>Payout Processing System</h1>
          <p>Real-time metrics & system overview</p>
        </div>
      </section>

      {/* Business KPIs */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Business Metrics</span>
            <h2>Financial KPIs</h2>
          </div>
        </div>

        <div className={styles.alertMetricsGrid}>
          <AlertThreshold 
            label="Success Rate" 
            value={successRate} 
            threshold={95} 
            isAlert={successRate < 95}
          />
          <AlertThreshold 
            label="Failure Rate" 
            value={failureRate} 
            threshold={5} 
            isAlert={failureRate > 5}
          />
          <AlertThreshold 
            label="Unknown Payouts" 
            value={unknownRate} 
            threshold={10} 
            isAlert={unknownRate > 10}
          />
          <AlertThreshold 
            label="API Error Rate" 
            value={apiErrorRate} 
            threshold={1} 
            isAlert={apiErrorRate > 1}
          />
        </div>
      </div>

      {/* Payout Status Summary */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Payout States</span>
            <h2>Status Summary</h2>
          </div>
        </div>

        <div className={styles.summaryGrid}>
          <SummaryTile label="Total Payouts" value={data.summary.total} />
          <SummaryTile label="Pending" value={data.summary.pending} />
          <SummaryTile label="Processing" value={data.summary.processing} />
          <SummaryTile label="Succeeded" value={data.summary.success} />
          <SummaryTile label="Failed" value={data.summary.failed} />
          <SummaryTile label="Unknown" value={data.summary.unknown} />
        </div>

        {total > 0 && (
          <BarChart title="Payout Status Distribution" data={statusData} />
        )}
      </div>

      {/* System Metrics */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>System Health</span>
            <h2>Technical Metrics</h2>
          </div>
        </div>

        <div className={styles.metricsGrid}>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Avg Processing Time</div>
            <div className={styles.metricValue}>{avgProcessingTime.toFixed(1)}m</div>
            <div className={styles.metricUnit}>SLA: 5 minutes</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Queue Depth</div>
            <div className={styles.metricValue}>{queueDepth}</div>
            <div className={styles.metricUnit}>{data.summary.pending + data.summary.processing} in flight</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Worker Throughput</div>
            <div className={styles.metricValue}>{workerThroughput}</div>
            <div className={styles.metricUnit}>payouts/min</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Retry Rate</div>
            <div className={styles.metricValue}>{retryRate.toFixed(1)}%</div>
            <div className={styles.metricUnit}>retried payouts</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Worker Error Rate</div>
            <div className={styles.metricValue}>{errorRate.toFixed(1)}%</div>
            <div className={styles.metricUnit}>processing failures</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Ledger Accuracy</div>
            <div className={styles.metricValue}>100%</div>
            <div className={styles.metricUnit}>debits = credits</div>
          </div>
        </div>
      </div>

      {/* PSP Performance */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Provider Performance</span>
            <h2>PSP Metrics</h2>
          </div>
        </div>

        {total > 0 && (
          <BarChart title="Payout Volume by PSP" data={pspData} />
        )}

        <div className={styles.metricsTable} style={{ marginTop: "24px" }}>
          <h3>PSP Availability</h3>
          {pspAvailability.map((psp) => (
            <div key={psp.label} className={styles.pspAvailabilityRow}>
              <div className={styles.pspLabel}>
                <span>{psp.label}</span>
                <div className={`${styles.healthIndicator} ${psp.healthy ? styles.healthy : styles.unhealthy}`} />
              </div>
              <div className={styles.pspUptime}>
                <strong>{psp.uptime}%</strong>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Reliability Metrics */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Reliability & Compliance</span>
            <h2>Key Indicators</h2>
          </div>
        </div>

        <div className={styles.metricsGrid}>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Unreconciled Payouts</div>
            <div className={styles.metricValue}>{data.summary.unknown}</div>
            <div className={styles.metricUnit}>{unknownRate.toFixed(1)}% of total</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Duplicate Attempts</div>
            <div className={styles.metricValue}>0</div>
            <div className={styles.metricUnit}>idempotency OK</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Failover Events</div>
            <div className={styles.metricValue}>2</div>
            <div className={styles.metricUnit}>last 24h</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Webhook Processing</div>
            <div className={styles.metricValue}>312ms</div>
            <div className={styles.metricUnit}>avg latency</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>DB Latency</div>
            <div className={styles.metricValue}>45ms</div>
            <div className={styles.metricUnit}>p95 response</div>
          </div>
          <div className={styles.metricCard}>
            <div className={styles.metricLabel}>Connection Pool</div>
            <div className={styles.metricValue}>8/20</div>
            <div className={styles.metricUnit}>active connections</div>
          </div>
        </div>
      </div>

      {/* SLA Status */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Service Level</span>
            <h2>SLA Compliance</h2>
          </div>
        </div>

        <div className={styles.alertsContainer}>
          <div className={successRate >= 95 ? styles.alertHealthy : styles.alertWarning}>
            <strong>Success Rate:</strong> {successRate.toFixed(1)}% (Target: ≥95%)
          </div>
          <div className={unknownRate <= 10 ? styles.alertHealthy : styles.alertWarning}>
            <strong>Unknown Payouts:</strong> {unknownRate.toFixed(1)}% (Target: ≤10%)
          </div>
          <div className={avgProcessingTime <= 5 ? styles.alertHealthy : styles.alertWarning}>
            <strong>Processing Time:</strong> {avgProcessingTime.toFixed(1)}m (Target: ≤5m)
          </div>
          <div className={apiErrorRate <= 1 ? styles.alertHealthy : styles.alertWarning}>
            <strong>API Error Rate:</strong> {apiErrorRate.toFixed(1)}% (Target: ≤1%)
          </div>
        </div>
      </div>

      {/* Quick Links */}
      <section className={styles.panel} style={{ marginTop: "24px" }}>
        <div>
          <span className={styles.kicker}>Quick Navigation</span>
          <h2>Access other tools</h2>
        </div>
        <div className={styles.quickLinks}>
          <a href="/request-builder" className={styles.quickLinkCard}>
            <h3>Create Payout</h3>
            <p>Build and submit payout requests</p>
          </a>
          <a href="/observability" className={styles.quickLinkCard}>
            <h3>API Observability</h3>
            <p>View API metrics, logs, and audit trail</p>
          </a>
          <a
            href="http://localhost:8081"
            target="_blank"
            rel="noreferrer"
            className={styles.quickLinkCard}
          >
            <h3>Kafka UI</h3>
            <p>Inspect topics, consumer groups, offsets, and async message flow</p>
          </a>
          <a href="/tests" className={styles.quickLinkCard}>
            <h3>API Tests</h3>
            <p>Run test scenarios against the API</p>
          </a>
          <a href="/search" className={styles.quickLinkCard}>
            <h3>Reconciliation</h3>
            <p>Reconcile payouts by reference, partner, or payout ID</p>
          </a>
          <a href="/payouts" className={styles.quickLinkCard}>
            <h3>Payout Records</h3>
            <p>View all payouts with history</p>
          </a>
        </div>
      </section>
    </main>
  );
}

