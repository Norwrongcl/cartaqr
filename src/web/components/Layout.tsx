import { useEffect, useState } from "react";
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "./icons";
import { Loading, Modal } from "./ui";
import { ApiError, post, setCsrf } from "../api";
import { useMe } from "../lib";

const NAV = [
  { to: "/panel", label: "Inicio", icon: "home", end: true },
  { to: "/panel/carta", label: "Carta", icon: "book" },
  { to: "/panel/diseno", label: "Diseño", icon: "palette" },
  { to: "/panel/publicar", label: "Publicar", icon: "eye" },
  { to: "/panel/dominio", label: "Dominio", icon: "globe" },
  { to: "/panel/qr", label: "Código QR", icon: "qr" },
  { to: "/panel/respaldo", label: "Exportar / importar", icon: "download" },
  { to: "/panel/plan", label: "Plan", icon: "store" },
  { to: "/panel/cuenta", label: "Mi cuenta", icon: "user" },
];

export function Layout() {
  const me = useMe();
  const loc = useLocation();
  const nav = useNavigate();
  const [more, setMore] = useState(false);
  useEffect(() => { if (me.data) setCsrf(me.data.csrf_token); }, [me.data]);
  useEffect(() => { setMore(false); window.scrollTo(0, 0); }, [loc.pathname]);

  if (me.isLoading) return <Loading label="Abriendo tu panel…" />;
  if (me.error) {
    if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to={`/panel/ingresar?volver=${encodeURIComponent(loc.pathname)}`} replace />;
    return <div className="auth-page"><div className="error-box" role="alert">No se pudo abrir el panel. Revisa tu conexión y recarga.</div></div>;
  }
  const data = me.data!;
  if (!data.restaurant) return <Navigate to="/admin" replace />;
  const r = data.restaurant;
  const unpublished = r.has_unpublished_changes;
  const logout = async () => { await post("/auth/logout").catch(() => {}); window.location.href = "/panel/ingresar"; };

  return (
    <div className="app">
      <a href="#contenido" className="sr-only">Saltar al contenido</a>
      <header className="topbar">
        <div className="topbar-in">
          <NavLink to="/panel" className="brand" aria-label="CartaQR, inicio">Carta<span>QR</span></NavLink>
          <span className="local-name grow">{r.name}</span>
          <button className="btn btn-primary btn-sm pub-btn" onClick={() => nav("/panel/publicar")} aria-label={unpublished ? "Publicar (hay cambios sin publicar)" : "Publicar"}>
            <Icon name="rocket" size={16} />Publicar{unpublished && <span className="dot" aria-hidden="true" />}
          </button>
        </div>
      </header>
      <div className="layout">
        <nav className="sidenav" aria-label="Secciones del panel">
          {NAV.filter((n) => n.to !== "/panel/plan" || true).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? "active" : "")}><Icon name={n.icon} />{n.label}</NavLink>
          ))}
          {data.user.role === "superadmin" && <NavLink to="/admin"><Icon name="shield" />Admin TrustTech</NavLink>}
          <button className="btn btn-ghost" style={{ justifyContent: "flex-start" }} onClick={logout}><Icon name="logout" />Cerrar sesión</button>
        </nav>
        <main id="contenido" className="content">
          {r.edition === "premium" && r.status !== "active" && <PendingBanner status={r.status} />}
          <Outlet />
        </main>
      </div>
      <nav className="tabbar" aria-label="Secciones principales">
        {NAV.slice(0, 4).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? "active" : "")}><Icon name={n.icon} size={22} />{n.label}</NavLink>
        ))}
        <button onClick={() => setMore(true)} className={NAV.slice(4).some((n) => loc.pathname.startsWith(n.to)) ? "active" : ""} aria-haspopup="dialog"><Icon name="more" size={22} />Más</button>
      </nav>
      {more && (
        <Modal title="Más opciones" onClose={() => setMore(false)}>
          <div className="sheet-links">
            {NAV.slice(4).map((n) => <NavLink key={n.to} to={n.to}><Icon name={n.icon} size={20} />{n.label}</NavLink>)}
            {data.user.role === "superadmin" && <NavLink to="/admin"><Icon name="shield" size={20} />Admin TrustTech</NavLink>}
            <button onClick={logout}><Icon name="logout" size={20} />Cerrar sesión</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function PendingBanner({ status }: { status: string }) {
  return (
    <div className="notice warn" role="status">
      <Icon name="alert" size={22} />
      <div className="stack-sm">
        <strong>{status === "suspended" ? "Tu plan está suspendido" : "Tu cuenta está pendiente de activación"}</strong>
        <span>Puedes cargar tu carta y verla en vista previa. Para publicarla y conectar tu dominio, activa el plan Premium.</span>
        <NavLink to="/panel/plan">Cómo contratar →</NavLink>
      </div>
    </div>
  );
}
