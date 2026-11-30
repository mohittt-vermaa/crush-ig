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

/** The transaction handle handed to a `db.transaction()` callback. */
export type DbTx = Parameters<Parameters<NodePgDatabase<typeof schema>["transaction"]>[0]>[0];

/**
 * Anything the query helpers can run against: the root database or a
 * transaction. Lets lib functions (e.g. lib/conversations) be called
 * inside a transaction without casts.
 */
export type DbLike = NodePgDatabase<typeof schema> | DbTx;
