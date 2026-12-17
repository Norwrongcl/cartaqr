// Núcleo compartido del Worker. Adaptado de MyHub (errores, IDs, criptografía, auditoría).
import { z } from "zod";

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  /** "community" (instalada en la cuenta del restaurante) o "premium" (alojada por TrustTech). */
  EDITION?: string;
  APP_NAME?: string;
  /** Premium: host del panel, p. ej. cartaqr.trusttechsolutions.cl */
  APP_HOST?: string;
  /** Premium: correos de TrustTech con acceso al panel de administración. */
  ADMIN_EMAILS?: string;
  /** Página del producto (firma «Desarrollado por TrustTech Solutions»). */
  PRODUCT_URL?: string;
  /** Repositorio público con el botón «Deploy to Cloudflare» de Community. */
  COMMUNITY_URL?: string;
  /** Premium: destino del CNAME que crea el restaurante (Cloudflare for SaaS). */
  SAAS_CNAME_TARGET?: string;
  /** Premium (opcional): API de Cloudflare for SaaS para crear y consultar custom hostnames. */
  CF_API_TOKEN?: string;
  CF_ZONE_ID?: string;
  CONTACT_EMAIL?: string;
  CONTACT_WHATSAPP?: string;
  PRICE_CLP?: string;
  /** Secreto del HMAC de contraseñas. Obligatorio en Premium; en Community se genera solo si falta. */
  AUTH_PEPPER?: string;
  /** Community: clave de instalación que protege la creación de la cuenta del dueño. */
  SETUP_CODE?: string;
  DEV_LOGIN?: string;
}

export type Edition = "community" | "premium";
export const edition = (env: Env): Edition => (env.EDITION === "premium" ? "premium" : "community");

export type Role = "owner" | "superadmin";

export interface Actor {
  type: "user" | "system";
  id: string;
  label: string;
  role: Role;
  /** Restaurante del dueño. Todas las consultas de la carta se filtran por este valor. */
  restaurantId: string | null;
}

export interface Ctx {
  db: D1Database;
  env: Env;
  actor: Actor;
  now: Date;
}

export type ErrorCode =
  | "VALIDATION" | "NOT_FOUND" | "CONFLICT" | "DUPLICATE" | "FORBIDDEN" | "UNAUTHORIZED"
  | "RATE_LIMITED" | "INTERNAL" | "QUOTA" | "PAYMENT_REQUIRED" | "TOO_LARGE";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION: 422, NOT_FOUND: 404, CONFLICT: 409, DUPLICATE: 409, FORBIDDEN: 403, UNAUTHORIZED: 401,
  RATE_LIMITED: 429, INTERNAL: 500, QUOTA: 503, PAYMENT_REQUIRED: 402, TOO_LARGE: 413,
};

export class AppError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public details?: { fields?: Record<string, string>; [k: string]: unknown },
  ) {
    super(message);
  }
  get status() { return STATUS[this.code]; }
  toJSON() { return { error: { code: this.code, message: this.message, ...(this.details ?? {}) } }; }
}

export function notFound(what: string): never {
  throw new AppError("NOT_FOUND", `${what} no encontrado`);
}

export function zodFieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Valida entrada con zod y lanza AppError VALIDATION con errores por campo. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const fields = zodFieldErrors(r.error);
    const first = Object.entries(fields)[0];
    throw new AppError("VALIDATION", first ? first[1] : "Datos inválidos", { fields });
  }
  return r.data;
}

/** Devuelve el restaurante del actor o falla: es la barrera de aislamiento entre locales. */
export function rid(ctx: Ctx): string {
  if (!ctx.actor.restaurantId) throw new AppError("FORBIDDEN", "Tu cuenta no tiene un local asociado");
  return ctx.actor.restaurantId;
}

export function requireSuperadmin(ctx: Ctx) {
  if (ctx.actor.role !== "superadmin") throw new AppError("FORBIDDEN", "Solo para el equipo de TrustTech");
}

// ───────────── IDs y criptografía ─────────────
const ALPHABET = "0123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
export function newId(prefix: string, len = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = "";
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return `${prefix}_${s}`;
}

export function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256(input: string | ArrayBuffer | Uint8Array): Promise<string> {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const d = await crypto.subtle.digest("SHA-256", data as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export const iso = (d: Date) => d.toISOString();

// ───────────── Auditoría ─────────────
const SECRET_KEYS = /token|secret|password|hash|csrf|proof|salt|setup_code/i;

export function auditStmt(ctx: Ctx, entityType: string, entityId: string | null, action: string, changes: unknown = {}): D1PreparedStatement {
  const safe = JSON.stringify(changes, (k, v) => (SECRET_KEYS.test(k) ? "[redactado]" : v)).slice(0, 4000);
  return ctx.db
    .prepare(`INSERT INTO audit_events (id, restaurant_id, actor_type, actor_id, actor_label, entity_type, entity_id, action, changes, created_at)
              VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .bind(newId("aud"), ctx.actor.restaurantId, ctx.actor.type, ctx.actor.id, ctx.actor.label, entityType, entityId, action, safe, iso(ctx.now));
}

export function placeholders(n: number) {
  return Array.from({ length: n }, () => "?").join(",");
}

export function isLocalHost(hostname: string) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname) || hostname.endsWith(".localhost");
}
