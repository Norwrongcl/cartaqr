// Inicio: resumen operativo. Estado de la carta, números rápidos, disponibilidad del día y,
// solo mientras falte algo, los pasos de configuración.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/icons";
import { CopyButton, Empty, ErrorState, Loading, Switch, errMsg, useToast } from "../components/ui";
import { publishState } from "../components/Layout";
import { patch, post } from "../api";
import { imgUrl, timeAgo, useMe, useMenu, useRefresh, type Item } from "../lib";
import { formatCLP } from "../../shared/format";

export function Home() {
  const me = useMe();
  const menu = useMenu();
  const refresh = useRefresh();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);

  const all = useMemo(() => (menu.data?.categories ?? []).flatMap((c) => c.items.map((i) => ({ ...i, cat: c.name }))), [menu.data]);
  if (me.isLoading || menu.isLoading) return <Loading />;
  if (menu.error) return <ErrorState error={menu.error} onRetry={() => menu.refetch()} />;
  const data = me.data!;
  const r = data.restaurant!;
  const cats = menu.data!.categories;
  const st = publishState(r);
  const blocked = r.edition === "premium" && r.status !== "active";
  const definitive = !!(r.public_url && r.public_url_ready_at);
  const url = definitive ? r.public_url! : data.test_url ?? "";

  const visible = all.filter((i) => i.visible);
  const soldOut = all.filter((i) => i.sold_out);
  const withPhoto = all.filter((i) => i.image_id).length;
  const term = q.trim().toLocaleLowerCase("es-CL");
  const list = all
    .filter((i) => !term || i.name.toLocaleLowerCase("es-CL").includes(term) || i.cat.toLocaleLowerCase("es-CL").includes(term))
    .sort((a, b) => Number(b.sold_out) - Number(a.sold_out));

  const steps = [
    { to: "/panel/diseno", t: "Agrega tu logo y colores", done: !!r.logo_image_id || !!r.profile.tagline },
    { to: "/panel/carta", t: "Carga tus productos", done: all.length > 0 },
    { to: "/panel/publicar", t: "Publica tu carta", done: !!r.published_at },
    { to: "/panel/dominio", t: "Conecta tu dominio", done: definitive },
    { to: "/panel/qr", t: "Descarga e imprime el QR", done: definitive },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  const publish = async () => {
    setBusy(true);
    try { const res = await post<{ version: number }>("/api/publish"); await refresh(); setPreviewKey((k) => k + 1); toast(`Publicada la versión ${res.version}. Tus clientes ya ven los cambios.`); }
    catch (e) { toast(errMsg(e), "error"); } finally { setBusy(false); }
  };
  const toggle = async (it: Item, v: boolean) => {
    try { await patch(`/api/items/${it.id}`, { sold_out: v }); await refresh(); toast(v ? `${it.name}: agotado. Recuerda publicar.` : `${it.name}: disponible. Recuerda publicar.`); }
    catch (e) { toast(errMsg(e), "error"); }
  };

  const today = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const hero = {
    idle: { icon: "rocket", title: "Tu carta aún no está publicada", text: "Revisa la vista previa y publícala para que tus clientes la vean." },
    warn: { icon: "alert", title: "Tienes cambios sin publicar", text: `Tus clientes ven la versión ${r.published_version}, publicada ${timeAgo(r.published_at)}.` },
    ok: { icon: "check", title: "Tu carta está publicada y al día", text: `Versión ${r.published_version} · publicada ${timeAgo(r.published_at)}.` },
  }[st.kind];

  return (
    <>
      <div className="page-head">
        <span className="eyebrow">{today}</span>
        <h1>Hola{data.user.name ? `, ${data.user.name.split(" ")[0]}` : ""}</h1>
      </div>

      <section className="card stack" aria-labelledby="estado">
        <div className="hero">
          <div className="hero-status">
            <span className={`hero-icon ${st.kind}`} aria-hidden="true"><Icon name={hero.icon} size={22} /></span>
            <div className="stack-sm" style={{ gap: 2 }}>
              <h2 id="estado">{hero.title}</h2>
              <p className="small muted">{hero.text}</p>
            </div>
          </div>
          <div className="hero-actions">
            {st.kind !== "ok" && <Link className="btn" to="/panel/publicar"><Icon name="eye" size={16} />Vista previa</Link>}
            {st.kind !== "ok" && !blocked && <button className="btn btn-primary" onClick={publish} disabled={busy}><Icon name="rocket" size={16} />{busy ? "Publicando…" : "Publicar ahora"}</button>}
            {st.kind === "ok" && url && <a className="btn" href={url} target="_blank" rel="noopener"><Icon name="external" size={16} />Ver carta</a>}
          </div>
        </div>
        {url && (
          <div className="url-row">
            <span className={`badge ${definitive ? "ok" : "warn"}`}>{definitive ? "Definitiva" : "Prueba"}</span>
            <a href={url} target="_blank" rel="noopener" title={url}>{url.replace(/^https?:\/\//, "")}</a>
            <CopyButton text={url} />
          </div>
        )}
      </section>

      <div className="stats">
        <Link className="stat" to="/panel/carta"><div className="label"><Icon name="book" size={15} />Productos</div><div className="value">{visible.length}</div><div className="foot">{all.length - visible.length ? `${all.length - visible.length} ocultos` : "todos visibles"}</div></Link>
        <Link className="stat" to="/panel/carta"><div className="label"><Icon name="board" size={15} />Categorías</div><div className="value">{cats.length}</div><div className="foot">{cats.filter((c) => !c.visible).length ? `${cats.filter((c) => !c.visible).length} ocultas` : "en la carta"}</div></Link>
        <a className="stat" href="#disponibilidad"><div className="label"><Icon name="alert" size={15} />Agotados</div><div className="value" style={{ color: soldOut.length ? "var(--danger)" : undefined }}>{soldOut.length}</div><div className="foot">{soldOut.length ? "márcalos disponibles abajo" : "todo disponible"}</div></a>
        <Link className="stat" to="/panel/carta"><div className="label"><Icon name="image" size={15} />Con foto</div><div className="value">{all.length ? Math.round((withPhoto / all.length) * 100) : 0}%</div><div className="foot">{withPhoto} de {all.length} productos</div></Link>
      </div>

      <div className="dash">
        <div className="stack">
          {doneCount < steps.length && (
            <section className="card flush" aria-labelledby="config">
              <div style={{ padding: "16px 18px" }} className="stack-sm">
                <div className="card-head"><h2 id="config">Termina de configurar</h2><span className="small muted num">{doneCount} de {steps.length}</span></div>
                <div className="progress" aria-hidden="true"><span style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
              </div>
              <ol className="setup-list">
                {steps.map((s, i) => (
                  <li key={s.to + i} className={s.done ? "done" : ""}>
                    <Link to={s.to}><span className="dotnum" aria-hidden="true">{s.done ? <Icon name="check" size={13} /> : i + 1}</span><span className="t grow">{s.t}</span><span className="sr-only">{s.done ? "(listo)" : "(pendiente)"}</span>{!s.done && <Icon name="chevron" size={16} />}</Link>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="card flush" id="disponibilidad" aria-labelledby="disp">
            <div style={{ padding: "16px 18px 12px" }} className="stack-sm">
              <div className="card-head"><div><h2 id="disp">Disponibilidad de hoy</h2><p className="small muted">Marca lo que se acabó. Los agotados se ven en la carta, pero tachados.</p></div></div>
              {all.length > 6 && (
                <div className="search"><Icon name="search" size={16} /><input className="input" type="search" placeholder="Buscar producto o categoría" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar producto" /></div>
              )}
            </div>
            {all.length === 0 ? (
              <Empty icon="book" title="Aún no tienes productos" action={<Link className="btn btn-primary" to="/panel/carta"><Icon name="plus" size={16} />Agregar productos</Link>}>Crea una categoría y agrega tus productos con precio y foto.</Empty>
            ) : list.length === 0 ? (
              <p className="small muted" style={{ padding: "0 18px 16px" }}>No hay productos que coincidan con «{q}».</p>
            ) : (
              <ul className="avail">
                {list.map((it) => (
                  <li key={it.id}>
                    {it.image_id ? <img className="thumb" src={imgUrl(it.image_id)} alt="" loading="lazy" style={{ width: 40, height: 40 }} /> : <span className="thumb" style={{ width: 40, height: 40 }} aria-hidden="true"><Icon name="image" size={16} /></span>}
                    <div className="nm">
                      <div className="strong">{it.name}{!it.visible && <span className="badge" style={{ marginLeft: 6 }}>Oculto</span>}</div>
                      <div className="tiny muted ellipsis">{it.cat} · {it.variants.length ? it.variants.map((v) => `${v.label} ${formatCLP(v.price)}`).join(" · ") : it.price != null ? formatCLP(it.price) : "Sin precio"}</div>
                    </div>
                    <Switch label="Agotado" checked={it.sold_out} onChange={(v) => toggle(it, v)} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="side stack">
          <div className="mini-phone hide-mobile">
            <div className="bar"><span>Borrador actual</span><Link to="/panel/publicar" className="link-btn small">Ampliar</Link></div>
            <iframe key={previewKey} title="Vista previa de la carta" src="/api/preview?banner=0" loading="lazy" />
          </div>
          <nav className="quick" aria-label="Accesos rápidos">
            <Link to="/panel/qr"><span className="ic"><Icon name="qr" /></span><span className="grow">Código QR{!definitive && <span className="tiny muted" style={{ display: "block", fontWeight: 500 }}>Solo de prueba hasta verificar el dominio</span>}</span><Icon name="chevron" size={16} /></Link>
            <Link to="/panel/diseno"><span className="ic"><Icon name="palette" /></span><span className="grow">Diseño de la carta</span><Icon name="chevron" size={16} /></Link>
            <Link to="/panel/respaldo"><span className="ic"><Icon name="download" /></span><span className="grow">Descargar respaldo</span><Icon name="chevron" size={16} /></Link>
          </nav>
        </aside>
      </div>
    </>
  );
}
