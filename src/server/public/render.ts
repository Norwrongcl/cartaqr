// Vista pública de la carta: HTML generado en el Worker, sin JavaScript, con CSS en línea.
// Una sola consulta a D1 y ~10–40 KB de HTML: carga rápido en celulares con mala señal.
import { FONTS, type MenuSnapshot } from "../../shared/menu";
import { formatCLP } from "../../shared/format";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface RenderOptions {
  /** Prefijo para las imágenes: "" (raíz), "/carta" (ruta en el dominio del local) o "https://host" (Premium). */
  imageBase: string;
  productUrl: string;
  /** Community siempre muestra la firma; Premium puede ocultarla. */
  allowHideBranding: boolean;
  banner?: string | null;
  canonical?: string | null;
  noindex?: boolean;
}

const nl2br = (s: string) => esc(s).replace(/\n/g, "<br>");

export function renderMenu(m: MenuSnapshot, o: RenderOptions): string {
  const t = m.theme;
  const img = (id: string) => `${o.imageBase}/img/${id}`;
  const cats = m.categories.filter((c) => c.items.length > 0 || c.description);
  const showBrand = !(o.allowHideBranding && m.hide_branding);
  const p = m.profile;
  const ig = p.instagram.replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//, "").replace(/\/.*$/, "");
  const tel = p.phone.replace(/[^\d+]/g, "");

  const nav = cats.length > 1
    ? `<nav class="cats" aria-label="Categorías"><ul>${cats.map((c) => `<li><a href="#${esc(c.id)}">${esc(c.name)}</a></li>`).join("")}</ul></nav>`
    : "";

  const sections = cats.map((c) => `
<section id="${esc(c.id)}" aria-labelledby="h-${esc(c.id)}">
  <h2 id="h-${esc(c.id)}">${esc(c.name)}</h2>
  ${c.description ? `<p class="cdesc">${nl2br(c.description)}</p>` : ""}
  <ul class="items">${c.items.map((it) => `
    <li class="item${it.sold_out ? " out" : ""}">
      <div class="txt">
        <h3>${esc(it.name)}${it.sold_out ? ` <span class="badge">Agotado</span>` : ""}</h3>
        ${it.description ? `<p>${nl2br(it.description)}</p>` : ""}
        ${it.price != null ? `<div class="price">${it.sold_out ? `<span class="sr">Precio: </span>` : ""}${esc(formatCLP(it.price))}</div>` : ""}
      </div>
      ${it.image ? `<img src="${esc(img(it.image))}" alt="" width="96" height="96" loading="lazy" decoding="async">` : ""}
    </li>`).join("")}
  </ul>
</section>`).join("");

  const info = [
    p.address && `<li>📍 ${esc(p.address)}</li>`,
    p.hours && `<li>🕒 ${nl2br(p.hours)}</li>`,
    p.phone && `<li>📞 <a href="tel:${esc(tel)}">${esc(p.phone)}</a></li>`,
    ig && `<li>📷 <a href="https://instagram.com/${esc(ig)}" rel="noopener">@${esc(ig)}</a></li>`,
  ].filter(Boolean).join("");

  return `<!doctype html>
<html lang="es-CL">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Carta · ${esc(m.name)}</title>
<meta name="description" content="${esc(p.tagline || `Carta de ${m.name}`)}">
<meta name="theme-color" content="${t.background}">
<meta name="cartaqr-restaurant" content="${esc(m.restaurant_id)}">
${o.noindex ? `<meta name="robots" content="noindex">` : ""}
${o.canonical ? `<link rel="canonical" href="${esc(o.canonical)}">` : ""}
${m.logo ? `<link rel="icon" href="${esc(img(m.logo))}">` : ""}
<style>
:root{--bg:${t.background};--sf:${t.surface};--tx:${t.text};--ac:${t.accent};--mu:color-mix(in srgb,var(--tx) 68%,var(--bg));--ln:color-mix(in srgb,var(--tx) 12%,transparent)}
*{box-sizing:border-box}
html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--tx);font:16px/1.5 ${FONTS[t.font].stack}}
h1,h2,h3{font-family:${FONTS[t.heading_font].stack};line-height:1.2}
a{color:var(--ac)}
.wrap{max-width:720px;margin:0 auto;padding:0 16px}
.banner{background:#111;color:#fff;text-align:center;font:600 13px/1.4 system-ui,sans-serif;padding:8px 12px}
header{text-align:center;padding:28px 0 8px}
header img{width:96px;height:96px;object-fit:contain;border-radius:20px;background:var(--sf);box-shadow:0 1px 3px var(--ln)}
h1{font-size:clamp(26px,7vw,36px);margin:12px 0 4px}
.tag{margin:0;color:var(--mu)}
.cats{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--ln);margin:16px -16px 0}
.cats ul{display:flex;gap:8px;overflow-x:auto;list-style:none;margin:0;padding:10px 16px;scrollbar-width:none}
.cats a{display:block;white-space:nowrap;padding:7px 14px;border-radius:999px;background:var(--sf);border:1px solid var(--ln);color:var(--tx);text-decoration:none;font-size:15px}
.cats a:focus-visible,a:focus-visible{outline:3px solid var(--ac);outline-offset:2px}
section{scroll-margin-top:64px;padding-top:20px}
h2{font-size:24px;margin:8px 0 4px;color:var(--ac)}
.cdesc{margin:0 0 6px;color:var(--mu)}
.items{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:10px}
.item{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;background:var(--sf);border:1px solid var(--ln);border-radius:16px;padding:14px}
.item h3{font-size:17px;margin:0}
.item p{margin:4px 0 0;color:var(--mu);font-size:15px}
.item img{flex:none;width:96px;height:96px;object-fit:cover;border-radius:12px;background:var(--ln)}
.price{margin-top:6px;font-weight:700;font-size:16px}
.out{opacity:.62}.out .price{text-decoration:line-through}
.badge{display:inline-block;vertical-align:2px;margin-left:6px;padding:1px 8px;border-radius:999px;background:var(--tx);color:var(--bg);font:700 11px/1.6 system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.info{list-style:none;padding:16px;margin:28px 0 0;background:var(--sf);border:1px solid var(--ln);border-radius:16px;display:grid;gap:6px}
.note{color:var(--mu);font-size:14px;margin:16px 0 0;text-align:center}
.empty{text-align:center;color:var(--mu);padding:40px 0}
footer{text-align:center;padding:28px 0 40px;font-size:13px;color:var(--mu)}
footer a{color:var(--mu)}
</style>
</head>
<body>
${o.banner ? `<div class="banner" role="note">${esc(o.banner)}</div>` : ""}
<div class="wrap">
<header>
  ${m.logo ? `<img src="${esc(img(m.logo))}" alt="Logo de ${esc(m.name)}" width="96" height="96">` : ""}
  <h1>${esc(m.name)}</h1>
  ${p.tagline ? `<p class="tag">${esc(p.tagline)}</p>` : ""}
</header>
${nav}
<main>
${sections || `<p class="empty">La carta se está preparando. Vuelve pronto.</p>`}
${info ? `<ul class="info">${info}</ul>` : ""}
${p.note ? `<p class="note">${nl2br(p.note)}</p>` : ""}
</main>
<footer>
  <div>Precios en pesos chilenos (CLP), IVA incluido.</div>
  ${showBrand ? `<div style="margin-top:6px"><a href="${esc(o.productUrl)}" rel="noopener">Desarrollado por TrustTech Solutions</a></div>` : ""}
</footer>
</div>
</body>
</html>`;
}

/** Página simple para estados sin carta (no publicada, dominio desconocido, etc.). */
export function renderNotice(title: string, body: string, status = 200, extra = ""): Response {
  const html = `<!doctype html><html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fbf7f2;color:#2b2118;font:16px/1.5 system-ui,sans-serif;padding:24px;text-align:center}main{max-width:440px}h1{font-size:24px}a{color:#b4441c}</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(body)}</p>${extra}</main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
