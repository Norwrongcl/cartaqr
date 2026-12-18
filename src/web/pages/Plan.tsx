import { useState } from "react";
import { Icon } from "../components/icons";
import { Field, Loading, errMsg, useToast } from "../components/ui";
import { post } from "../api";
import { useMe } from "../lib";
import { formatCLP } from "../../shared/format";

export function Plan() {
  const me = useMe();
  if (!me.data?.restaurant) return <Loading />;
  const r = me.data.restaurant;
  const plan = me.data.plan;
  if (r.edition === "community") {
    return (
      <>
        <div className="page-head"><h1>Plan</h1></div>
        <section className="card stack">
          <div className="row between"><h2>CartaQR Community</h2><span className="badge ok">Gratis</span></div>
          <p className="small">Tu carta corre en tu propia cuenta de Cloudflare, con productos ilimitados. Incluye la firma «Desarrollado por TrustTech Solutions» al pie.</p>
        </section>
        <section className="card stack">
          <h2>¿Prefieres no administrar Cloudflare?</h2>
          <p className="small">Con <strong>CartaQR Premium</strong> ({formatCLP(plan.price_clp)} al mes) nosotros alojamos y mantenemos tu carta, puedes ocultar la firma y pedir una carta a medida. Te llevas todo con «Exportar e importar», sin volver a cargar productos.</p>
          <a className="btn btn-primary" href={plan.product_url} target="_blank" rel="noopener"><Icon name="external" />Conocer Premium</a>
        </section>
      </>
    );
  }
  const wa = plan.contact_whatsapp ? `https://wa.me/${plan.contact_whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`Hola, quiero activar CartaQR Premium para ${r.name} (${me.data.user.email}).`)}` : null;
  const mail = `mailto:${plan.contact_email}?subject=${encodeURIComponent(`Activar CartaQR Premium: ${r.name}`)}&body=${encodeURIComponent(`Hola, quiero activar CartaQR Premium.\n\nLocal: ${r.name}\nCorreo de la cuenta: ${me.data.user.email}\n`)}`;
  return (
    <>
      <div className="page-head"><h1>Plan</h1></div>
      <section className="card stack">
        <div className="row between">
          <h2>CartaQR Premium</h2>
          <span className={`badge ${r.status === "active" ? "ok" : r.status === "pending" ? "warn" : "bad"}`}>{r.status === "active" ? "Activo" : r.status === "pending" ? "Pendiente de activación" : "Suspendido"}</span>
        </div>
        <div><span style={{ fontSize: 32, fontWeight: 800 }}>{formatCLP(plan.price_clp)}</span> <span className="muted">al mes · precio piloto</span></div>
        {r.status === "active" && r.paid_until && <p className="small">Pagado hasta el {new Date(r.paid_until + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric" })}.</p>}
        <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>
          <li>Alojamiento y mantención por TrustTech: sin cuentas técnicas.</li>
          <li>Tu dominio (carta.tulocal.cl) con certificado HTTPS automático.</li>
          <li>Publica cambios cuando quieras, con el mismo QR.</li>
          <li>Opción de ocultar la firma de TrustTech.</li>
        </ul>
        {r.status !== "active" && (
          <div className="notice info stack-sm" style={{ flexDirection: "column" }}>
            <strong>Cómo se contrata (piloto)</strong>
            <ol style={{ margin: 0, paddingLeft: 20 }} className="small">
              <li>Escríbenos por correo{wa ? " o WhatsApp" : ""} con el nombre de tu local.</li>
              <li>Te enviamos los datos para transferir {formatCLP(plan.price_clp)} (mensual).</li>
              <li>Activamos tu cuenta a mano, normalmente el mismo día hábil. Te avisamos y ya puedes publicar.</li>
            </ol>
            <div className="row">
              <a className="btn btn-primary" href={mail}><Icon name="email" />Escribir a {plan.contact_email}</a>
              {wa && <a className="btn" href={wa} target="_blank" rel="noopener"><Icon name="phone" />WhatsApp</a>}
            </div>
            <span className="tiny muted">El cobro automático con tarjeta llegará en una etapa posterior.</span>
          </div>
        )}
      </section>
      <QuoteForm defaultEmail={me.data.user.email} defaultName={me.data.user.name || r.name} />
    </>
  );
}

function QuoteForm({ defaultEmail, defaultName }: { defaultEmail: string; defaultName: string }) {
  const [f, setF] = useState({ name: defaultName, email: defaultEmail, phone: "", message: "" });
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const send = async () => {
    setBusy(true); setErr(null);
    try { await post("/api/quotes", f); setSent(true); toast("¡Recibimos tu solicitud! Te contactaremos pronto."); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <section className="card stack">
      <h2>Quiero una carta a medida</h2>
      <p className="small">¿Necesitas diseño propio, fotos profesionales, varios idiomas o algo especial? Cuéntanos y te enviamos una cotización.</p>
      {sent ? <div className="notice ok"><Icon name="check" /><span>Solicitud enviada. Te escribiremos a {f.email}.</span></div> : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {err && <div className="error-box" role="alert">{err}</div>}
          <div className="row">
            <Field label="Nombre">{(p) => <input {...p} className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
            <Field label="Teléfono (opcional)">{(p) => <input {...p} className="input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
          </div>
          <Field label="Correo">{(p) => <input {...p} className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>
          <Field label="¿Qué necesitas?">{(p) => <textarea {...p} className="input" value={f.message} maxLength={2000} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder="Ej.: carta en español e inglés, con fotos de cada producto…" />}</Field>
          <button className="btn btn-dark" disabled={busy}>{busy ? "Enviando…" : "Solicitar cotización"}</button>
        </form>
      )}
    </section>
  );
}
