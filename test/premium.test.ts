// Premium: registro, activación manual por TrustTech, aislamiento entre locales y dominio propio.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/server/core";
import { net } from "../src/server/services/domain";
import { Client, premiumOwner, setupEnv, superadmin, uploadImage } from "./helpers";

let env: Env;
let dispose: () => Promise<void>;
let a: Client; // Pepito
let b: Client; // Donde Juan
let admin: Client;
const A: Record<string, string> = {};
const B: Record<string, string> = {};

beforeAll(async () => {
  ({ env, dispose } = await setupEnv("premium"));
  a = await premiumOwner(env, "pepito@pepito.cl", "Pepito");
  b = await premiumOwner(env, "juan@dondejuan.cl", "Donde Juan");
  admin = await superadmin(env);
  for (const [c, ids, name] of [[a, A, "Lomito"], [b, B, "Completo"]] as const) {
    const cat = await c.req("POST", "/api/categories", { name: "Carta" });
    ids.cat = cat.json.id;
    const it = await c.req("POST", "/api/items", { category_id: ids.cat, name, price: 5000 });
    ids.item = it.json.id;
    ids.img = (await uploadImage(c, name.length)).json.id;
    ids.rid = (await c.req("GET", "/api/me")).json.restaurant.id;
    ids.slug = (await c.req("GET", "/api/me")).json.restaurant.slug;
  }
});
afterAll(async () => { vi.restoreAllMocks(); await dispose(); });

describe("registro y activación manual", () => {
  it("la landing explica el precio y cómo se contrata", async () => {
    const r = await new Client(env, "http://localhost:8788").raw("GET", "/");
    expect(r.text).toContain("$4.990");
    expect(r.text).toContain("Cómo se contrata");
  });

  it("un local pendiente edita y previsualiza, pero no publica", async () => {
    const me = await a.req("GET", "/api/me");
    expect(me.json.restaurant).toMatchObject({ plan: "premium", status: "pending" });
    expect((await a.raw("GET", "/api/preview")).text).toContain("Lomito");
    const pub = await a.req("POST", "/api/publish");
    expect(pub.status).toBe(402);
    expect((await a.req("PUT", "/api/domain", { url: "carta.pepito.cl" })).status).toBe(402);
    expect((await a.req("PATCH", "/api/restaurant", { hide_branding: true })).status).toBe(402);
  });

  it("solo TrustTech activa locales", async () => {
    expect((await a.req("PATCH", `/api/admin/restaurants/${A.rid}`, { status: "active" })).status).toBe(403);
    expect((await a.req("GET", "/api/admin/restaurants")).status).toBe(403);
    const list = await admin.req("GET", "/api/admin/restaurants");
    expect(list.json.items.length).toBe(2);
    for (const id of [A.rid, B.rid]) {
      expect((await admin.req("PATCH", `/api/admin/restaurants/${id}`, { status: "active", paid_until: "2027-01-16" })).status).toBe(200);
    }
    expect((await a.req("POST", "/api/publish")).status).toBe(200);
    expect((await b.req("POST", "/api/publish")).status).toBe(200);
  });

  it("la URL de prueba /c/<slug> muestra la carta publicada", async () => {
    const r = await new Client(env, "http://localhost:8788").raw("GET", `/c/${A.slug}`);
    expect(r.status).toBe(200);
    expect(r.text).toContain("Lomito");
    expect(r.text).toContain("Desarrollado por TrustTech Solutions");
  });

  it("Premium activo puede ocultar la firma", async () => {
    await a.req("PATCH", "/api/restaurant", { hide_branding: true });
    await a.req("POST", "/api/publish");
    const r = await new Client(env, "http://localhost:8788").raw("GET", `/c/${A.slug}`);
    expect(r.text).not.toContain("Desarrollado por TrustTech Solutions");
  });

  it("al suspender, la carta deja de estar disponible", async () => {
    await admin.req("PATCH", `/api/admin/restaurants/${B.rid}`, { status: "suspended" });
    expect((await new Client(env, "http://localhost:8788").raw("GET", `/c/${B.slug}`)).status).toBe(404);
    await admin.req("PATCH", `/api/admin/restaurants/${B.rid}`, { status: "active" });
  });
});

describe("aislamiento: un restaurante no puede editar la carta de otro", () => {
  it("no ve los platos del otro", async () => {
    const menu = await b.req("GET", "/api/menu");
    const names = menu.json.categories.flatMap((c: any) => c.items.map((i: any) => i.name));
    expect(names).toEqual(["Completo"]);
  });

  it("no edita, borra ni mueve platos o categorías ajenas (404)", async () => {
    expect((await b.req("PATCH", `/api/items/${A.item}`, { price: 1 })).status).toBe(404);
    expect((await b.req("DELETE", `/api/items/${A.item}`)).status).toBe(404);
    expect((await b.req("PATCH", `/api/categories/${A.cat}`, { name: "Hackeado" })).status).toBe(404);
    expect((await b.req("DELETE", `/api/categories/${A.cat}`)).status).toBe(404);
    // Crear un plato dentro de una categoría ajena
    expect((await b.req("POST", "/api/items", { category_id: A.cat, name: "Intruso", price: 1 })).status).toBe(422);
    // Mover su propio plato a una categoría ajena
    expect((await b.req("PATCH", `/api/items/${B.item}`, { category_id: A.cat })).status).toBe(422);
    // Reordenar con ids ajenos no tiene efecto
    await b.req("POST", "/api/items/reorder", { ids: [A.item] });
    await b.req("POST", "/api/categories/reorder", { ids: [A.cat] });
    // Usar una foto ajena
    expect((await b.req("PATCH", `/api/items/${B.item}`, { image_id: A.img })).status).toBe(422);
    expect((await b.req("PATCH", "/api/restaurant", { logo_image_id: A.img })).status).toBe(422);
  });

  it("la carta de A sigue intacta", async () => {
    const menu = await a.req("GET", "/api/menu");
    expect(menu.json.categories[0].name).toBe("Carta");
    expect(menu.json.categories[0].items[0]).toMatchObject({ name: "Lomito", price: 5000 });
  });

  it("no puede reclamar el dominio de otro local", async () => {
    vi.spyOn(net, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    expect((await a.req("PUT", "/api/domain", { url: "carta.pepito.cl" })).status).toBe(200);
    const steal = await b.req("PUT", "/api/domain", { url: "https://carta.pepito.cl" });
    expect(steal.status).toBe(409);
    vi.restoreAllMocks();
  });

  it("la cookie de un dueño no sirve en el panel de admin ni en la sesión del otro", async () => {
    const intruder = new Client(env, "http://localhost:8788");
    intruder.cookie = b.cookie;
    intruder.csrf = a.csrf; // CSRF de otra sesión
    expect((await intruder.req("PATCH", "/api/restaurant", { name: "X" })).status).toBe(403);
  });
});

describe("dominio del restaurante en Premium", () => {
  it("carta.pepito.cl sirve la carta de Pepito y no la de otro", async () => {
    const r = await new Client(env).raw("GET", "https://carta.pepito.cl/");
    expect(r.status).toBe(200);
    expect(r.text).toContain("Lomito");
    expect(r.text).not.toContain("Completo");
    const unknown = await new Client(env).raw("GET", "https://carta.desconocido.cl/");
    expect(unknown.status).toBe(404);
  });

  it("muestra el CNAME que debe crear el restaurante", async () => {
    const d = await a.req("GET", "/api/domain");
    expect(d.json.mode).toBe("subdomain");
    expect(d.json.steps[0].records[0]).toMatchObject({ type: "CNAME", name: "carta", value: "cartas.trusttechsolutions.cl" });
    expect(d.json.test_url).toBe(`https://cartaqr.test/c/${A.slug}`);
  });

  it("crea el custom hostname en Cloudflare for SaaS cuando hay API configurada", async () => {
    env.CF_API_TOKEN = "token-prueba";
    env.CF_ZONE_ID = "zona123";
    const calls: string[] = [];
    vi.spyOn(net, "fetch").mockImplementation(async (input, init) => {
      const u = String(input);
      calls.push(`${init?.method ?? "GET"} ${u}`);
      if (u.includes("/custom_hostnames")) {
        return Response.json({ success: true, result: { id: "ch_1", hostname: "carta.dondejuan.cl", status: "pending", ssl: { status: "pending_validation", validation_records: [] }, ownership_verification: { type: "txt", name: "_cf-custom-hostname.carta.dondejuan.cl", value: "abc" } } });
      }
      return Response.json({ Status: 3 });
    });
    const d = await b.req("PUT", "/api/domain", { url: "carta.dondejuan.cl" });
    expect(d.status).toBe(200);
    expect(calls).toContain("POST https://api.cloudflare.com/client/v4/zones/zona123/custom_hostnames");
    expect(d.json.steps[0].records.map((r: any) => r.type)).toEqual(["CNAME", "TXT"]);
    const admin2 = await admin.req("GET", "/api/admin/domains");
    expect(admin2.json.items.map((x: any) => x.hostname).sort()).toEqual(["carta.dondejuan.cl", "carta.pepito.cl"]);
    vi.restoreAllMocks();
    env.CF_API_TOKEN = undefined;
  });
});

describe("cotización a medida y acceso", () => {
  it("el dueño solicita «Quiero una carta a medida» y TrustTech la ve", async () => {
    const q = await a.req("POST", "/api/quotes", { name: "Pepito", email: "pepito@pepito.cl", message: "Quiero una carta con fotos profesionales y menú del día" });
    expect(q.status).toBe(201);
    const list = await admin.req("GET", "/api/admin/quotes");
    expect(list.json.items[0]).toMatchObject({ restaurant_name: "Pepito", status: "new" });
  });

  it("TrustTech genera un enlace de restablecimiento de contraseña", async () => {
    const link = await admin.req("POST", `/api/admin/restaurants/${A.rid}/reset-link`);
    expect(link.json.url).toMatch(/\/panel\/restablecer#cql_/);
    const token = link.json.url.split("#")[1];
    const info = await new Client(env, "http://localhost:8788").req("POST", "/auth/token-info", { token });
    expect(info.json.email).toBe("pepito@pepito.cl");
  });
});
