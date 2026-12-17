// Editor de carta: categorías y platos con precio, foto, orden y disponibilidad. Pensado para usar con el pulgar.
import { useRef, useState } from "react";
import { Icon } from "../components/icons";
import { Confirm, Empty, ErrorState, Field, Loading, Modal, Switch, errMsg, useToast } from "../components/ui";
import { ApiError, del, patch, post } from "../api";
import { imgUrl, uploadPhoto, useMenu, useRefresh, type Category, type Item } from "../lib";
import { formatCLP } from "../../shared/format";

export function MenuEditor() {
  const menu = useMenu();
  const refresh = useRefresh();
  const toast = useToast();
  const [editItem, setEditItem] = useState<{ item?: Item; categoryId: string } | null>(null);
  const [editCat, setEditCat] = useState<Category | "new" | null>(null);
  const [confirmDel, setConfirmDel] = useState<Category | null>(null);

  if (menu.isLoading) return <Loading />;
  if (menu.error) return <ErrorState error={menu.error} onRetry={() => menu.refetch()} />;
  const cats = menu.data!.categories;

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
        <div className="stack-sm"><h1>Carta</h1><p className="muted small">Los cambios se guardan al instante, pero los comensales los ven cuando presionas «Publicar».</p></div>
        <button className="btn btn-dark" onClick={() => setEditCat("new")}><Icon name="plus" />Categoría</button>
      </div>

      {cats.length === 0 && (
        <div className="card"><Empty title="Tu carta está vacía" action={<button className="btn btn-primary" onClick={() => setEditCat("new")}><Icon name="plus" />Crear la primera categoría</button>}>
          Empieza con una categoría como «Entradas», «Platos de fondo» o «Bebidas».
        </Empty></div>
      )}

      {cats.map((c, ci) => (
        <section key={c.id} className="card cat" aria-labelledby={`cat-${c.id}`}>
          <div className="cat-head">
            <div className="reorder">
              <button className="btn btn-ghost" aria-label={`Subir categoría ${c.name}`} disabled={ci === 0} onClick={() => { const ids = move(cats, ci, -1); if (ids) run(() => post("/api/categories/reorder", { ids })); }}><Icon name="up" size={16} /></button>
              <button className="btn btn-ghost" aria-label={`Bajar categoría ${c.name}`} disabled={ci === cats.length - 1} onClick={() => { const ids = move(cats, ci, 1); if (ids) run(() => post("/api/categories/reorder", { ids })); }}><Icon name="down" size={16} /></button>
            </div>
            <h2 id={`cat-${c.id}`}>{c.name} {!c.visible && <span className="badge">Oculta</span>}</h2>
            <button className="btn btn-sm btn-ghost btn-icon" aria-label={`Editar categoría ${c.name}`} onClick={() => setEditCat(c)}><Icon name="edit" /></button>
          </div>
          {c.items.length === 0 ? <p className="muted small" style={{ padding: "12px 16px" }}>Sin platos todavía.</p> : (
            <ul className="items">
              {c.items.map((it, ii) => (
                <li key={it.id} className={`item ${it.visible ? "" : "hidden-item"}`}>
                  <div className="reorder">
                    <button className="btn btn-ghost" aria-label={`Subir ${it.name}`} disabled={ii === 0} onClick={() => { const ids = move(c.items, ii, -1); if (ids) run(() => post("/api/items/reorder", { ids })); }}><Icon name="up" size={16} /></button>
                    <button className="btn btn-ghost" aria-label={`Bajar ${it.name}`} disabled={ii === c.items.length - 1} onClick={() => { const ids = move(c.items, ii, 1); if (ids) run(() => post("/api/items/reorder", { ids })); }}><Icon name="down" size={16} /></button>
                  </div>
                  {it.image_id ? <img className="thumb" src={imgUrl(it.image_id)} alt="" loading="lazy" /> : <span className="thumb" aria-hidden="true"><Icon name="image" /></span>}
                  <button className="item-main btn-reset" style={{ background: "none", border: 0, textAlign: "left", padding: 0, font: "inherit", color: "inherit", cursor: "pointer" }} onClick={() => setEditItem({ item: it, categoryId: c.id })} aria-label={`Editar ${it.name}`}>
                    <div className="item-name">{it.name}</div>
                    <div className="item-price">{it.price != null ? formatCLP(it.price) : "Sin precio"}{!it.visible && " · oculto"}</div>
                  </button>
                  <div className="item-actions">
                    <Switch label="Agotado" checked={it.sold_out} onChange={(v) => run(() => patch(`/api/items/${it.id}`, { sold_out: v }), v ? `${it.name}: agotado` : `${it.name}: disponible`)} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="cat-foot"><button className="btn btn-block" onClick={() => setEditItem({ categoryId: c.id })}><Icon name="plus" />Agregar plato a {c.name}</button></div>
        </section>
      ))}

      {editCat && <CategoryDialog cat={editCat === "new" ? null : editCat} onClose={() => setEditCat(null)} onDelete={(c) => { setEditCat(null); setConfirmDel(c); }} onSaved={refresh} />}
      {editItem && <ItemDialog item={editItem.item} categoryId={editItem.categoryId} categories={cats} onClose={() => setEditItem(null)} onSaved={refresh} />}
      {confirmDel && (
        <Confirm danger title="Eliminar categoría" confirmLabel="Eliminar" onClose={() => setConfirmDel(null)}
          message={<p>Se eliminará <strong>{confirmDel.name}</strong> y sus {confirmDel.items.length} platos del borrador. Si solo quieres esconderla, usa «Mostrar en la carta».</p>}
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
    price: item?.price != null ? new Intl.NumberFormat("es-CL").format(item.price) : "", image_id: item?.image_id ?? null as string | null,
    sold_out: item?.sold_out ?? false, visible: item?.visible ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try { const r = await uploadPhoto(file); setF((x) => ({ ...x, image_id: r.id })); } catch (e) { toast(errMsg(e), "error"); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  const save = async () => {
    if (!f.name.trim()) return setErrors({ name: "Escribe el nombre del plato" });
    setBusy(true); setErrors({});
    try {
      const body = { ...f, price: f.price.trim() === "" ? null : f.price };
      if (item) await patch(`/api/items/${item.id}`, body); else await post("/api/items", body);
      await onSaved(); toast(item ? "Plato guardado" : "Plato agregado"); onClose();
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields); else setErrors({ _: errMsg(e) });
    } finally { setBusy(false); }
  };
  const remove = async () => {
    try { await del(`/api/items/${item!.id}`); await onSaved(); toast("Plato eliminado"); onClose(); } catch (e) { toast(errMsg(e), "error"); }
  };

  return (
    <Modal title={item ? "Editar plato" : "Nuevo plato"} onClose={onClose} footer={<>
      {item && <button className="btn btn-ghost" style={{ marginRight: "auto", color: "var(--danger)" }} onClick={() => setConfirm(true)}><Icon name="trash" />Eliminar</button>}
      <button className="btn" onClick={onClose}>Cancelar</button>
      <button className="btn btn-primary" onClick={save} disabled={busy || uploading}>{busy ? "Guardando…" : "Guardar"}</button>
    </>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {errors._ && <div className="error-box" role="alert">{errors._}</div>}
        <Field label="Nombre" required error={errors.name}>{(p) => <input {...p} className="input" autoFocus={!item} value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ej.: Chacarero" />}</Field>
        <Field label="Precio" hint="En pesos, sin decimales. Déjalo vacío si es «a consultar»." error={errors.price}>
          {(p) => <div className="price-input"><span aria-hidden="true">$</span><input {...p} className="input" inputMode="numeric" value={f.price} onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, 8);
            setF({ ...f, price: digits ? new Intl.NumberFormat("es-CL").format(Number(digits)) : "" });
          }} placeholder="8.990" /></div>}
        </Field>
        <Field label="Descripción (opcional)" error={errors.description}>{(p) => <textarea {...p} className="input" value={f.description} maxLength={400} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ingredientes, tamaño, si es vegano…" />}</Field>
        <div className="field">
          <span style={{ fontWeight: 600 }}>Foto (opcional)</span>
          <div className="photo-box">
            {f.image_id ? <img src={imgUrl(f.image_id)} alt="Foto del plato" /> : <span className="ph" aria-hidden="true"><Icon name="image" size={28} /></span>}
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
      {confirm && <Confirm danger title="Eliminar plato" confirmLabel="Eliminar" message={<p>¿Eliminar <strong>{item!.name}</strong>? Si solo no lo tienes hoy, márcalo como «Agotado».</p>} onClose={() => setConfirm(false)} onConfirm={remove} />}
    </Modal>
  );
}
