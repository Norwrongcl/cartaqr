// Panel de TrustTech (solo Premium, rol superadmin): activar locales del piloto, enlaces de acceso, cotizaciones y dominios.
import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "../components/icons";
import { CopyButton, ErrorState, Loading, Modal, errMsg, useToast } from "../components/ui";
import { ApiError, get, patch, post, setCsrf } from "../api";
import { formatDateTime, useMe } from "../lib";

type Tab = "locales" | "cotizaciones" | "dominios";

export function Admin() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>("locales");
  useEffect(() => { if (me.data) setCsrf(me.data.csrf_token); }, [me.data]);
  if (me.isLoading) return <Loading />;
  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/panel/ingresar?volver=/admin" replace />;
  if (me.data?.user.role !== "superadmin") return <Navigate to="/panel" replace />;
  return (
    <div className="app" style={{ paddingBottom: 24 }}>
      <header className="topbar"><div className="topbar-in"><span className="brand">Carta<span>QR</span></span><span className="local-name grow">Administración TrustTech</span>
        <button className="btn btn-sm btn-ghost" onClick={async () => { await post("/auth/logout").catch(() => {}); window.location.href = "/panel/ingresar"; }}><Icon name="logout" size={16} />Salir</button></div></header>
      <main className="layout" style={{ flexDirection: "column" }}>
        <div className="row" role="tablist" aria-label="Secciones">
          {(["locales", "cotizaciones", "dominios"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={`btn btn-sm ${tab === t ? "btn-dark" : ""}`} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </div>
        {tab === "locales" && <Restaurants />}
        {tab === "cotizaciones" && <Quotes />}
        {tab === "dominios" && <Domains />}
      </main>
    </div>
  );
}

interface Row { id: string; slug: string; name: string; status: string; paid_until: string | null; admin_notes: string; public_url: string | null; public_url_ready_at: string | null; published_version: number; created_at: string; owner_email: string; owner_name: string; last_login_at: string | null; items: number }

function Restaurants() {
  const q = useQuery<{ items: Row[] }>({ queryKey: ["admin-r"], queryFn: () => get("/api/admin/restaurants") });
  const [edit, setEdit] = useState<Row | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const toast = useToast();
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const reset = async (r: Row) => { try { setLink((await post<{ url: string }>(`/api/admin/restaurants/${r.id}/reset-link`)).url); } catch (e) { toast(errMsg(e), "error"); } };
  return (
    <section className="card">
      <div className="table-wrap"><table className="data">
        <caption className="sr-only">Locales Premium</caption>
        <thead><tr><th>Local</th><th>Dueño</th><th>Estado</th><th>Carta</th><th>Dominio</th><th>Acciones</th></tr></thead>
        <tbody>{q.data!.items.map((r) => (
          <tr key={r.id}>
            <td><strong>{r.name}</strong><div className="tiny muted">Alta {formatDateTime(r.created_at)}</div></td>
            <td>{r.owner_email}<div className="tiny muted">Último ingreso {formatDateTime(r.last_login_at)}</div></td>
            <td><span className={`badge ${r.status === "active" ? "ok" : r.status === "pending" ? "warn" : "bad"}`}>{r.status === "active" ? "Activo" : r.status === "pending" ? "Pendiente" : "Suspendido"}</span>{r.paid_until && <div className="tiny muted">Pagado hasta {r.paid_until}</div>}</td>
            <td>{r.items} productos<div className="tiny"><a href={`/c/${r.slug}`} target="_blank" rel="noopener">{r.published_version ? `v${r.published_version}` : "sin publicar"}</a></div></td>
            <td className="small">{r.public_url ?? "—"}{r.public_url && <div className="tiny muted">{r.public_url_ready_at ? "verificado" : "sin verificar"}</div>}</td>
            <td><div className="row"><button className="btn btn-sm" onClick={() => setEdit(r)}>Plan</button><button className="btn btn-sm btn-ghost" onClick={() => reset(r)}>Enlace de acceso</button></div></td>
          </tr>
        ))}</tbody>
      </table></div>
      {edit && <StatusDialog row={edit} onClose={() => setEdit(null)} />}
      {link && (
        <Modal title="Enlace para crear contraseña" onClose={() => setLink(null)}>
          <p className="small">Envíaselo al dueño por un canal privado. Vale 72 horas y un solo uso.</p>
          <div className="url-box mono">{link}</div><CopyButton text={link} />
        </Modal>
      )}
    </section>
  );
}

function StatusDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const [f, setF] = useState({ status: row.status, paid_until: row.paid_until ?? "", admin_notes: row.admin_notes ?? "" });
  const qc = useQueryClient();
  const toast = useToast();
  const save = async () => {
    try { await patch(`/api/admin/restaurants/${row.id}`, { ...f, paid_until: f.paid_until || null }); await qc.invalidateQueries({ queryKey: ["admin-r"] }); toast("Plan actualizado"); onClose(); }
    catch (e) { toast(errMsg(e), "error"); }
  };
  return (
    <Modal title={`Plan de ${row.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={save}>Guardar</button></>}>
      <label className="field"><span style={{ fontWeight: 600 }}>Estado</span>
        <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="pending">Pendiente (edita y previsualiza)</option><option value="active">Activo (publica y conecta dominio)</option><option value="suspended">Suspendido (carta fuera de línea)</option>
        </select></label>
      <label className="field"><span style={{ fontWeight: 600 }}>Pagado hasta</span><input className="input" type="date" value={f.paid_until} onChange={(e) => setF({ ...f, paid_until: e.target.value })} /></label>
      <label className="field"><span style={{ fontWeight: 600 }}>Notas internas</span><textarea className="input" value={f.admin_notes} onChange={(e) => setF({ ...f, admin_notes: e.target.value })} placeholder="Transferencia recibida el…" /></label>
    </Modal>
  );
}

function Quotes() {
  const q = useQuery<{ items: any[] }>({ queryKey: ["admin-q"], queryFn: () => get("/api/admin/quotes") });
  const qc = useQueryClient();
  if (q.isLoading) return <Loading />;
  if (!q.data!.items.length) return <div className="card"><p className="muted">Sin solicitudes todavía.</p></div>;
  return (
    <div className="stack">{q.data!.items.map((x) => (
      <section key={x.id} className="card stack-sm">
        <div className="row between"><strong>{x.restaurant_name ?? "—"} · {x.name}</strong><span className="tiny muted">{formatDateTime(x.created_at)}</span></div>
        <div className="small"><a href={`mailto:${x.email}`}>{x.email}</a>{x.phone && ` · ${x.phone}`}</div>
        <p className="small" style={{ whiteSpace: "pre-wrap" }}>{x.message}</p>
        <select className="input" style={{ maxWidth: 220 }} value={x.status} aria-label="Estado de la solicitud" onChange={async (e) => { await patch(`/api/admin/quotes/${x.id}`, { status: e.target.value }); qc.invalidateQueries({ queryKey: ["admin-q"] }); }}>
          <option value="new">Nueva</option><option value="contacted">Contactado</option><option value="closed">Cerrada</option>
        </select>
      </section>
    ))}</div>
  );
}

function Domains() {
  const q = useQuery<{ items: any[] }>({ queryKey: ["admin-d"], queryFn: () => get("/api/admin/domains") });
  if (q.isLoading) return <Loading />;
  return (
    <section className="card">
      <p className="small muted" style={{ marginBottom: 8 }}>Dominios que los locales conectaron (Cloudflare for SaaS). Si no hay API configurada, créalos en el panel de Cloudflare → SSL/TLS → Custom Hostnames.</p>
      <div className="table-wrap"><table className="data"><thead><tr><th>Dominio</th><th>Local</th><th>Cloudflare</th><th>Certificado</th></tr></thead>
        <tbody>{q.data!.items.map((d) => <tr key={d.hostname}><td className="mono">{d.hostname}</td><td>{d.restaurant_name}</td><td>{d.cf_status ?? "manual"}</td><td>{d.ssl_status ?? "—"}</td></tr>)}</tbody>
      </table></div>
    </section>
  );
}
