// Premium: operación manual del piloto por TrustTech (activar locales, enlaces de acceso, cotizaciones).
import { z } from "zod";
import { AppError, type Ctx, auditStmt, edition, iso, newId, notFound, parse, requireSuperadmin, rid } from "../core";
import { createResetLink } from "../auth/password";

export function planInfo(ctx: Ctx) {
  const price = Number(ctx.env.PRICE_CLP ?? 4990) || 4990;
  return {
    edition: edition(ctx.env),
    price_clp: price,
    contact_email: ctx.env.CONTACT_EMAIL ?? "contacto@trusttechsolutions.cl",
    contact_whatsapp: ctx.env.CONTACT_WHATSAPP ?? "",
    product_url: ctx.env.PRODUCT_URL ?? "https://trusttechsolutions.cl/cartaqr",
  };
}

const quoteSchema = z.object({
  name: z.string().trim().min(1, "Escribe tu nombre").max(80),
  email: z.email({ message: "Correo inválido" }).max(254),
  phone: z.string().trim().max(40).default(""),
  message: z.string().trim().min(10, "Cuéntanos un poco más (mín. 10 caracteres)").max(2000),
});

export async function createQuote(ctx: Ctx, body: unknown) {
  const input = parse(quoteSchema, body);
  const r = rid(ctx);
  const recent = await ctx.db.prepare(`SELECT COUNT(*) AS n FROM quote_requests WHERE restaurant_id = ? AND created_at > ?`)
    .bind(r, iso(new Date(ctx.now.getTime() - 24 * 3600 * 1000))).first<{ n: number }>();
  if ((recent?.n ?? 0) >= 5) throw new AppError("RATE_LIMITED", "Ya recibimos tus solicitudes de hoy. Te contactaremos pronto.");
  const id = newId("quo");
  await ctx.db.batch([
    ctx.db.prepare(`INSERT INTO quote_requests (id, restaurant_id, name, email, phone, message, created_at) VALUES (?,?,?,?,?,?,?)`)
      .bind(id, r, input.name, input.email.toLowerCase(), input.phone, input.message, iso(ctx.now)),
    auditStmt(ctx, "quote", id, "create"),
  ]);
  return { id };
}

export async function listRestaurants(ctx: Ctx) {
  requireSuperadmin(ctx);
  const { results } = await ctx.db.prepare(`
    SELECT r.id, r.slug, r.name, r.plan, r.status, r.activated_at, r.paid_until, r.admin_notes, r.public_url, r.public_url_ready_at,
           r.published_version, r.published_at, r.created_at,
           u.id AS owner_id, u.email AS owner_email, u.name AS owner_name, u.last_login_at,
           (SELECT COUNT(*) FROM items i WHERE i.restaurant_id = r.id) AS items
    FROM restaurants r LEFT JOIN users u ON u.restaurant_id = r.id AND u.role = 'owner'
    ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, r.created_at DESC LIMIT 500`).all();
  return { items: results };
}

const statusSchema = z.object({
  status: z.enum(["pending", "active", "suspended"]),
  paid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha AAAA-MM-DD").nullable().optional(),
  admin_notes: z.string().max(1000).optional(),
});

export async function setRestaurantStatus(ctx: Ctx, id: string, body: unknown) {
  requireSuperadmin(ctx);
  const input = parse(statusSchema, body);
  const cur = await ctx.db.prepare(`SELECT status, activated_at, paid_until, admin_notes FROM restaurants WHERE id = ?`).bind(id).first<{ status: string; activated_at: string | null; paid_until: string | null; admin_notes: string }>();
  if (!cur) notFound("Local");
  const n = iso(ctx.now);
  await ctx.db.batch([
    ctx.db.prepare(`UPDATE restaurants SET status = ?, activated_at = ?, paid_until = ?, admin_notes = ?, hide_branding = CASE WHEN ? = 'active' THEN hide_branding ELSE 0 END, updated_at = ? WHERE id = ?`)
      .bind(input.status, input.status === "active" ? cur.activated_at ?? n : cur.activated_at,
        input.paid_until !== undefined ? input.paid_until : cur.paid_until, input.admin_notes ?? cur.admin_notes, input.status, n, id),
    auditStmt(ctx, "restaurant", id, "status", { from: cur.status, to: input.status, paid_until: input.paid_until }),
  ]);
  return { ok: true };
}

export async function ownerResetLink(ctx: Ctx, restaurantId: string, origin: string) {
  requireSuperadmin(ctx);
  const u = await ctx.db.prepare(`SELECT id FROM users WHERE restaurant_id = ? AND role = 'owner'`).bind(restaurantId).first<{ id: string }>();
  if (!u) notFound("Dueño");
  const { token, expires } = await createResetLink(ctx, u.id);
  return { url: `${origin}/panel/restablecer#${token}`, expires };
}

export async function listQuotes(ctx: Ctx) {
  requireSuperadmin(ctx);
  const { results } = await ctx.db.prepare(`SELECT q.*, r.name AS restaurant_name FROM quote_requests q LEFT JOIN restaurants r ON r.id = q.restaurant_id ORDER BY q.created_at DESC LIMIT 300`).all();
  return { items: results };
}

export async function setQuoteStatus(ctx: Ctx, id: string, body: unknown) {
  requireSuperadmin(ctx);
  const { status } = parse(z.object({ status: z.enum(["new", "contacted", "closed"]) }), body);
  const res = await ctx.db.prepare(`UPDATE quote_requests SET status = ? WHERE id = ?`).bind(status, id).run();
  if (res.meta.changes !== 1) notFound("Solicitud");
  return { ok: true };
}

export async function listDomains(ctx: Ctx) {
  requireSuperadmin(ctx);
  const { results } = await ctx.db.prepare(`SELECT d.hostname, d.restaurant_id, d.cf_status, d.ssl_status, d.updated_at, r.name AS restaurant_name FROM domains d JOIN restaurants r ON r.id = d.restaurant_id ORDER BY d.updated_at DESC`).all();
  return { items: results };
}
