// Tamaños o variantes por producto (cafeterías: Chico/Mediano/Grande; picadas: Simple/Doble…).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Env } from "../src/server/core";
import { Client, communityOwner, setupEnv } from "./helpers";

let ctx: { env: Env; dispose: () => Promise<void> };
let c: Client;
let cafes: string;
let pizzas: string;

beforeAll(async () => {
  ctx = await setupEnv("community");
  c = await communityOwner(ctx.env, "cafe@tamanos.cl");
  cafes = (await c.req("POST", "/api/categories", { name: "Cafés" })).json.id;
  pizzas = (await c.req("POST", "/api/categories", { name: "Pizzas" })).json.id;
});
afterAll(async () => { await ctx?.dispose(); });

const CMG = (a: number, b: number, d: number) => [{ label: "Chico", price: a }, { label: "Mediano", price: b }, { label: "Grande", price: d }];

describe("tamaños", () => {
  it("guarda tamaños con precio y deja vacío el precio único", async () => {
    const r = await c.req("POST", "/api/items", { category_id: cafes, name: "Cappuccino", price: 9999, variants: [{ label: "Chico", price: "2.500" }, { label: "Mediano", price: 2900 }, { label: "Grande", price: "$3.400" }] });
    expect(r.status).toBe(201);
    const menu = await c.req("GET", "/api/menu");
    const it0 = menu.json.categories[0].items[0];
    expect(it0.price).toBeNull();
    expect(it0.variants).toEqual(CMG(2500, 2900, 3400));
  });

  it("rechaza tamaños sin precio, sin nombre, repetidos o demasiados", async () => {
    const bad = async (variants: unknown) => (await c.req("POST", "/api/items", { category_id: cafes, name: "X", variants })).status;
    expect(await bad([{ label: "Chico", price: null }])).toBe(422);
    expect(await bad([{ label: "", price: 1000 }])).toBe(422);
    expect(await bad([{ label: "Grande", price: 1000 }, { label: "grande", price: 1200 }])).toBe(422);
    expect(await bad(Array.from({ length: 7 }, (_, i) => ({ label: `T${i}`, price: 1000 })))).toBe(422);
    expect(await bad([{ label: "Chico", price: 2.5 }])).toBe(422);
  });

  it("permite volver a precio único quitando los tamaños", async () => {
    const id = (await c.req("POST", "/api/items", { category_id: pizzas, name: "Napolitana", variants: [{ label: "Individual", price: 6990 }, { label: "Familiar", price: 13990 }] })).json.id;
    let r = await c.req("PATCH", `/api/items/${id}`, { variants: [], price: 7990 });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ price: 7990, variants: [] });
    r = await c.req("PATCH", `/api/items/${id}`, { variants: [{ label: "Familiar", price: 14990 }] });
    expect(r.json).toMatchObject({ price: null, variants: [{ label: "Familiar", price: 14990 }] });
    await c.req("DELETE", `/api/items/${id}`);
  });

  it("muestra la categoría como tabla cuando todos comparten los tamaños, y como etiquetas si no", async () => {
    await c.req("POST", "/api/items", { category_id: cafes, name: "Latte", variants: CMG(2700, 3100, 3600) });
    await c.req("POST", "/api/items", { category_id: cafes, name: "Espresso", price: 1900 });
    await c.req("POST", "/api/items", { category_id: pizzas, name: "Margarita", variants: [{ label: "Individual", price: 5990 }, { label: "Familiar", price: 11990 }] });
    await c.req("POST", "/api/items", { category_id: pizzas, name: "Pepperoni", variants: [{ label: "Mediana", price: 8990 }, { label: "Familiar", price: 12990 }] });
    expect((await c.req("POST", "/api/publish")).status).toBe(200);
    const html = (await new Client(ctx.env).raw("GET", "/")).text;
    const cafeSec = html.slice(html.indexOf('aria-labelledby="h-' + cafes), html.indexOf('aria-labelledby="h-' + pizzas));
    const pizzaSec = html.slice(html.indexOf('aria-labelledby="h-' + pizzas));
    // Cafés: una tabla con columnas Chico/Mediano/Grande; el espresso ocupa la fila con su precio único.
    expect(cafeSec).toContain('class="board" style="--n:3"');
    expect(cafeSec).toMatch(/columnheader">Chico<.*columnheader">Mediano<.*columnheader">Grande</s);
    expect(cafeSec).toContain("$3.400");
    expect(cafeSec).toContain('class="p one" role="cell">$1.900');
    // Pizzas: tamaños distintos entre productos → etiquetas por producto.
    expect(pizzaSec).not.toContain('class="board"');
    expect(pizzaSec).toContain("<span>Mediana</span> <b>$8.990</b>");
    expect(pizzaSec).toContain("<span>Individual</span> <b>$5.990</b>");
  });

  it("importa archivos antiguos (v1) sin tamaños", async () => {
    const doc = { format: "cartaqr-menu", version: 1, restaurant: { name: "Café Viejo" }, categories: [{ name: "Cafés", items: [{ name: "Americano", price: 2200 }] }] };
    const r = await c.req("POST", "/api/import", doc);
    expect(r.status).toBe(200);
    const menu = await c.req("GET", "/api/menu");
    expect(menu.json.categories[0].items[0]).toMatchObject({ name: "Americano", price: 2200, variants: [] });
  });
});
