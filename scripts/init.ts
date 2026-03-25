#!/usr/bin/env node

/**
 * Initialize the Yellowcard payout service with Postgres and Kafka
 * Usage: npx ts-node scripts/init.ts
 */

import "dotenv/config";
import { initializeDatabase, runMigrations, closePool } from "@/lib/db/client";

async function main() {
  try {
    console.log(" Initializing Yellowcard Payout Service...\n");

    console.log(" Setting up database...");
    await initializeDatabase();

    console.log("Running migrations...");
    await runMigrations();

    console.log("\n Database initialized successfully!");
    console.log(" Migrations complete.");
    console.log("\n Environment variables loaded from .env");
    console.log("   DATABASE_URL:", process.env.DATABASE_URL);
    console.log("   KAFKA_BROKERS:", process.env.KAFKA_BROKERS);

    console.log("\n Next steps:");
    console.log("   1. Start the dev server: npm run dev");
    console.log("   2. Start the worker: npm run worker");
    console.log("   3. Start reconciliation: npm run reconciliation");

    await closePool();
    process.exit(0);
  } catch (error) {
    console.error("\n Initialization failed:", error);
    process.exit(1);
  }
}

main();
