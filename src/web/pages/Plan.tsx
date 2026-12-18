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
  const premiumPerks = [
    "Lo alojamos y mantenemos nosotros: sin cuenta de Cloudflare",
    "Tu dominio (carta.tulocal.cl) con HTTPS automático",
    "Actualizaciones automáticas, sin hacer nada",
    "Puedes ocultar la firma de TrustTech",
    "Soporte directo y opción de carta a medida",
  ];
  if (r.edition === "community") {
    return (
      <>
        <div className="page-head"><h1>Plan</h1><p className="muted small">Tu carta, tus reglas. Cambia de plan cuando quieras sin volver a cargar nada.</p></div>
        <div className="plan-hero">
          <section className="card stack">
            <div className="card-head"><h2>Community</h2><span className="badge ok"><span className="pip" />Tu plan actual</span></div>
            <div><span className="price-tag">Gratis</span></div>
            <ul className="ticks">
              <li><Icon name="check" size={16} />Corre en tu propia cuenta de Cloudflare</li>
              <li><Icon name="check" size={16} />Productos, categorías y tamaños sin límite</li>
              <li><Icon name="check" size={16} />Tu dominio y QR imprimible</li>
              <li><Icon name="check" size={16} />Firma «Desarrollado por TrustTech Solutions» al pie</li>
            </ul>
          </section>
          <section className="card stack" style={{ borderColor: "var(--brand-line)" }}>
            <div className="card-head"><h2>Premium</h2><span className="badge info">Sin tareas técnicas</span></div>
            <div><span className="price-tag">{formatCLP(plan.price_clp)}</span> <span className="muted small">al mes</span></div>
            <ul className="ticks">{premiumPerks.map((t) => <li key={t}><Icon name="check" size={16} />{t}</li>)}</ul>
            <p className="tiny muted">Te cambias con «Respaldo → Descargar» y lo subes en Premium. El QR impreso sigue sirviendo.</p>
            <a className="btn btn-primary" href={plan.product_url} target="_blank" rel="noopener"><Icon name="external" size={16} />Conocer Premium</a>
          </section>
        </div>
      </>
    );
  }
  const wa = plan.contact_whatsapp ? `https://wa.me/${plan.contact_whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`Hola, quiero activar CartaQR Premium para ${r.name} (${me.data.user.email}).`)}` : null;
  const mail = `mailto:${plan.contact_email}?subject=${encodeURIComponent(`Activar CartaQR Premium: ${r.name}`)}&body=${encodeURIComponent(`Hola, quiero activar CartaQR Premium.\n\nLocal: ${r.name}\nCorreo de la cuenta: ${me.data.user.email}\n`)}`;
  return (
    <>
      <div className="page-head"><h1>Plan</h1></div>
      <div className="plan-hero">
        <section className="card stack">
          <div className="card-head">
            <h2>CartaQR Premium</h2>
            <span className={`badge ${r.status === "active" ? "ok" : r.status === "pending" ? "warn" : "bad"}`}><span className="pip" />{r.status === "active" ? "Activo" : r.status === "pending" ? "Pendiente de activación" : "Suspendido"}</span>
          </div>
          <div><span className="price-tag">{formatCLP(plan.price_clp)}</span> <span className="muted small">al mes · precio piloto</span></div>
          {r.status === "active" && r.paid_until && <p className="small">Pagado hasta el {new Date(r.paid_until + "T12:00:00").toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric" })}.</p>}
          <ul className="ticks">{premiumPerks.map((t) => <li key={t}><Icon name="check" size={16} />{t}</li>)}</ul>
        </section>
        {r.status !== "active" ? (
          <section className="card stack">
            <h2>Cómo se contrata (piloto)</h2>
            <ol className="numbered">
              <li>Escríbenos por correo{wa ? " o WhatsApp" : ""} con el nombre de tu local.</li>
              <li>Te enviamos los datos para transferir {formatCLP(plan.price_clp)} al mes.</li>
              <li>Activamos tu cuenta, normalmente el mismo día hábil, y ya puedes publicar.</li>
            </ol>
            <div className="row">
              <a className="btn btn-primary" href={mail}><Icon name="email" size={16} />Escribir por correo</a>
              {wa && <a className="btn" href={wa} target="_blank" rel="noopener"><Icon name="phone" size={16} />WhatsApp</a>}
            </div>
            <span className="tiny muted">{plan.contact_email} · El cobro automático con tarjeta llegará más adelante.</span>
          </section>
        ) : (
          <section className="card stack-sm">
            <h2>¿Necesitas ayuda?</h2>
            <p className="small muted">Escríbenos y te respondemos en horario hábil.</p>
            <div className="row"><a className="btn" href={`mailto:${plan.contact_email}`}><Icon name="email" size={16} />{plan.contact_email}</a>{wa && <a className="btn" href={wa} target="_blank" rel="noopener"><Icon name="phone" size={16} />WhatsApp</a>}</div>
          </section>
        )}
      </div>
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
          <div className="form-grid cols-2">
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
