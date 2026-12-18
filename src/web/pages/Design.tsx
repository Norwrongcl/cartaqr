import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/icons";
import { Field, Loading, Switch, errMsg, useToast } from "../components/ui";
import { patch } from "../api";
import { imgUrl, uploadPhoto, useMe, useRefresh } from "../lib";
import { FONTS, FONT_KEYS, THEME_PRESETS, contrastRatio, type Profile, type Theme } from "../../shared/menu";

export function Design() {
  const me = useMe();
  const refresh = useRefresh();
  const toast = useToast();
  const r = me.data?.restaurant;
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [theme, setTheme] = useState<Theme | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [hide, setHide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (r && !profile) { setName(r.name); setProfile(r.profile); setTheme(r.theme); setLogo(r.logo_image_id); setHide(r.hide_branding); }
  }, [r, profile]);
  if (!r || !profile || !theme) return <Loading />;

  const canHide = r.edition === "premium" && r.status === "active";
  const dirty = JSON.stringify([name, profile, theme, logo, hide]) !== JSON.stringify([r.name, r.profile, r.theme, r.logo_image_id, r.hide_branding]);
  const discard = () => { setName(r.name); setProfile(r.profile); setTheme(r.theme); setLogo(r.logo_image_id); setHide(r.hide_branding); };
  const contrast = contrastRatio(theme.text, theme.surface);
  const accentContrast = contrastRatio(theme.accent, theme.background);

  const save = async () => {
    setBusy(true);
    try {
      await patch("/api/restaurant", { name, profile, theme, logo_image_id: logo, ...(canHide ? { hide_branding: hide } : {}) });
      await refresh(); setPreviewKey((k) => k + 1); toast("Diseño guardado. Recuerda publicar para que lo vean tus clientes.");
    } catch (e) { toast(errMsg(e), "error"); } finally { setBusy(false); }
  };
  const onLogo = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    try { setLogo((await uploadPhoto(file, 512)).id); } catch (e) { toast(errMsg(e), "error"); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  const p = (k: keyof Profile) => (e: { target: { value: string } }) => setProfile({ ...profile, [k]: e.target.value });

  return (
    <>
      <div className="page-head"><h1>Diseño</h1><p className="muted small">Nombre, logo, colores y datos de contacto que ven tus clientes.</p></div>
      <div className="two-col">
        <div className="stack">
          <section className="card stack">
            <h2>Tu local</h2>
            <Field label="Nombre del local" required>{(f) => <input {...f} className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Field>
            <div className="field">
              <span style={{ fontWeight: 600 }}>Logo</span>
              <div className="photo-box">
                {logo ? <img src={imgUrl(logo)} alt="Logo actual" style={{ objectFit: "contain", background: "#fff" }} /> : <span className="ph" aria-hidden="true"><Icon name="image" size={28} /></span>}
                <div className="stack-sm">
                  <label className="btn btn-sm"><Icon name="upload" size={16} />{uploading ? "Subiendo…" : logo ? "Cambiar logo" : "Subir logo"}
                    <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={(e) => onLogo(e.target.files?.[0])} /></label>
                  {logo && <button className="btn btn-sm btn-ghost" onClick={() => setLogo(null)}>Quitar logo</button>}
                  <span className="tiny muted">Ideal: cuadrado, PNG con fondo transparente.</span>
                </div>
              </div>
            </div>
            <Field label="Frase corta (opcional)">{(f) => <input {...f} className="input" value={profile.tagline} maxLength={140} onChange={p("tagline")} placeholder="Ej.: Sánguches y café desde 1998" />}</Field>
          </section>

          <section className="card stack">
            <h2>Estilo</h2>
            <div className="field">
              <span style={{ fontWeight: 600 }}>Combinaciones listas</span>
              <div className="presets">
                {THEME_PRESETS.map((pr) => (
                  <button key={pr.name} type="button" className="preset" aria-pressed={JSON.stringify(pr.theme) === JSON.stringify(theme)} onClick={() => setTheme(pr.theme)}>
                    <div className="swatches">{[pr.theme.background, pr.theme.surface, pr.theme.text, pr.theme.accent].map((c, i) => <span key={i} style={{ background: c }} />)}</div>
                    {pr.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="form-grid cols-2">
              <Field label="Tipografía de los textos">{(f) => <select {...f} className="input" value={theme.font} onChange={(e) => setTheme({ ...theme, font: e.target.value as Theme["font"] })}>{FONT_KEYS.map((k) => <option key={k} value={k}>{FONTS[k].label}</option>)}</select>}</Field>
              <Field label="Tipografía de los títulos">{(f) => <select {...f} className="input" value={theme.heading_font} onChange={(e) => setTheme({ ...theme, heading_font: e.target.value as Theme["font"] })}>{FONT_KEYS.map((k) => <option key={k} value={k}>{FONTS[k].label}</option>)}</select>}</Field>
            </div>
            <div className="colors">
              {([["background", "Fondo"], ["surface", "Tarjetas"], ["text", "Texto"], ["accent", "Destacado"]] as const).map(([k, label]) => (
                <label key={k} className="color"><input type="color" value={theme[k]} onChange={(e) => setTheme({ ...theme, [k]: e.target.value })} /><span className="small"><strong>{label}</strong><br /><span className="mono">{theme[k]}</span></span></label>
              ))}
            </div>
            {(contrast < 4.5 || accentContrast < 3) && <div className="notice warn small"><Icon name="alert" /><span>Ojo: con estos colores {contrast < 4.5 ? "el texto se lee con dificultad" : "los títulos se ven poco"} en un celular al sol. Prueba un texto más oscuro o un fondo más claro.</span></div>}
          </section>

          <section className="card stack">
            <h2>Datos para tus clientes (opcional)</h2>
            <Field label="Dirección">{(f) => <input {...f} className="input" value={profile.address} maxLength={160} onChange={p("address")} />}</Field>
            <Field label="Horario">{(f) => <textarea {...f} className="input" value={profile.hours} maxLength={200} onChange={p("hours")} placeholder="Lun a Vie 12:00–16:00" />}</Field>
            <div className="form-grid cols-2">
              <Field label="Teléfono">{(f) => <input {...f} className="input" inputMode="tel" value={profile.phone} maxLength={40} onChange={p("phone")} placeholder="+56 9 1234 5678" />}</Field>
              <Field label="Instagram">{(f) => <input {...f} className="input" value={profile.instagram} maxLength={60} onChange={p("instagram")} placeholder="@tulocal" />}</Field>
            </div>
            <Field label="Nota al pie" hint="Ej.: «Consulta por opciones sin gluten».">{(f) => <textarea {...f} className="input" value={profile.note} maxLength={300} onChange={p("note")} />}</Field>
          </section>

          <section className="card stack-sm">
            <h2>Firma</h2>
            {canHide
              ? <Switch ok label="Ocultar «Desarrollado por TrustTech Solutions»" checked={hide} onChange={setHide} />
              : <p className="small muted">La carta muestra al pie «Desarrollado por TrustTech Solutions». {r.edition === "premium" ? "Podrás ocultarla cuando tu plan Premium esté activo." : "En CartaQR Premium se puede ocultar."}</p>}
          </section>

          {dirty && (
            <div className="savebar" role="region" aria-label="Cambios sin guardar">
              <span className="small strong">Tienes cambios sin guardar</span>
              <div className="row nowrap">
                <button className="btn btn-sm btn-ghost" style={{ color: "#fff" }} onClick={discard} disabled={busy}>Descartar</button>
                <button className="btn btn-sm btn-primary" onClick={save} disabled={busy}>{busy ? "Guardando…" : "Guardar"}</button>
              </div>
            </div>
          )}
        </div>
        <div className="sticky stack-sm">
          <div className="row between"><span className="small muted">Vista previa</span><span className="tiny subtle">Se actualiza al guardar</span></div>
          <div className="phone"><iframe key={previewKey} title="Vista previa de la carta" src="/api/preview?banner=0" /></div>
        </div>
      </div>
    </>
  );
}
