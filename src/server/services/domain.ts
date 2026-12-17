// Dirección pública definitiva (la que va en el QR) y verificación guiada de la conexión.
import { z } from "zod";
import { AppError, type Ctx, type Env, auditStmt, edition, iso, parse, rid } from "../core";
import { normalizePublicUrl } from "../../shared/menu";
import { getRestaurant, type RestaurantRow } from "./menu";

/** Red inyectable (las pruebas la reemplazan para simular el sitio del restaurante). */
export const net = { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init) };

export const VERIFY_PATH = "/__cartaqr/verify";

export function verifyUrl(publicUrl: string) {
  return publicUrl.replace(/\/$/, "") + VERIFY_PATH;
}

export function appHost(env: Env, reqUrl?: URL) {
  return (env.APP_HOST || reqUrl?.host || "").toLowerCase();
}

/** URL de prueba (temporal) que existe aunque el local no tenga dominio. */
export function testUrl(env: Env, r: Pick<RestaurantRow, "slug">, origin: string) {
  if (edition(env) === "premium") return `${env.APP_HOST ? `https://${env.APP_HOST}` : origin}/c/${r.slug}`;
  return `${origin}/`;
}

const setSchema = z.object({ url: z.string().trim().min(3, "Escribe la dirección").max(200) });

export async function setPublicUrl(ctx: Ctx, body: unknown, origin: string) {
  const { url } = parse(setSchema, body);
  const norm = normalizePublicUrl(url);
  if (!norm) throw new AppError("VALIDATION", "Dirección inválida. Ejemplos: carta.pepito.cl o pepito.cl/carta", { fields: { url: "Dirección inválida" } });
  const r = await getRestaurant(ctx);
  const ed = edition(ctx.env);
  const app = appHost(ctx.env, new URL(origin));
  if (ed === "premium") {
    if (r.status !== "active") throw new AppError("PAYMENT_REQUIRED", "Conectar tu dominio requiere el plan Premium activo. Mientras tanto usa la URL de prueba.");
    if (norm.host === app || norm.host.endsWith(".workers.dev")) throw new AppError("VALIDATION", "Esa es una dirección de TrustTech. Usa un dominio de tu local, como carta.pepito.cl");
  }
  const n = iso(ctx.now);
  const stmts: D1PreparedStatement[] = [
    ctx.db.prepare(`UPDATE restaurants SET public_url = ?, public_url_ready_at = NULL, public_url_check = NULL, updated_at = ? WHERE id = ?`).bind(norm.url, n, r.id),
    auditStmt(ctx, "restaurant", r.id, "public_url_set", { url: norm.url }),
  ];
  let cf: Record<string, unknown> | null = null;
  if (ed === "premium" && norm.path === "/") {
    const taken = await ctx.db.prepare(`SELECT restaurant_id FROM domains WHERE hostname = ?`).bind(norm.host).first<{ restaurant_id: string }>();
    if (taken && taken.restaurant_id !== r.id) throw new AppError("DUPLICATE", "Ese dominio ya está conectado a otro local. Si es tuyo, escríbenos.");
    stmts.push(ctx.db.prepare(`DELETE FROM domains WHERE restaurant_id = ? AND hostname != ?`).bind(r.id, norm.host));
    if (!taken) {
      cf = await cfCreateHostname(ctx.env, norm.host);
      stmts.push(ctx.db.prepare(`INSERT INTO domains (hostname, restaurant_id, cf_custom_hostname_id, cf_status, ssl_status, details, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`)
        .bind(norm.host, r.id, (cf?.id as string) ?? null, (cf?.status as string) ?? null, (cf?.ssl_status as string) ?? null, JSON.stringify(cf ?? {}), n, n));
    }
  } else if (ed === "premium") {
    stmts.push(ctx.db.prepare(`DELETE FROM domains WHERE restaurant_id = ?`).bind(r.id));
  }
  await ctx.db.batch(stmts);
  return domainStatus(ctx, origin);
}

export async function clearPublicUrl(ctx: Ctx) {
  const r = rid(ctx);
  await ctx.db.batch([
    ctx.db.prepare(`UPDATE restaurants SET public_url = NULL, public_url_ready_at = NULL, public_url_check = NULL WHERE id = ?`).bind(r),
    ctx.db.prepare(`DELETE FROM domains WHERE restaurant_id = ?`).bind(r),
    auditStmt(ctx, "restaurant", r, "public_url_clear"),
  ]);
  return { ok: true };
}

// ───────────── Instrucciones paso a paso ─────────────
export async function domainStatus(ctx: Ctx, origin: string) {
  const r = await getRestaurant(ctx);
  const ed = edition(ctx.env);
  const norm = r.public_url ? normalizePublicUrl(r.public_url) : null;
  const domain = ed === "premium" && norm
    ? await ctx.db.prepare(`SELECT * FROM domains WHERE restaurant_id = ? AND hostname = ?`).bind(r.id, norm.host).first<Record<string, unknown>>()
    : null;
  return {
    edition: ed,
    test_url: testUrl(ctx.env, r, origin),
    public_url: r.public_url,
    mode: norm ? (norm.path === "/" ? "subdomain" : "path") : null,
    host: norm?.host ?? null,
    path: norm?.path ?? null,
    ready: !!r.public_url_ready_at,
    ready_at: r.public_url_ready_at,
    last_check: r.public_url_check ? JSON.parse(r.public_url_check) : null,
    published: r.published_version > 0,
    steps: norm ? instructions(ctx.env, r, norm, origin, domain) : [],
  };
}

type Step = { title: string; body: string; records?: { type: string; name: string; value: string; note?: string }[]; code?: string };

function instructions(env: Env, r: RestaurantRow, n: { host: string; path: string; url: string }, origin: string, domain: Record<string, unknown> | null): Step[] {
  const parts = n.host.split(".");
  const apex = parts.slice(-2).join(".");
  const sub = parts.length > 2 ? parts.slice(0, -2).join(".") : "@";
  if (edition(env) === "community") {
    const h = new URL(origin).hostname;
    const worker = h.endsWith(".workers.dev") ? h.split(".")[0] : "cartaqr";
    if (n.path === "/") {
      return [
        { title: "Tu dominio debe estar en Cloudflare", body: `La zona ${apex} tiene que estar activa en la misma cuenta de Cloudflare donde instalaste la carta. Si tu dominio .cl está en NIC Chile u otro proveedor, agrégalo en Cloudflare (Agregar un dominio → plan Free) y cambia los servidores DNS en NIC Chile por los dos que te indica Cloudflare. El cambio puede tardar algunas horas.` },
        { title: "Conecta el subdominio a tu carta", body: `En Cloudflare abre Workers y Pages → ${worker} → Configuración → Dominios y rutas → Agregar → Dominio personalizado, escribe ${n.host} y confirma. Cloudflare crea el registro DNS y el certificado HTTPS solo. Si ${n.host} ya tenía un registro CNAME, bórralo antes.` },
        { title: "Publica y verifica", body: "Publica tu carta y presiona «Verificar conexión». Cuando todo esté en verde, descarga el QR definitivo." },
      ];
    }
    return [
      { title: "Requisitos", body: `Tu sitio ${apex} debe pasar por Cloudflare: la zona ${apex} activa en esta misma cuenta y el registro DNS de ${n.host} con la nube naranja (proxied). El resto del sitio sigue funcionando en tu hosting actual: solo ${n.path} se envía a la carta.` },
      { title: "Agrega dos rutas al Worker", body: `En Cloudflare abre Workers y Pages → ${worker} → Configuración → Dominios y rutas → Agregar → Ruta. Crea estas dos rutas en la zona ${apex}:`, code: `${n.host}${n.path}\n${n.host}${n.path}/*`, records: [] },
      { title: "Evita la ruta con comodín corta", body: `No uses «${n.host}${n.path}*» (sin barra): también capturaría direcciones como ${n.path}-vinos o ${n.path}gena. Si igual llegan, la carta las devuelve a tu sitio, pero es mejor evitarlo.` },
      { title: "Publica y verifica", body: "Presiona «Verificar conexión». Revisamos que la carta abra en esa dirección y que la portada de tu sitio siga respondiendo." },
    ];
  }
  // Premium
  const target = env.SAAS_CNAME_TARGET || "cartas.trusttechsolutions.cl";
  if (n.path === "/") {
    const details = (domain?.details ? JSON.parse(String(domain.details)) : {}) as { ownership?: { name: string; value: string }; ssl_records?: { txt_name?: string; txt_value?: string }[] };
    const records: NonNullable<Step["records"]> = [{ type: "CNAME", name: sub === "@" ? n.host : sub, value: target, note: "Si tu DNS está en Cloudflare, déjalo con la nube gris (solo DNS)." }];
    if (details.ownership?.name) records.push({ type: "TXT", name: details.ownership.name, value: details.ownership.value, note: "Verificación de propiedad" });
    for (const s of details.ssl_records ?? []) if (s.txt_name) records.push({ type: "TXT", name: s.txt_name, value: s.txt_value ?? "", note: "Certificado HTTPS" });
    return [
      { title: "Crea el registro en el DNS de tu dominio", body: `Entra donde administras ${apex} (NIC Chile, tu hosting o Cloudflare) y agrega:`, records },
      ...(sub === "@" ? [{ title: "Ojo con el dominio raíz", body: `Muchos proveedores no permiten CNAME en ${apex}. Te recomendamos usar carta.${apex}.` }] : []),
      { title: "Espera la propagación y verifica", body: "Suele tardar entre 5 minutos y unas horas. Presiona «Verificar conexión»: activamos el certificado HTTPS automáticamente." },
    ];
  }
  const upstream = `https://${env.APP_HOST || "cartaqr.trusttechsolutions.cl"}/c/${r.slug}`;
  return [
    { title: "Configuración asistida", body: `Tu sitio actual debe reenviar (proxy inverso) todo lo que empiece con ${n.path} hacia tu carta en TrustTech. El resto del sitio no cambia. Envía estas instrucciones a quien administra tu web, o pídenos ayuda.` },
    { title: "Si tu sitio usa Nginx", body: "Agrega dentro del bloque server:", code: `location = ${n.path} { return 301 ${n.path}/; }\nlocation ${n.path}/ {\n  proxy_pass ${upstream}/;\n  proxy_set_header Host ${env.APP_HOST || "cartaqr.trusttechsolutions.cl"};\n  proxy_ssl_server_name on;\n}` },
    { title: "Si tu sitio usa Apache (.htaccess con mod_proxy)", body: "", code: `RewriteEngine On\nRewriteRule ^${n.path.slice(1)}/?(.*)$ ${upstream}/$1 [P,L]` },
    { title: "Si tu sitio ya está en Cloudflare", body: `Crea un Worker en tu cuenta con una ruta ${n.host}${n.path} y ${n.host}${n.path}/* que haga fetch a ${upstream}.` },
    { title: "Verifica", body: "Presiona «Verificar conexión»: revisamos que la carta abra y que la portada de tu sitio siga respondiendo." },
  ];
}

// ───────────── Verificación ─────────────
type CheckItem = { key: string; label: string; ok: boolean | null; detail: string };

async function tryFetch(url: string, timeoutMs = 7000) {
  try {
    const res = await net.fetch(url, { headers: { "user-agent": "CartaQR-verificador/1.0", accept: "*/*" }, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    const text = (await res.text()).slice(0, 200_000);
    return { ok: true as const, status: res.status, text };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

async function dnsLookup(host: string) {
  try {
    const res = await net.fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) });
    const j = (await res.json()) as { Status: number; Answer?: { type: number; data: string }[] };
    return { ok: j.Status === 0 && (j.Answer?.length ?? 0) > 0, answers: (j.Answer ?? []).map((a) => a.data).slice(0, 6) };
  } catch {
    return { ok: null as boolean | null, answers: [] as string[] };
  }
}

const checkSchema = z.object({
  browser: z.object({ restaurant_id: z.string().max(40).nullable(), version: z.number().int().nullable(), error: z.string().max(300).nullable().optional() }).nullable().optional(),
});

export async function checkDomain(ctx: Ctx, body: unknown, origin: string) {
  const { browser } = parse(checkSchema, body ?? {});
  const r = await getRestaurant(ctx);
  if (!r.public_url) throw new AppError("VALIDATION", "Primero escribe la dirección definitiva de tu carta");
  const n = normalizePublicUrl(r.public_url)!;
  const checks: CheckItem[] = [];

  const dns = await dnsLookup(n.host);
  checks.push({ key: "dns", label: `El dominio ${n.host} existe en internet`, ok: dns.ok, detail: dns.ok ? `Responde: ${dns.answers.join(", ")}` : dns.ok === false ? "Todavía no hay registros DNS. Revisa el paso 1 o espera la propagación." : "No se pudo consultar el DNS ahora." });

  const published = r.published_version > 0;
  checks.push({ key: "published", label: "La carta está publicada", ok: published, detail: published ? `Versión ${r.published_version}` : "Presiona «Publicar» antes de imprimir el QR." });

  const v = await tryFetch(verifyUrl(r.public_url));
  let serverOk = false;
  let detail = "";
  if (v.ok) {
    try {
      const j = JSON.parse(v.text) as { app?: string; restaurant_id?: string };
      serverOk = v.status === 200 && j.app === "cartaqr" && j.restaurant_id === r.id;
      detail = serverOk ? "Responde con HTTPS y muestra tu carta." : j.app === "cartaqr" ? "Esa dirección muestra la carta de OTRO local." : `Respondió ${v.status}, pero no es tu carta.`;
    } catch { detail = `Respondió ${v.status}, pero no es tu carta todavía.`; }
  } else detail = `No se pudo abrir: ${v.error}`;
  const browserOk = !!browser && browser.restaurant_id === r.id;
  if (!serverOk && browserOk) detail = "Tu navegador abrió la carta en esa dirección correctamente.";
  checks.push({ key: "https", label: `La carta abre en ${n.url}`, ok: serverOk || browserOk, detail });

  if (n.path !== "/") {
    const root = await tryFetch(`https://${n.host}/`);
    const okRoot = root.ok && root.status < 400 && !root.text.includes(`name="cartaqr-restaurant"`);
    checks.push({
      key: "site", label: `El resto de ${n.host} sigue funcionando`, ok: root.ok ? okRoot : null,
      detail: !root.ok ? `No se pudo revisar la portada: ${root.error}` : okRoot ? `La portada respondió ${root.status} desde tu sitio.` : root.status >= 400 ? `La portada respondió ${root.status}.` : "La portada muestra la carta: revisa que la ruta sea solo para " + n.path,
    });
  }

  if (edition(ctx.env) === "premium" && n.path === "/") {
    const d = await ctx.db.prepare(`SELECT * FROM domains WHERE hostname = ? AND restaurant_id = ?`).bind(n.host, r.id).first<{ cf_custom_hostname_id: string | null; details: string }>();
    if (d?.cf_custom_hostname_id) {
      const cf = await cfGetHostname(ctx.env, d.cf_custom_hostname_id);
      if (cf) {
        await ctx.db.prepare(`UPDATE domains SET cf_status = ?, ssl_status = ?, details = ?, updated_at = ? WHERE hostname = ?`)
          .bind(cf.status, cf.ssl_status, JSON.stringify(cf), iso(ctx.now), n.host).run();
        const ok = cf.status === "active" && cf.ssl_status === "active";
        checks.push({ key: "cf", label: "Certificado HTTPS emitido", ok, detail: ok ? "Activo" : `Estado: ${cf.status} / certificado: ${cf.ssl_status}${cf.errors.length ? ` · ${cf.errors.join("; ")}` : ""}` });
      }
    }
  }

  const ready = checks.filter((c) => c.key !== "dns").every((c) => c.ok === true || (c.key === "site" && c.ok === null));
  const result = { checked_at: iso(ctx.now), url: r.public_url, ready, checks };
  await ctx.db.batch([
    ctx.db.prepare(`UPDATE restaurants SET public_url_check = ?, public_url_ready_at = ? WHERE id = ?`).bind(JSON.stringify(result), ready ? r.public_url_ready_at ?? iso(ctx.now) : null, r.id),
    auditStmt(ctx, "restaurant", r.id, "public_url_check", { ready }),
  ]);
  return { ...(await domainStatus(ctx, origin)), last_check: result };
}

// ───────────── Cloudflare for SaaS (Premium, opcional) ─────────────
const CF = "https://api.cloudflare.com/client/v4";

async function cfCreateHostname(env: Env, hostname: string) {
  if (!env.CF_API_TOKEN || !env.CF_ZONE_ID) return null;
  const res = await net.fetch(`${CF}/zones/${env.CF_ZONE_ID}/custom_hostnames`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ hostname, ssl: { method: "http", type: "dv" } }),
  });
  const j = (await res.json()) as { success: boolean; errors?: { message: string }[]; result?: any };
  if (!j.success) throw new AppError("VALIDATION", `Cloudflare rechazó el dominio: ${(j.errors ?? []).map((e) => e.message).join("; ") || res.status}`);
  return summarize(j.result);
}

async function cfGetHostname(env: Env, id: string) {
  if (!env.CF_API_TOKEN || !env.CF_ZONE_ID) return null;
  const res = await net.fetch(`${CF}/zones/${env.CF_ZONE_ID}/custom_hostnames/${id}`, { headers: { authorization: `Bearer ${env.CF_API_TOKEN}` } });
  const j = (await res.json()) as { success: boolean; result?: any };
  return j.success ? summarize(j.result) : null;
}

function summarize(x: any) {
  return {
    id: String(x?.id ?? ""),
    status: String(x?.status ?? "pending"),
    ssl_status: String(x?.ssl?.status ?? "pending"),
    ownership: x?.ownership_verification ? { name: x.ownership_verification.name, value: x.ownership_verification.value } : undefined,
    ssl_records: (x?.ssl?.validation_records ?? []).map((v: any) => ({ txt_name: v.txt_name, txt_value: v.txt_value, http_url: v.http_url })),
    errors: [...(x?.verification_errors ?? []), ...((x?.ssl?.validation_errors ?? []).map((e: any) => e?.message))].filter(Boolean) as string[],
  };
}

/** Premium: ¿a qué local corresponde este host? */
export async function restaurantForHost(db: D1Database, host: string) {
  return db.prepare(`SELECT d.restaurant_id, r.status, r.public_url FROM domains d JOIN restaurants r ON r.id = d.restaurant_id WHERE d.hostname = ?`)
    .bind(host.toLowerCase()).first<{ restaurant_id: string; status: string; public_url: string | null }>();
}
