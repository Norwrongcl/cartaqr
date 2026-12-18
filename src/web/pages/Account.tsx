import { useState } from "react";
import { Field, Loading, errMsg, useToast } from "../components/ui";
import { get, post } from "../api";
import { useMe } from "../lib";
import { deriveProof, randomSalt, validatePassword } from "../../shared/password";

export function Account() {
  const me = useMe();
  const toast = useToast();
  const [f, setF] = useState({ current: "", a: "", b: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!me.data) return <Loading />;
  const save = async () => {
    const p = validatePassword(f.a, me.data!.user.email);
    if (p) return setErr(p);
    if (f.a !== f.b) return setErr("Las contraseñas nuevas no coinciden.");
    setBusy(true); setErr(null);
    try {
      const kdf = await get<{ salt: string; iterations: number }>("/api/me/kdf");
      const salt = randomSalt();
      await post("/api/me/password", { current_proof: await deriveProof(f.current, kdf.salt, kdf.iterations), salt, proof: await deriveProof(f.a, salt) });
      setF({ current: "", a: "", b: "" });
      toast("Contraseña actualizada. Cerramos tus otras sesiones.");
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="page-head"><h1>Mi cuenta</h1><p className="muted small">{me.data.user.email}</p></div>
      <section className="card stack" style={{ maxWidth: 560 }}>
        <h2>Cambiar contraseña</h2>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
          {err && <div className="error-box" role="alert">{err}</div>}
          <Field label="Contraseña actual">{(p) => <input {...p} className="input" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />}</Field>
          <Field label="Contraseña nueva" hint="Mínimo 12 caracteres.">{(p) => <input {...p} className="input" type="password" autoComplete="new-password" value={f.a} onChange={(e) => setF({ ...f, a: e.target.value })} />}</Field>
          <Field label="Repite la contraseña nueva">{(p) => <input {...p} className="input" type="password" autoComplete="new-password" value={f.b} onChange={(e) => setF({ ...f, b: e.target.value })} />}</Field>
          <div><button className="btn btn-dark" disabled={busy}>{busy ? "Guardando…" : "Guardar contraseña"}</button></div>
        </form>
      </section>
    </>
  );
}
