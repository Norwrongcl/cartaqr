// Exportar desde Community e importar en Premium sin cargar la carta de nuevo (mismo flujo que el navegador:
// descarga el JSON + cada foto, sube las fotos al destino y envía el documento con los ids nuevos).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Env } from "../src/server/core";
import { Client, communityOwner, premiumOwner, setupEnv, superadmin, uploadImage } from "./helpers";

let community: { env: Env; dispose: () => Promise<void> };
let premium: { env: Env; dispose: () => Promise<void> };
let src: Client;
let exported: any;
const blobs: Record<string, Uint8Array> = {};

beforeAll(async () => {
  community = await setupEnv("community");
  src = await communityOwner(community.env);
  const logo = await uploadImage(src, 40);
  await src.req("PATCH", "/api/restaurant", { name: "Café Cerro", profile: { tagline: "Café de grano", hours: "Lun a Sáb 8 a 20 h" }, theme: { font: "elegante", background: "#f4ede4" }, logo_image_id: logo.json.id });
  const cafes = await src.req("POST", "/api/categories", { name: "Cafés", description: "Grano chileno tostado en casa" });
  const dulces = await src.req("POST", "/api/categories", { name: "Dulces" });
  const foto = await uploadImage(src, 41);
  await src.req("POST", "/api/items", { category_id: cafes.json.id, name: "Cortado", price: 2800, image_id: foto.json.id });
  await src.req("POST", "/api/items", { category_id: cafes.json.id, name: "Latte", variants: [{ label: "Chico", price: 3200 }, { label: "Grande", price: "3.900" }], sold_out: true });
  await src.req("POST", "/api/items", { category_id: dulces.json.id, name: "Kuchen de nuez", description: "Receta de la abuela", price: 3500, visible: false });
  await src.req("POST", "/api/publish");
});
afterAll(async () => { await community?.dispose(); await premium?.dispose(); });

describe("exportación", () => {
  it("incluye categorías, platos, personalización y la lista de fotos", async () => {
    const r = await src.req("GET", "/api/export");
    expect(r.status).toBe(200);
    exported = r.json;
    expect(exported).toMatchObject({ format: "cartaqr-menu", version: 2, source: { edition: "community" } });
    expect(exported.restaurant).toMatchObject({ name: "Café Cerro", theme: { font: "elegante", background: "#f4ede4" } });
    expect(exported.categories.map((c: any) => c.name)).toEqual(["Cafés", "Dulces"]);
    expect(exported.categories[0].items[1]).toMatchObject({ name: "Latte", sold_out: true, price: null, variants: [{ label: "Chico", price: 3200 }, { label: "Grande", price: 3900 }] });
    expect(exported.categories[1].items[0]).toMatchObject({ name: "Kuchen de nuez", visible: false });
    expect(exported.image_ids.length).toBe(2);
    for (const id of exported.image_ids) {
      const img = await src.raw("GET", `/img/${id}`);
      expect(img.status).toBe(200);
      blobs[id] = new TextEncoder().encode(img.text); // el contenido real viaja como data URL en el archivo
    }
  });
});

describe("importación en Premium", () => {
  it("reconstruye la carta completa en otro local sin cargarla de nuevo", async () => {
    premium = await setupEnv("premium");
    const dst = await premiumOwner(premium.env, "cafe@cerro.cl", "Café Cerro");
    await dst.req("POST", "/api/categories", { name: "Borrador viejo" });
    // 1) Subir fotos al destino → mapa id viejo → id nuevo
    const map: Record<string, string> = {};
    let seed = 40;
    for (const id of exported.image_ids) map[id] = (await uploadImage(dst, seed++)).json.id;
    // 2) Enviar el documento con los ids nuevos
    const doc = structuredClone(exported);
    doc.restaurant.logo = map[doc.restaurant.logo] ?? null;
    for (const c of doc.categories) for (const i of c.items) i.image = i.image ? map[i.image] ?? null : null;
    const r = await dst.req("POST", "/api/import", doc);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ categories: 2, items: 3, missing_images: 0 });

    const menu = await dst.req("GET", "/api/menu");
    expect(menu.json.categories.map((c: any) => c.name)).toEqual(["Cafés", "Dulces"]); // reemplazó el borrador
    expect(menu.json.categories[0].items.map((i: any) => [i.name, i.price, i.variants.map((v: any) => v.price), i.sold_out])).toEqual([["Cortado", 2800, [], false], ["Latte", null, [3200, 3900], true]]);
    expect(menu.json.categories[0].items[0].image_id).toBe(map[exported.categories[0].items[0].image]);
    expect(menu.json.categories[1].items[0].visible).toBe(false);
    const rest = await dst.req("GET", "/api/restaurant");
    expect(rest.json).toMatchObject({ name: "Café Cerro", profile: { hours: "Lun a Sáb 8 a 20 h" }, theme: { font: "elegante" } });
    expect(rest.json.logo_image_id).toBe(map[exported.restaurant.logo]);

    // 3) Activar y publicar: misma carta en Premium
    const admin = await superadmin(premium.env);
    await admin.req("PATCH", `/api/admin/restaurants/${rest.json.id}`, { status: "active" });
    expect((await dst.req("POST", "/api/publish")).status).toBe(200);
    const pub = await new Client(premium.env, "http://localhost:8788").raw("GET", `/c/${rest.json.slug}`);
    expect(pub.text).toContain("Cortado");
    expect(pub.text).not.toContain("Kuchen"); // seguía oculto
  });

  it("rechaza archivos que no son de CartaQR y no usa fotos de otro local", async () => {
    const dst = await premiumOwner(premium.env, "otro@local.cl", "Otro");
    expect((await dst.req("POST", "/api/import", { hello: "world" })).status).toBe(422);
    const doc = structuredClone(exported); // trae ids de fotos que este local no subió
    const r = await dst.req("POST", "/api/import", doc);
    expect(r.status).toBe(200);
    expect(r.json.missing_images).toBe(2);
    const menu = await dst.req("GET", "/api/menu");
    expect(menu.json.categories[0].items[0].image_id).toBeNull();
  });
});
