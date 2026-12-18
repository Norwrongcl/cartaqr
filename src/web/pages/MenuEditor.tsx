// Editor de carta: categorías y productos con precio, foto, orden y disponibilidad. Pensado para usar con el pulgar.
import { useRef, useState } from "react";
import { Icon } from "../components/icons";
import { Confirm, Empty, ErrorState, Field, Loading, Modal, Switch, errMsg, useToast } from "../components/ui";
import { ApiError, del, patch, post } from "../api";
import { imgUrl, uploadPhoto, useMenu, useRefresh, type Category, type Item } from "../lib";
import { formatCLP } from "../../shared/format";
import { MAX_VARIANTS, VARIANT_PRESETS } from "../../shared/menu";

export function MenuEditor() {
  const menu = useMenu();
  const refresh = useRefresh();
  const toast = useToast();
  const [editItem, setEditItem] = useState<{ item?: Item; categoryId: string } | null>(null);
  const [editCat, setEditCat] = useState<Category | "new" | null>(null);
  const [confirmDel, setConfirmDel] = useState<Category | null>(null);
  const [q, setQ] = useState("");

  if (menu.isLoading) return <Loading />;
  if (menu.error) return <ErrorState error={menu.error} onRetry={() => menu.refetch()} />;
  const allCats = menu.data!.categories;
  const term = q.trim().toLocaleLowerCase("es-CL");
  // Al buscar se filtran productos y se ocultan las categorías sin coincidencias; el orden con flechas se desactiva.
  const cats = term
    ? allCats.map((c) => ({ ...c, items: c.items.filter((i) => i.name.toLocaleLowerCase("es-CL").includes(term) || c.name.toLocaleLowerCase("es-CL").includes(term)) })).filter((c) => c.items.length > 0)
    : allCats;
  const total = allCats.reduce((n, c) => n + c.items.length, 0);
  const soldOut = allCats.reduce((n, c) => n + c.items.filter((i) => i.sold_out).length, 0);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); await refresh(); if (ok) toast(ok); } catch (e) { toast(errMsg(e), "error"); }
  };
  const move = <T extends { id: string }>(list: T[], i: number, d: -1 | 1) => {
    const next = [...list];
    const j = i + d;
    if (j < 0 || j >= next.length) return null;
    [next[i], next[j]] = [next[j], next[i]];
    return next.map((x) => x.id);
  };

  return (
    <>
      <div className="page-head row between">
        <div className="stack-sm" style={{ gap: 2 }}>
          <h1>Productos</h1>
          <p className="muted small">{total} producto{total === 1 ? "" : "s"} en {allCats.length} categoría{allCats.length === 1 ? "" : "s"}{soldOut ? ` · ${soldOut} agotado${soldOut === 1 ? "" : "s"}` : ""}. Los cambios se guardan solos; tus clientes los ven al publicar.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditCat("new")}><Icon name="plus" size={16} />Nueva categoría</button>
      </div>

      {allCats.length > 0 && total > 4 && (
        <div className="toolbar">
          <div className="search"><Icon name="search" size={16} /><input className="input" type="search" placeholder="Buscar producto o categoría" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar producto" /></div>
        </div>
      )}

      {allCats.length === 0 && (
        <div className="card"><Empty icon="book" title="Tu carta está vacía" action={<button className="btn btn-primary" onClick={() => setEditCat("new")}><Icon name="plus" size={16} />Crear la primera categoría</button>}>
          Empieza con una categoría como «Entradas», «Platos de fondo», «Cafés» o «Bebidas».
        </Empty></div>
      )}
      {term && cats.length === 0 && <p className="small muted">No hay productos que coincidan con «{q}».</p>}

      {cats.map((c, ci) => (
        <section key={c.id} className="card cat" aria-labelledby={`cat-${c.id}`}>
          <div className="cat-head">
            <div className="reorder">
              <button className="btn btn-ghost" aria-label={`Subir categoría ${c.name}`} disabled={!!term || ci === 0} onClick={() => { const ids = move(cats, ci, -1); if (ids) run(() => post("/api/categories/reorder", { ids })); }}><Icon name="up" size={16} /></button>
              <button className="btn btn-ghost" aria-label={`Bajar categoría ${c.name}`} disabled={!!term || ci === cats.length - 1} onClick={() => { const ids = move(cats, ci, 1); if (ids) run(() => post("/api/categories/reorder", { ids })); }}><Icon name="down" size={16} /></button>
            </div>
            <h2 id={`cat-${c.id}`}>{c.name}<span className="badge num"><span className="sr-only">(</span>{c.items.length}<span className="sr-only"> productos)</span></span>{!c.visible && <span className="badge warn">Oculta</span>}</h2>
            <button className="btn btn-sm btn-ghost btn-icon" aria-label={`Editar categoría ${c.name}`} onClick={() => setEditCat(c)}><Icon name="edit" /></button>
          </div>
          {c.items.length === 0 ? <p className="muted small" style={{ padding: "14px 16px" }}>Sin productos todavía.</p> : (
            <ul className="items">
              {c.items.map((it, ii) => (
                <li key={it.id} className={`item ${it.visible ? "" : "hidden-item"}`}>
                  <div className="reorder">
                    <button className="btn btn-ghost" aria-label={`Subir ${it.name}`} disabled={!!term || ii === 0} onClick={() => { const ids = move(c.items, ii, -1); if (ids) run(() => post("/api/items/reorder", { ids })); }}><Icon name="up" size={16} /></button>
                    <button className="btn btn-ghost" aria-label={`Bajar ${it.name}`} disabled={!!term || ii === c.items.length - 1} onClick={() => { const ids = move(c.items, ii, 1); if (ids) run(() => post("/api/items/reorder", { ids })); }}><Icon name="down" size={16} /></button>
                  </div>
                  {it.image_id ? <img className="thumb" src={imgUrl(it.image_id)} alt="" loading="lazy" /> : <span className="thumb" aria-hidden="true"><Icon name="image" /></span>}
                  <button className="item-main btn-reset" style={{ background: "none", border: 0, textAlign: "left", padding: 0, font: "inherit", color: "inherit", cursor: "pointer" }} onClick={() => setEditItem({ item: it, categoryId: c.id })} aria-label={`Editar ${it.name}`}>
                    <div className="item-name">{it.name}{it.sold_out && <span className="badge bad">Agotado</span>}{!it.visible && <span className="badge">Oculto</span>}</div>
                    <div className="item-price">{priceSummary(it)}</div>
                  </button>
                  <div className="item-actions">
                    <Switch label="Agotado" checked={it.sold_out} onChange={(v) => run(() => patch(`/api/items/${it.id}`, { sold_out: v }), v ? `${it.name}: agotado` : `${it.name}: disponible`)} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="cat-foot"><button className="btn btn-ghost btn-sm" onClick={() => setEditItem({ categoryId: c.id })}><Icon name="plus" size={16} />Agregar producto</button></div>
        </section>
      ))}

      {editCat && <CategoryDialog cat={editCat === "new" ? null : editCat} onClose={() => setEditCat(null)} onDelete={(c) => { setEditCat(null); setConfirmDel(c); }} onSaved={refresh} />}
      {editItem && <ItemDialog item={editItem.item} categoryId={editItem.categoryId} categories={allCats} onClose={() => setEditItem(null)} onSaved={refresh} />}
      {confirmDel && (
        <Confirm danger title="Eliminar categoría" confirmLabel="Eliminar" onClose={() => setConfirmDel(null)}
          message={<p>Se eliminará <strong>{confirmDel.name}</strong> y sus {confirmDel.items.length} productos del borrador. Si solo quieres esconderla, usa «Mostrar en la carta».</p>}
          onConfirm={() => { const c = confirmDel; setConfirmDel(null); run(() => del(`/api/categories/${c.id}`), "Categoría eliminada"); }} />
      )}
    </>
  );
}

function CategoryDialog({ cat, onClose, onSaved, onDelete }: { cat: Category | null; onClose: () => void; onSaved: () => void; onDelete: (c: Category) => void }) {
  const [f, setF] = useState({ name: cat?.name ?? "", description: cat?.description ?? "", visible: cat?.visible ?? true });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    if (!f.name.trim()) return setErr("Escribe el nombre de la categoría");
    setBusy(true);
    try {
      if (cat) await patch(`/api/categories/${cat.id}`, f); else await post("/api/categories", f);
      await onSaved(); toast(cat ? "Categoría guardada" : "Categoría creada"); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={cat ? "Editar categoría" : "Nueva categoría"} onClose={onClose} footer={<>
      {cat && <button className="btn btn-ghost" style={{ marginRight: "auto", color: "var(--danger)" }} onClick={() => onDelete(cat)}><Icon name="trash" />Eliminar</button>}
      <button className="btn" onClick={onClose}>Cancelar</button>
      <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Guardando…" : "Guardar"}</button>
    </>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Nombre" required error={err ?? undefined}>{(p) => <input {...p} className="input" autoFocus value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ej.: Sánguches" />}</Field>
        <Field label="Descripción (opcional)">{(p) => <textarea {...p} className="input" value={f.description} maxLength={200} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ej.: Todos en pan amasado" />}</Field>
        <Switch ok label="Mostrar en la carta" checked={f.visible} onChange={(v) => setF({ ...f, visible: v })} />
      </form>
    </Modal>
  );
}

function ItemDialog({ item, categoryId, categories, onClose, onSaved }: { item?: Item; categoryId: string; categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    category_id: item?.category_id ?? categoryId, name: item?.name ?? "", description: item?.description ?? "",
    price: item?.price != null ? fmt(item.price) : "", image_id: item?.image_id ?? null as string | null,
    sold_out: item?.sold_out ?? false, visible: item?.visible ?? true,
  });
  // Un producto nuevo en una categoría que ya usa tamaños parte con esos mismos tamaños (así la carta los muestra en tabla).
  const siblingSizes = categories.find((c) => c.id === categoryId)?.items.find((i) => i.variants.length > 0)?.variants.map((v) => v.label);
  const [sizes, setSizes] = useState<{ label: string; price: string }[]>(
    item ? item.variants.map((v) => ({ label: v.label, price: fmt(v.price) })) : (siblingSizes ?? []).map((label) => ({ label, price: "" })),
  );
  const [mode, setMode] = useState<"single" | "sizes">(sizes.length ? "sizes" : "single");
  const setSize = (i: number, patchV: Partial<{ label: string; price: string }>) => setSizes((l) => l.map((x, j) => (j === i ? { ...x, ...patchV } : x)));
  const usePreset = (labels: string[]) => setSizes((l) => labels.map((label, i) => ({ label, price: l[i]?.price ?? "" })));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const sizeError = Object.entries(errors).find(([k]) => k.startsWith("variants"))?.[1];
  const toast = useToast();

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try { const r = await uploadPhoto(file); setF((x) => ({ ...x, image_id: r.id })); } catch (e) { toast(errMsg(e), "error"); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  const save = async () => {
    if (!f.name.trim()) return setErrors({ name: "Escribe el nombre del producto" });
    const list = mode === "sizes" ? sizes.filter((x) => x.label.trim() || x.price.trim()) : [];
    if (mode === "sizes" && list.length === 0) return setErrors({ variants: "Agrega al menos un tamaño con su precio, o cambia a «Precio único»" });
    if (list.some((x) => !x.label.trim())) return setErrors({ variants: "Escribe el nombre de cada tamaño" });
    if (list.some((x) => !x.price.trim())) return setErrors({ variants: "Escribe el precio de cada tamaño" });
    setBusy(true); setErrors({});
    try {
      const body = { ...f, price: mode === "single" && f.price.trim() !== "" ? f.price : null, variants: list.map((x) => ({ label: x.label.trim(), price: x.price })) };
      if (item) await patch(`/api/items/${item.id}`, body); else await post("/api/items", body);
      await onSaved(); toast(item ? "Producto guardado" : "Producto agregado"); onClose();
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields); else setErrors({ _: errMsg(e) });
    } finally { setBusy(false); }
  };
  const remove = async () => {
    try { await del(`/api/items/${item!.id}`); await onSaved(); toast("Producto eliminado"); onClose(); } catch (e) { toast(errMsg(e), "error"); }
  };

  return (
    <Modal title={item ? "Editar producto" : "Nuevo producto"} onClose={onClose} footer={<>
      {item && <button className="btn btn-ghost" style={{ marginRight: "auto", color: "var(--danger)" }} onClick={() => setConfirm(true)}><Icon name="trash" />Eliminar</button>}
      <button className="btn" onClick={onClose}>Cancelar</button>
      <button className="btn btn-primary" onClick={save} disabled={busy || uploading}>{busy ? "Guardando…" : "Guardar"}</button>
    </>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {errors._ && <div className="error-box" role="alert">{errors._}</div>}
        <Field label="Nombre" required error={errors.name}>{(p) => <input {...p} className="input" autoFocus={!item} value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ej.: Chacarero" />}</Field>
        <div className="field">
          <span style={{ fontWeight: 600 }} id="price-mode">Precio</span>
          <div className="seg" role="radiogroup" aria-labelledby="price-mode">
            <button type="button" role="radio" aria-checked={mode === "single"} className={mode === "single" ? "on" : ""} onClick={() => setMode("single")}>Precio único</button>
            <button type="button" role="radio" aria-checked={mode === "sizes"} className={mode === "sizes" ? "on" : ""} onClick={() => { setMode("sizes"); if (sizes.length === 0) usePreset(siblingSizes ?? VARIANT_PRESETS[0]!); }}>Por tamaño</button>
          </div>
        </div>
        {mode === "single" ? (
          <Field label="Precio" hint="En pesos, sin decimales. Déjalo vacío si es «a consultar»." error={errors.price}>
            {(p) => <div className="price-input"><span aria-hidden="true">$</span><input {...p} className="input" inputMode="numeric" value={f.price} onChange={(e) => setF({ ...f, price: clp(e.target.value) })} placeholder="8.990" /></div>}
          </Field>
        ) : (
          <div className="field">
            <div className="sizes-ed" role="group" aria-label="Tamaños y precios">
              {sizes.map((x, i) => (
                <div key={i} className="size-row">
                  <input className="input" aria-label={`Nombre del tamaño ${i + 1}`} value={x.label} maxLength={24} onChange={(e) => setSize(i, { label: e.target.value })} placeholder="Ej.: Grande" />
                  <div className="price-input"><span aria-hidden="true">$</span><input className="input" inputMode="numeric" aria-label={`Precio ${x.label || `del tamaño ${i + 1}`}`} value={x.price} onChange={(e) => setSize(i, { price: clp(e.target.value) })} placeholder="2.990" /></div>
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Quitar ${x.label || `tamaño ${i + 1}`}`} onClick={() => setSizes((l) => l.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></button>
                </div>
              ))}
            </div>
            {sizes.length < MAX_VARIANTS && <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setSizes((l) => [...l, { label: "", price: "" }])}><Icon name="plus" size={16} />Agregar tamaño</button>}
            <div className="size-presets" aria-label="Plantillas de tamaños">
              <span className="tiny muted">Plantillas:</span>
              {VARIANT_PRESETS.map((pr) => <button key={pr.join()} type="button" className="chip" onClick={() => usePreset(pr)}>{pr.join(" · ")}</button>)}
            </div>
            {sizeError ? <span className="err" role="alert">{sizeError}</span> : <span className="tiny muted">Si todos los productos de la categoría usan los mismos tamaños, la carta los muestra en una tabla, como en las pizarras de cafetería.</span>}
          </div>
        )}
        <Field label="Descripción (opcional)" error={errors.description}>{(p) => <textarea {...p} className="input" value={f.description} maxLength={400} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ingredientes, tamaño, si es vegano…" />}</Field>
        <div className="field">
          <span style={{ fontWeight: 600 }}>Foto (opcional)</span>
          <div className="photo-box">
            {f.image_id ? <img src={imgUrl(f.image_id)} alt="Foto del producto" /> : <span className="ph" aria-hidden="true"><Icon name="image" size={28} /></span>}
            <div className="stack-sm">
              <label className="btn btn-sm">
                <Icon name="upload" size={16} />{uploading ? "Subiendo…" : f.image_id ? "Cambiar foto" : "Subir foto"}
                <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0])} disabled={uploading} />
              </label>
              {f.image_id && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setF({ ...f, image_id: null })}>Quitar foto</button>}
              <span className="tiny muted">La reducimos automáticamente para que la carta cargue rápido.</span>
            </div>
          </div>
        </div>
        {categories.length > 1 && (
          <Field label="Categoría">{(p) => <select {...p} className="input" value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</Field>
        )}
        <Switch label="Agotado (se muestra, pero marcado como agotado)" checked={f.sold_out} onChange={(v) => setF({ ...f, sold_out: v })} />
        <Switch ok label="Mostrar en la carta" checked={f.visible} onChange={(v) => setF({ ...f, visible: v })} />
      </form>
      {confirm && <Confirm danger title="Eliminar producto" confirmLabel="Eliminar" message={<p>¿Eliminar <strong>{item!.name}</strong>? Si solo no lo tienes hoy, márcalo como «Agotado».</p>} onClose={() => setConfirm(false)} onConfirm={remove} />}
    </Modal>
  );
}

const fmt = (n: number) => new Intl.NumberFormat("es-CL").format(n);
/** Deja solo dígitos y los formatea con punto de miles mientras se escribe. */
const clp = (raw: string) => { const d = raw.replace(/\D/g, "").slice(0, 8); return d ? fmt(Number(d)) : ""; };
function priceSummary(it: Item) {
  if (it.variants.length) return it.variants.map((v) => `${v.label} ${formatCLP(v.price)}`).join(" · ");
  return it.price != null ? formatCLP(it.price) : "Sin precio";
}
