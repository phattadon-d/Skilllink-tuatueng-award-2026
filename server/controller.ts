import { Router } from "express";
import { HttpError, json } from "./http.ts";
import { z } from "zod";
import type { BrowserBallot, EventState, Person, PublicScores, Score } from "../lib/contracts.ts";
import {
  clearCookie, employee, issueBrowser, issueCookie, limitAttempts, organizerUnlocked, passwordMatches,
  readBrowser, readCookie, requireOrganizer,
} from "./auth.ts";
import { database } from "./db.ts";
import { organizerTransaction } from "./management.ts";
import { photoData, removePhoto, savePhoto, thumbnail } from "./photos.ts";
import { validate } from "./validation.ts";

const id = z.number().int().min(1).max(50);
const roundId = z.number().int().positive().max(2_147_483_647);
const voteInput = z.object({ roundId, answer: id, opening: z.uuid() });
const revision = z.string().regex(/^\d{1,10}$/);
const roundAction = z.discriminatedUnion("action", [
  z.object({ roundId, action: z.literal("open") }),
  z.object({ roundId, action: z.literal("close"), opening: z.uuid() }),
  z.object({ roundId, action: z.literal("reset"), revision }),
  z.object({ roundId, action: z.literal("delete"), revision }),
]);
const publicName = { id: true, firstName: true, lastName: true } as const;

export const awardsRouter = Router();

awardsRouter.post("/auth/identify", json(async (req, res) => {
  const input: unknown = req.body;
  const { empCode } = validate(z.object({ empCode: z.string().trim().min(1).max(80) }), input);
  const forwarded = process.env.VERCEL === "1" ? req.get("x-vercel-forwarded-for") : undefined;
  await limitAttempts("identify", forwarded ?? req.ip ?? "unknown", 160);
  clearCookie(res, "confirm");
  const person = await database().user.findUnique({
    where: { empCode, active: true }, select: { ...publicName, sessionVersion: true },
  });
  if (!person) throw new HttpError(404, "UNKNOWN_CODE");
  const { sessionVersion, ...name } = person;
  await issueCookie(res, "confirm", person.id, sessionVersion);
  return name;
}, 201));

awardsRouter.post("/auth/confirm", json(async (req, res) => {
  const input: unknown = req.body;
  const { personId } = validate(z.object({ personId: id }), input);
  const pending = await readCookie(req, "confirm");
  const person = pending?.id === personId &&
    await database().user.findUnique({ where: { id: pending.id, active: true, sessionVersion: pending.version } });
  if (!person) throw new HttpError(401, "CONFIRM_REQUIRED");
  clearCookie(res, "confirm");
  clearCookie(res, "organizer");
  await issueCookie(res, "employee", person.id, person.sessionVersion);
  return { ok: true };
}, 201));

awardsRouter.post("/auth/logout", json(async (_req, res) => {
  clearCookie(res, "confirm");
  clearCookie(res, "organizer");
  clearCookie(res, "employee");
  return { ok: true };
}, 201));

awardsRouter.post("/admin/unlock", json(async (req, res) => {
  const input: unknown = req.body;
  const { user, session } = await employee(req);
  if (user.role !== "organizer") throw new HttpError(403, "ADMIN_REQUIRED");
  const { password } = validate(z.object({ password: z.string().min(1).max(256) }), input);
  await limitAttempts("organizer", String(user.id), 15);
  if (!passwordMatches(password)) throw new HttpError(403, "WRONG_PASSWORD");
  await issueCookie(res, "organizer", user.id, user.sessionVersion, session.session);
  return { ok: true };
}, 201));

awardsRouter.get("/state", json(async (req): Promise<EventState> => {
  const { user, session } = await employee(req);
  const [event] = await database().$queryRaw<Omit<EventState, "viewer" | "organizer">[]>`
    WITH totals AS (
      SELECT qid, answer AS id, count(*)::int AS count
      FROM vote_point GROUP BY qid, answer
    ), ranked AS (
      SELECT *, rank() OVER (PARTITION BY qid ORDER BY count DESC)::int AS rank FROM totals
    ), scores AS (
      SELECT qid, sum(count)::int AS total, jsonb_agg(
        jsonb_build_object('id', id, 'count', count, 'rank', rank) ORDER BY count DESC, id
      ) AS scores FROM ranked GROUP BY qid
    ), round_counts AS (
      SELECT event_id, count(*)::int AS total FROM question GROUP BY event_id
    ), rounds AS (
      SELECT q.qid AS id, (row_number() OVER (PARTITION BY q.event_id ORDER BY q.round_order))::int AS "order",
        q.question_name AS name, q.question_description AS description,
        q.status, q.opening, q.xmin::text AS revision, COALESCE(qu.vote_yet, false) AS voted,
        COALESCE(s.total, 0) AS total, COALESCE(s.scores, '[]'::jsonb) AS scores,
        e.event_name AS "eventName", rc.total AS "roundCount", e.is_current
      FROM question q
      JOIN event e USING (event_id)
      JOIN round_counts rc USING (event_id)
      LEFT JOIN question_user qu ON qu.qid = q.qid AND qu.user_id = ${user.id}::int
      LEFT JOIN scores s ON s.qid = q.qid
    )
    SELECT
      (SELECT count(*)::int FROM "user" u WHERE u.active AND u.is_candidate) AS participants,
      (SELECT jsonb_build_object('id', event_id, 'name', event_name) FROM event WHERE is_current) AS "currentEvent",
      (SELECT md5(COALESCE(jsonb_agg(jsonb_build_array(user_id, first_name, last_name, nickname, photo_path, active)
        ORDER BY user_id)::text, '')) FROM "user") AS "rosterVersion",
      COALESCE((SELECT jsonb_agg(to_jsonb(r) - 'is_current' ORDER BY r."order")
        FROM rounds r WHERE r.is_current), '[]'::jsonb) AS rounds,
      COALESCE((SELECT jsonb_agg(to_jsonb(r) - 'is_current' ORDER BY r."eventName", r."order")
        FROM rounds r WHERE NOT r.is_current AND r.status = 'closed'), '[]'::jsonb) AS "pastRounds"
  `;
  return { ...event, viewer: { id: user.id, firstName: user.firstName, lastName: user.lastName,
      role: user.role as EventState["viewer"]["role"] },
    organizer: await organizerUnlocked(req, user, session.session) };
}));

awardsRouter.get("/roster", json(async (req) => {
  await employee(req);
  const rows = await database().user.findMany({
    select: { ...publicName, nickname: true, photoPath: true, active: true },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  });
  return Promise.all(rows.map(async ({ photoPath, ...person }) => ({ ...person, photo: await photoData(photoPath) })));
}));

awardsRouter.get("/voting", json(async (req, res): Promise<{ ballot: BrowserBallot | null }> => {
  const browser = await readBrowser(req) ?? await issueBrowser(res);
  const [round] = await database().$queryRaw<BrowserBallot[]>`
    SELECT q.qid AS id, positions."order", q.question_name AS name,
      q.question_description AS description, q.opening, e.event_name AS "eventName",
      positions."roundCount",
      EXISTS (SELECT 1 FROM question_browser qb WHERE qb.qid = q.qid AND qb.browser_id = ${browser}::uuid) AS voted,
      (SELECT md5(COALESCE(jsonb_agg(jsonb_build_array(user_id, first_name, last_name, nickname, photo_path)
        ORDER BY user_id)::text, '')) FROM "user" WHERE active AND is_candidate) AS "rosterVersion"
    FROM question q JOIN event e USING (event_id)
    CROSS JOIN LATERAL (
      SELECT (count(*) FILTER (WHERE eq.round_order <= q.round_order))::int AS "order",
        count(*)::int AS "roundCount" FROM question eq WHERE eq.event_id = q.event_id
    ) positions
    WHERE q.status = 'open' AND e.is_current
  `;
  return { ballot: round ?? null };
}));

awardsRouter.get("/voting/roster", json(async (req) => {
  if (!await readBrowser(req)) throw new HttpError(401, "BROWSER_REQUIRED");
  const rows = await database().$queryRaw<(Person & { nickname: string | null; photoPath: string | null })[]>`
    SELECT user_id AS id, first_name AS "firstName", last_name AS "lastName", nickname, photo_path AS "photoPath"
    FROM "user"
    WHERE active AND is_candidate AND EXISTS (
      SELECT 1 FROM question q JOIN event e USING (event_id) WHERE q.status = 'open' AND e.is_current
    )
    ORDER BY first_name, last_name, user_id
  `;
  return Promise.all(rows.map(async ({ photoPath, ...person }) => ({ ...person, photo: await photoData(photoPath) })));
}));

awardsRouter.get("/scores/live", json(async (req): Promise<{ live: PublicScores | null }> => {
  const knownPortraits = req.query.portraits;
  const [snapshot] = await database().$queryRaw<{
    id: number; order: number; name: string; eventName: string; roundCount: number; portraitVersion: string;
    rows: (Person & Score & { photoPath: string | null })[];
  }[]>`
    SELECT q.qid AS id, positions."order", q.question_name AS name,
      e.event_name AS "eventName", positions."roundCount",
      COALESCE(r.rows, '[]'::jsonb) AS rows, md5(COALESCE(r.portraits::text, '')) AS "portraitVersion"
    FROM question q
    JOIN event e USING (event_id)
    CROSS JOIN LATERAL (
      SELECT (count(*) FILTER (WHERE eq.round_order <= q.round_order))::int AS "order",
        count(*)::int AS "roundCount" FROM question eq WHERE eq.event_id = q.event_id
    ) positions
    CROSS JOIN LATERAL (
      SELECT jsonb_agg(to_jsonb(s) ORDER BY s.count DESC, s.id) AS rows,
        jsonb_agg(jsonb_build_array(s.id, s."firstName", s."lastName", s."photoPath") ORDER BY s.id) AS portraits
      FROM (
        SELECT u.user_id AS id, u.first_name AS "firstName", u.last_name AS "lastName", u.photo_path AS "photoPath",
          count(*)::int AS count, rank() OVER (ORDER BY count(*) DESC)::int AS rank
        FROM vote_point v JOIN "user" u ON u.user_id = v.answer
        WHERE v.qid = q.qid GROUP BY u.user_id
      ) s
    ) r
    WHERE q.status = 'open' AND e.is_current
  `;
  if (!snapshot) return { live: null };

  const { id, order, name, eventName, roundCount, portraitVersion, rows } = snapshot;
  const scores = rows.map(({ id, count, rank }) => ({ id, count, rank }));
  return { live: {
    round: { id, order, name, eventName, roundCount, status: "open",
      total: scores.reduce((total, score) => total + score.count, 0), scores },
    portraitVersion,
    people: knownPortraits === portraitVersion ? null :
      await Promise.all(rows.map(async ({ id, firstName, lastName, photoPath }) => ({
        id, firstName, lastName, photo: await photoData(photoPath),
      }))),
  } };
}));

awardsRouter.post("/vote", json(async (req) => {
  const input: unknown = req.body;
  const browser = await readBrowser(req);
  if (!browser) throw new HttpError(401, "BROWSER_REQUIRED");
  const vote = validate(voteInput, input);
  const [{ result }] = await database().$queryRaw<{ result: string }[]>`
    SELECT cast_browser_vote(${browser}::uuid, ${vote.roundId}::int, ${vote.answer}::int, ${vote.opening}::uuid) AS result
  `;
  if (result === "ACCEPTED") return { ok: true };
  if (result === "INVALID_CANDIDATE") throw new HttpError(400, result);
  throw new HttpError(409, result);
}, 201));

awardsRouter.post("/admin/round", json(async (req) => {
  const input: unknown = req.body;
  const organizer = await requireOrganizer(req);
  const action = validate(roundAction, input);
  const opening = action.action === "close" ? action.opening : null;
  const result = await organizerTransaction(organizer, async (tx) => {
    const [current] = await tx.$queryRaw<{ status: string; revision: string }[]>`
      SELECT q.status, q.xmin::text AS revision FROM question q
      JOIN event e USING (event_id) WHERE q.qid = ${action.roundId}::int AND e.is_current
    `;
    if (!current) return "UNKNOWN_ROUND";
    if (action.action === "reset" || action.action === "delete") {
      if (action.action === "reset" && current.status === "waiting") return "OK";
      if (current.revision !== action.revision) return "ROUND_CHANGED";

      const where = { qid: action.roundId };
      await tx.votePoint.deleteMany({ where });
      await tx.questionUser.deleteMany({ where });
      await tx.questionBrowser.deleteMany({ where });
      if (action.action === "delete") {
        await tx.question.delete({ where: { id: action.roundId } });
      } else {
        await tx.question.update({
          where: { id: action.roundId },
          data: { status: "waiting", opening: null },
        });
      }
      return "OK";
    }
    const [row] = await tx.$queryRaw<{ result: string }[]>`
      SELECT change_round(${action.roundId}::int, ${action.action}, ${opening}::uuid) AS result
    `;
    return row.result;
  });
  if (result === "OK") return { ok: true };
  if (result === "UNKNOWN_ROUND") throw new HttpError(404, result);
  throw new HttpError(409, result);
}, 201));

awardsRouter.put("/admin/photo/:id", json(async (req) => {
  const input: unknown = req.body;
  const rawId = req.params.id;
  await requireOrganizer(req);
  const personId = validate(id, Number(rawId));
  if (!Buffer.isBuffer(input) || !input.length) throw new HttpError(400, "INVALID_IMAGE");
  const db = database();
  if (!await db.user.findUnique({ where: { id: personId }, select: { id: true } })) {
    throw new HttpError(404, "UNKNOWN_EMPLOYEE");
  }
  const image = await thumbnail(input).catch(() => null);
  if (!image) throw new HttpError(400, "INVALID_IMAGE");
  const path = await savePhoto(image);
  let oldPath: string | null;
  try {
    oldPath = await db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ photo_path: string | null }[]>`
        SELECT photo_path FROM "user" WHERE user_id = ${personId}::int FOR UPDATE
      `;
      await tx.user.update({ where: { id: personId }, data: { photoPath: path } });
      return row.photo_path;
    });
  } catch (error) {
    // A connection can fail after committing. Retain the new blob if the outcome is uncertain.
    const record = await db.user.findUnique({ where: { id: personId }, select: { photoPath: true } })
      .catch(() => undefined);
    if (record !== undefined && record?.photoPath !== path) await removePhoto(path).catch(() => {});
    if (record?.photoPath === path) return { ok: true };
    throw error;
  }
  if (oldPath) await removePhoto(oldPath).catch(() => {});
  return { ok: true };
}));
