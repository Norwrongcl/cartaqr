// Carta: local, categorías, productos, fotos, publicación, exportación e importación.
// Regla de aislamiento: TODA consulta lleva `restaurant_id = rid(ctx)`; un id de otro local responde 404.
import { z } from "zod";
import { AppError, type Ctx, auditStmt, edition, iso, newId, notFound, parse, rid, sha256 } from "../core";
import {
  DEFAULT_THEME, EXPORT_FORMAT, EXPORT_VERSION, type ImportDoc, type MenuSnapshot, type Profile, type Theme,
  IMAGE_ID_RE, categoryInput, parseVariants, importDocSchema, itemInput, profileSchema, restaurantPatchSchema, themeSchema,
} from "../../shared/menu";

export interface RestaurantRow {
  id: string; slug: string; name: string; plan: "community" | "premium"; status: "pending" | "active" | "suspended";
  activated_at: string | null; paid_until: string | null; profile: string; theme: string; hide_branding: number;
  logo_image_id: string | null; public_url: string | null; public_url_ready_at: string | null; public_url_check: string | null;
  draft_updated_at: string; published_version: number; published_at: string | null; created_at: string; updated_at: string;
}
interface CategoryRow { id: string; name: string; description: string; position: number; visible: number }
interface ItemRow { id: string; category_id: string; name: string; description: string; price: number | null; variants: string; image_id: string | null; position: number; sold_out: number; visible: number }

const MAX_IMAGE_BYTES = 700 * 1024;
const MAX_ITEMS = 2000;
const MAX_CATEGORIES = 300;

export const parseProfile = (s: string): Profile => profileSchema.parse(safeJson(s));
export const parseTheme = (s: string): Theme => ({ ...DEFAULT_THEME, ...themeSchema.partial().catch({}).parse(safeJson(s)) });
function safeJson(s: string) { try { return JSON.parse(s || "{}"); } catch { return {}; } }

export async function getRestaurant(ctx: Ctx): Promise<RestaurantRow> {
  const r = await ctx.db.prepare(`SELECT * FROM restaurants WHERE id = ?`).bind(rid(ctx)).first<RestaurantRow>();
  if (!r) notFound("Local");
  return r;
}

export function restaurantView(r: RestaurantRow, env: Ctx["env"]) {
  return {
    id: r.id, slug: r.slug, name: r.name, plan: r.plan, status: r.status, activated_at: r.activated_at, paid_until: r.paid_until,
    profile: parseProfile(r.profile), theme: parseTheme(r.theme), hide_branding: !!r.hide_branding, logo_image_id: r.logo_image_id,
    public_url: r.public_url, public_url_ready_at: r.public_url_ready_at, public_url_check: r.public_url_check ? safeJson(r.public_url_check) : null,
    draft_updated_at: r.draft_updated_at, published_version: r.published_version, published_at: r.published_at,
    has_unpublished_changes: !r.published_at || r.draft_updated_at > r.published_at,
    edition: edition(env),
  };
}

const touch = (ctx: Ctx) => ctx.db.prepare(`UPDATE restaurants SET draft_updated_at = ?, updated_at = ? WHERE id = ?`).bind(iso(ctx.now), iso(ctx.now), rid(ctx));

async function assertImageOwned(ctx: Ctx, imageId: string | null | undefined) {
  if (!imageId) return;
  const ok = await ctx.db.prepare(`SELECT 1 FROM images WHERE id = ? AND restaurant_id = ?`).bind(imageId, rid(ctx)).first();
  if (!ok) throw new AppError("VALIDATION", "La foto no existe o no pertenece a tu local");
}

export async function updateRestaurant(ctx: Ctx, body: unknown) {
  const input = parse(restaurantPatchSchema, body);
  const r = await getRestaurant(ctx);
  if (input.hide_branding && !(r.plan === "premium" && r.status === "active")) {
    throw new AppError("PAYMENT_REQUIRED", "Ocultar la firma está disponible en CartaQR Premium activo");
  }
  await assertImageOwned(ctx, input.logo_image_id);
  const profile = { ...parseProfile(r.profile), ...(input.profile ?? {}) };
  const theme = { ...parseTheme(r.theme), ...(input.theme ?? {}) };
  await ctx.db.batch([
    ctx.db.prepare(`UPDATE restaurants SET name = ?, profile = ?, theme = ?, logo_image_id = ?, hide_branding = ?, draft_updated_at = ?, updated_at = ? WHERE id = ?`)
      .bind(input.name ?? r.name, JSON.stringify(profile), JSON.stringify(theme),
        input.logo_image_id !== undefined ? input.logo_image_id : r.logo_image_id,
        input.hide_branding !== undefined ? (input.hide_branding ? 1 : 0) : r.hide_branding, iso(ctx.now), iso(ctx.now), r.id),
    auditStmt(ctx, "restaurant", r.id, "update", Object.keys(input)),
  ]);
  return restaurantView(await getRestaurant(ctx), ctx.env);
}

// ───────────── Lectura del borrador ─────────────
export async function getDraft(ctx: Ctx) {
  const r = rid(ctx);
  const [cats, items] = await ctx.db.batch([
    ctx.db.prepare(`SELECT id, name, description, position, visible FROM categories WHERE restaurant_id = ? ORDER BY position, created_at`).bind(r),
    ctx.db.prepare(`SELECT id, category_id, name, description, price, variants, image_id, position, sold_out, visible FROM items WHERE restaurant_id = ? ORDER BY position, created_at`).bind(r),
  ]);
  const byCat = new Map<string, ItemRow[]>();
  for (const it of items.results as unknown as ItemRow[]) {
    const list = byCat.get(it.category_id) ?? [];
    list.push(it);
    byCat.set(it.category_id, list);
  }
  return (cats.results as unknown as CategoryRow[]).map((c) => ({
    id: c.id, name: c.name, description: c.description, visible: !!c.visible,
    items: (byCat.get(c.id) ?? []).map((i) => ({
      id: i.id, category_id: i.category_id, name: i.name, description: i.description, price: i.price, variants: parseVariants(i.variants), image_id: i.image_id, sold_out: !!i.sold_out, visible: !!i.visible,
    })),
  }));
}

// ───────────── Categorías ─────────────
export async function createCategory(ctx: Ctx, body: unknown) {
  const input = parse(categoryInput, body);
  const r = rid(ctx);
  const stats = await ctx.db.prepare(`SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) AS maxp FROM categories WHERE restaurant_id = ?`).bind(r).first<{ n: number; maxp: number }>();
  if ((stats?.n ?? 0) >= MAX_CATEGORIES) throw new AppError("VALIDATION", `Máximo ${MAX_CATEGORIES} categorías`);
  const id = newId("cat", 12);
  const n = iso(ctx.now);
  await ctx.db.batch([
    ctx.db.prepare(`INSERT INTO categories (id, restaurant_id, name, description, position, visible, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`)
      .bind(id, r, input.name, input.description, (stats?.maxp ?? -1) + 1, input.visible ? 1 : 0, n, n),
    touch(ctx), auditStmt(ctx, "category", id, "create", { name: input.name }),
  ]);
  return { id, ...input, items: [] };
}

export async function updateCategory(ctx: Ctx, id: string, body: unknown) {
  const input = parse(categoryInput.partial(), body);
  const cur = await ctx.db.prepare(`SELECT * FROM categories WHERE id = ? AND restaurant_id = ?`).bind(id, rid(ctx)).first<CategoryRow>();
  if (!cur) notFound("Categoría");
  const next = { name: input.name ?? cur.name, description: input.description ?? cur.description, visible: input.visible ?? !!cur.visible };
  await ctx.db.batch([
    ctx.db.prepare(`UPDATE categories SET name = ?, description = ?, visible = ?, updated_at = ? WHERE id = ? AND restaurant_id = ?`)
      .bind(next.name, next.description, next.visible ? 1 : 0, iso(ctx.now), id, rid(ctx)),
    touch(ctx), auditStmt(ctx, "category", id, "update", input),
  ]);
  return { id, ...next };
}

export async function deleteCategory(ctx: Ctx, id: string) {
  const res = await ctx.db.batch([
    ctx.db.prepare(`DELETE FROM items WHERE category_id = ? AND restaurant_id = ?`).bind(id, rid(ctx)),
    ctx.db.prepare(`DELETE FROM categories WHERE id = ? AND restaurant_id = ?`).bind(id, rid(ctx)),
    touch(ctx), auditStmt(ctx, "category", id, "delete"),
  ]);
  if (res[1].meta.changes !== 1) notFound("Categoría");
  return { ok: true };
}

const orderSchema = z.object({ ids: z.array(z.string().max(40)).min(1).max(MAX_ITEMS) });

/** Reordena según la lista recibida. Ignora ids ajenos (filtrados por restaurant_id). */
export async function reorderCategories(ctx: Ctx, body: unknown) {
  const { ids } = parse(orderSchema, body);
  await ctx.db.batch([
    ...ids.map((id, i) => ctx.db.prepare(`UPDATE categories SET position = ? WHERE id = ? AND restaurant_id = ?`).bind(i, id, rid(ctx))),
    touch(ctx),
  ]);
  return { ok: true };
}

// ───────────── Productos ─────────────
async function assertCategory(ctx: Ctx, categoryId: string) {
  const ok = await ctx.db.prepare(`SELECT 1 FROM categories WHERE id = ? AND restaurant_id = ?`).bind(categoryId, rid(ctx)).first();
  if (!ok) throw new AppError("VALIDATION", "La categoría no existe", { fields: { category_id: "Elige una categoría" } });
}

export async function createItem(ctx: Ctx, body: unknown) {
  const input = parse(itemInput, body);
  const r = rid(ctx);
  await assertCategory(ctx, input.category_id);
  await assertImageOwned(ctx, input.image_id);
  const stats = await ctx.db.prepare(`SELECT (SELECT COUNT(*) FROM items WHERE restaurant_id = ?) AS n, (SELECT COALESCE(MAX(position), -1) FROM items WHERE category_id = ?) AS maxp`)
    .bind(r, input.category_id).first<{ n: number; maxp: number }>();
  if ((stats?.n ?? 0) >= MAX_ITEMS) throw new AppError("VALIDATION", `Máximo técnico de ${MAX_ITEMS} productos por carta`);
  const id = newId("itm", 12);
  const n = iso(ctx.now);
  // Con tamaños, el precio único no se usa: se guarda vacío para que no haya dos fuentes de verdad.
  if (input.variants.length) input.price = null;
  await ctx.db.batch([
    ctx.db.prepare(`INSERT INTO items (id, restaurant_id, category_id, name, description, price, variants, image_id, position, sold_out, visible, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, r, input.category_id, input.name, input.description, input.price, JSON.stringify(input.variants), input.image_id, (stats?.maxp ?? -1) + 1, input.sold_out ? 1 : 0, input.visible ? 1 : 0, n, n),
    touch(ctx), auditStmt(ctx, "item", id, "create", { name: input.name, price: input.price, variants: input.variants }),
  ]);
  return { id, ...input };
}

export async function updateItem(ctx: Ctx, id: string, body: unknown) {
  const input = parse(itemInput.partial(), body);
  const cur = await ctx.db.prepare(`SELECT * FROM items WHERE id = ? AND restaurant_id = ?`).bind(id, rid(ctx)).first<ItemRow>();
  if (!cur) notFound("Producto");
  if (input.category_id && input.category_id !== cur.category_id) await assertCategory(ctx, input.category_id);
  if (input.image_id) await assertImageOwned(ctx, input.image_id);
  const next = {
    category_id: input.category_id ?? cur.category_id,
    name: input.name ?? cur.name,
    description: input.description ?? cur.description,
    price: input.price !== undefined ? input.price : cur.price,
    variants: input.variants !== undefined ? input.variants : parseVariants(cur.variants),
    image_id: input.image_id !== undefined ? input.image_id : cur.image_id,
    sold_out: input.sold_out ?? !!cur.sold_out,
    visible: input.visible ?? !!cur.visible,
  };
  if (next.variants.length) next.price = null;
  const changes: Record<string, unknown> = {};
  if (next.price !== cur.price) changes.price = { from: cur.price, to: next.price };
  if (input.variants !== undefined && JSON.stringify(input.variants) !== JSON.stringify(parseVariants(cur.variants))) changes.variants = { from: parseVariants(cur.variants), to: input.variants };
  if (input.sold_out !== undefined && input.sold_out !== !!cur.sold_out) changes.sold_out = input.sold_out;
  await ctx.db.batch([
    ctx.db.prepare(`UPDATE items SET category_id = ?, name = ?, description = ?, price = ?, variants = ?, image_id = ?, sold_out = ?, visible = ?, updated_at = ? WHERE id = ? AND restaurant_id = ?`)
      .bind(next.category_id, next.name, next.description, next.price, JSON.stringify(next.variants), next.image_id, next.sold_out ? 1 : 0, next.visible ? 1 : 0, iso(ctx.now), id, rid(ctx)),
    touch(ctx), auditStmt(ctx, "item", id, "update", { fields: Object.keys(input), ...changes }),
  ]);
  return { id, ...next };
}

export async function deleteItem(ctx: Ctx, id: string) {
  const res = await ctx.db.batch([
    ctx.db.prepare(`DELETE FROM items WHERE id = ? AND restaurant_id = ?`).bind(id, rid(ctx)),
    touch(ctx), auditStmt(ctx, "item", id, "delete"),
  ]);
  if (res[0].meta.changes !== 1) notFound("Producto");
  return { ok: true };
}

export async function reorderItems(ctx: Ctx, body: unknown) {
  const { ids } = parse(orderSchema, body);
  await ctx.db.batch([
    ...ids.map((id, i) => ctx.db.prepare(`UPDATE items SET position = ? WHERE id = ? AND restaurant_id = ?`).bind(i, id, rid(ctx))),
    touch(ctx),
  ]);
  return { ok: true };
}

// ───────────── Fotos (comprimidas en el navegador, guardadas en D1) ─────────────
const IMAGE_MIME = new Set(["image/webp", "image/jpeg", "image/png"]);

function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

export async function uploadImage(ctx: Ctx, req: Request) {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_IMAGE_BYTES) throw new AppError("TOO_LARGE", "La foto es demasiado grande (máx. 700 KB después de comprimir)");
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength === 0) throw new AppError("VALIDATION", "No llegó ninguna imagen");
  if (buf.byteLength > MAX_IMAGE_BYTES) throw new AppError("TOO_LARGE", "La foto es demasiado grande (máx. 700 KB después de comprimir)");
  const mime = sniff(buf);
  if (!mime || !IMAGE_MIME.has(mime)) throw new AppError("VALIDATION", "Formato no soportado: usa JPG, PNG o WebP");
  const w = Number(req.headers.get("x-image-width")) || null;
  const h = Number(req.headers.get("x-image-height")) || null;
  const r = rid(ctx);
  const id = `img_${(await sha256(concat(new TextEncoder().encode(r + ":"), buf))).slice(0, 32)}`;
  await ctx.db.prepare(`INSERT OR IGNORE INTO images (id, restaurant_id, mime, data, size, width, height, created_at) VALUES (?,?,?,?,?,?,?,?)`)
    .bind(id, r, mime, buf, buf.byteLength, w, h, iso(ctx.now)).run();
  return { id, size: buf.byteLength, mime };
}

function concat(a: Uint8Array, b: Uint8Array) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0); out.set(b, a.length);
  return out;
}

/** Fotos públicas por id (el id deriva del contenido, así que se pueden cachear para siempre). */
export async function serveImage(db: D1Database, id: string, req: Request): Promise<Response> {
  if (!IMAGE_ID_RE.test(id)) return new Response("No encontrada", { status: 404 });
  const etag = `"${id}"`;
  const cache = { "cache-control": "public, max-age=31536000, immutable", etag, "x-content-type-options": "nosniff" };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: cache });
  const row = await db.prepare(`SELECT mime, data FROM images WHERE id = ?`).bind(id).first<{ mime: string; data: ArrayBuffer | number[] }>();
  if (!row) return new Response("No encontrada", { status: 404 });
  const bytes = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : new Uint8Array(row.data);
  return new Response(bytes, { headers: { "content-type": row.mime, ...cache, "access-control-allow-origin": "*" } });
}

// ───────────── Publicación ─────────────
export async function buildSnapshot(ctx: Ctx, r?: RestaurantRow): Promise<MenuSnapshot> {
  const rest = r ?? (await getRestaurant(ctx));
  const draft = await getDraft(ctx);
  return {
    restaurant_id: rest.id,
    name: rest.name,
    logo: rest.logo_image_id,
    profile: parseProfile(rest.profile),
    theme: parseTheme(rest.theme),
    hide_branding: !!rest.hide_branding && rest.plan === "premium" && rest.status === "active",
    categories: draft.filter((c) => c.visible).map((c) => ({
      id: c.id, name: c.name, description: c.description,
      items: c.items.filter((i) => i.visible).map((i) => ({ id: i.id, name: i.name, description: i.description, price: i.price, variants: i.variants, image: i.image_id, sold_out: i.sold_out })),
    })),
  };
}

export function assertCanPublish(r: RestaurantRow) {
  if (r.plan === "premium" && r.status !== "active") {
    throw new AppError("PAYMENT_REQUIRED", r.status === "suspended"
      ? "Tu plan está suspendido. Escríbenos para reactivarlo."
      : "Tu cuenta está pendiente de activación. Puedes editar y previsualizar; para publicar, contrata el plan piloto.");
  }
}

export async function publish(ctx: Ctx) {
  const r = await getRestaurant(ctx);
  assertCanPublish(r);
  const snap = await buildSnapshot(ctx, r);
  const version = r.published_version + 1;
  const n = iso(ctx.now);
  // La versión es optimista: si dos «Publicar» compiten, gana uno y el otro choca con la clave primaria.
  try {
    await ctx.db.batch([
      ctx.db.prepare(`INSERT INTO published_menus (restaurant_id, version, snapshot, published_at, published_by) VALUES (?,?,?,?,?)`)
        .bind(r.id, version, JSON.stringify(snap), n, ctx.actor.id),
      ctx.db.prepare(`UPDATE restaurants SET published_version = ?, published_at = ? WHERE id = ? AND published_version = ?`).bind(version, n, r.id, r.published_version),
      ctx.db.prepare(`DELETE FROM published_menus WHERE restaurant_id = ? AND version <= ?`).bind(r.id, version - 20),
      auditStmt(ctx, "restaurant", r.id, "publish", { version }),
    ]);
  } catch (e) {
    if (/UNIQUE|PRIMARY KEY/i.test(String(e))) throw new AppError("CONFLICT", "Se publicó otra versión al mismo tiempo. Vuelve a intentarlo.");
    throw e;
  }
  return { version, published_at: n };
}

export async function loadPublished(db: D1Database, restaurantId: string): Promise<{ snap: MenuSnapshot; version: number } | null> {
  const row = await db.prepare(`SELECT p.snapshot, p.version FROM restaurants r JOIN published_menus p ON p.restaurant_id = r.id AND p.version = r.published_version WHERE r.id = ?`)
    .bind(restaurantId).first<{ snapshot: string; version: number }>();
  return row ? { snap: JSON.parse(row.snapshot) as MenuSnapshot, version: row.version } : null;
}

// ───────────── Exportación e importación ─────────────
/** Devuelve la carta en el formato de intercambio. Las imágenes las incrusta el navegador (descarga cada /img/:id), para no exceder la CPU del Worker. */
export async function exportMenu(ctx: Ctx) {
  const r = await getRestaurant(ctx);
  const draft = await getDraft(ctx);
  const images = new Set<string>();
  if (r.logo_image_id) images.add(r.logo_image_id);
  const doc: ImportDoc & { exported_at: string; source: { edition: string; app: string }; image_ids: string[] } = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: iso(ctx.now),
    source: { edition: edition(ctx.env), app: "CartaQR" },
    restaurant: { name: r.name, profile: parseProfile(r.profile), theme: parseTheme(r.theme), logo: r.logo_image_id, hide_branding: !!r.hide_branding },
    categories: draft.map((c) => ({
      name: c.name, description: c.description, visible: c.visible,
      items: c.items.map((i) => {
        if (i.image_id) images.add(i.image_id);
        return { name: i.name, description: i.description, price: i.price, variants: i.variants, image: i.image_id, sold_out: i.sold_out, visible: i.visible };
      }),
    })),
    image_ids: [...images],
  };
  return doc;
}

/**
 * Reemplaza el borrador completo con el documento importado (no publica). Las imágenes ya se subieron
 * con /api/images, así que aquí solo llegan ids que deben pertenecer a este local. Todo va en un batch().
 */
export async function importMenu(ctx: Ctx, body: unknown) {
  const doc = parse(importDocSchema, body);
  const r = await getRestaurant(ctx);
  const totalItems = doc.categories.reduce((s, c) => s + c.items.length, 0);
  if (totalItems > MAX_ITEMS) throw new AppError("VALIDATION", `El archivo tiene más de ${MAX_ITEMS} productos`);
  const referenced = new Set<string>();
  if (doc.restaurant.logo) referenced.add(doc.restaurant.logo);
  for (const c of doc.categories) for (const i of c.items) if (i.image) referenced.add(i.image);
  const owned = new Set<string>();
  const list = [...referenced];
  for (let i = 0; i < list.length; i += 90) {
    const chunk = list.slice(i, i + 90);
    const { results } = await ctx.db.prepare(`SELECT id FROM images WHERE restaurant_id = ? AND id IN (${chunk.map(() => "?").join(",")})`).bind(r.id, ...chunk).all<{ id: string }>();
    for (const x of results) owned.add(x.id);
  }
  const img = (id: string | null) => (id && owned.has(id) ? id : null);
  const missing = list.filter((id) => !owned.has(id)).length;

  const n = iso(ctx.now);
  const canHide = r.plan === "premium" && r.status === "active";
  const profile = { ...parseProfile("{}"), ...doc.restaurant.profile };
  const theme = { ...DEFAULT_THEME, ...doc.restaurant.theme };
  const stmts: D1PreparedStatement[] = [
    ctx.db.prepare(`DELETE FROM items WHERE restaurant_id = ?`).bind(r.id),
    ctx.db.prepare(`DELETE FROM categories WHERE restaurant_id = ?`).bind(r.id),
    ctx.db.prepare(`UPDATE restaurants SET name = ?, profile = ?, theme = ?, logo_image_id = ?, hide_branding = ?, draft_updated_at = ?, updated_at = ? WHERE id = ?`)
      .bind(doc.restaurant.name, JSON.stringify(profile), JSON.stringify(theme), img(doc.restaurant.logo), canHide && doc.restaurant.hide_branding ? 1 : 0, n, n, r.id),
  ];
  doc.categories.forEach((c, ci) => {
    const cid = newId("cat", 12);
    stmts.push(ctx.db.prepare(`INSERT INTO categories (id, restaurant_id, name, description, position, visible, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`)
      .bind(cid, r.id, c.name, c.description, ci, c.visible ? 1 : 0, n, n));
    c.items.forEach((i, ii) => {
      stmts.push(ctx.db.prepare(`INSERT INTO items (id, restaurant_id, category_id, name, description, price, variants, image_id, position, sold_out, visible, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(newId("itm", 12), r.id, cid, i.name, i.description, i.variants.length ? null : i.price, JSON.stringify(i.variants), img(i.image), ii, i.sold_out ? 1 : 0, i.visible ? 1 : 0, n, n));
    });
  });
  stmts.push(auditStmt(ctx, "restaurant", r.id, "import", { categories: doc.categories.length, items: totalItems }));
  await ctx.db.batch(stmts);
  return { categories: doc.categories.length, items: totalItems, missing_images: missing };
}

/** Borra fotos que no usa el borrador ni las versiones publicadas guardadas (cron diario, >24 h). */
export async function cleanupImages(db: D1Database, now = new Date()) {
  const cutoff = iso(new Date(now.getTime() - 24 * 3600 * 1000));
  const res = await db.prepare(`DELETE FROM images WHERE created_at < ?
    AND id NOT IN (SELECT image_id FROM items WHERE image_id IS NOT NULL)
    AND id NOT IN (SELECT logo_image_id FROM restaurants WHERE logo_image_id IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM published_menus p WHERE p.restaurant_id = images.restaurant_id AND instr(p.snapshot, images.id) > 0)`).bind(cutoff).run();
  return res.meta.changes;
}
