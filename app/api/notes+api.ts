import { and, desc, eq, gt, inArray, notInArray } from "drizzle-orm";
import { z } from "zod";
import {
  blockedPeerIds,
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { follows, notes, profiles } from "../../lib/db/schema";
import { rateLimit } from "../../lib/rate-limit";
import { assertSafeContent } from "../../lib/safety";

const NOTE_TTL_MS = 24 * 60 * 60 * 1000;

const createNoteSchema = z.object({
  text: z.string().trim().min(1).max(60),
});

interface NoteView {
  id: string;
  text: string;
  createdAt: string;
  expiresAt: string;
  authorAlias: string;
  authorAvatarUrl: string | null;
  isMine: boolean;
}

/**
 * GET /api/notes — my active note (if any) plus the active notes of
 * people I follow, newest first. Expired notes are never returned.
 * Aliases only.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();
    const blocked = await blockedPeerIds(user.id);

    const followees = await db
      .select({ followeeId: follows.followeeId })
      .from(follows)
      .where(eq(follows.followerId, user.id));
    const authorIds = [
      user.id,
      ...followees
        .map((f) => f.followeeId)
        .filter((id) => !blocked.includes(id)),
    ];

    const rows = await db
      .select({
        note: notes,
        authorAlias: profiles.alias,
        authorAvatarUrl: profiles.avatarUrl,
      })
      .from(notes)
      .innerJoin(profiles, eq(profiles.userId, notes.userId))
      .where(
        and(
          gt(notes.expiresAt, new Date()),
          inArray(notes.userId, authorIds),
          blocked.length ? notInArray(notes.userId, blocked) : undefined,
        ),
      )
      .orderBy(desc(notes.createdAt))
      // Hard cap (re-audit 3.2): one note per followed user, so 100
      // covers any realistic follow graph without an unbounded read.
      .limit(100);

    const views: NoteView[] = rows.map((r) => ({
      id: r.note.id,
      text: r.note.text,
      createdAt: r.note.createdAt.toISOString(),
      expiresAt: r.note.expiresAt.toISOString(),
      authorAlias: r.authorAlias,
      authorAvatarUrl: r.authorAvatarUrl ?? null,
      isMine: r.note.userId === user.id,
    }));

    return Response.json({
      mine: views.find((v) => v.isMine) ?? null,
      notes: views.filter((v) => !v.isMine),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * POST /api/notes — set my note for the next 24 hours. One active note
 * per user: posting replaces the previous note (unique user_id +
 * upsert). Safety-screened, max 60 chars.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    if (!(await rateLimit(`note:${user.id}`, 20, 60 * 60 * 1000))) {
      return jsonError(429, "You're changing your note too often — try again in a bit.");
    }

    const body = createNoteSchema.parse(await request.json());
    assertSafeContent(body.text, "Your note");

    const now = new Date();
    const db = getDb();
    const [note] = await db
      .insert(notes)
      .values({
        userId: user.id,
        text: body.text,
        createdAt: now,
        expiresAt: new Date(now.getTime() + NOTE_TTL_MS),
      })
      .onConflictDoUpdate({
        target: notes.userId,
        set: {
          text: body.text,
          createdAt: now,
          expiresAt: new Date(now.getTime() + NOTE_TTL_MS),
        },
      })
      .returning();

    return Response.json(
      {
        note: {
          id: note.id,
          text: note.text,
          createdAt: note.createdAt.toISOString(),
          expiresAt: note.expiresAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

/** DELETE /api/notes — remove my note right away. */
export async function DELETE(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();
    await db.delete(notes).where(eq(notes.userId, user.id));
    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
