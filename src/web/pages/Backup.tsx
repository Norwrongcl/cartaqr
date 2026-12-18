// Exportar e importar la carta completa (categorías, productos, fotos y personalización).
// Sirve como respaldo y para pasar de Community a Premium sin cargar la carta de nuevo.
import { useRef, useState } from "react";
import { Icon } from "../components/icons";
import { Confirm, errMsg, useToast } from "../components/ui";
import { exportToFile, importFromDoc, readExportFile, useMe, useRefresh } from "../lib";

export function Backup() {
  const me = useMe();
  const refresh = useRefresh();
  const toast = useToast();
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [pending, setPending] = useState<Awaited<ReturnType<typeof readExportFile>> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = !!progress;

  const doExport = async () => {
    setProgress({ label: "Preparando archivo…", done: 0, total: 1 });
    try {
      const r = await exportToFile((done, total) => setProgress({ label: "Incluyendo fotos…", done, total }));
      toast(`Descargado ${r.name}: ${r.categories} categorías, ${r.items} productos y ${r.images} fotos.`);
    } catch (e) { toast(errMsg(e), "error"); } finally { setProgress(null); }
  };
  const pick = async (f?: File) => {
    if (!f) return;
    try { setPending(await readExportFile(f)); } catch (e) { toast(errMsg(e), "error"); } finally { if (fileRef.current) fileRef.current.value = ""; }
  };
  const doImport = async () => {
    const doc = pending!;
    setPending(null);
    setProgress({ label: "Subiendo fotos…", done: 0, total: Object.keys(doc.images ?? {}).length || 1 });
    try {
      const r = await importFromDoc(doc, (done, total) => setProgress({ label: "Subiendo fotos…", done, total }));
      await refresh();
      toast(`Importado: ${r.categories} categorías y ${r.items} productos${r.missing_images ? ` (${r.missing_images} fotos no se pudieron cargar)` : ""}. Revisa la vista previa y publica.`);
    } catch (e) { toast(errMsg(e), "error"); } finally { setProgress(null); }
  };
  const count = (d: NonNullable<typeof pending>) => d.categories.reduce((s, c) => s + c.items.length, 0);
  const isCommunity = me.data?.restaurant?.edition === "community";

  return (
    <>
      <div className="page-head"><h1>Respaldo</h1><p className="muted small">Un solo archivo con toda tu carta: categorías, productos, tamaños, precios, fotos, logo y colores.</p></div>
      {progress && (
        <div className="card stack-sm" role="status" aria-live="polite">
          <span className="small">{progress.label} {progress.total > 1 && `${progress.done}/${progress.total}`}</span>
          <div className="progress"><span style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} /></div>
        </div>
      )}
      <div className="plan-hero">
      <section className="card stack">
        <div className="stack-sm" style={{ gap: 2 }}><h2>Descargar respaldo</h2>
        <p className="small muted">Guárdalo en tu computador o en tu correo. Te recomendamos hacerlo antes de cambios grandes.</p></div>
        <div><button className="btn btn-primary" onClick={doExport} disabled={busy}><Icon name="download" size={16} />Descargar mi carta (.json)</button></div>
      </section>
      <section className="card stack">
        <div className="stack-sm" style={{ gap: 2 }}><h2>Restaurar o importar</h2>
        <p className="small muted">Reemplaza la carta en edición por la del archivo. No se publica sola: revisa la vista previa y luego publica.</p></div>
        <div><label className="btn" aria-disabled={busy}><Icon name="upload" size={16} />Elegir archivo…<input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} /></label></div>
      </section>
      </div>
      <section className="card stack">
        <h2>Pasar de Community a Premium</h2>
        <ol className="numbered">
          <li>{isCommunity ? "Aquí, en tu carta Community," : "En tu carta Community,"} presiona «Descargar mi carta».</li>
          <li>Crea tu cuenta Premium y, en «Respaldo», sube el archivo.</li>
          <li>Revisa la vista previa, publica y conecta tu dominio en Premium (cambia el registro DNS como indique el panel). La dirección impresa en tu QR se mantiene.</li>
        </ol>
      </section>
      {pending && (
        <Confirm title="Reemplazar la carta en edición" confirmLabel="Importar" onClose={() => setPending(null)} onConfirm={doImport}
          message={<div className="stack-sm"><p>El archivo trae <strong>{pending.restaurant.name}</strong>: {pending.categories.length} categorías, {count(pending)} productos y {Object.keys(pending.images ?? {}).length} fotos{pending.source?.edition ? ` (desde ${pending.source.edition === "community" ? "Community" : "Premium"})` : ""}.</p><p>Tu carta en edición se reemplazará. Lo ya publicado no cambia hasta que vuelvas a publicar.</p></div>} />
      )}
    </>
  );
}
