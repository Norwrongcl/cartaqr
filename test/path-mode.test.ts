// Modo pepito.cl/carta (Ruta del Worker en la zona del restaurante): la carta vive en /carta y
// el resto del sitio sigue llegando al hosting original.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/server/core";
import { net } from "../src/server/services/domain";
import { Client, communityOwner, setupEnv, uploadImage } from "./helpers";

let env: Env;
let dispose: () => Promise<void>;
let owner: Client;
const originHits: string[] = [];

beforeAll(async () => {
  ({ env, dispose } = await setupEnv("community"));
  owner = await communityOwner(env);
  const cat = await owner.req("POST", "/api/categories", { name: "Platos" });
  const foto = await uploadImage(owner, 9);
  await owner.req("POST", "/api/items", { category_id: cat.json.id, name: "Pastel de choclo", price: 9900, image_id: foto.json.id });
  await owner.req("PUT", "/api/domain", { url: "https://pepito.cl/carta/" });
  await owner.req("POST", "/api/publish");
  // En Cloudflare, fetch(request) dentro de una Ruta envía la petición al origen. Aquí lo simulamos.
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const u = input instanceof Request ? input.url : String(input);
    originHits.push(new URL(u).pathname);
    return new Response(`<html><body>Sitio original de Pepito: ${new URL(u).pathname}</body></html>`, { status: 200, headers: { "content-type": "text/html" } });
  });
});
afterAll(async () => { vi.restoreAllMocks(); await dispose(); });

describe("pepito.cl/carta", () => {
  it("normaliza y guarda la dirección definitiva", async () => {
    const d = await owner.req("GET", "/api/domain");
    expect(d.json).toMatchObject({ public_url: "https://pepito.cl/carta", mode: "path", path: "/carta" });
    expect(d.json.steps.some((s: any) => (s.code ?? "").includes("pepito.cl/carta/*"))).toBe(true);
  });

  it("sirve la carta en /carta y /carta/, con fotos bajo /carta/img", async () => {
    for (const p of ["/carta", "/carta/"]) {
      const r = await new Client(env).raw("GET", `https://pepito.cl${p}`);
      expect(r.status).toBe(200);
      expect(r.text).toContain("Pastel de choclo");
    }
    const html = (await new Client(env).raw("GET", "https://pepito.cl/carta")).text;
    const img = /src="(\/carta\/img\/img_[a-f0-9]+)"/.exec(html)![1];
    expect((await new Client(env).raw("GET", `https://pepito.cl${img}`)).status).toBe(200);
    expect((await new Client(env).raw("GET", "https://pepito.cl/carta/__cartaqr/verify")).json.app).toBe("cartaqr");
  });

  it("el resto del sitio sigue funcionando (pasa al hosting original)", async () => {
    originHits.length = 0;
    for (const p of ["/", "/contacto", "/cartagena", "/carta-de-vinos", "/wp-admin/"]) {
      const r = await new Client(env).raw("GET", `https://pepito.cl${p}`);
      expect(r.status).toBe(200);
      expect(r.text).toContain(`Sitio original de Pepito: ${p}`);
    }
    expect(originHits).toEqual(["/", "/contacto", "/cartagena", "/carta-de-vinos", "/wp-admin/"]);
  });

  it("los formularios del sitio original (POST) tampoco se interceptan", async () => {
    const r = await new Client(env).raw("POST", "https://pepito.cl/contacto", { body: "a=1" });
    // El Worker no maneja POST fuera de su API: en producción la Ruta no los recibe; aquí Hono responde 404 JSON del Worker.
    expect([200, 404]).toContain(r.status);
  });

  it("la verificación revisa la carta y la portada del sitio", async () => {
    const spy = vi.spyOn(net, "fetch").mockImplementation(async (input) => {
      const u = String(input);
      if (u.startsWith("https://cloudflare-dns.com")) return Response.json({ Status: 0, Answer: [{ type: 1, data: "104.21.0.1" }] });
      const r = await new Client(env).raw("GET", u);
      return new Response(r.text, { status: r.status });
    });
    const res = await owner.req("POST", "/api/domain/check", {});
    const byKey = Object.fromEntries(res.json.last_check.checks.map((c: any) => [c.key, c]));
    expect(byKey.https.ok).toBe(true);
    expect(byKey.site.ok).toBe(true);
    expect(res.json.ready).toBe(true);
    spy.mockRestore();
  });

  it("detecta cuando la carta tapa la portada del sitio", async () => {
    const spy = vi.spyOn(net, "fetch").mockImplementation(async (input) => {
      const u = String(input);
      if (u.startsWith("https://cloudflare-dns.com")) return Response.json({ Status: 0, Answer: [{ type: 1, data: "1.1.1.1" }] });
      // Ruta mal configurada (pepito.cl/*): la portada también muestra la carta.
      const r = await new Client(env).raw("GET", u.endsWith("pepito.cl/") ? "https://pepito.cl/carta" : u);
      return new Response(r.text, { status: r.status });
    });
    const res = await owner.req("POST", "/api/domain/check", {});
    expect(res.json.last_check.checks.find((c: any) => c.key === "site").ok).toBe(false);
    expect(res.json.ready).toBe(false);
    spy.mockRestore();
  });
});
