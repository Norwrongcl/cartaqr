// Vista pública de la carta: HTML generado en el Worker, sin JavaScript, con CSS en línea.
// Una sola consulta a D1 y ~10–40 KB de HTML: carga rápido en celulares con mala señal.
import { FONTS, type MenuSnapshot, type PublicCategory, type PublicItem } from "../../shared/menu";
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
const sizesOf = (it: PublicItem) => it.variants ?? [];

/**
 * Columnas de tamaños compartidas por la categoría (típico de cafetería: Chico · Mediano · Grande).
 * Se usan si al menos 2 productos tienen tamaños y todos los que tienen usan los mismos, en el mismo orden.
 */
export function sharedSizeColumns(c: PublicCategory): string[] | null {
  const withSizes = c.items.filter((i) => sizesOf(i).length > 0);
  if (withSizes.length < 2) return null;
  const key = (i: PublicItem) => sizesOf(i).map((v) => v.label.toLocaleLowerCase("es-CL")).join("|");
  const first = key(withSizes[0]!);
  if (!withSizes.every((i) => key(i) === first)) return null;
  return sizesOf(withSizes[0]!).map((v) => v.label);
}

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

  const img96 = (id: string, size: number) => `<img src="${esc(img(id))}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async">`;
  const soldBadge = (it: PublicItem) => (it.sold_out ? ` <span class="badge">Agotado</span>` : "");
  const priceTxt = (it: PublicItem, v: number) => `${it.sold_out ? `<span class="sr">Precio: </span>` : ""}${esc(formatCLP(v))}`;

  // Tarjeta: precio único o lista de tamaños con su precio.
  const card = (it: PublicItem) => {
    const sizes = sizesOf(it);
    const price = sizes.length
      ? `<ul class="sizes" aria-label="Tamaños">${sizes.map((v) => `<li><span>${esc(v.label)}</span> <b>${priceTxt(it, v.price)}</b></li>`).join("")}</ul>`
      : it.price != null ? `<div class="price">${priceTxt(it, it.price)}</div>` : "";
    return `
    <li class="item${it.sold_out ? " out" : ""}">
      <div class="txt">
        <h3>${esc(it.name)}${soldBadge(it)}</h3>
        ${it.description ? `<p>${nl2br(it.description)}</p>` : ""}
        ${price}
      </div>
      ${it.image ? img96(it.image, 96) : ""}
    </li>`;
  };

  // Tabla: una fila por producto y una columna por tamaño, con los nombres de tamaño una sola vez.
  const table = (c: PublicCategory, cols: string[]) => `
  <div class="board${c.items.length >= 4 ? " split" : ""}" style="--n:${cols.length}" role="table" aria-label="${esc(c.name)}">
    <div class="row head" role="row"><span role="columnheader"><span class="sr">Producto</span></span>${cols.map((l) => `<span role="columnheader">${esc(l)}</span>`).join("")}</div>
    ${c.items.length >= 4 ? `<div class="row head head2" aria-hidden="true"><span></span>${cols.map((l) => `<span>${esc(l)}</span>`).join("")}</div>` : ""}
    ${c.items.map((it) => {
      const sizes = sizesOf(it);
      const cells = sizes.length
        ? sizes.map((v) => `<span class="p" role="cell">${priceTxt(it, v.price)}</span>`).join("")
        : `<span class="p one" role="cell">${it.price != null ? priceTxt(it, it.price) : ""}</span>`;
      return `<div class="row${it.sold_out ? " out" : ""}" role="row">
      <div class="nm" role="rowheader">${it.image ? img96(it.image, 56) : ""}<div><h3>${esc(it.name)}${soldBadge(it)}</h3>${it.description ? `<p>${nl2br(it.description)}</p>` : ""}</div></div>${cells}
    </div>`;
    }).join("")}
  </div>`;

  const sections = cats.map((c) => {
    const cols = sharedSizeColumns(c);
    return `
<section id="${esc(c.id)}" aria-labelledby="h-${esc(c.id)}">
  <h2 id="h-${esc(c.id)}">${esc(c.name)}</h2>
  ${c.description ? `<p class="cdesc">${nl2br(c.description)}</p>` : ""}
  ${cols ? table(c, cols) : `<ul class="items">${c.items.map(card).join("")}
  </ul>`}
</section>`;
  }).join("");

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
.wrap{max-width:1200px;margin:0 auto;padding:0 16px}
@media(min-width:900px){.wrap{padding:0 32px}}
.banner{background:#111;color:#fff;text-align:center;font:600 13px/1.4 system-ui,sans-serif;padding:8px 12px}
header{text-align:center;padding:28px 0 8px}
header img{width:96px;height:96px;object-fit:contain;border-radius:20px;background:var(--sf);box-shadow:0 1px 3px var(--ln)}
h1{font-size:clamp(26px,7vw,36px);margin:12px 0 4px}
.tag{margin:0;color:var(--mu)}
.cats{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--ln);margin:16px -16px 0}
@media(min-width:900px){.cats{margin:16px -32px 0}.cats ul{padding:10px 32px;justify-content:center;flex-wrap:wrap}}
.cats ul{display:flex;gap:8px;overflow-x:auto;list-style:none;margin:0;padding:10px 16px;scrollbar-width:none}
.cats a{display:block;white-space:nowrap;padding:7px 14px;border-radius:999px;background:var(--sf);border:1px solid var(--ln);color:var(--tx);text-decoration:none;font-size:15px}
.cats a:focus-visible,a:focus-visible{outline:3px solid var(--ac);outline-offset:2px}
section{scroll-margin-top:64px;padding-top:20px}
h2{font-size:24px;margin:8px 0 4px;color:var(--ac)}
.cdesc{margin:0 0 6px;color:var(--mu)}
.items{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))}
.item{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;background:var(--sf);border:1px solid var(--ln);border-radius:16px;padding:14px}
.item h3{font-size:17px;margin:0}
.item p{margin:4px 0 0;color:var(--mu);font-size:15px}
.item img{flex:none;width:96px;height:96px;object-fit:cover;border-radius:12px;background:var(--ln)}
.price{margin-top:6px;font-weight:700;font-size:16px}
.sizes{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.sizes li{padding:3px 10px;border-radius:999px;border:1px solid var(--ln);font-size:14px;white-space:nowrap}
.sizes span{color:var(--mu)}.sizes b{font-weight:700}
.out .sizes b{text-decoration:line-through}
.board{margin-top:8px;background:var(--sf);border:1px solid var(--ln);border-radius:16px;padding:4px 14px}
.row{display:grid;grid-template-columns:minmax(0,1fr) repeat(var(--n),minmax(62px,auto));gap:4px 10px;align-items:center;padding:12px 0;border-top:1px solid var(--ln)}
.row.head{border-top:0;padding:10px 0 6px;font:700 12px/1.2 system-ui,sans-serif;text-transform:uppercase;letter-spacing:.05em;color:var(--mu)}
.row.head span,.row .p{text-align:right}
.row .nm{display:flex;gap:10px;align-items:center;min-width:0}
.row .nm img{flex:none;width:56px;height:56px;object-fit:cover;border-radius:10px;background:var(--ln)}
.row h3{font-size:16px;margin:0}.row p{margin:2px 0 0;color:var(--mu);font-size:14px}
.row .p{font-weight:700;white-space:nowrap}.row .one{grid-column:span var(--n)}
.out .p{text-decoration:line-through}
.head2{display:none}
@media(min-width:900px){.row{grid-template-columns:minmax(0,1fr) repeat(var(--n),minmax(80px,auto));gap:4px 20px}.row h3{font-size:17px}}
@media(min-width:1000px){.board.split{display:grid;grid-template-columns:1fr 1fr;column-gap:40px}.board.split .head2{display:grid}}
.out{opacity:.62}.out .price{text-decoration:line-through}
.badge{display:inline-block;vertical-align:2px;margin-left:6px;padding:1px 8px;border-radius:999px;background:var(--tx);color:var(--bg);font:700 11px/1.6 system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.info{list-style:none;padding:16px;margin:28px auto 0;max-width:720px;background:var(--sf);border:1px solid var(--ln);border-radius:16px;display:grid;gap:6px}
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
