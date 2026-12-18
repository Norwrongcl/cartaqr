// Página de inicio de CartaQR Premium (host del panel de TrustTech): qué es, precio y cómo se contrata.
import { esc } from "./render";
import { formatCLP } from "../../shared/format";
import type { Env } from "../core";

export function renderLanding(env: Env): Response {
  const price = formatCLP(Number(env.PRICE_CLP ?? 4990) || 4990);
  const email = env.CONTACT_EMAIL ?? "contacto@trusttechsolutions.cl";
  const html = `<!doctype html><html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>CartaQR · Tu carta en tu propio dominio</title>
<meta name="description" content="Tu carta en tu propio dominio. Cambia los precios cuando quieras y conserva el mismo QR.">
<style>
*{box-sizing:border-box}body{margin:0;font:17px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#2b2118;background:#fbf7f2}
.w{max-width:960px;margin:0 auto;padding:0 20px}header{padding:20px 0;display:flex;justify-content:space-between;align-items:center}
.logo{font-weight:800;font-size:20px}.logo span{color:#b4441c}a{color:#b4441c}
.btn{display:inline-block;padding:12px 20px;border-radius:12px;background:#b4441c;color:#fff;text-decoration:none;font-weight:700}
.btn.alt{background:transparent;color:#2b2118;border:2px solid #2b2118}
h1{font-size:clamp(32px,6vw,52px);line-height:1.1;margin:40px 0 12px}.lead{font-size:20px;max-width:640px;color:#5b4c40}
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin:40px 0}
.card{background:#fff;border:1px solid #eadfd3;border-radius:18px;padding:22px}.card h2{margin:0 0 6px;font-size:22px}
.price{font-size:34px;font-weight:800}ul{padding-left:20px}li{margin:4px 0}.small{font-size:14px;color:#6d5d50}
footer{padding:40px 0;color:#6d5d50;font-size:14px}
</style></head><body><div class="w">
<header><div class="logo">Carta<span>QR</span></div><div><a href="/panel/ingresar">Ingresar</a></div></header>
<h1>Tu carta en tu propio dominio.</h1>
<p class="lead">Cambia los precios cuando quieras y conserva el mismo QR. Carga tu logo y tus productos desde el celular, previsualiza y publica.</p>
<p><a class="btn" href="/panel/registro">Crear mi carta</a> &nbsp; <a class="btn alt" href="#planes">Ver planes</a></p>
<div class="grid" id="planes">
<section class="card"><h2>Community</h2><div class="price">Gratis</div>
<ul><li>Se instala en tu propia cuenta de Cloudflare con un botón</li><li>Productos sin límite, tu dominio, QR imprimible</li><li>Exporta e importa tu carta</li><li>Firma «Desarrollado por TrustTech Solutions»</li></ul>
<p class="small">Tú administras la cuenta de Cloudflare.</p><p><a href="${esc(env.COMMUNITY_URL ?? "https://github.com/Norwrongcl/cartaqr")}">Instrucciones de instalación</a></p></section>
<section class="card"><h2>Premium</h2><div class="price">${esc(price)} <span style="font-size:16px;font-weight:500">al mes</span></div>
<ul><li>Lo alojamos y mantenemos nosotros: sin cuentas técnicas</li><li>Conecta carta.tulocal.cl con un registro DNS</li><li>Puedes ocultar la firma</li><li>Opción «Quiero una carta a medida»</li></ul>
<p class="small"><strong>Cómo se contrata (piloto):</strong> crea tu cuenta y carga tu carta gratis. Cuando quieras publicarla, escríbenos a <a href="mailto:${esc(email)}">${esc(email)}</a>; te enviamos los datos de pago y activamos tu cuenta a mano, normalmente el mismo día hábil.</p></section>
</div>
<footer>CartaQR es un producto de TrustTech Solutions · Chile · Precios en CLP</footer>
</div></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}
