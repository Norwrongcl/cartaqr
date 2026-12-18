// Modelo de carta compartido por Community y Premium: editor, vista pública, exportación e importación.
import { z } from "zod";

export const FONTS = {
  moderna: { label: "Moderna", stack: `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` },
  clasica: { label: "Clásica", stack: `Georgia, "Times New Roman", Times, serif` },
  elegante: { label: "Elegante", stack: `"Palatino Linotype", Palatino, "Book Antiqua", "URW Palladio L", Georgia, serif` },
  redondeada: { label: "Redondeada", stack: `ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif` },
  condensada: { label: "Condensada", stack: `"Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", "Helvetica Neue", sans-serif` },
  maquina: { label: "Máquina de escribir", stack: `"Courier Prime", "Courier New", ui-monospace, Menlo, monospace` },
} as const;
export type FontKey = keyof typeof FONTS;
export const FONT_KEYS = Object.keys(FONTS) as FontKey[];

const hex = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Usa un color en formato #RRGGBB").transform((s) => s.toLowerCase());

export const themeSchema = z.object({
  font: z.enum(FONT_KEYS as [FontKey, ...FontKey[]]).default("moderna"),
  heading_font: z.enum(FONT_KEYS as [FontKey, ...FontKey[]]).default("moderna"),
  background: hex.default("#fbf7f2"),
  surface: hex.default("#ffffff"),
  text: hex.default("#2b2118"),
  accent: hex.default("#b4441c"),
});
export type Theme = z.infer<typeof themeSchema>;
export const DEFAULT_THEME: Theme = themeSchema.parse({});

export const THEME_PRESETS: { name: string; theme: Theme }[] = [
  { name: "Terracota", theme: DEFAULT_THEME },
  { name: "Café", theme: { font: "redondeada", heading_font: "elegante", background: "#f4ede4", surface: "#fffaf3", text: "#3b2a1e", accent: "#7a4b2a" } },
  { name: "Noche", theme: { font: "moderna", heading_font: "condensada", background: "#14161a", surface: "#1f2228", text: "#f1ede6", accent: "#f2b544" } },
  { name: "Mar", theme: { font: "moderna", heading_font: "clasica", background: "#f2f7f8", surface: "#ffffff", text: "#12313a", accent: "#0f7c8c" } },
  { name: "Huerto", theme: { font: "clasica", heading_font: "clasica", background: "#f5f6ee", surface: "#ffffff", text: "#25311d", accent: "#4f7a28" } },
  { name: "Picada", theme: { font: "maquina", heading_font: "condensada", background: "#fff8e7", surface: "#ffffff", text: "#2a1f14", accent: "#c62f2f" } },
];

const text = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres`);
const optText = (max: number) => text(max).default("");

export const profileSchema = z.object({
  tagline: optText(140),
  address: optText(160),
  phone: optText(40),
  hours: optText(200),
  instagram: optText(60),
  note: optText(300),
});
export type Profile = z.infer<typeof profileSchema>;

export const IMAGE_ID_RE = /^img_[a-f0-9]{32}$/;
const imageId = z.string().regex(IMAGE_ID_RE, "Imagen inválida").nullable();

export const priceSchema = z
  .union([z.number(), z.string(), z.null()])
  .transform((v, ctx) => {
    if (v === null || v === "") return null;
    if (typeof v === "number") {
      if (Number.isSafeInteger(v) && v >= 0 && v <= 99_999_999) return v;
    } else {
      const cleaned = v.replace(/\s|\$|CLP/gi, "").replace(/\./g, "");
      if (/^\d{1,8}$/.test(cleaned)) return Number(cleaned);
    }
    ctx.addIssue({ code: "custom", message: "Precio inválido: usa solo números en pesos, sin decimales (ej. 8.990)" });
    return z.NEVER;
  });

export const restaurantPatchSchema = z.object({
  name: text(80).min(1, "Escribe el nombre del local").optional(),
  profile: profileSchema.partial().optional(),
  theme: themeSchema.partial().optional(),
  logo_image_id: imageId.optional(),
  hide_branding: z.boolean().optional(),
});

export const categoryInput = z.object({
  name: text(60).min(1, "Escribe el nombre de la categoría"),
  description: optText(200),
  visible: z.boolean().default(true),
});

// Tamaños o variantes con precio propio (Chico/Mediano/Grande, Simple/Doble, Vaso/Jarra…).
// Si un producto tiene tamaños, su precio único queda vacío y se muestran los precios de cada tamaño.
export const MAX_VARIANTS = 6;
export const VARIANT_PRESETS: string[][] = [
  ["Chico", "Mediano", "Grande"],
  ["Simple", "Doble"],
  ["Individual", "Familiar"],
  ["Vaso", "Jarra"],
  ["Copa", "Botella"],
];
export interface Variant { label: string; price: number }
export const variantsSchema = z
  .array(z.object({
    label: text(24).min(1, "Escribe el nombre de cada tamaño"),
    price: priceSchema.refine((v) => v !== null, "Escribe el precio de cada tamaño"),
  }))
  .max(MAX_VARIANTS, `Máximo ${MAX_VARIANTS} tamaños por producto`)
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    for (const v of list) {
      const k = v.label.toLocaleLowerCase("es-CL");
      if (seen.has(k)) ctx.addIssue({ code: "custom", message: `El tamaño «${v.label}» está repetido` });
      seen.add(k);
    }
  })
  .transform((list) => list as Variant[]);

/** Lee la columna JSON de la base sin romper la carta si viniera dañada. */
export function parseVariants(raw: unknown): Variant[] {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
    const r = variantsSchema.safeParse(v ?? []);
    return r.success ? r.data : [];
  } catch { return []; }
}

export const itemInput = z.object({
  category_id: z.string().min(1).max(40),
  name: text(80).min(1, "Escribe el nombre del producto"),
  description: optText(400),
  price: priceSchema.default(null),
  variants: variantsSchema.default([]),
  image_id: imageId.default(null),
  sold_out: z.boolean().default(false),
  visible: z.boolean().default(true),
});

// ───────────── Instantánea publicada (lo que ve el comensal) ─────────────
export interface PublicItem { id: string; name: string; description: string; price: number | null; variants?: Variant[]; image: string | null; sold_out: boolean }
export interface PublicCategory { id: string; name: string; description: string; items: PublicItem[] }
export interface MenuSnapshot {
  restaurant_id: string;
  name: string;
  logo: string | null;
  profile: Profile;
  theme: Theme;
  hide_branding: boolean;
  categories: PublicCategory[];
}

// ───────────── Archivo de exportación (Community ⇄ Premium) ─────────────
export const EXPORT_FORMAT = "cartaqr-menu";
/** v2 agrega `variants` (tamaños). Se siguen importando archivos v1. */
export const EXPORT_VERSION = 2;

export const exportItemSchema = z.object({
  name: text(80).min(1),
  description: optText(400),
  price: priceSchema.default(null),
  variants: variantsSchema.default([]),
  image: z.string().max(64).nullable().default(null),
  sold_out: z.boolean().default(false),
  visible: z.boolean().default(true),
});
export const exportCategorySchema = z.object({
  name: text(60).min(1),
  description: optText(200),
  visible: z.boolean().default(true),
  items: z.array(exportItemSchema).max(2000),
});
/** Documento de importación sin imágenes embebidas: las imágenes se suben antes y aquí van sus nuevos ids. */
export const importDocSchema = z.object({
  format: z.literal(EXPORT_FORMAT, { message: "El archivo no es una exportación de CartaQR" }),
  version: z.number().int().min(1).max(EXPORT_VERSION, { message: "El archivo viene de una versión más nueva de CartaQR" }),
  restaurant: z.object({
    name: text(80).min(1),
    profile: profileSchema.partial().default({}),
    theme: themeSchema.partial().default({}),
    logo: z.string().max(64).nullable().default(null),
    hide_branding: z.boolean().default(false),
  }),
  categories: z.array(exportCategorySchema).max(300),
});
export type ImportDoc = z.infer<typeof importDocSchema>;

export interface ExportFile extends ImportDoc {
  exported_at: string;
  source: { edition: string; app: string };
  /** id → data URL (image/webp;base64,…) */
  images: Record<string, string>;
}

export function slugify(s: string): string {
  const base = s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return base || "local";
}

/** Normaliza una URL pública: https, sin query ni fragmento, sin barra final salvo la raíz. */
export function normalizePublicUrl(input: string): { url: string; host: string; path: string } | null {
  let s = input.trim();
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = "https://" + s;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) && !/^(localhost|127\.0\.0\.1)$/.test(host)) return null;
  let path = u.pathname.replace(/\/+$/, "") || "/";
  if (path !== "/" && !/^(\/[a-z0-9][a-z0-9_-]{0,40}){1,2}$/i.test(path)) return null;
  path = path.toLowerCase();
  const proto = /^(localhost|127\.0\.0\.1)$/.test(host) ? u.protocol : "https:";
  const port = u.port && proto === "http:" ? `:${u.port}` : "";
  return { url: `${proto}//${host}${port}${path === "/" ? "/" : path}`, host, path };
}

/** Relación de contraste WCAG entre dos colores #rrggbb. */
export function contrastRatio(a: string, b: string): number {
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
