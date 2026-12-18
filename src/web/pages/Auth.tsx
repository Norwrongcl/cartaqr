// Ingreso, creación de cuenta (Community con clave de instalación / Premium con registro libre),
// recuperación y restablecimiento. La contraseña nunca se envía: el navegador deriva una prueba PBKDF2.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "../components/icons";
import { BrandMark, Field, Loading } from "../components/ui";
import { postAuth } from "../api";
import { deriveProof, randomSalt, validatePassword, KDF_ITERATIONS } from "../../shared/password";
import { formatCLP } from "../../shared/format";

interface AuthConfig { edition: "community" | "premium"; needs_setup: boolean; setup_code_configured: boolean | null; dev_login: boolean; price_clp: number; contact_email: string }
const useConfig = () => useQuery<AuthConfig>({ queryKey: ["auth-config"], queryFn: () => fetch("/auth/config").then((r) => r.json()) });

const goTo = (to: string | null) => { window.location.href = to && /^\/(panel|admin)/.test(to) ? to : "/panel"; };
const msg = (e: unknown) => (e instanceof Error ? e.message : "Algo salió mal");

function Shell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · CartaQR`; }, [title]);
  return (
    <main className="auth-page">
      <div className="auth-card stack">
        <div className="auth-brand"><span className="brand"><BrandMark size={34} /><span>Carta<b>QR</b></span></span><p>Tu carta en tu propio dominio</p></div>
        <section className="card stack">
          <div className="stack-sm"><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>
          {children}
        </section>
      </div>
    </main>
  );
}

function PasswordInput({ value, onChange, autoComplete, id, ...rest }: { value: string; onChange: (v: string) => void; autoComplete: string; id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="input-group">
      <input {...rest} id={id} className="input" type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="btn" onClick={() => setShow((x) => !x)} aria-pressed={show}>{show ? "Ocultar" : "Ver"}</button>
    </div>
  );
}

const Err = ({ text }: { text: string | null }) => (text ? <div className="error-box" role="alert"><Icon name="alert" /><span>{text}</span></div> : null);

export function Login() {
  const cfg = useConfig();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (cfg.isLoading) return <Loading />;
  if (cfg.data?.needs_setup) return <Navigate to="/panel/crear" replace />;
  const ed = cfg.data?.edition ?? "community";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!email.trim() || !password) return setErr("Escribe tu correo y tu contraseña.");
    setBusy(true);
    try {
      const s = await postAuth("/auth/salt", { email });
      const proof = await deriveProof(password, s.salt, s.iterations);
      await postAuth("/auth/login", { email, proof });
      goTo(params.get("volver"));
    } catch (e2) { setErr(msg(e2)); setPassword(""); } finally { setBusy(false); }
  };
  const dev = async () => { try { await postAuth("/auth/dev-login", { email }); goTo(params.get("volver")); } catch (e2) { setErr(msg(e2)); } };

  return (
    <Shell title="Ingresa a tu panel" subtitle="Edita tu carta, publica y descarga tu QR.">
      <form className="stack" onSubmit={submit} noValidate>
        <Err text={err} />
        <Field label="Correo">{(p) => <input {...p} className="input" type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@correo.cl" />}</Field>
        <Field label="Contraseña">{(p) => <PasswordInput {...p} value={password} onChange={setPassword} autoComplete="current-password" />}</Field>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "Verificando…" : "Ingresar"}</button>
      </form>
      <div className="stack-sm small">
        {ed === "premium"
          ? <><span>¿Aún no tienes cuenta? <Link to="/panel/registro">Crea tu carta gratis</Link></span><span className="muted">¿Olvidaste tu contraseña? Escríbenos a {cfg.data?.contact_email} y te enviamos un enlace para crear una nueva.</span></>
          : <span>¿Olvidaste tu contraseña? <Link to="/panel/recuperar">Recupérala con tu clave de instalación</Link></span>}
      </div>
      {cfg.data?.dev_login && <button type="button" className="btn btn-sm" onClick={dev}>Entrar sin contraseña (solo desarrollo local)</button>}
    </Shell>
  );
}

function useAccountForm() {
  const [f, setF] = useState({ restaurant_name: "", name: "", email: "", password: "", password2: "", setup_code: "" });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const problems = (needCode: boolean) => {
    if (needCode && f.setup_code.trim().length < 8) return "Escribe la clave de instalación que definiste al instalar.";
    if (!f.restaurant_name.trim()) return "Escribe el nombre de tu local.";
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) return "Escribe un correo válido.";
    const pw = validatePassword(f.password, f.email);
    if (pw) return pw;
    if (f.password !== f.password2) return "Las contraseñas no coinciden.";
    return null;
  };
  const payload = async () => {
    const salt = randomSalt();
    return { restaurant_name: f.restaurant_name, name: f.name, email: f.email, setup_code: f.setup_code, salt, proof: await deriveProof(f.password, salt, KDF_ITERATIONS) };
  };
  return { f, set, problems, payload };
}

function AccountFields({ form, withCode }: { form: ReturnType<typeof useAccountForm>; withCode: boolean }) {
  const { f, set } = form;
  return (
    <>
      {withCode && <Field label="Clave de instalación" hint="La que escribiste al instalar con el botón «Deploy to Cloudflare» (SETUP_CODE).">{(p) => <PasswordInput {...p} value={f.setup_code} onChange={set("setup_code")} autoComplete="off" />}</Field>}
      <Field label="Nombre del local" required>{(p) => <input {...p} className="input" value={f.restaurant_name} onChange={(e) => set("restaurant_name")(e.target.value)} placeholder="Ej.: Sanguchería Pepito" autoComplete="organization" />}</Field>
      <Field label="Tu nombre">{(p) => <input {...p} className="input" value={f.name} onChange={(e) => set("name")(e.target.value)} autoComplete="name" />}</Field>
      <Field label="Correo" required>{(p) => <input {...p} className="input" type="email" inputMode="email" value={f.email} onChange={(e) => set("email")(e.target.value)} autoComplete="username" placeholder="tu@correo.cl" />}</Field>
      <Field label="Contraseña" required hint="Mínimo 12 caracteres. Una frase fácil de recordar funciona bien.">{(p) => <PasswordInput {...p} value={f.password} onChange={set("password")} autoComplete="new-password" />}</Field>
      <Field label="Repite la contraseña" required>{(p) => <PasswordInput {...p} value={f.password2} onChange={set("password2")} autoComplete="new-password" />}</Field>
    </>
  );
}

export function Bootstrap() {
  const cfg = useConfig();
  const form = useAccountForm();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (cfg.isLoading) return <Loading />;
  if (cfg.data?.edition === "premium") return <Navigate to="/panel/registro" replace />;
  if (cfg.data && !cfg.data.needs_setup) return <Navigate to="/panel/ingresar" replace />;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = form.problems(true);
    if (p) return setErr(p);
    setBusy(true); setErr(null);
    try { await postAuth("/auth/bootstrap", await form.payload()); goTo("/panel"); } catch (e2) { setErr(msg(e2)); } finally { setBusy(false); }
  };
  return (
    <Shell title="¡Tu carta está instalada!" subtitle="Crea la cuenta del dueño. Solo se hace una vez.">
      {cfg.data?.setup_code_configured === false && (
        <div className="notice warn"><Icon name="alert" /><span>Falta la clave de instalación. En Cloudflare abre Workers y Pages → tu carta → Configuración → Variables y secretos, agrega el secreto <strong>SETUP_CODE</strong> y vuelve aquí.</span></div>
      )}
      <form className="stack" onSubmit={submit} noValidate>
        <Err text={err} />
        <AccountFields form={form} withCode />
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "Creando…" : "Crear cuenta y entrar"}</button>
      </form>
    </Shell>
  );
}

export function Signup() {
  const cfg = useConfig();
  const form = useAccountForm();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (cfg.isLoading) return <Loading />;
  if (cfg.data?.edition !== "premium") return <Navigate to="/panel/ingresar" replace />;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = form.problems(false);
    if (p) return setErr(p);
    setBusy(true); setErr(null);
    try { await postAuth("/auth/signup", await form.payload()); goTo("/panel"); } catch (e2) { setErr(msg(e2)); } finally { setBusy(false); }
  };
  return (
    <Shell title="Crea tu carta" subtitle={<>Carga tu carta gratis y míralo en vista previa. Para publicar, el plan piloto cuesta {formatCLP(cfg.data.price_clp)} al mes.</>}>
      <form className="stack" onSubmit={submit} noValidate>
        <Err text={err} />
        <AccountFields form={form} withCode={false} />
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "Creando…" : "Crear cuenta"}</button>
        <p className="small">¿Ya tienes cuenta? <Link to="/panel/ingresar">Ingresa</Link></p>
      </form>
    </Shell>
  );
}

export function Recover() {
  const [f, setF] = useState({ setup_code: "", email: "", password: "", password2: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const pw = validatePassword(f.password, f.email);
    if (pw) return setErr(pw);
    if (f.password !== f.password2) return setErr("Las contraseñas no coinciden.");
    setBusy(true); setErr(null);
    try {
      const salt = randomSalt();
      await postAuth("/auth/recover", { setup_code: f.setup_code, email: f.email, salt, proof: await deriveProof(f.password, salt) });
      goTo("/panel");
    } catch (e2) { setErr(msg(e2)); } finally { setBusy(false); }
  };
  return (
    <Shell title="Recuperar acceso" subtitle="Usa la clave de instalación (SETUP_CODE) para crear una contraseña nueva. Se cerrarán las sesiones abiertas.">
      <form className="stack" onSubmit={submit} noValidate>
        <Err text={err} />
        <Field label="Clave de instalación" hint="Si también la olvidaste, cámbiala en Cloudflare: Workers y Pages → tu carta → Configuración → Variables y secretos → SETUP_CODE.">{(p) => <PasswordInput {...p} value={f.setup_code} onChange={set("setup_code")} autoComplete="off" />}</Field>
        <Field label="Correo de la cuenta">{(p) => <input {...p} className="input" type="email" value={f.email} onChange={(e) => set("email")(e.target.value)} autoComplete="username" />}</Field>
        <Field label="Contraseña nueva" hint="Mínimo 12 caracteres.">{(p) => <PasswordInput {...p} value={f.password} onChange={set("password")} autoComplete="new-password" />}</Field>
        <Field label="Repite la contraseña">{(p) => <PasswordInput {...p} value={f.password2} onChange={set("password2")} autoComplete="new-password" />}</Field>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "Guardando…" : "Guardar y entrar"}</button>
        <Link to="/panel/ingresar" className="small">Volver a ingresar</Link>
      </form>
    </Shell>
  );
}

export function ResetPassword() {
  const token = typeof window !== "undefined" ? window.location.hash.slice(1) : "";
  const info = useQuery({ queryKey: ["token-info", token], queryFn: () => postAuth("/auth/token-info", { token }), retry: false });
  const [pw, setPw] = useState({ a: "", b: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (info.isLoading) return <Loading />;
  if (info.error) return <Shell title="Enlace no válido"><Err text={msg(info.error)} /></Shell>;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = validatePassword(pw.a, info.data.email);
    if (p) return setErr(p);
    if (pw.a !== pw.b) return setErr("Las contraseñas no coinciden.");
    setBusy(true); setErr(null);
    try {
      const salt = randomSalt();
      await postAuth("/auth/reset", { token, salt, proof: await deriveProof(pw.a, salt, info.data.iterations) });
      history.replaceState(null, "", "/panel");
      goTo("/panel");
    } catch (e2) { setErr(msg(e2)); } finally { setBusy(false); }
  };
  return (
    <Shell title="Crea tu contraseña" subtitle={`Cuenta: ${info.data.email}`}>
      <form className="stack" onSubmit={submit} noValidate>
        <Err text={err} />
        <Field label="Contraseña nueva" hint="Mínimo 12 caracteres.">{(p) => <PasswordInput {...p} value={pw.a} onChange={(v) => setPw((x) => ({ ...x, a: v }))} autoComplete="new-password" />}</Field>
        <Field label="Repite la contraseña">{(p) => <PasswordInput {...p} value={pw.b} onChange={(v) => setPw((x) => ({ ...x, b: v }))} autoComplete="new-password" />}</Field>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "Guardando…" : "Guardar y entrar"}</button>
      </form>
    </Shell>
  );
}
