import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * Server-only database handle (lazy singleton).
 *
 * NEVER import this from a screen/component — only from API routes
 * (app/api/**+api.ts), lib/auth.ts, and node scripts (migrate/seed).
 * DATABASE_URL comes from .env (see README — the value in .env is a
 * placeholder until the owner pastes the real Neon connection string).
 */
let cached: NodePgDatabase<typeof schema> | undefined;

export function getDb(): NodePgDatabase<typeof schema> {
  if (!cached) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error(
        "DATABASE_URL is not set. Copy .env from the project root and paste the real Neon connection string (see README).",
      );
    }
    const pool = new Pool({ connectionString, max: 5 });
    cached = drizzle(pool, { schema });
  }
  return cached;
}

export { schema };
