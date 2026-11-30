import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

/**
 * Runs the generated SQL migrations in ./drizzle against DATABASE_URL.
 * Usage: bun run db:migrate   (after pasting the real Neon URL into .env)
 */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url || url.includes("<YOUR_NEON_PASSWORD>")) {
    console.error(
      "DATABASE_URL in .env is still the placeholder. Paste the full connection string copied from your Neon dashboard (project CrushConfess) into .env first.",
    );
    process.exit(1);
  }
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./drizzle" });
  await pool.end();
  console.log("Migrations applied successfully.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
