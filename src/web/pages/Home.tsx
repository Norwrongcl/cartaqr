import { Link } from "react-router-dom";
import { Icon } from "../components/icons";
import { Loading } from "../components/ui";
import { formatDateTime, useMe, useMenu } from "../lib";

export function Home() {
  const me = useMe();
  const menu = useMenu();
  if (me.isLoading || menu.isLoading) return <Loading />;
  const r = me.data!.restaurant!;
  const items = menu.data?.categories.reduce((s, c) => s + c.items.length, 0) ?? 0;
  const steps = [
    { to: "/panel/diseno", t: "Datos del local y logo", d: "Nombre, logo, tipografía y colores.", done: !!r.logo_image_id || !!r.profile.tagline },
    { to: "/panel/carta", t: "Carga tus productos", d: items ? `${items} producto${items === 1 ? "" : "s"} en la carta.` : "Crea categorías y agrega productos con precio y foto.", done: items > 0 },
    { to: "/panel/publicar", t: "Revisa y publica", d: r.published_at ? `Publicada ${formatDateTime(r.published_at)}${r.has_unpublished_changes ? " · hay cambios sin publicar" : ""}` : "Mira la vista previa y presiona «Publicar».", done: !!r.published_at && !r.has_unpublished_changes },
    { to: "/panel/dominio", t: "Conecta tu dominio", d: r.public_url ? (r.public_url_ready_at ? `Lista: ${r.public_url}` : `Falta verificar ${r.public_url}`) : "Por ejemplo carta.tulocal.cl. Mientras tanto usa la URL de prueba.", done: !!r.public_url_ready_at },
    { to: "/panel/qr", t: "Descarga e imprime el QR", d: r.public_url_ready_at ? "Tu QR definitivo está listo." : "Se habilita cuando el dominio esté verificado.", done: false },
  ];
  return (
    <>
      <div className="page-head">
        <h1>Hola{me.data!.user.name ? `, ${me.data!.user.name.split(" ")[0]}` : ""} 👋</h1>
        <p className="muted">Cinco pasos para tener tu carta con QR. Después, cambia precios cuando quieras: el QR sigue siendo el mismo.</p>
      </div>
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s.to}>
            <Link to={s.to} className={`step ${s.done ? "done" : ""}`}>
              <span className="num" aria-hidden="true">{s.done ? "✓" : i + 1}</span>
              <span className="grow"><span className="t">{s.t}</span><br /><span className="small muted">{s.d}</span></span>
              <span className="sr-only">{s.done ? "(listo)" : "(pendiente)"}</span>
              <Icon name="chevron" />
            </Link>
          </li>
        ))}
      </ol>
      <section className="card stack-sm">
        <h2>Direcciones de tu carta</h2>
        <div className="small"><span className="badge warn">Prueba</span> <a href={me.data!.test_url ?? "#"} target="_blank" rel="noopener">{me.data!.test_url}</a></div>
        <div className="small">{r.public_url
          ? <><span className={`badge ${r.public_url_ready_at ? "ok" : "info"}`}>{r.public_url_ready_at ? "Definitiva · lista para imprimir" : "Definitiva · sin verificar"}</span> <a href={r.public_url} target="_blank" rel="noopener">{r.public_url}</a></>
          : <span className="muted">Aún no defines la dirección definitiva. <Link to="/panel/dominio">Configurarla</Link></span>}</div>
      </section>
    </>
  );
}
