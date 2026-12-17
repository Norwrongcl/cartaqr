// Flujo guiado del dominio: qué configurar, verificación de la conexión y confirmación «lista para imprimir».
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "../components/icons";
import { Confirm, CopyButton, ErrorState, Field, Loading, errMsg, useToast } from "../components/ui";
import { api, get, post } from "../api";
import { formatDateTime, useMe, useRefresh } from "../lib";

interface Step { title: string; body: string; records?: { type: string; name: string; value: string; note?: string }[]; code?: string }
interface Check { key: string; label: string; ok: boolean | null; detail: string }
interface DomainStatus {
  edition: "community" | "premium"; test_url: string; public_url: string | null; mode: "subdomain" | "path" | null; host: string | null; path: string | null;
  ready: boolean; ready_at: string | null; published: boolean; steps: Step[]; last_check: { checked_at: string; ready: boolean; checks: Check[] } | null;
}

export function DomainPage() {
  const me = useMe();
  const st = useQuery<DomainStatus>({ queryKey: ["domain"], queryFn: () => get("/api/domain") });
  const refresh = useRefresh();
  const toast = useToast();
  const [mode, setMode] = useState<"subdomain" | "path" | "none">("subdomain");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (st.data && !url) { setUrl(st.data.public_url?.replace(/^https:\/\//, "") ?? ""); if (st.data.mode) setMode(st.data.mode); }
  }, [st.data, url]);
  if (st.isLoading || !me.data) return <Loading />;
  if (st.error) return <ErrorState error={st.error} onRetry={() => st.refetch()} />;
  const d = st.data!;
  const r = me.data.restaurant!;
  const blocked = r.edition === "premium" && r.status !== "active";

  const save = async () => {
    setBusy(true);
    try { await api("PUT", "/api/domain", { url }); await refresh(); toast("Dirección guardada. Sigue los pasos y luego verifica."); }
    catch (e) { toast(errMsg(e), "error"); } finally { setBusy(false); }
  };
  const verify = async () => {
    setChecking(true);
    let browser: { restaurant_id: string | null; version: number | null; error?: string | null } | null = null;
    try {
      const res = await fetch(d.public_url!.replace(/\/$/, "") + "/__cartaqr/verify", { mode: "cors", cache: "no-store" });
      const j = await res.json();
      browser = { restaurant_id: j.restaurant_id ?? null, version: j.version ?? null };
    } catch (e) { browser = { restaurant_id: null, version: null, error: String(e).slice(0, 200) }; }
    try {
      const res = await post<DomainStatus>("/api/domain/check", { browser });
      await refresh();
      toast(res.ready ? "¡Conexión verificada! Tu QR está listo para imprimir." : "Todavía falta algo. Revisa los puntos en rojo.", res.ready ? "ok" : "error");
    } catch (e) { toast(errMsg(e), "error"); } finally { setChecking(false); }
  };
  const clear = async () => { setConfirmClear(false); try { await api("DELETE", "/api/domain"); setUrl(""); await refresh(); } catch (e) { toast(errMsg(e), "error"); } };

  const example = mode === "path" ? "pepito.cl/carta" : "carta.pepito.cl";

  return (
    <>
      <div className="page-head"><h1>Dominio</h1><p className="muted small">La dirección definitiva es la que irá impresa en el QR. Elígela una vez y no la cambies.</p></div>

      <section className="card stack">
        <h2>Direcciones</h2>
        <div className="url-box stack-sm">
          <div className="row"><span className="badge warn">URL de prueba</span><span className="tiny muted">Para revisar y compartir mientras configuras tu dominio. No la imprimas.</span></div>
          <div className="row nowrap"><a className="mono grow" href={d.test_url} target="_blank" rel="noopener">{d.test_url}</a><CopyButton text={d.test_url} /></div>
        </div>
        {d.public_url && (
          <div className="url-box stack-sm">
            <div className="row"><span className={`badge ${d.ready ? "ok" : "info"}`}>{d.ready ? "Definitiva · lista para imprimir" : "Definitiva · falta verificar"}</span></div>
            <div className="row nowrap"><a className="mono grow" href={d.public_url} target="_blank" rel="noopener">{d.public_url}</a><CopyButton text={d.public_url} /></div>
          </div>
        )}
      </section>

      {blocked ? (
        <div className="notice warn"><Icon name="alert" /><span>Conectar tu dominio requiere el plan Premium activo. Mientras tanto puedes usar la URL de prueba para revisar tu carta. <Link to="/panel/plan">Cómo contratar</Link></span></div>
      ) : (
        <section className="card stack">
          <h2>1. Elige cómo será tu dirección</h2>
          <div className="option-cards" role="radiogroup" aria-label="Tipo de dirección">
            <label className="option"><input type="radio" name="mode" checked={mode === "subdomain"} onChange={() => setMode("subdomain")} />
              <span><strong>Subdominio (recomendado)</strong><br /><span className="small muted">carta.tulocal.cl · lo más simple y no toca tu sitio web.</span></span></label>
            <label className="option"><input type="radio" name="mode" checked={mode === "path"} onChange={() => setMode("path")} />
              <span><strong>Una página de tu sitio</strong><br /><span className="small muted">tulocal.cl/carta · configuración asistida; tu sitio debe permitir enrutar esa dirección.</span></span></label>
            <label className="option"><input type="radio" name="mode" checked={mode === "none"} onChange={() => setMode("none")} />
              <span><strong>Aún no tengo dominio</strong><br /><span className="small muted">Usa la URL de prueba para previsualizar. Puedes registrar un .cl en nic.cl.</span></span></label>
          </div>
          {mode !== "none" ? (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <Field label="Dirección definitiva" hint={`Ejemplo: ${example}`}>{(p) => <input {...p} className="input" inputMode="url" autoCapitalize="none" autoCorrect="off" value={url} onChange={(e) => setUrl(e.target.value.trim())} placeholder={example} />}</Field>
              <div className="row">
                <button className="btn btn-dark" disabled={busy || !url}>{busy ? "Guardando…" : d.public_url ? "Cambiar dirección" : "Guardar dirección"}</button>
                {d.public_url && <button type="button" className="btn btn-ghost" onClick={() => setConfirmClear(true)}>Quitar</button>}
              </div>
              {d.public_url && d.ready && <p className="tiny muted">Si cambias la dirección, los QR ya impresos dejarán de funcionar.</p>}
            </form>
          ) : <p className="small">Tu carta ya funciona en la URL de prueba. Cuando tengas dominio, vuelve aquí.</p>}
        </section>
      )}

      {d.public_url && d.steps.length > 0 && !blocked && (
        <section className="card stack">
          <h2>2. Configura tu dominio</h2>
          <ol className="stack" style={{ paddingLeft: 20, margin: 0 }}>
            {d.steps.map((s, i) => (
              <li key={i} className="stack-sm">
                <strong>{s.title}</strong>
                {s.body && <p className="small">{s.body}</p>}
                {s.records && s.records.length > 0 && (
                  <div className="table-wrap"><table className="records">
                    <thead><tr><th>Tipo</th><th>Nombre</th><th>Valor</th><th><span className="sr-only">Copiar</span></th></tr></thead>
                    <tbody>{s.records.map((rec, j) => (
                      <tr key={j}><td><strong>{rec.type}</strong></td><td className="mono">{rec.name}</td><td className="mono">{rec.value}{rec.note && <div className="tiny muted" style={{ fontFamily: "inherit" }}>{rec.note}</div>}</td><td><CopyButton text={rec.value} /></td></tr>
                    ))}</tbody>
                  </table></div>
                )}
                {s.code && <><pre className="code">{s.code}</pre><div><CopyButton text={s.code} /></div></>}
              </li>
            ))}
          </ol>
        </section>
      )}

      {d.public_url && !blocked && (
        <section className="card stack">
          <div className="row between"><h2>3. Verifica la conexión</h2>{d.last_check && <span className="tiny muted">Última revisión: {formatDateTime(d.last_check.checked_at)}</span>}</div>
          {!d.published && <div className="notice info small"><Icon name="alert" /><span>Primero <Link to="/panel/publicar">publica tu carta</Link>; si no, la dirección no tendrá nada que mostrar.</span></div>}
          {d.last_check && (
            <ul className="checks">
              {d.last_check.checks.map((c) => (
                <li key={c.key}>
                  <span className={`ic ${c.ok === true ? "ok" : c.ok === false ? "bad" : "unk"}`} aria-hidden="true">{c.ok === true ? "✓" : c.ok === false ? "✕" : "?"}</span>
                  <span><strong>{c.label}</strong><span className="sr-only">{c.ok === true ? ": correcto" : c.ok === false ? ": falta" : ": sin datos"}</span><br /><span className="small muted">{c.detail}</span></span>
                </li>
              ))}
            </ul>
          )}
          <button className="btn btn-primary" onClick={verify} disabled={checking}><Icon name="globe" />{checking ? "Verificando…" : "Verificar conexión"}</button>
          {d.ready && (
            <div className="notice ok"><Icon name="check" size={22} /><div className="stack-sm"><strong>¡Lista para imprimir!</strong><span>Tu carta responde en {d.public_url}. Ya puedes descargar el QR definitivo.</span><Link to="/panel/qr">Ir al código QR →</Link></div></div>
          )}
        </section>
      )}
      {confirmClear && <Confirm danger title="Quitar dirección definitiva" confirmLabel="Quitar" onClose={() => setConfirmClear(false)} onConfirm={clear}
        message={<p>Los QR que ya imprimiste con <strong>{d.public_url}</strong> dejarán de mostrar tu carta si cambias la configuración del dominio. ¿Continuar?</p>} />}
    </>
  );
}
