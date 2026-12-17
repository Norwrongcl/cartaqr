// Flujo completo Community: instalar, crear carta, publicar, abrir desde la URL del QR, cambiar un precio
// sin cambiar el enlace, marcar agotado, dominio propio y verificación.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/server/core";
import { net } from "../src/server/services/domain";
import { Client, SETUP_CODE, communityOwner, fakeProof, setupEnv, uploadImage } from "./helpers";
import { randomSalt } from "../src/shared/password";

let env: Env;
let dispose: () => Promise<void>;
let owner: Client;
const ids: Record<string, string> = {};

beforeAll(async () => ({ env, dispose } = await setupEnv("community")));
afterAll(async () => { vi.restoreAllMocks(); await dispose(); });

describe("instalación Community", () => {
  it("la raíz invita a ir al panel mientras no hay dueño", async () => {
    const c = new Client(env);
    const cfg = await c.req("GET", "/auth/config");
    expect(cfg.json).toMatchObject({ edition: "community", needs_setup: true, setup_code_configured: true });
    const home = await c.raw("GET", "/");
    expect(home.status).toBe(200);
    expect(home.text).toContain("Ir al panel");
  });

  it("exige la clave de instalación para crear la cuenta del dueño", async () => {
    const c = new Client(env);
    const bad = await c.req("POST", "/auth/bootstrap", { setup_code: "incorrecta", email: "x@y.cl", restaurant_name: "X", salt: randomSalt(), proof: fakeProof() });
    expect(bad.status).toBe(403);
    owner = await communityOwner(env);
    const again = await new Client(env).req("POST", "/auth/bootstrap", { setup_code: SETUP_CODE, email: "otro@y.cl", restaurant_name: "Y", salt: randomSalt(), proof: fakeProof() });
    expect(again.status).toBe(409);
  });

  it("sin sesión la API responde 401 y sin CSRF las escrituras 403", async () => {
    expect((await new Client(env).req("GET", "/api/menu")).status).toBe(401);
    const noCsrf = await owner.raw("POST", "/api/categories", { body: JSON.stringify({ name: "X" }), headers: { "content-type": "application/json" } });
    expect(noCsrf.status).toBe(403);
  });
});

describe("crear y publicar la carta", () => {
  it("edita local, logo, tipografía y colores", async () => {
    const logo = await uploadImage(owner, 1);
    expect(logo.status).toBe(201);
    ids.logo = logo.json.id;
    const r = await owner.req("PATCH", "/api/restaurant", {
      name: "Pepito Sánguches",
      profile: { tagline: "Sánguches y café desde 1998", address: "Av. Brasil 123, Valparaíso", phone: "+56 9 1234 5678", instagram: "@pepito" },
      theme: { font: "clasica", accent: "#c62f2f" },
      logo_image_id: ids.logo,
    });
    expect(r.status).toBe(200);
    expect(r.json.theme).toMatchObject({ font: "clasica", accent: "#c62f2f" });
    const badColor = await owner.req("PATCH", "/api/restaurant", { theme: { accent: "red;}body{display:none" } });
    expect(badColor.status).toBe(422);
    const hide = await owner.req("PATCH", "/api/restaurant", { hide_branding: true });
    expect(hide.status).toBe(402); // Community siempre lleva la firma
  });

  it("crea categorías y platos con precio en CLP, foto y orden", async () => {
    const cat = await owner.req("POST", "/api/categories", { name: "Sánguches" });
    const bebidas = await owner.req("POST", "/api/categories", { name: "Bebidas" });
    ids.cat = cat.json.id;
    ids.bebidas = bebidas.json.id;
    const foto = await uploadImage(owner, 2);
    const chacarero = await owner.req("POST", "/api/items", { category_id: ids.cat, name: "Chacarero", description: "Carne, poroto verde, tomate y ají", price: "$8.990", image_id: foto.json.id });
    expect(chacarero.status).toBe(201);
    expect(chacarero.json.price).toBe(8990);
    ids.chacarero = chacarero.json.id;
    const italiano = await owner.req("POST", "/api/items", { category_id: ids.cat, name: "Italiano", price: 7490 });
    ids.italiano = italiano.json.id;
    const decimal = await owner.req("POST", "/api/items", { category_id: ids.cat, name: "Malo", price: "12,5" });
    expect(decimal.status).toBe(422);
    await owner.req("POST", "/api/items", { category_id: ids.bebidas, name: "Café", price: 2500 });
    // Reordenar: Italiano primero
    expect((await owner.req("POST", "/api/items/reorder", { ids: [ids.italiano, ids.chacarero] })).status).toBe(200);
    const menu = await owner.req("GET", "/api/menu");
    expect(menu.json.categories[0].items.map((i: any) => i.name)).toEqual(["Italiano", "Chacarero"]);
  });

  it("la carta pública no existe hasta publicar, pero la vista previa sí", async () => {
    const pub = await new Client(env).raw("GET", "/");
    expect(pub.status).toBe(404);
    const prev = await owner.raw("GET", "/api/preview");
    expect(prev.status).toBe(200);
    expect(prev.text).toContain("Chacarero");
    expect(prev.text).toContain("Vista previa");
    expect((await new Client(env).raw("GET", "/api/preview")).status).toBe(401);
  });

  it("publica y la carta abre sin sesión, con precios CLP y firma de TrustTech", async () => {
    const p = await owner.req("POST", "/api/publish");
    expect(p.status).toBe(200);
    expect(p.json.version).toBe(1);
    const pub = await new Client(env).raw("GET", "/");
    expect(pub.status).toBe(200);
    expect(pub.headers.get("content-type")).toContain("text/html");
    expect(pub.text).toContain("Pepito Sánguches");
    expect(pub.text).toMatch(/\$8\.990/);
    expect(pub.text).toContain("Desarrollado por TrustTech Solutions");
    expect(pub.text).not.toContain("<script");
    // La foto del plato se sirve pública y cacheable
    const img = /src="(\/img\/img_[a-f0-9]+)"/.exec(pub.text)![1];
    const ires = await new Client(env).raw("GET", img);
    expect(ires.status).toBe(200);
    expect(ires.headers.get("cache-control")).toContain("immutable");
  });
});

describe("cambiar precios conservando el mismo QR", () => {
  it("el cambio no se ve hasta publicar; luego aparece en la MISMA dirección", async () => {
    const domain = await owner.req("PUT", "/api/domain", { url: "carta.pepito.cl" });
    expect(domain.status).toBe(200);
    expect(domain.json.public_url).toBe("https://carta.pepito.cl/");
    const qrUrl = domain.json.public_url;
    await owner.req("POST", "/api/publish");
    const before = await new Client(env).raw("GET", qrUrl);
    expect(before.text).toMatch(/\$8\.990/);
    const etag = before.headers.get("etag")!;

    await owner.req("PATCH", `/api/items/${ids.chacarero}`, { price: "9.490" });
    const draftOnly = await new Client(env).raw("GET", qrUrl);
    expect(draftOnly.text).toMatch(/\$8\.990/); // los comensales aún ven el precio publicado
    expect((await owner.req("GET", "/api/restaurant")).json.has_unpublished_changes).toBe(true);

    await owner.req("POST", "/api/publish");
    const after = await new Client(env).raw("GET", qrUrl);
    expect(after.text).toMatch(/\$9\.490/);
    expect(after.text).not.toMatch(/\$8\.990/);
    expect(after.headers.get("etag")).not.toBe(etag);
    expect((await owner.req("GET", "/api/domain")).json.public_url).toBe(qrUrl); // el QR no cambia
  });

  it("devuelve 304 si la carta no cambió (carga rápida)", async () => {
    const c = new Client(env);
    const a = await c.raw("GET", "https://carta.pepito.cl/");
    const b = await c.raw("GET", "https://carta.pepito.cl/", { headers: { "if-none-match": a.headers.get("etag")! } });
    expect(b.status).toBe(304);
  });

  it("un plato agotado se muestra como agotado sin borrarlo", async () => {
    await owner.req("PATCH", `/api/items/${ids.italiano}`, { sold_out: true });
    await owner.req("POST", "/api/publish");
    const pub = await new Client(env).raw("GET", "https://carta.pepito.cl/");
    expect(pub.text).toMatch(/Italiano <span class="badge">Agotado<\/span>/);
    const menu = await owner.req("GET", "/api/menu");
    expect(menu.json.categories[0].items.find((i: any) => i.id === ids.italiano).sold_out).toBe(true);
  });

  it("un plato oculto no aparece en la carta pública", async () => {
    await owner.req("PATCH", `/api/items/${ids.italiano}`, { visible: false });
    await owner.req("POST", "/api/publish");
    const pub = await new Client(env).raw("GET", "https://carta.pepito.cl/");
    expect(pub.text).not.toContain("Italiano");
    await owner.req("PATCH", `/api/items/${ids.italiano}`, { visible: true, sold_out: false });
  });
});

describe("verificación del dominio", () => {
  it("expone el endpoint de verificación con CORS y verifica la conexión", async () => {
    const v = await new Client(env).raw("GET", "https://carta.pepito.cl/__cartaqr/verify");
    expect(v.json.app).toBe("cartaqr");
    expect(v.headers.get("access-control-allow-origin")).toBe("*");
    const me = await owner.req("GET", "/api/restaurant");
    // Simula internet: DNS responde y el dominio sirve este Worker.
    const spy = vi.spyOn(net, "fetch").mockImplementation(async (input) => {
      const u = String(input);
      if (u.startsWith("https://cloudflare-dns.com")) return Response.json({ Status: 0, Answer: [{ type: 1, data: "104.21.0.1" }] });
      if (u === "https://carta.pepito.cl/__cartaqr/verify") return handleViaWorker(u);
      return new Response("no", { status: 404 });
    });
    const res = await owner.req("POST", "/api/domain/check", {});
    expect(res.status).toBe(200);
    expect(res.json.last_check.ready).toBe(true);
    expect(res.json.ready).toBe(true);
    expect(me.json.id).toBeTruthy();
    spy.mockRestore();
  });

  it("no queda lista si la dirección muestra otra cosa", async () => {
    const spy = vi.spyOn(net, "fetch").mockImplementation(async (input) => {
      const u = String(input);
      if (u.startsWith("https://cloudflare-dns.com")) return Response.json({ Status: 3 });
      return new Response("<html>Hosting por defecto</html>", { status: 200 });
    });
    const res = await owner.req("POST", "/api/domain/check", {});
    expect(res.json.ready).toBe(false);
    expect(res.json.last_check.checks.find((c: any) => c.key === "https").ok).toBe(false);
    spy.mockRestore();
  });
});

async function handleViaWorker(url: string) {
  const r = await new Client(env).raw("GET", url);
  return new Response(r.text, { status: r.status, headers: r.headers });
}

describe("recuperar acceso sin correo", () => {
  it("con la clave de instalación se fija una contraseña nueva", async () => {
    const c = new Client(env);
    const bad = await c.req("POST", "/auth/recover", { setup_code: "nope-nope", email: "duena@pepito.cl", salt: randomSalt(), proof: fakeProof("z") });
    expect(bad.status).toBe(403);
    const ok = await c.req("POST", "/auth/recover", { setup_code: SETUP_CODE, email: "duena@pepito.cl", salt: randomSalt(), proof: fakeProof("z") });
    expect(ok.status).toBe(200);
    // La sesión anterior del dueño quedó revocada
    expect((await owner.req("GET", "/api/me")).status).toBe(401);
    const login = await new Client(env).req("POST", "/auth/login", { email: "duena@pepito.cl", proof: fakeProof("z") });
    expect(login.status).toBe(200);
  });
});
