import { useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/icons";
import { Loading, errMsg, useToast } from "../components/ui";
import { post } from "../api";
import { formatDateTime, useMe, useRefresh } from "../lib";

export function Preview() {
  const me = useMe();
  const refresh = useRefresh();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(0);
  const [device, setDevice] = useState<"phone" | "desktop">("phone");
  if (!me.data?.restaurant) return <Loading />;
  const r = me.data.restaurant;
  const blocked = r.edition === "premium" && r.status !== "active";
  const liveUrl = r.public_url_ready_at && r.public_url ? r.public_url : me.data.test_url;

  const publish = async () => {
    setBusy(true);
    try {
      const res = await post<{ version: number }>("/api/publish");
      await refresh();
      toast(`¡Publicada! Versión ${res.version}. Tus clientes ya ven los cambios en la misma dirección.`);
    } catch (e) { toast(errMsg(e), "error"); } finally { setBusy(false); setKey((k) => k + 1); }
  };

  return (
    <>
      <div className="page-head"><h1>Vista previa y publicar</h1><p className="muted small">Así se verá tu carta en un celular o en un computador. Publicar no cambia la dirección ni el QR.</p></div>
      <div className={device === "phone" ? "two-col" : "stack"}>
        <div className="stack">
          <section className="card stack">
            <div className="row between">
              <h2>Estado</h2>
              {r.published_at
                ? r.has_unpublished_changes ? <span className="badge warn">Cambios sin publicar</span> : <span className="badge ok">Publicada y al día</span>
                : <span className="badge">Nunca publicada</span>}
            </div>
            <p className="small muted">{r.published_at ? `Última publicación: ${formatDateTime(r.published_at)} (versión ${r.published_version}).` : "Tu carta todavía no es visible para los comensales."}</p>
            {blocked
              ? <div className="notice warn small"><Icon name="alert" /><span>Para publicar necesitas el plan Premium activo. <Link to="/panel/plan">Cómo contratar</Link></span></div>
              : <button className="btn btn-primary btn-block" style={{ minHeight: 54, fontSize: 17 }} onClick={publish} disabled={busy}><Icon name="rocket" />{busy ? "Publicando…" : "Publicar"}</button>}
            {r.published_at && liveUrl && (
              <a className="btn btn-block" href={liveUrl} target="_blank" rel="noopener"><Icon name="external" />Abrir la carta publicada</a>
            )}
          </section>
          <section className="card stack-sm small">
            <h2>¿Qué cambia al publicar?</h2>
            <p>Los comensales ven exactamente lo que muestra la vista previa: productos visibles, agotados marcados, precios y diseño.</p>
            <p>La dirección y el QR siguen siendo los mismos, así que no necesitas reimprimir nada.</p>
          </section>
        </div>
        <div className={device === "phone" ? "sticky stack-sm" : "stack-sm"}>
          <div className="row between">
            <div className="seg seg-sm" role="radiogroup" aria-label="Tamaño de pantalla">
              <button type="button" role="radio" aria-checked={device === "phone"} className={device === "phone" ? "on" : ""} onClick={() => setDevice("phone")}>Celular</button>
              <button type="button" role="radio" aria-checked={device === "desktop"} className={device === "desktop" ? "on" : ""} onClick={() => setDevice("desktop")}>Computador</button>
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => setKey((k) => k + 1)}>Actualizar</button>
          </div>
          <div className={device}><iframe key={key} title="Vista previa de la carta" src="/api/preview" /></div>
        </div>
      </div>
    </>
  );
}
