import { getPlatformProxy } from "wrangler";
import { handle } from "../src/server/index";
import type { Env } from "../src/server/core";
import { resetSchemaMemo } from "../src/server/schema";
import { resetPepperMemo } from "../src/server/auth/password";
import { randomSalt } from "../src/shared/password";

export const SETUP_CODE = "clave-de-prueba-123";
export const ADMIN = "admin@trusttech.cl";

/** D1 local real (workerd vía Wrangler), en memoria. El Worker aplica sus migraciones solo. */
export async function setupEnv(editionName: "community" | "premium", extra: Partial<Env> = {}) {
  resetSchemaMemo();
  resetPepperMemo();
  const configPath = editionName === "premium" ? "wrangler.premium.jsonc" : "wrangler.jsonc";
  const proxy = await getPlatformProxy<Env>({ configPath, persist: false });
  const env = {
    ...proxy.env,
    ASSETS: undefined,
    EDITION: editionName,
    SETUP_CODE,
    DEV_LOGIN: "true",
    ADMIN_EMAILS: ADMIN,
    APP_HOST: "cartaqr.test",
    AUTH_PEPPER: editionName === "premium" ? "pepper-de-pruebas-0123456789abcdef" : undefined,
    ...extra,
  } as Env;
  return { env, dispose: proxy.dispose };
}

const ctxStub = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;

export interface Res { status: number; json: any; text: string; headers: Headers }

/** Cliente con su propia "cookie jar" y token CSRF, como un navegador. */
export class Client {
  cookie = "";
  csrf = "";
  constructor(public env: Env, public origin = "http://localhost:8787") {}

  async raw(method: string, url: string, init: { body?: BodyInit | null; headers?: Record<string, string> } = {}): Promise<Res> {
    const full = url.startsWith("http") ? url : this.origin + url;
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    if (this.cookie) headers.cookie = this.cookie;
    const res = await handle(new Request(full, { method, headers, body: init.body ?? undefined }), this.env, ctxStub);
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    const text = res.status === 304 ? "" : await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, json, text, headers: res.headers };
  }

  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { "content-type": "application/json", ...headers };
    if (method !== "GET" && this.csrf) h["x-csrf-token"] = this.csrf;
    return this.raw(method, path, { body: body === undefined ? undefined : JSON.stringify(body), headers: h });
  }

  async refreshCsrf() {
    const me = await this.req("GET", "/api/me");
    this.csrf = me.json?.csrf_token ?? "";
    return me;
  }
}

/** Prueba de contraseña opaca (el servidor no conoce la contraseña; en pruebas basta una cadena válida). */
export function fakeProof(seed = "x") {
  return (seed.repeat(43) + "a".repeat(43)).slice(0, 43).replace(/[^A-Za-z0-9_-]/g, "a");
}

export async function communityOwner(env: Env, email = "duena@pepito.cl") {
  const c = new Client(env);
  const r = await c.req("POST", "/auth/bootstrap", { setup_code: SETUP_CODE, email, name: "Dueña", restaurant_name: "Pepito", salt: randomSalt(), proof: fakeProof("p") });
  if (r.status !== 200) throw new Error(`bootstrap ${r.status} ${r.text}`);
  await c.refreshCsrf();
  return c;
}

export async function premiumOwner(env: Env, email: string, restaurant: string) {
  const c = new Client(env, "http://localhost:8788");
  const r = await c.req("POST", "/auth/signup", { email, name: restaurant, restaurant_name: restaurant, salt: randomSalt(), proof: fakeProof(email[0]) });
  if (r.status !== 200) throw new Error(`signup ${r.status} ${r.text}`);
  await c.refreshCsrf();
  return c;
}

export async function superadmin(env: Env) {
  const c = new Client(env, "http://localhost:8788");
  const r = await c.req("POST", "/auth/dev-login", { email: ADMIN });
  if (r.status !== 200) throw new Error(`dev-login ${r.status} ${r.text}`);
  await c.refreshCsrf();
  return c;
}

/** Bytes mínimos con firma WebP (el servidor valida la firma, no decodifica la imagen). */
export function fakeWebp(seed: number) {
  const b = new Uint8Array(64);
  b.set([0x52, 0x49, 0x46, 0x46, 56, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 0);
  b[20] = seed;
  return b;
}

export async function uploadImage(c: Client, seed: number) {
  return c.raw("POST", "/api/images", { body: fakeWebp(seed), headers: { "content-type": "image/webp", "x-csrf-token": c.csrf, "x-image-width": "800", "x-image-height": "600" } });
}
