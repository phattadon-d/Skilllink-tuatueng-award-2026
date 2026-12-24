import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { parse, serialize } from "cookie";
import type { Request, Response } from "express";
import { jwtVerify, SignJWT } from "jose";
import { organizerPasswordMinLength } from "../lib/contracts.ts";
import { database } from "./db.ts";
import { HttpError } from "./http.ts";

type Purpose = "confirm" | "employee" | "organizer";
const ttl: Record<Purpose, number> = { confirm: 300, employee: 43_200, organizer: 43_200 };
const browserTtl = 365 * 24 * 60 * 60;
const secure = process.env.VERCEL === "1";

function cookieName(purpose: Purpose | "browser") {
  return `${secure ? "__Host-" : ""}luled-${purpose}`;
}

function secret() {
  const key = new TextEncoder().encode(process.env.SESSION_SECRET);
  if (key.length < 32) throw new Error("SESSION_SECRET must be at least 32 bytes");
  return key;
}

function setCookie(res: Response, purpose: Purpose | "browser", value: string, maxAge: number) {
  res.append("Set-Cookie", serialize(cookieName(purpose), value, {
    httpOnly: true, secure, sameSite: purpose === "browser" ? "lax" : "strict", path: "/", maxAge,
  }));
}

export function clearCookie(res: Response, purpose: Purpose) {
  setCookie(res, purpose, "", 0);
}

export async function issueCookie(res: Response, purpose: Purpose, id: number, version: number, session = randomUUID() as string) {
  const token = await new SignJWT({ session, version })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("new-year-luled")
    .setAudience(purpose)
    .setSubject(String(id))
    .setExpirationTime(`${ttl[purpose]}s`)
    .sign(secret());
  setCookie(res, purpose, token, ttl[purpose]);
}

async function readToken(req: Request, purpose: Purpose | "browser") {
  const token = parse(req.headers.cookie ?? "")[cookieName(purpose)];
  if (!token) return null;
  const key = secret();
  try {
    const { payload } = await jwtVerify(token, key, {
      issuer: "new-year-luled", audience: purpose, algorithms: ["HS256"],
    });
    return payload;
  } catch {
    return null;
  }
}

export async function readCookie(req: Request, purpose: Purpose) {
  const payload = await readToken(req, purpose);
  const id = Number(payload?.sub);
  if (Number.isInteger(id) && id >= 1 && id <= 50 && typeof payload?.session === "string") {
    return { id, session: payload.session, version: typeof payload.version === "number" ? payload.version : 0 };
  }
  return null;
}

export async function readBrowser(req: Request) {
  return (await readToken(req, "browser"))?.sub ?? null;
}

export async function issueBrowser(res: Response) {
  const id = randomUUID();
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("new-year-luled")
    .setAudience("browser")
    .setSubject(id)
    .setExpirationTime(`${browserTtl}s`)
    .sign(secret());
  setCookie(res, "browser", token, browserTtl);
  return id;
}

const profile = { id: true, firstName: true, lastName: true, role: true, active: true, sessionVersion: true } as const;

export async function employee(req: Request) {
  const session = await readCookie(req, "employee");
  if (!session) throw new HttpError(401, "AUTH_REQUIRED");
  const user = await database().user.findUnique({ where: { id: session.id }, select: profile });
  if (!user?.active || user.sessionVersion !== session.version) throw new HttpError(401, "AUTH_REQUIRED");
  return { user, session };
}

export async function organizerUnlocked(req: Request, user: { id: number; role: string; sessionVersion: number }, session: string) {
  if (user.role !== "organizer") return false;
  const admin = await readCookie(req, "organizer");
  return admin?.id === user.id && admin.session === session && admin.version === user.sessionVersion;
}

export async function requireOrganizer(req: Request) {
  const { user, session } = await employee(req);
  if (!await organizerUnlocked(req, user, session.session)) throw new HttpError(403, "ADMIN_REQUIRED");
  return user;
}

export function passwordMatches(password: string) {
  const expected = process.env.ORGANIZER_PASSWORD;
  if (!expected || expected.length < organizerPasswordMinLength) {
    throw new Error(`ORGANIZER_PASSWORD must be at least ${organizerPasswordMinLength} characters`);
  }
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(expected), digest(password));
}

export async function limitAttempts(scope: string, subject: string, max: number) {
  const [{ attempts }] = await database().$queryRaw<{ attempts: number }[]>`
    INSERT INTO auth_attempt (scope, subject, window_start, attempts)
    VALUES (${scope}, ${subject}, date_bin('5 minutes', now(), '2000-01-01'::timestamptz), 1)
    ON CONFLICT (scope, subject, window_start) DO UPDATE SET attempts = auth_attempt.attempts + 1
    RETURNING attempts
  `;
  if (attempts > max) throw new HttpError(429, "TOO_MANY_ATTEMPTS");
}
