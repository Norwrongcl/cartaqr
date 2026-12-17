// Cliente HTTP de la interfaz: cookie de sesión + token CSRF en escrituras.

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>, public existingId?: string) {
    super(message);
  }
}

let csrfToken: string | null = null;
export function setCsrf(t: string | null) { csrfToken = t; }

export async function api<T = any>(method: string, path: string, body?: unknown, opts: { idempotencyKey?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["x-csrf-token"] = csrfToken;
  if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "NETWORK", "Sin conexión con el servidor. Revisa tu red e inténtalo de nuevo.");
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const e = data?.error ?? {};
    if (res.status === 401 && !path.startsWith("/api/me") && !path.startsWith("/auth/")) {
      window.location.href = `/panel/ingresar?volver=${encodeURIComponent(location.pathname + location.search)}`;
    }
    throw new ApiError(res.status, e.code ?? "HTTP", e.message ?? `Error ${res.status}`, e.fields, e.existing_id);
  }
  return data as T;
}

export const get = <T = any>(path: string, params?: Record<string, unknown>) => {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString() : "";
  return api<T>("GET", qs ? `${path}?${qs}` : path);
};
export const post = <T = any>(path: string, body?: unknown, opts?: { idempotencyKey?: string }) => api<T>("POST", path, body ?? {}, opts);
export const patch = <T = any>(path: string, body: unknown) => api<T>("PATCH", path, body);
export const del = <T = any>(path: string) => api<T>("DELETE", path);

/** Sube una foto ya comprimida (cuerpo binario). */
export async function uploadBlob(blob: Blob, size?: { width: number; height: number }): Promise<{ id: string; size: number }> {
  const headers: Record<string, string> = { "content-type": blob.type || "application/octet-stream" };
  if (csrfToken) headers["x-csrf-token"] = csrfToken;
  if (size) { headers["x-image-width"] = String(size.width); headers["x-image-height"] = String(size.height); }
  const res = await fetch("/api/images", { method: "POST", headers, body: blob, credentials: "same-origin" });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "HTTP", data?.error?.message ?? "No se pudo subir la foto");
  return data;
}

export async function postAuth(path: string, body: unknown) {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, data?.error?.code ?? "HTTP", data?.error?.message ?? `Error ${r.status}`);
  return data;
}

