import { useEffect, useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "./icons";
import { BrandMark, Modal } from "./ui";
import { ApiError, post, setCsrf } from "../api";
import { imgUrl, useMe, type Me } from "../lib";

type NavItem = { to: string; label: string; icon: string; end?: boolean };
const GROUPS: { title: string; items: NavItem[] }[] = [
  { title: "Tu carta", items: [
    { to: "/panel", label: "Inicio", icon: "home", end: true },
    { to: "/panel/carta", label: "Productos", icon: "book" },
    { to: "/panel/diseno", label: "Diseño", icon: "palette" },
    { to: "/panel/publicar", label: "Vista previa", icon: "eye" },
  ] },
  { title: "Compartir", items: [
    { to: "/panel/dominio", label: "Dominio", icon: "globe" },
    { to: "/panel/qr", label: "Código QR", icon: "qr" },
  ] },
  { title: "Cuenta", items: [
    { to: "/panel/respaldo", label: "Respaldo", icon: "download" },
    { to: "/panel/plan", label: "Plan", icon: "store" },
    { to: "/panel/cuenta", label: "Mi cuenta", icon: "user" },
  ] },
];
const ALL = GROUPS.flatMap((g) => g.items);
const TABS = ALL.slice(0, 4);
const MORE = ALL.slice(4);

/** Estado de publicación en una palabra, para la barra superior y el Inicio. */
export function publishState(r: NonNullable<Me["restaurant"]>) {
  if (!r.published_at) return { kind: "idle" as const, label: "Sin publicar", badge: "" };
  if (r.has_unpublished_changes) return { kind: "warn" as const, label: "Cambios sin publicar", badge: "warn" };
  return { kind: "ok" as const, label: "Publicada y al día", badge: "ok" };
}

export function Layout() {
  const me = useMe();
  const loc = useLocation();
  const nav = useNavigate();
  const [more, setMore] = useState(false);
  useEffect(() => { if (me.data) setCsrf(me.data.csrf_token); }, [me.data]);
  useEffect(() => { setMore(false); window.scrollTo(0, 0); }, [loc.pathname]);

  if (me.isLoading) return <ShellSkeleton />;
  if (me.error) {
    if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to={`/panel/ingresar?volver=${encodeURIComponent(loc.pathname)}`} replace />;
    return <div className="auth-page"><div className="error-box" role="alert">No se pudo abrir el panel. Revisa tu conexión y recarga.</div></div>;
  }
  const data = me.data!;
  if (!data.restaurant) return <Navigate to="/admin" replace />;
  const r = data.restaurant;
  const st = publishState(r);
  const liveUrl = r.public_url_ready_at && r.public_url ? r.public_url : data.test_url;
  const logout = async () => { await post("/auth/logout").catch(() => {}); window.location.href = "/panel/ingresar"; };

  return (
    <div className="app">
      <a href="#contenido" className="sr-only">Saltar al contenido</a>
      <aside className="sidenav" aria-label="Secciones del panel">
        <Link to="/panel" className="brand" aria-label="CartaQR, inicio"><BrandMark /><span>Carta<b>QR</b></span></Link>
        <div className="side-local">
          {r.logo_image_id ? <img className="logo" src={imgUrl(r.logo_image_id)} alt="" /> : <span className="logo" aria-hidden="true">{r.name.slice(0, 1).toUpperCase()}</span>}
          <div className="grow">
            <div className="local-name small" style={{ display: "block" }}>{r.name}</div>
            <div className="tiny muted">{r.edition === "premium" ? (r.status === "active" ? "Premium" : r.status === "pending" ? "Premium · pendiente" : "Premium · suspendido") : "Community"}</div>
          </div>
        </div>
        {GROUPS.map((g) => (
          <div key={g.title} style={{ display: "contents" }}>
            <div className="side-group">{g.title}</div>
            {g.items.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? "active" : "")}><Icon name={n.icon} />{n.label}</NavLink>
            ))}
          </div>
        ))}
        <div className="side-foot">
          {data.user.role === "superadmin" && <NavLink to="/admin"><Icon name="shield" />Admin TrustTech</NavLink>}
          {liveUrl && <a href={liveUrl} target="_blank" rel="noopener"><Icon name="external" />Ver carta pública</a>}
          <button className="side-btn" onClick={logout}><Icon name="logout" />Cerrar sesión</button>
          <div className="side-user ellipsis" title={data.user.email}>{data.user.email}</div>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="topbar-in">
            <Link to="/panel" className="brand" aria-label="CartaQR, inicio"><BrandMark size={26} /></Link>
            <span className="local-name grow">{r.name}</span>
            <div className="top-status" role="status">
              <span className={`badge ${st.badge}`}><span className="pip" />{st.label}</span>
              {r.published_at && <span className="tiny">Versión {r.published_version}</span>}
            </div>
            {liveUrl && <a className="btn btn-sm btn-ghost" href={liveUrl} target="_blank" rel="noopener" aria-label="Ver carta pública"><Icon name="external" size={16} /><span className="hide-sm">Ver carta</span></a>}
            <button className="btn btn-primary btn-sm pub-btn" onClick={() => nav("/panel/publicar")} aria-label={st.kind === "warn" ? "Publicar (hay cambios sin publicar)" : "Publicar"}>
              <Icon name="rocket" size={16} />Publicar{st.kind === "warn" && <span className="dot" aria-hidden="true" />}
            </button>
          </div>
        </header>
        <main id="contenido" className="content">
          {r.edition === "premium" && r.status !== "active" && <PendingBanner status={r.status} />}
          <Outlet />
        </main>
      </div>

      <nav className="tabbar" aria-label="Secciones principales">
        {TABS.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? "active" : "")}><Icon name={n.icon} size={22} />{n.label}</NavLink>
        ))}
        <button onClick={() => setMore(true)} className={MORE.some((n) => loc.pathname.startsWith(n.to)) ? "active" : ""} aria-haspopup="dialog"><Icon name="more" size={22} />Más</button>
      </nav>
      {more && (
        <Modal title="Más opciones" onClose={() => setMore(false)}>
          <div className="sheet-links">
            {MORE.map((n) => <NavLink key={n.to} to={n.to}><Icon name={n.icon} size={20} />{n.label}</NavLink>)}
            {liveUrl && <a href={liveUrl} target="_blank" rel="noopener"><Icon name="external" size={20} />Ver carta pública</a>}
            {data.user.role === "superadmin" && <NavLink to="/admin"><Icon name="shield" size={20} />Admin TrustTech</NavLink>}
            <button onClick={logout}><Icon name="logout" size={20} />Cerrar sesión</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ShellSkeleton() {
  return (
    <div className="app">
      <aside className="sidenav"><div className="skel" style={{ padding: 8 }}><span className="h" style={{ width: "70%" }} /><span /><span /><span /><span /></div></aside>
      <div className="main-col"><header className="topbar"><div className="topbar-in" /></header>
        <main className="content"><div className="skel" role="status" aria-label="Abriendo tu panel"><span className="h" /><span style={{ width: "55%" }} /><span className="b" /><span className="b" /></div></main></div>
    </div>
  );
}

function PendingBanner({ status }: { status: string }) {
  return (
    <div className="notice warn" role="status">
      <Icon name="alert" size={20} />
      <div className="stack-sm">
        <strong>{status === "suspended" ? "Tu plan está suspendido" : "Tu cuenta está pendiente de activación"}</strong>
        <span>Puedes cargar tu carta y verla en vista previa. Para publicarla y conectar tu dominio, activa el plan Premium. <NavLink to="/panel/plan">Cómo contratar</NavLink></span>
      </div>
    </div>
  );
}
