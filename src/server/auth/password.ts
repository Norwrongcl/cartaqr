// Contraseñas sin que el servidor las vea (reutilizado de MyHub): el navegador deriva una prueba con PBKDF2
// (600.000 iteraciones) y el servidor guarda HMAC(pepper, sal:prueba). Cabe en los 10 ms de CPU de Workers Free.
import { z } from "zod";
import { AppError, type Ctx, type Env, auditStmt, base64url, edition, iso, newId, randomToken, sha256, timingSafeEqual } from "../core";
import { KDF_ITERATIONS, PROOF_RE, SALT_RE } from "../../shared/password";
import { normalizeEmail } from "../../shared/normalize";
import { slugify } from "../../shared/menu";
import type { SessionUser } from "./auth";

const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const LIMITS = { emailIp: 5, email: 25, ip: 40, setup: 8, signup: 10 } as const;
const TOKEN_TTL_H = 72;

export const emailSchema = z.string().trim().max(254).transform((s) => normalizeEmail(s) ?? "").pipe(z.email({ message: "Correo inválido" }));
export const proofSchema = z.string().regex(PROOF_RE, "Prueba inválida");
export const saltSchema = z.string().regex(SALT_RE, "Sal inválida");

let cachedPepper: string | null = null;

/**
 * Premium exige el secreto AUTH_PEPPER. Community puede definirlo, pero si falta genera uno aleatorio y lo guarda
 * en D1 (así la instalación desde el navegador no pide secretos técnicos). Ver docs/SEGURIDAD.md.
 */
export async function getPepper(env: Env): Promise<string> {
  if (env.AUTH_PEPPER && env.AUTH_PEPPER.length >= 16) return env.AUTH_PEPPER;
  if (edition(env) === "premium") throw new AppError("INTERNAL", "El ingreso no está configurado (falta el secreto AUTH_PEPPER)");
  if (cachedPepper) return cachedPepper;
  const row = await env.DB.prepare(`SELECT value FROM app_config WHERE key = 'pepper'`).first<{ value: string }>();
  if (row) return (cachedPepper = row.value);
  await env.DB.prepare(`INSERT OR IGNORE INTO app_config (key, value) VALUES ('pepper', ?)`).bind(randomToken(32)).run();
  const again = await env.DB.prepare(`SELECT value FROM app_config WHERE key = 'pepper'`).first<{ value: string }>();
  return (cachedPepper = again!.value);
}
export function resetPepperMemo() { cachedPepper = null; }

async function hmac(key: string, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

async function storedHash(env: Env, pwSalt: string, proof: string) {
  return hex(await hmac(await getPepper(env), `${pwSalt}:${proof}`));
}

export const clientIp = (req: Request) => req.headers.get("cf-connecting-ip") ?? "unknown";

/** Sal pública para el PBKDF2 del navegador. Para correos desconocidos devuelve una sal falsa estable. */
export async function saltFor(env: Env, rawEmail: unknown) {
  const email = emailSchema.safeParse(rawEmail);
  const e = email.success ? email.data : String(rawEmail ?? "").slice(0, 254).toLowerCase();
  const row = email.success
    ? await env.DB.prepare(`SELECT client_salt, kdf_iterations FROM users WHERE email = ? AND active = 1 AND pw_hash IS NOT NULL`).bind(e).first<{ client_salt: string; kdf_iterations: number }>()
    : null;
  if (row?.client_salt) return { salt: row.client_salt, iterations: row.kdf_iterations ?? KDF_ITERATIONS };
  return { salt: base64url((await hmac(await getPepper(env), `salt:${e}`)).slice(0, 16)), iterations: KDF_ITERATIONS };
}

// ───────────── Limitación de intentos ─────────────
export async function assertNotLocked(env: Env, keys: string[], now: Date) {
  const { results } = await env.DB
    .prepare(`SELECT MAX(locked_until) AS until FROM login_attempts WHERE key IN (${keys.map(() => "?").join(",")}) AND locked_until > ?`)
    .bind(...keys, iso(now))
    .all<{ until: string | null }>();
  const until = results[0]?.until;
  if (until) {
    const min = Math.max(1, Math.ceil((Date.parse(until) - now.getTime()) / 60000));
    throw new AppError("RATE_LIMITED", `Demasiados intentos. Vuelve a intentarlo en ${min} minuto(s).`);
  }
}

export function failStmt(env: Env, key: string, limit: number, now: Date) {
  const n = iso(now);
  const windowStart = iso(new Date(now.getTime() - WINDOW_MS));
  const lockUntil = iso(new Date(now.getTime() + LOCK_MS));
  return env.DB
    .prepare(`INSERT INTO login_attempts (key, fails, window_start, locked_until) VALUES (?, 1, ?, CASE WHEN 1 >= ? THEN ? ELSE NULL END)
      ON CONFLICT(key) DO UPDATE SET
        fails = CASE WHEN window_start < ? THEN 1 ELSE fails + 1 END,
        locked_until = CASE WHEN (CASE WHEN window_start < ? THEN 1 ELSE fails + 1 END) >= ? THEN ? ELSE locked_until END,
        window_start = CASE WHEN window_start < ? THEN ? ELSE window_start END`)
    .bind(key, n, limit, lockUntil, windowStart, windowStart, limit, lockUntil, windowStart, n);
}

// ───────────── Ingreso ─────────────
export async function verifyLogin(env: Env, rawEmail: unknown, rawProof: unknown, ip: string, now = new Date()): Promise<SessionUser> {
  const email = emailSchema.safeParse(rawEmail);
  const proof = proofSchema.safeParse(rawProof);
  const generic = new AppError("UNAUTHORIZED", "Correo o contraseña incorrectos");
  const e = email.success ? email.data : "invalido";
  const keys = [`ei:${e}|${ip}`, `e:${e}`, `i:${ip}`];
  await assertNotLocked(env, keys, now);
  const user = email.success
    ? await env.DB.prepare(`SELECT id, email, name, role, restaurant_id, active, pw_salt, pw_hash FROM users WHERE email = ?`).bind(e)
      .first<SessionUser & { active: number; pw_salt: string | null; pw_hash: string | null }>()
    : null;
  const computed = await storedHash(env, user?.pw_salt ?? "sin-usuario", proof.success ? proof.data : "x".repeat(43));
  const ok = !!user && !!user.active && !!user.pw_hash && proof.success && timingSafeEqual(computed, user.pw_hash);
  if (!ok) {
    await env.DB.batch([failStmt(env, keys[0], LIMITS.emailIp, now), failStmt(env, keys[1], LIMITS.email, now), failStmt(env, keys[2], LIMITS.ip, now)]);
    throw generic;
  }
  await env.DB.prepare(`DELETE FROM login_attempts WHERE key = ?`).bind(keys[0]).run();
  return { id: user.id, email: user.email, name: user.name, role: user.role, restaurant_id: user.restaurant_id };
}

// ───────────── Alta del dueño ─────────────
const accountSchema = z.object({
  email: emailSchema,
  name: z.string().trim().max(80).default(""),
  restaurant_name: z.string().trim().min(1, "Escribe el nombre de tu local").max(80),
  salt: saltSchema,
  proof: proofSchema,
});

async function uniqueSlug(db: D1Database, name: string) {
  const base = slugify(name);
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? base : `${base}-${Math.floor(Math.random() * 9000 + 1000)}`;
    const taken = await db.prepare(`SELECT 1 FROM restaurants WHERE slug = ?`).bind(slug).first();
    if (!taken) return slug;
  }
  return `${base}-${randomToken(4).toLowerCase()}`;
}

async function createOwner(env: Env, input: z.infer<typeof accountSchema>, plan: "community" | "premium", status: "active" | "pending", now: Date): Promise<SessionUser> {
  const exists = await env.DB.prepare(`SELECT 1 FROM users WHERE email = ?`).bind(input.email).first();
  if (exists) throw new AppError("DUPLICATE", "Ya existe una cuenta con ese correo. Inicia sesión.");
  const rid = newId("rst");
  const uid = newId("usr");
  const n = iso(now);
  const pwSalt = randomToken(16);
  const hash = await storedHash(env, pwSalt, input.proof);
  const slug = await uniqueSlug(env.DB, input.restaurant_name);
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO restaurants (id, slug, name, plan, status, activated_at, draft_updated_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`)
        .bind(rid, slug, input.restaurant_name, plan, status, status === "active" ? n : null, n, n, n),
      env.DB.prepare(`INSERT INTO users (id, email, name, role, restaurant_id, active, client_salt, pw_salt, pw_hash, kdf_iterations, password_set_at, created_at, updated_at)
        VALUES (?,?,?, 'owner', ?, 1, ?,?,?,?,?,?,?)`)
        .bind(uid, input.email, input.name, rid, input.salt, pwSalt, hash, KDF_ITERATIONS, n, n, n),
      env.DB.prepare(`INSERT INTO audit_events (id, restaurant_id, actor_type, actor_id, entity_type, entity_id, action, changes, created_at)
        VALUES (?, ?, 'user', ?, 'restaurant', ?, 'signup', ?, ?)`).bind(newId("aud"), rid, uid, rid, JSON.stringify({ plan }), n),
    ]);
  } catch (e) {
    if (/UNIQUE constraint failed: users\.email/.test(String(e))) throw new AppError("DUPLICATE", "Ya existe una cuenta con ese correo. Inicia sesión.");
    throw e;
  }
  return { id: uid, email: input.email, name: input.name, role: "owner", restaurant_id: rid };
}

async function checkSetupCode(env: Env, code: unknown, ip: string, now: Date) {
  const expected = env.SETUP_CODE ?? "";
  if (expected.length < 8) {
    throw new AppError("FORBIDDEN", "Falta la clave de instalación (SETUP_CODE). Defínela en Cloudflare: Workers y Pages → tu carta → Configuración → Variables y secretos.");
  }
  const key = `setup:${ip}`;
  await assertNotLocked(env, [key], now);
  if (typeof code !== "string" || !timingSafeEqual(await sha256(code.trim()), await sha256(expected))) {
    await failStmt(env, key, LIMITS.setup, now).run();
    throw new AppError("FORBIDDEN", "La clave de instalación no es correcta");
  }
}

/** Community: crea la única cuenta del dueño y su local. Exige la clave de instalación definida al desplegar. */
export async function bootstrapCommunity(env: Env, body: Record<string, unknown>, ip: string, now = new Date()) {
  if (edition(env) !== "community") throw new AppError("NOT_FOUND", "No disponible");
  const owners = await env.DB.prepare(`SELECT COUNT(*) AS n FROM users`).first<{ n: number }>();
  if ((owners?.n ?? 0) > 0) throw new AppError("CONFLICT", "La carta ya tiene dueño. Inicia sesión.");
  await checkSetupCode(env, body.setup_code, ip, now);
  return createOwner(env, parseAccount(body), "community", "active", now);
}

/** Community: recuperar el acceso con la clave de instalación (no hay correo saliente). */
export async function recoverCommunity(env: Env, body: Record<string, unknown>, ip: string, now = new Date()) {
  if (edition(env) !== "community") throw new AppError("NOT_FOUND", "No disponible");
  await checkSetupCode(env, body.setup_code, ip, now);
  const email = emailSchema.safeParse(body.email);
  const salt = saltSchema.safeParse(body.salt);
  const proof = proofSchema.safeParse(body.proof);
  if (!email.success || !salt.success || !proof.success) throw new AppError("VALIDATION", "Datos inválidos");
  const user = await env.DB.prepare(`SELECT id, email, name, role, restaurant_id FROM users WHERE email = ? AND active = 1`).bind(email.data).first<SessionUser>();
  if (!user) throw new AppError("NOT_FOUND", "No hay una cuenta con ese correo en esta carta");
  const pwSalt = randomToken(16);
  const n = iso(now);
  await env.DB.batch([
    env.DB.prepare(`UPDATE users SET client_salt = ?, pw_salt = ?, pw_hash = ?, kdf_iterations = ?, password_set_at = ?, updated_at = ? WHERE id = ?`)
      .bind(salt.data, pwSalt, await storedHash(env, pwSalt, proof.data), KDF_ITERATIONS, n, n, user.id),
    env.DB.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).bind(n, user.id),
    env.DB.prepare(`DELETE FROM login_attempts WHERE key LIKE ?`).bind(`e%:${user.email}%`),
  ]);
  return user;
}

/** Premium: registro libre. El local queda «pendiente» hasta que TrustTech lo activa a mano. */
export async function signupPremium(env: Env, body: Record<string, unknown>, ip: string, now = new Date()) {
  if (edition(env) !== "premium") throw new AppError("NOT_FOUND", "No disponible");
  const key = `signup:${ip}`;
  await assertNotLocked(env, [key], now);
  // Cada alta cuenta como "intento": máx. 10 por IP cada 15 min.
  await failStmt(env, key, LIMITS.signup, now).run();
  return createOwner(env, parseAccount(body), "premium", "pending", now);
}

function parseAccount(body: Record<string, unknown>) {
  const r = accountSchema.safeParse(body);
  if (!r.success) throw new AppError("VALIDATION", r.error.issues[0]?.message ?? "Datos inválidos");
  return r.data;
}

// ───────────── Enlaces de restablecimiento (Premium, emitidos por TrustTech) ─────────────
export async function createResetLink(ctx: Ctx, userId: string) {
  const token = `cql_${randomToken(32)}`;
  const id = await sha256(token);
  const expires = iso(new Date(ctx.now.getTime() + TOKEN_TTL_H * 3600 * 1000));
  const n = iso(ctx.now);
  await ctx.db.batch([
    ctx.db.prepare(`UPDATE auth_tokens SET used_at = ?, nonce = 'superseded' WHERE user_id = ? AND used_at IS NULL`).bind(n, userId),
    ctx.db.prepare(`INSERT INTO auth_tokens (id, user_id, purpose, created_by, created_at, expires_at) VALUES (?,?, 'reset', ?,?,?)`).bind(id, userId, ctx.actor.id, n, expires),
    auditStmt(ctx, "user", userId, "reset_link_created"),
  ]);
  return { token, expires };
}

const invalidLink = () => new AppError("VALIDATION", "El enlace no es válido, ya se usó o expiró. Pide uno nuevo a TrustTech.");

export async function tokenInfo(env: Env, token: unknown, now = new Date()) {
  if (typeof token !== "string" || token.length > 100) throw invalidLink();
  const row = await env.DB
    .prepare(`SELECT t.purpose, t.expires_at, t.used_at, u.email, u.name, u.active FROM auth_tokens t JOIN users u ON u.id = t.user_id WHERE t.id = ?`)
    .bind(await sha256(token)).first<{ purpose: string; expires_at: string; used_at: string | null; email: string; name: string; active: number }>();
  if (!row || row.used_at || !row.active || row.expires_at <= iso(now)) throw invalidLink();
  return { email: row.email, name: row.name, purpose: row.purpose, iterations: KDF_ITERATIONS };
}

/** Consume el enlace (una vez, de forma atómica) y fija la contraseña. Revoca las sesiones previas. */
export async function setPasswordWithToken(env: Env, input: { token: unknown; salt: unknown; proof: unknown }, now = new Date()): Promise<SessionUser> {
  const salt = saltSchema.safeParse(input.salt);
  const proof = proofSchema.safeParse(input.proof);
  if (!salt.success || !proof.success) throw new AppError("VALIDATION", "Datos de contraseña inválidos");
  const info = await tokenInfo(env, input.token, now);
  const tokenId = await sha256(input.token as string);
  const user = await env.DB.prepare(`SELECT id, email, name, role, restaurant_id FROM users WHERE email = ?`).bind(info.email).first<SessionUser>();
  if (!user) throw invalidLink();
  const pwSalt = randomToken(16);
  const hash = await storedHash(env, pwSalt, proof.data);
  const nonce = randomToken(12);
  const n = iso(now);
  const guard = `EXISTS (SELECT 1 FROM auth_tokens WHERE id = ? AND nonce = ?)`;
  const res = await env.DB.batch([
    env.DB.prepare(`UPDATE auth_tokens SET used_at = ?, nonce = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?`).bind(n, nonce, tokenId, n),
    env.DB.prepare(`UPDATE users SET client_salt = ?, pw_salt = ?, pw_hash = ?, kdf_iterations = ?, password_set_at = ?, updated_at = ? WHERE id = ? AND ${guard}`)
      .bind(salt.data, pwSalt, hash, KDF_ITERATIONS, n, n, user.id, tokenId, nonce),
    env.DB.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND ${guard}`).bind(n, user.id, tokenId, nonce),
    env.DB.prepare(`DELETE FROM login_attempts WHERE key LIKE ? AND ${guard}`).bind(`e%:${user.email}%`, tokenId, nonce),
  ]);
  if (res[0].meta.changes !== 1) throw invalidLink();
  return user;
}

/** Cambio de contraseña con sesión iniciada: exige la actual y revoca las demás sesiones. */
export async function changePassword(ctx: Ctx, userId: string, currentSid: string, input: Record<string, unknown>) {
  const salt = saltSchema.safeParse(input.salt);
  const proof = proofSchema.safeParse(input.proof);
  const cur = proofSchema.safeParse(input.current_proof);
  if (!salt.success || !proof.success || !cur.success) throw new AppError("VALIDATION", "Datos de contraseña inválidos");
  const key = `u:${userId}`;
  await assertNotLocked(ctx.env, [key], ctx.now);
  const u = await ctx.db.prepare(`SELECT pw_salt, pw_hash FROM users WHERE id = ?`).bind(userId).first<{ pw_salt: string | null; pw_hash: string | null }>();
  const ok = !!u?.pw_hash && timingSafeEqual(await storedHash(ctx.env, u.pw_salt!, cur.data), u.pw_hash);
  if (!ok) {
    await failStmt(ctx.env, key, LIMITS.emailIp, ctx.now).run();
    throw new AppError("FORBIDDEN", "La contraseña actual no es correcta");
  }
  const pwSalt = randomToken(16);
  const n = iso(ctx.now);
  await ctx.db.batch([
    ctx.db.prepare(`UPDATE users SET client_salt = ?, pw_salt = ?, pw_hash = ?, kdf_iterations = ?, password_set_at = ?, updated_at = ? WHERE id = ?`)
      .bind(salt.data, pwSalt, await storedHash(ctx.env, pwSalt, proof.data), KDF_ITERATIONS, n, n, userId),
    ctx.db.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL`).bind(n, userId, currentSid),
    auditStmt(ctx, "user", userId, "password_change"),
  ]);
  return { ok: true };
}

export async function myKdf(ctx: Ctx) {
  const r = await ctx.db.prepare(`SELECT client_salt, kdf_iterations FROM users WHERE id = ?`).bind(ctx.actor.id).first<{ client_salt: string | null; kdf_iterations: number | null }>();
  return { salt: r?.client_salt ?? null, iterations: r?.kdf_iterations ?? KDF_ITERATIONS };
}
