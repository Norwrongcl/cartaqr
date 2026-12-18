// Primitivas de interfaz reutilizadas de MyHub: avisos, modal accesible, campos y estados.
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { ApiError } from "../api";

// ───────────── Toasts ─────────────
type Toast = { id: number; msg: string; kind: "ok" | "error" };
const ToastCtx = createContext<(msg: string, kind?: "ok" | "error") => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((msg: string, kind: "ok" | "error" = "ok") => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x.slice(-3), { id, msg, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), kind === "error" ? 8000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind === "error" ? "error" : ""}`} role={t.kind === "error" ? "alert" : undefined}>
            <Icon name={t.kind === "error" ? "alert" : "check"} />
            <span>{t.msg}</span>
            <button onClick={() => setItems((x) => x.filter((y) => y.id !== t.id))} aria-label="Cerrar aviso"><Icon name="close" size={14} /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function errMsg(e: unknown) {
  return e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Error inesperado";
}

// ───────────── Modal accesible (foco atrapado, Esc, retorno de foco) ─────────────
export function Modal({ title, onClose, children, footer, wide, drawer }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; drawer?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>("[autofocus], input:not([type=hidden]), select, textarea, button:not(.modal-close)");
    (first ?? el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key === "Tab" && el) {
        const f = [...el.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])")];
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className={`overlay ${drawer ? "drawer" : ""}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref} tabIndex={-1}>
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button className="btn btn-ghost btn-icon modal-close" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ title, message, confirmLabel = "Confirmar", danger, onConfirm, onClose, busy }: {
  title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void; busy?: boolean;
}) {
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancelar</button>
      <button className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={onConfirm} disabled={busy}>{busy ? "Procesando…" : confirmLabel}</button>
    </>}>
      <div>{message}</div>
    </Modal>
  );
}

// ───────────── Formularios ─────────────
export function Field({ label, error, hint, required, children, full, id }: {
  label: string; error?: string; hint?: string; required?: boolean; children: (p: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => ReactNode; full?: boolean; id?: string;
}) {
  const auto = useId();
  const fid = id ?? auto;
  const errId = `${fid}-err`;
  const hintId = `${fid}-hint`;
  const describedBy = [error ? errId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`field ${full ? "full" : ""}`}>
      <label htmlFor={fid}>{label}{required && <span className="req" aria-hidden="true"> *</span>}{required && <span className="sr-only"> (obligatorio)</span>}</label>
      {children({ id: fid, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {hint && !error && <span className="hint" id={hintId}>{hint}</span>}
      {error && <span className="err" id={errId}><Icon name="alert" size={14} />{error}</span>}
    </div>
  );
}

// ───────────── Estados ─────────────
/** Sin etiqueta muestra un esqueleto (se siente más rápido que un spinner); con etiqueta, el spinner. */
export function Loading({ label }: { label?: string }) {
  if (label) return <div className="loading" role="status"><span className="spinner" aria-hidden="true" />{label}</div>;
  return (
    <div className="skel" role="status" aria-label="Cargando">
      <span className="h" /><span style={{ width: "62%" }} /><span className="b" /><span className="b" />
    </div>
  );
}

/** Marca de CartaQR: cuadrado con QR estilizado + nombre. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={size * 0.6} height={size * 0.6} fill="currentColor">
        <path d="M3 3h7v7H3zm2 2v3h3V5zM14 3h7v7h-7zm2 2v3h3V5zM3 14h7v7H3zm2 2v3h3v-3zM14 14h3v3h-3zM18 14h3v3h-3zM14 18h3v3h-3zM18 18h3v3h-3z" />
      </svg>
    </span>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      <Icon name="alert" />
      <div className="grow"><strong>No se pudo cargar la información</strong>{errMsg(error)}</div>
      {onRetry && <button className="btn btn-sm" onClick={onRetry}>Reintentar</button>}
    </div>
  );
}

export function Empty({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: string }) {
  return <div className="empty">{icon && <span className="empty-ic"><Icon name={icon} size={22} /></span>}<h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
}


export function Switch({ checked, onChange, label, ok, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; ok?: boolean; disabled?: boolean }) {
  return (
    <label className={`switch ${ok ? "ok" : ""}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-checked={checked} />
      <span className="track" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}

export function CopyButton({ text, label = "Copiar" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-sm" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* sin permiso */ }
    }}><Icon name={done ? "check" : "copy"} size={16} />{done ? "Copiado" : label}</button>
  );
}
