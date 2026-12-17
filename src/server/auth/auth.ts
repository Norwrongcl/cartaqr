// Sesiones de servidor y CSRF. Reutilizado de MyHub (cookie __Host-, HttpOnly, SameSite=Lax, CSRF por encabezado).
import { AppError, type Actor, type Env, type Role, iso, newId, randomToken, sha256, timingSafeEqual } from "../core";
import { normalizeEmail } from "../../shared/normalize";

const SESSION_TTL_MS = 14 * 24 * 3600 * 1000;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  restaurant_id: string | null;
}

export function cookieName(url: URL) {
  return url.protocol === "https:" ? "__Host-cartaqr_sid" : "cartaqr_sid";
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export function sessionCookie(url: URL, token: string, maxAgeSec: number) {
  const secure = url.protocol === "https:";
  return `${cookieName(url)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? "; Secure" : ""}`;
}

export function userActor(u: SessionUser): Actor {
  return { type: "user", id: u.id, label: u.name || u.email, role: u.role, restaurantId: u.restaurant_id };
}

export async function createSession(db: D1Database, user: { id: string; restaurant_id: string | null }, userAgent: string | null, now = new Date()) {
  const token = randomToken(32);
  const csrf = randomToken(24);
  await db.batch([
    db.prepare(`INSERT INTO sessions (id, user_id, csrf_token, user_agent, created_at, expires_at) VALUES (?,?,?,?,?,?)`)
      .bind(await sha256(token), user.id, csrf, (userAgent ?? "").slice(0, 200), iso(now), iso(new Date(now.getTime() + SESSION_TTL_MS))),
    db.prepare(`UPDATE users SET last_login_at = ? WHERE id = ?`).bind(iso(now), user.id),
    db.prepare(`INSERT INTO audit_events (id, restaurant_id, actor_type, actor_id, entity_type, entity_id, action, changes, created_at)
      VALUES (?, ?, 'user', ?, 'session', NULL, 'login', '{}', ?)`).bind(newId("aud"), user.restaurant_id, user.id, iso(now)),
  ]);
  return { token, csrf, maxAge: SESSION_TTL_MS / 1000 };
}

export async function getSession(db: D1Database, req: Request, url: URL, now = new Date()) {
  const token = readCookie(req, cookieName(url));
  if (!token || token.length > 100) return null;
  const row = await db
    .prepare(`SELECT s.id AS sid, s.csrf_token, u.id, u.email, u.name, u.role, u.restaurant_id FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.active = 1`)
    .bind(await sha256(token), iso(now))
    .first<{ sid: string; csrf_token: string } & SessionUser>();
  if (!row) return null;
  return { sid: row.sid, csrf: row.csrf_token, user: { id: row.id, email: row.email, name: row.name, role: row.role, restaurant_id: row.restaurant_id } as SessionUser };
}

export async function revokeSession(db: D1Database, sid: string, now = new Date()) {
  await db.prepare(`UPDATE sessions SET revoked_at = ? WHERE id = ?`).bind(iso(now), sid).run();
}

/** Escrituras web: Origin igual al host y X-CSRF-Token igual al de la sesión (además de SameSite=Lax). */
export function checkCsrf(req: Request, url: URL, sessionCsrf: string) {
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) throw new AppError("FORBIDDEN", "Origen no permitido");
  const header = req.headers.get("x-csrf-token") ?? "";
  if (!header || !timingSafeEqual(header, sessionCsrf)) throw new AppError("FORBIDDEN", "Token CSRF inválido; recarga la página");
}

/** Solo desarrollo local (DEV_LOGIN=true en localhost): entra como administrador de TrustTech (Premium) o como el dueño existente. */
export async function devLoginUser(env: Env, emailRaw: string, now = new Date()): Promise<SessionUser | null> {
  const email = normalizeEmail(emailRaw);
  if (!email) return null;
  const existing = await env.DB.prepare(`SELECT id, email, name, role, restaurant_id, active FROM users WHERE email = ?`).bind(email).first<SessionUser & { active: number }>();
  if (existing) return existing.active ? existing : null;
  const admins = (env.ADMIN_EMAILS ?? "").split(",").map((e) => normalizeEmail(e)).filter(Boolean);
  if (env.EDITION !== "premium" || !admins.includes(email)) return null;
  const id = newId("usr");
  await env.DB.prepare(`INSERT INTO users (id, email, name, role, active, created_at, updated_at) VALUES (?,?,?, 'superadmin', 1, ?, ?)`)
    .bind(id, email, email.split("@")[0], iso(now), iso(now)).run();
  return { id, email, name: email.split("@")[0], role: "superadmin", restaurant_id: null };
}
