import "dotenv/config";
import { getDb } from "./index";
import { posts, profiles, user } from "./schema";

/**
 * Seeds a few sample confessions from demo profiles so a fresh feed isn't
 * empty. Demo users are data-only (no login credentials are created).
 * Usage: bun run db:seed   (after db:migrate, with a real DATABASE_URL)
 */
async function main() {
  if (
    !process.env.DATABASE_URL ||
    process.env.DATABASE_URL.includes("<YOUR_NEON_PASSWORD>")
  ) {
    console.error(
      "DATABASE_URL in .env is still the placeholder — paste the real Neon connection string first.",
    );
    process.exit(1);
  }
  const db = getDb();

  const demoUsers = [
    { id: "seed-user-1", alias: "Secret Admirer #1001" },
    { id: "seed-user-2", alias: "Quiet Poet #2042" },
    { id: "seed-user-3", alias: "Gentle Dreamer #3177" },
  ];
  for (const u of demoUsers) {
    await db
      .insert(user)
      .values({
        id: u.id,
        name: "Anonymous",
        email: `${u.id}@seed.crushconfess.local`,
      })
      .onConflictDoNothing({ target: user.id });
    await db
      .insert(profiles)
      .values({ userId: u.id, alias: u.alias })
      .onConflictDoNothing({ target: profiles.userId });
  }

  const samples = [
    {
      authorId: "seed-user-1",
      targetLabel: "the person who always holds the library door",
      context:
        "You held the door and smiled like it was nothing. It was not nothing. I have rehearsed saying hi about forty times now.",
      category: "college" as const,
    },
    {
      authorId: "seed-user-2",
      targetLabel: "the guy in my morning lecture with the yellow notebook",
      context:
        "You lend your notes to everyone and never make a big deal of it. Kindness like that is rare. Coffee is on me if you ever say yes.",
      category: "school" as const,
    },
    {
      authorId: "seed-user-3",
      targetLabel: "the barista who remembers everyone's order",
      context:
        "You remembered my usual after one visit. I have been finding excuses to come back ever since. No rush — just wanted you to know.",
      category: "work" as const,
    },
  ];
  for (const s of samples) {
    await db.insert(posts).values(s);
  }
  console.log(`Seeded ${samples.length} sample confessions.`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
