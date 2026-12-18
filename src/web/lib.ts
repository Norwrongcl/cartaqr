// Utilidades del navegador: compresión de fotos, exportación/importación y estado compartido.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, get, post, uploadBlob } from "./api";
import { EXPORT_FORMAT, type Profile, type Theme } from "../shared/menu";

export interface Restaurant {
  id: string; slug: string; name: string; plan: "community" | "premium"; status: "pending" | "active" | "suspended";
  activated_at: string | null; paid_until: string | null; profile: Profile; theme: Theme; hide_branding: boolean; logo_image_id: string | null;
  public_url: string | null; public_url_ready_at: string | null; draft_updated_at: string; published_version: number; published_at: string | null;
  has_unpublished_changes: boolean; edition: "community" | "premium";
}
export interface Me {
  user: { id: string; email: string; name: string; role: "owner" | "superadmin"; restaurant_id: string | null };
  csrf_token: string;
  restaurant: Restaurant | null;
  plan: { edition: string; price_clp: number; contact_email: string; contact_whatsapp: string; product_url: string };
  test_url: string | null;
}
export interface Variant { label: string; price: number }
export interface Item { id: string; category_id: string; name: string; description: string; price: number | null; variants: Variant[]; image_id: string | null; sold_out: boolean; visible: boolean }
export interface Category { id: string; name: string; description: string; visible: boolean; items: Item[] }

export const useMe = () => useQuery<Me>({ queryKey: ["me"], queryFn: () => get("/api/me"), retry: false, staleTime: 30_000 });
export const useMenu = () => useQuery<{ categories: Category[] }>({ queryKey: ["menu"], queryFn: () => get("/api/menu") });

/** Tras cualquier cambio: refresca carta y el indicador «cambios sin publicar». */
export function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ["menu"] }), qc.invalidateQueries({ queryKey: ["me"] }), qc.invalidateQueries({ queryKey: ["domain"] })]);
}

export const imgUrl = (id: string | null | undefined) => (id ? `/img/${id}` : "");

// ───────────── Fotos ─────────────
/** Reduce la foto en el navegador (máx. `max` px, WebP o JPEG) para que pese ~50–200 KB. */
export async function compressImage(file: File, max = 1200): Promise<{ blob: Blob; width: number; height: number }> {
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new Error("El archivo no es una imagen");
  let bmp: ImageBitmap | HTMLImageElement;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  } catch {
    bmp = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error("No se pudo leer la imagen. Prueba con una foto JPG o PNG."));
      im.src = URL.createObjectURL(file);
    });
  }
  const w0 = "naturalWidth" in bmp ? bmp.naturalWidth : bmp.width;
  const h0 = "naturalHeight" in bmp ? bmp.naturalHeight : bmp.height;
  const scale = Math.min(1, max / Math.max(w0, h0));
  const width = Math.max(1, Math.round(w0 * scale));
  const height = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.drawImage(bmp, 0, 0, width, height);
  const toBlob = (type: string, q: number) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, q));
  let blob = await toBlob("image/webp", 0.82);
  if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg", 0.82);
  for (let q = 0.7; blob && blob.size > 650_000 && q > 0.3; q -= 0.15) blob = await toBlob(blob.type, q);
  if (!blob) throw new Error("No se pudo procesar la imagen");
  return { blob, width, height };
}

export async function uploadPhoto(file: File, max = 1200) {
  const { blob, width, height } = await compressImage(file, max);
  return uploadBlob(blob, { width, height });
}

// ───────────── Exportar / importar ─────────────
const blobToDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(b); });

export async function exportToFile(onProgress?: (done: number, total: number) => void) {
  const doc = await get<any>("/api/export");
  const ids: string[] = doc.image_ids ?? [];
  const images: Record<string, string> = {};
  for (let i = 0; i < ids.length; i++) {
    const res = await fetch(`/img/${ids[i]}`);
    if (res.ok) images[ids[i]] = await blobToDataUrl(await res.blob());
    onProgress?.(i + 1, ids.length);
  }
  delete doc.image_ids;
  const file = { ...doc, images };
  const blob = new Blob([JSON.stringify(file)], { type: "application/json" });
  const name = `carta-${doc.restaurant.name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "local"}-${new Date().toISOString().slice(0, 10)}.json`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  return { name, size: blob.size, images: ids.length, categories: doc.categories.length, items: doc.categories.reduce((s: number, c: any) => s + c.items.length, 0) };
}

export async function readExportFile(file: File) {
  if (file.size > 60_000_000) throw new Error("El archivo es demasiado grande");
  let doc: any;
  try { doc = JSON.parse(await file.text()); } catch { throw new Error("El archivo no es un JSON válido"); }
  if (doc?.format !== EXPORT_FORMAT) throw new Error("El archivo no es una exportación de CartaQR");
  return doc as { restaurant: { name: string; logo: string | null }; categories: { name: string; items: { image: string | null }[] }[]; images: Record<string, string>; source?: { edition: string } };
}

export async function importFromDoc(doc: any, onProgress?: (done: number, total: number) => void) {
  const map: Record<string, string> = {};
  const entries = Object.entries<string>(doc.images ?? {});
  for (let i = 0; i < entries.length; i++) {
    const [oldId, dataUrl] = entries[i];
    try {
      const blob = await (await fetch(dataUrl)).blob();
      map[oldId] = (await uploadBlob(blob)).id;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) throw e;
    }
    onProgress?.(i + 1, entries.length);
  }
  const clean = structuredClone(doc);
  delete clean.images;
  delete clean.image_ids;
  clean.restaurant.logo = clean.restaurant.logo ? map[clean.restaurant.logo] ?? null : null;
  for (const c of clean.categories) for (const it of c.items) it.image = it.image ? map[it.image] ?? null : null;
  return post<{ categories: number; items: number; missing_images: number }>("/api/import", clean);
}

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

/** «hace 5 min», «hace 3 h», «ayer», «el 12 dic». */
export function timeAgo(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "—";
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "recién";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  if (s < 172800) return "ayer";
  if (s < 7 * 86400) return `hace ${Math.round(s / 86400)} días`;
  return new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short" }).format(new Date(iso));
}
