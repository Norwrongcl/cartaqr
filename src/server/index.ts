// Worker de CartaQR. Un único Worker sirve: carta pública, fotos, panel (SPA), API y, en Premium, la landing.
//
// Community (instalada en la cuenta del restaurante):
//   https://<worker>.workers.dev/        → carta (URL de prueba)        /panel → editor
//   https://carta.pepito.cl/            → carta (Dominio personalizado del Worker)
//   https://pepito.cl/carta             → carta (Ruta del Worker); lo demás de pepito.cl va al sitio de siempre
// Premium (infraestructura de TrustTech):
//   https://APP_HOST/                    → landing      /panel → editor     /admin → TrustTech
//   https://APP_HOST/c/<slug>            → carta (URL de prueba)
//   https://carta.pepito.cl/             → carta (Cloudflare for SaaS: custom hostname → este Worker)
import { Hono, type Context } from "hono";
import { AppError, type Ctx, type Env, edition, isLocalHost, sha256 } from "./core";
import { ensureSchema } from "./schema";
import { checkCsrf, createSession, devLoginUser, getSession, revokeSession, sessionCookie, userActor, type SessionUser } from "./auth/auth";
import {
  bootstrapCommunity, changePassword, clientIp, myKdf, recoverCommunity, saltFor, setPasswordWithToken, signupPremium, tokenInfo, verifyLogin,
} from "./auth/password";
import * as menu from "./services/menu";
import * as domain from "./services/domain";
import * as admin from "./services/admin";
import { renderMenu, renderNotice } from "./public/render";
import { renderLanding } from "./public/landing";
import { normalizePublicUrl } from "../shared/menu";

type Vars = { ctx: Ctx; session: { sid: string; csrf: string; user: SessionUser } };
type HonoEnv = { Bindings: Env; Variables: Vars };

export const app = new Hono<HonoEnv>();

const PANEL_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Cache-Control": "no-store",
};

app.onError((err, c) => {
  if (err instanceof AppError) return c.json(err.toJSON(), err.status as 400);
  const msg = err instanceof Error ? err.message : String(err);
  if (/D1_ERROR.*(limit|quota|exceeded)|Too many|exceeded/i.test(msg)) {
    return c.json({ error: { code: "QUOTA", message: "Se alcanzó un límite del plan gratuito de Cloudflare. Intenta más tarde." } }, 503);
  }
  console.error("Unhandled error", err);
  return c.json({ error: { code: "INTERNAL", message: "Error interno del servidor" } }, 500);
});

const productUrl = (env: Env) => env.PRODUCT_URL ?? "https://trusttechsolutions.cl/cartaqr";

// ───────────── Carta pública ─────────────
async function publicMenu(env: Env, req: Request, restaurantId: string | null, opts: { imageBase: string; canonical?: string | null }) {
  if (!restaurantId) return renderNotice("Carta en preparación", "Este local todavía no publica su carta. Vuelve pronto.", 404);
  const r = await env.DB.prepare(`SELECT status, plan, public_url FROM restaurants WHERE id = ?`).bind(restaurantId).first<{ status: string; plan: string; public_url: string | null }>();
  if (!r || (r.plan === "premium" && r.status !== "active")) return renderNotice("Carta no disponible", "Esta carta no está disponible en este momento.", 404);
  const pub = await menu.loadPublished(env.DB, restaurantId);
  if (!pub) return renderNotice("Carta en preparación", "Este local todavía no publica su carta. Vuelve pronto.", 404);
  const html = renderMenu(pub.snap, {
    imageBase: opts.imageBase, productUrl: productUrl(env), allowHideBranding: edition(env) === "premium",
    canonical: opts.canonical ?? r.public_url,
  });
  // La huella sale del HTML final: cambia al publicar y también cuando una actualización de CartaQR cambia el diseño.
  const etag = `"${(await sha256(html)).slice(0, 20)}"`;
  // Siempre se revalida (los cambios de precio se ven al instante), pero sin volver a descargar si no cambió.
  const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate", etag, "x-content-type-options": "nosniff" };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(html, { headers });
}

function verifyResponse(restaurantId: string | null, version: number | null) {
  return new Response(JSON.stringify({ app: "cartaqr", restaurant_id: restaurantId, version }), {
    headers: { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" },
  });
}

async function publishedVersion(db: D1Database, id: string | null) {
  if (!id) return null;
  const r = await db.prepare(`SELECT published_version FROM restaurants WHERE id = ?`).bind(id).first<{ published_version: number }>();
  return r?.published_version ?? null;
}

/** Sub-rutas públicas bajo la dirección de la carta: "/", "/img/:id" y la verificación. */
async function handlePublicSub(env: Env, req: Request, restaurantId: string | null, sub: string, imageBase: string) {
  if (sub === "/" || sub === "") return publicMenu(env, req, restaurantId, { imageBase });
  if (sub === domain.VERIFY_PATH) return verifyResponse(restaurantId, await publishedVersion(env.DB, restaurantId));
  const m = /^\/img\/([A-Za-z0-9_]+)$/.exec(sub);
  if (m) return menu.serveImage(env.DB, m[1], req);
  return null;
}

async function communityRestaurant(env: Env) {
  return env.DB.prepare(`SELECT id, public_url FROM restaurants ORDER BY created_at LIMIT 1`).first<{ id: string; public_url: string | null }>();
}

/** Primer filtro: decide si la petición es de la carta pública (o del sitio del restaurante) antes de Hono. */
async function routePublic(env: Env, req: Request, url: URL): Promise<Response | null> {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname;

  if (edition(env) === "community") {
    const r = await communityRestaurant(env);
    const pub = r?.public_url ? normalizePublicUrl(r.public_url) : null;
    if (pub && pub.host === host && pub.path !== "/") {
      // Modo ruta (pepito.cl/carta): solo /carta y /carta/* son de la carta. Lo demás se devuelve al sitio original.
      if (path === pub.path || path.startsWith(pub.path + "/")) {
        const sub = path.slice(pub.path.length) || "/";
        return (await handlePublicSub(env, req, r!.id, sub, pub.path)) ?? renderNotice("No encontrado", "Esta página no existe.", 404);
      }
      return fetch(req); // pasa al origen (el hosting de siempre del restaurante)
    }
    if (path === "/") return publicMenu(env, req, r?.id ?? null, { imageBase: "" }).then((res) =>
      res.status === 404 && !r ? renderNotice("¡Tu carta está instalada!", "Entra al panel para crear la cuenta del dueño y cargar tu carta.", 200, `<p><a href="/panel">Ir al panel</a></p>`) : res);
    if (path === domain.VERIFY_PATH) return verifyResponse(r?.id ?? null, await publishedVersion(env.DB, r?.id ?? null));
    return null;
  }

  // Premium
  const app = domain.appHost(env, url);
  const isAppHost = host === app || host.endsWith(".workers.dev") || isLocalHost(host);
  if (!isAppHost) {
    const d = await domain.restaurantForHost(env.DB, host);
    if (!d) return renderNotice("Dominio no configurado", "Esta dirección todavía no está conectada a una carta.", 404);
    const imageBase = `https://${app}`;
    return (await handlePublicSub(env, req, d.restaurant_id, path, imageBase)) ?? renderNotice("No encontrado", "Esta página no existe.", 404);
  }
  if (path === "/") return renderLanding(env);
  const m = /^\/c\/([a-z0-9-]{1,60})(\/.*)?$/.exec(path);
  if (m) {
    const r = await env.DB.prepare(`SELECT id FROM restaurants WHERE slug = ?`).bind(m[1]).first<{ id: string }>();
    const sub = m[2] ?? "/";
    const imageBase = `${url.protocol}//${url.host}`;
    return (await handlePublicSub(env, req, r?.id ?? null, sub, imageBase)) ?? renderNotice("No encontrado", "Esta página no existe.", 404);
  }
  return null;
}

app.get("/img/:id", (c) => menu.serveImage(c.env.DB, c.req.param("id"), c.req.raw));
app.get("/healthz", (c) => c.json({ ok: true, app: "cartaqr", edition: edition(c.env) }));

// ───────────── Autenticación ─────────────
function sameOrigin(c: Context<HonoEnv>) {
  const origin = c.req.header("origin");
  if (origin && origin !== new URL(c.req.url).origin) throw new AppError("FORBIDDEN", "Origen no permitido");
}
const authBody = async (c: Context<HonoEnv>) => {
  if (Number(c.req.header("content-length") ?? 0) > 4096) throw new AppError("VALIDATION", "Cuerpo demasiado grande");
  return (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
};
async function startSession(c: Context<HonoEnv>, user: SessionUser) {
  const url = new URL(c.req.url);
  const s = await createSession(c.env.DB, user, c.req.header("user-agent") ?? null);
  c.header("Set-Cookie", sessionCookie(url, s.token, s.maxAge));
  return c.json({ ok: true });
}

app.get("/auth/config", async (c) => {
  const url = new URL(c.req.url);
  const ed = edition(c.env);
  const users = ed === "community" ? await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM users`).first<{ n: number }>() : null;
  return c.json({
    ...admin.planInfo({ env: c.env } as Ctx),
    edition: ed,
    needs_setup: ed === "community" ? (users?.n ?? 0) === 0 : false,
    setup_code_configured: ed === "community" ? (c.env.SETUP_CODE ?? "").length >= 8 : null,
    dev_login: c.env.DEV_LOGIN === "true" && isLocalHost(url.hostname),
  });
});
app.post("/auth/salt", async (c) => { sameOrigin(c); return c.json(await saltFor(c.env, (await authBody(c)).email)); });
app.post("/auth/login", async (c) => {
  sameOrigin(c);
  const b = await authBody(c);
  return startSession(c, await verifyLogin(c.env, b.email, b.proof, clientIp(c.req.raw)));
});
app.post("/auth/bootstrap", async (c) => { sameOrigin(c); return startSession(c, await bootstrapCommunity(c.env, await authBody(c), clientIp(c.req.raw))); });
app.post("/auth/recover", async (c) => { sameOrigin(c); return startSession(c, await recoverCommunity(c.env, await authBody(c), clientIp(c.req.raw))); });
app.post("/auth/signup", async (c) => { sameOrigin(c); return startSession(c, await signupPremium(c.env, await authBody(c), clientIp(c.req.raw))); });
app.post("/auth/token-info", async (c) => { sameOrigin(c); return c.json(await tokenInfo(c.env, (await authBody(c)).token)); });
app.post("/auth/reset", async (c) => {
  sameOrigin(c);
  const b = await authBody(c);
  return startSession(c, await setPasswordWithToken(c.env, { token: b.token, salt: b.salt, proof: b.proof }));
});
app.post("/auth/dev-login", async (c) => {
  const url = new URL(c.req.url);
  if (c.env.DEV_LOGIN !== "true" || !isLocalHost(url.hostname)) throw new AppError("NOT_FOUND", "No disponible");
  const b = await authBody(c);
  const user = await devLoginUser(c.env, String(b.email ?? ""));
  if (!user) throw new AppError("FORBIDDEN", "Correo no autorizado");
  return startSession(c, user);
});
app.post("/auth/logout", async (c) => {
  const url = new URL(c.req.url);
  const s = await getSession(c.env.DB, c.req.raw, url);
  if (s) { checkCsrf(c.req.raw, url, s.csrf); await revokeSession(c.env.DB, s.sid); }
  c.header("Set-Cookie", sessionCookie(url, "", 0));
  return c.json({ ok: true });
});

// ───────────── API privada ─────────────
const api = new Hono<HonoEnv>();
api.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  const s = await getSession(c.env.DB, c.req.raw, url);
  if (!s) throw new AppError("UNAUTHORIZED", "Inicia sesión para continuar");
  if (!["GET", "HEAD"].includes(c.req.method)) checkCsrf(c.req.raw, url, s.csrf);
  c.set("session", s);
  c.set("ctx", { db: c.env.DB, env: c.env, actor: userActor(s.user), now: new Date() });
  await next();
  for (const [k, v] of Object.entries(PANEL_HEADERS)) if (!c.res.headers.has(k)) c.res.headers.set(k, v);
});
const body = async (c: Context<HonoEnv>, max = 256_000) => {
  if (Number(c.req.header("content-length") ?? 0) > max) throw new AppError("TOO_LARGE", "Datos demasiado grandes");
  return c.req.json().catch(() => { throw new AppError("VALIDATION", "JSON inválido"); });
};
const origin = (c: Context<HonoEnv>) => new URL(c.req.url).origin;

api.get("/me", async (c) => {
  const { user, csrf } = c.var.session;
  const restaurant = user.restaurant_id ? menu.restaurantView(await menu.getRestaurant(c.var.ctx), c.env) : null;
  return c.json({
    user, csrf_token: csrf, restaurant, plan: admin.planInfo(c.var.ctx),
    test_url: restaurant ? domain.testUrl(c.env, restaurant, origin(c)) : null,
  });
});
api.get("/me/kdf", async (c) => c.json(await myKdf(c.var.ctx)));
api.post("/me/password", async (c) => c.json(await changePassword(c.var.ctx, c.var.session.user.id, c.var.session.sid, await body(c))));

api.get("/restaurant", async (c) => c.json(menu.restaurantView(await menu.getRestaurant(c.var.ctx), c.env)));
api.patch("/restaurant", async (c) => c.json(await menu.updateRestaurant(c.var.ctx, await body(c))));
api.get("/menu", async (c) => c.json({ categories: await menu.getDraft(c.var.ctx) }));
api.post("/categories", async (c) => c.json(await menu.createCategory(c.var.ctx, await body(c)), 201));
api.post("/categories/reorder", async (c) => c.json(await menu.reorderCategories(c.var.ctx, await body(c))));
api.patch("/categories/:id", async (c) => c.json(await menu.updateCategory(c.var.ctx, c.req.param("id"), await body(c))));
api.delete("/categories/:id", async (c) => c.json(await menu.deleteCategory(c.var.ctx, c.req.param("id"))));
api.post("/items", async (c) => c.json(await menu.createItem(c.var.ctx, await body(c)), 201));
api.post("/items/reorder", async (c) => c.json(await menu.reorderItems(c.var.ctx, await body(c))));
api.patch("/items/:id", async (c) => c.json(await menu.updateItem(c.var.ctx, c.req.param("id"), await body(c))));
api.delete("/items/:id", async (c) => c.json(await menu.deleteItem(c.var.ctx, c.req.param("id"))));
api.post("/images", async (c) => c.json(await menu.uploadImage(c.var.ctx, c.req.raw), 201));

api.get("/preview", async (c) => {
  const ctx = c.var.ctx;
  const r = await menu.getRestaurant(ctx);
  const snap = await menu.buildSnapshot(ctx, r);
  snap.hide_branding = !!r.hide_branding && r.plan === "premium";
  const html = renderMenu(snap, {
    imageBase: "", productUrl: productUrl(c.env), allowHideBranding: edition(c.env) === "premium", noindex: true,
    banner: c.req.query("banner") === "0" ? null : "Vista previa: así se verá tu carta. Los comensales verán los cambios solo cuando publiques.",
  });
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "SAMEORIGIN" } });
});
api.post("/publish", async (c) => c.json(await menu.publish(c.var.ctx)));

api.get("/export", async (c) => c.json(await menu.exportMenu(c.var.ctx)));
api.post("/import", async (c) => c.json(await menu.importMenu(c.var.ctx, await body(c, 2_000_000))));

api.get("/domain", async (c) => c.json(await domain.domainStatus(c.var.ctx, origin(c))));
api.put("/domain", async (c) => c.json(await domain.setPublicUrl(c.var.ctx, await body(c), origin(c))));
api.delete("/domain", async (c) => c.json(await domain.clearPublicUrl(c.var.ctx)));
api.post("/domain/check", async (c) => c.json(await domain.checkDomain(c.var.ctx, await body(c), origin(c))));

api.post("/quotes", async (c) => c.json(await admin.createQuote(c.var.ctx, await body(c)), 201));

// TrustTech (solo Premium, rol superadmin)
api.get("/admin/restaurants", async (c) => c.json(await admin.listRestaurants(c.var.ctx)));
api.patch("/admin/restaurants/:id", async (c) => c.json(await admin.setRestaurantStatus(c.var.ctx, c.req.param("id"), await body(c))));
api.post("/admin/restaurants/:id/reset-link", async (c) => c.json(await admin.ownerResetLink(c.var.ctx, c.req.param("id"), origin(c))));
api.get("/admin/quotes", async (c) => c.json(await admin.listQuotes(c.var.ctx)));
api.patch("/admin/quotes/:id", async (c) => c.json(await admin.setQuoteStatus(c.var.ctx, c.req.param("id"), await body(c))));
api.get("/admin/domains", async (c) => c.json(await admin.listDomains(c.var.ctx)));

api.all("*", () => { throw new AppError("NOT_FOUND", "Ruta no encontrada"); });
app.route("/api", api);

// ───────────── Panel (SPA) y assets ─────────────
app.all("*", async (c) => {
  const url = new URL(c.req.url);
  if (!c.env.ASSETS) return c.text("CartaQR", 200);
  const isSpa = /^\/(panel|admin)(\/|$)/.test(url.pathname);
  if (isSpa && edition(c.env) === "community" && url.pathname.startsWith("/admin")) return renderNotice("No encontrado", "Esta página no existe.", 404);
  const res = await c.env.ASSETS.fetch(isSpa ? new Request(new URL("/", url), { headers: c.req.raw.headers }) : c.req.raw);
  const out = new Response(res.body, res);
  if (isSpa) for (const [k, v] of Object.entries(PANEL_HEADERS)) out.headers.set(k, v);
  if (!isSpa && res.status === 404) return renderNotice("No encontrado", "Esta página no existe.", 404);
  return out;
});

export async function handle(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  try {
    await ensureSchema(env.DB);
  } catch (e) {
    console.error("schema", e);
    return renderNotice("Estamos preparando tu carta", "La base de datos aún no está lista. Recarga en unos segundos.", 503);
  }
  const url = new URL(req.url);
  const pub = await routePublic(env, req, url).catch((e) => { console.error("public", e); return renderNotice("Error", "No se pudo cargar la carta. Intenta de nuevo.", 500); });
  if (pub) return pub;
  return app.fetch(req, env, ctx);
}

export default {
  fetch: handle,
  async scheduled(_e: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil((async () => {
      await ensureSchema(env.DB);
      const now = new Date().toISOString();
      const removed = await menu.cleanupImages(env.DB);
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM sessions WHERE expires_at < ? OR revoked_at IS NOT NULL`).bind(now),
        env.DB.prepare(`DELETE FROM login_attempts WHERE window_start < ? AND (locked_until IS NULL OR locked_until < ?)`).bind(new Date(Date.now() - 86400000).toISOString(), now),
        env.DB.prepare(`DELETE FROM auth_tokens WHERE expires_at < ?`).bind(now),
        env.DB.prepare(`DELETE FROM audit_events WHERE created_at < ?`).bind(new Date(Date.now() - 365 * 86400000).toISOString()),
      ]);
      console.log("daily cleanup", { removed_images: removed });
    })());
  },
} satisfies ExportedHandler<Env>;
