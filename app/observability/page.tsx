"use client";

import { useState } from "react";
import styles from "@/app/page.module.css";

type AlertSeverity = "SEV1" | "SEV2" | "SEV3";
type AlertType = "success" | "warning" | "critical";

interface Alert {
  id: string;
  severity: AlertSeverity;
  type: AlertType;
  title: string;
  message: string;
  timestamp: string;
}

interface AuditLog {
  id: string;
  timestamp: string;
  method: string;
  endpoint: string;
  status: number;
  latency: number;
  partnerId: string;
  requestId: string;
}

function MetricCard({ label, value, unit, status }: { label: string; value: string | number; unit: string; status?: "healthy" | "warning" | "critical" }) {
  return (
    <div className={`${styles.metricCard} ${status ? styles[`metric${status}`] : ""}`}>
      <div className={styles.metricLabel}>{label}</div>
      <div className={styles.metricValue}>{value}</div>
      <div className={styles.metricUnit}>{unit}</div>
    </div>
  );
}

function AlertCard({ alert }: { alert: Alert }) {
  const severity = alert.severity;
  const className = alert.type === "critical" ? styles.alertCritical : alert.type === "warning" ? styles.alertWarning : styles.alertHealthy;
  
  return (
    <div className={`${styles.auditRow} ${className}`}>
      <div className={styles.auditHeader}>
        <span className={styles.auditBadge}>{severity}</span>
        <span className={styles.auditMethod}>{alert.title}</span>
        <span className={styles.auditTime}>{alert.timestamp}</span>
      </div>
      <div className={styles.auditDetails}>{alert.message}</div>
    </div>
  );
}

function AuditLogRow({ log }: { log: AuditLog }) {
  const statusCode = log.status;
  const statusClass = statusCode < 300 ? styles.statusSuccess : statusCode < 400 ? styles.statusInfo : statusCode < 500 ? styles.statusWarning : styles.statusError;

  return (
    <div className={styles.auditRow}>
      <div className={styles.auditHeader}>
        <span className={`${styles.auditStatus} ${statusClass}`}>{statusCode}</span>
        <span className={styles.auditMethod}>{log.method}</span>
        <span className={styles.auditEndpoint}>{log.endpoint}</span>
        <span className={styles.auditLatency}>{log.latency}ms</span>
        <span className={styles.auditTime}>{log.timestamp}</span>
      </div>
      <div className={styles.auditDetails}>
        <span>Partner: {log.partnerId}</span>
        <span>Request ID: {log.requestId}</span>
      </div>
    </div>
  );
}

export default function ObservabilityPage() {
  const [filterEndpoint, setFilterEndpoint] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");

  // Mock API metrics data
  const requestRate = 1250; // requests/min
  const requestRateBreakdown = [
    { endpoint: "POST /payouts", rate: 750, percent: 60 },
    { endpoint: "GET /payouts/{id}", rate: 350, percent: 28 },
    { endpoint: "GET /payouts", rate: 150, percent: 12 },
  ];

  const latencyMetrics = {
    p50: 45,
    p95: 185,
    p99: 650,
  };

  const errorRate = 0.8; // %
  const errors4xx = 0.3; // %
  const errors5xx = 0.5; // %

  const idempotencyHits = 12.5; // %
  const duplicatesPrevented = 4;

  const payoutCreateSuccess = 99.2; // %
  const validationFailures = 0.6; // %

  const rateLimitedRequests = 2; // requests
  const retryRate = 8.2; // %

  const dbLatencyP95 = 45; // ms
  const queuePublishLatency = 25; // ms
  const downstreamTimeouts = 0.1; // %

  // Mock alerts
  const alerts: Alert[] = [
    {
      id: "1",
      severity: "SEV1",
      type: "critical",
      title: "Duplicate Prevention Alert",
      message: "0 duplicate payouts slipping through - idempotency working correctly",
      timestamp: "2026-03-24 14:22:15",
    },
    {
      id: "2",
      severity: "SEV2",
      type: "warning",
      title: "API Error Rate Spike",
      message: "Error rate at 0.8% - monitor connection pool and downstream services",
      timestamp: "2026-03-24 14:20:33",
    },
    {
      id: "3",
      severity: "SEV3",
      type: "warning",
      title: "Validation Failures",
      message: "0.6% of requests failing validation - check client integrations",
      timestamp: "2026-03-24 14:18:42",
    },
  ];

  // Mock audit logs
  const auditLogs: AuditLog[] = [
    {
      id: "1",
      timestamp: "2026-03-24 14:22:45",
      method: "POST",
      endpoint: "/payouts",
      status: 201,
      latency: 120,
      partnerId: "partner_001",
      requestId: "req_abc123def456",
    },
    {
      id: "2",
      timestamp: "2026-03-24 14:22:41",
      method: "GET",
      endpoint: "/payouts/payout_xyz789",
      status: 200,
      latency: 35,
      partnerId: "partner_002",
      requestId: "req_xyz789abc123",
    },
    {
      id: "3",
      timestamp: "2026-03-24 14:22:38",
      method: "POST",
      endpoint: "/payouts",
      status: 400,
      latency: 45,
      partnerId: "partner_001",
      requestId: "req_bad_request_001",
    },
    {
      id: "4",
      timestamp: "2026-03-24 14:22:35",
      method: "POST",
      endpoint: "/payouts",
      status: 201,
      latency: 155,
      partnerId: "partner_003",
      requestId: "req_def456ghi789",
    },
    {
      id: "5",
      timestamp: "2026-03-24 14:22:32",
      method: "GET",
      endpoint: "/payouts",
      status: 200,
      latency: 85,
      partnerId: "partner_002",
      requestId: "req_list_001",
    },
  ];

  const filteredLogs = auditLogs.filter((log) => {
    if (filterEndpoint !== "all" && !log.endpoint.includes(filterEndpoint)) return false;
    if (filterStatus !== "all" && log.status.toString() !== filterStatus) return false;
    return true;
  });

  return (
    <main className={styles.shell}>
      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <h1>API Observability</h1>
          <p>Real-time API metrics, performance, and audit logs</p>
        </div>
      </section>

      {/* Golden Signals - Top Row */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Core Signals</span>
            <h2>Core API Metrics</h2>
          </div>
        </div>

        <div className={styles.metricsGrid}>
          <MetricCard label="Request Rate" value={requestRate} unit="requests/min" status="healthy" />
          <MetricCard label="Latency (p95)" value={latencyMetrics.p95} unit="ms" status="healthy" />
          <MetricCard label="Error Rate" value={errorRate.toFixed(1)} unit="%" status="warning" />
          <MetricCard label="Saturation" value="40%" unit="connection pool" status="healthy" />
        </div>
      </div>

      {/* Request Rate Breakdown */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Request Distribution</span>
            <h2>Traffic by Endpoint</h2>
          </div>
        </div>

        <div className={styles.auditLogs}>
          {requestRateBreakdown.map((item) => (
            <div key={item.endpoint} className={styles.auditRow}>
              <div className={styles.auditHeader}>
                <span className={styles.auditMethod}>{item.endpoint}</span>
                <span className={styles.auditLatency}>{item.rate} req/min</span>
                <span className={styles.auditTime}>{item.percent}% of traffic</span>
              </div>
              <div className={styles.progressBar}>
                <div className={styles.progressFill} style={{ width: `${item.percent}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Latency Percentiles */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Response Time Analysis</span>
            <h2>API Latency Distribution</h2>
          </div>
        </div>

        <div className={styles.metricsGrid}>
          <MetricCard label="p50 Latency" value={latencyMetrics.p50} unit="ms" status="healthy" />
          <MetricCard label="p95 Latency" value={latencyMetrics.p95} unit="ms" status="healthy" />
          <MetricCard label="p99 Latency" value={latencyMetrics.p99} unit="ms" status="warning" />
        </div>
      </div>

      {/* Error Breakdown */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Error Analysis</span>
            <h2>Error Rate Breakdown</h2>
          </div>
        </div>

        <div className={styles.metricsGrid}>
          <MetricCard label="4xx Errors" value={errors4xx.toFixed(1)} unit="%" status="healthy" />
          <MetricCard label="5xx Errors" value={errors5xx.toFixed(1)} unit="%" status="warning" />
          <MetricCard label="Validation Failures" value={validationFailures.toFixed(1)} unit="%" status="warning" />
        </div>
      </div>

      {/* Payments-Specific Metrics */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Payments-Specific</span>
            <h2>Payout API Performance</h2>
          </div>
        </div>

        <div className={styles.metricsGrid}>
          <MetricCard label="Payout Create Success" value={payoutCreateSuccess.toFixed(1)} unit="%" status="healthy" />
          <MetricCard label="Idempotency Hits" value={idempotencyHits.toFixed(1)} unit="%" status="healthy" />
          <MetricCard label="Duplicates Prevented" value={duplicatesPrevented} unit="last 24h" status="healthy" />
        </div>
      </div>

      {/* Retry & Idempotency */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Reliability</span>
            <h2>Retry & Idempotency Behavior</h2>
          </div>
        </div>

        <div className={styles.metricsGrid}>
          <MetricCard label="Retry Rate" value={retryRate.toFixed(1)} unit="%" status="healthy" />
          <MetricCard label="Rate Limited Requests" value={rateLimitedRequests} unit="last 24h" status="healthy" />
        </div>
      </div>

      {/* Dependencies */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Downstream Performance</span>
            <h2>API Dependencies</h2>
          </div>
        </div>

        <div className={styles.metricsGrid}>
          <MetricCard label="DB Latency (p95)" value={dbLatencyP95} unit="ms" status="healthy" />
          <MetricCard label="Queue Publish Latency" value={queuePublishLatency} unit="ms" status="healthy" />
          <MetricCard label="Downstream Timeouts" value={downstreamTimeouts.toFixed(1)} unit="%" status="healthy" />
        </div>
      </div>

      {/* Alerts & SLA */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Active Alerts</span>
            <h2>Alert Status</h2>
          </div>
        </div>

        <div className={styles.auditLogs}>
          {alerts.map((alert) => (
            <AlertCard key={alert.id} alert={alert} />
          ))}
        </div>
      </div>

      {/* Audit Log */}
      <div className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>Request History</span>
            <h2>API Audit Log</h2>
          </div>
          <div className={styles.filterRow} style={{ display: "flex", gap: "12px" }}>
            <select value={filterEndpoint} onChange={(e) => setFilterEndpoint(e.target.value)} className={styles.filterSelect}>
              <option value="all">All Endpoints</option>
              <option value="/payouts">POST /payouts</option>
              <option value="GET /payouts/{id}">GET /payouts/id</option>
              <option value="GET /payouts">GET /payouts</option>
            </select>
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={styles.filterSelect}>
              <option value="all">All Status Codes</option>
              <option value="200">200 OK</option>
              <option value="201">201 Created</option>
              <option value="400">400 Bad Request</option>
              <option value="500">500 Server Error</option>
            </select>
          </div>
        </div>

        <div className={styles.auditLogs}>
          {filteredLogs.map((log) => (
            <AuditLogRow key={log.id} log={log} />
          ))}
        </div>
      </div>
    </main>
  );
}
