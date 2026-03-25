import { Pool, Client } from "pg";

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL || "postgresql://yellowcard:password@postgres:5432/yellowcard",
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    });

    pool.on("error", (err) => {
      console.error("Unexpected error on idle client", err);
    });
  }

  return pool;
}

export async function initializeDatabase(): Promise<void> {
  const client = new Client({
    connectionString:
      process.env.DATABASE_URL ||
        "postgresql://yellowcard:password@postgres:5432/yellowcard",
  });

  try {
    await client.connect();
    console.log("✓ Connected to database");
    await client.end();
  } catch (error) {
    console.error("✗ Failed to connect to database:", error);
    throw error;
  }
}

export async function runMigrations(): Promise<void> {
  const client = getPool();

  const migrations = [
    `
    CREATE TABLE IF NOT EXISTS payouts (
      id TEXT PRIMARY KEY,
      partner_id TEXT NOT NULL,
      reference_id TEXT NOT NULL,
      amount NUMERIC(12, 2) NOT NULL,
      currency TEXT NOT NULL,
      recipient_account_number TEXT NOT NULL,
      recipient_bank_code TEXT NOT NULL,
      recipient_account_name TEXT,
      country_code TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_reference TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      idempotency_key TEXT NOT NULL UNIQUE,
      request_fingerprint TEXT NOT NULL,
      async_flow BOOLEAN DEFAULT FALSE,
      retry_count INT DEFAULT 0,
      last_error TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      webhook_received_at TIMESTAMP WITH TIME ZONE,
      UNIQUE (partner_id, reference_id)
    );
    CREATE INDEX IF NOT EXISTS idx_payouts_status ON payouts(status);
    CREATE INDEX IF NOT EXISTS idx_payouts_provider_reference ON payouts(provider_reference);
    CREATE INDEX IF NOT EXISTS idx_payouts_created_at ON payouts(created_at DESC);
    `,
    `
    CREATE TABLE IF NOT EXISTS payout_history (
      id SERIAL PRIMARY KEY,
      payout_id TEXT NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_payout_history_payout_id ON payout_history(payout_id);
    `,
    `
    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      payout_id TEXT NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      external_event_id TEXT NOT NULL,
      status TEXT NOT NULL,
      reason TEXT,
      processed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (provider, external_event_id)
    );
    CREATE INDEX IF NOT EXISTS idx_webhook_events_payout_id ON webhook_events(payout_id);
    `,
  ];

  for (const migration of migrations) {
    try {
      await client.query(migration);
      console.log("✓ Migration executed");
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes("already exists") === false
      ) {
        console.error("Migration error:", error);
      }
    }
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
