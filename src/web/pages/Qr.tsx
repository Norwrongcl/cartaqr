// QR descargable e imprimible. Distingue claramente el QR de PRUEBA del QR definitivo.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { Icon } from "../components/icons";
import { Loading } from "../components/ui";
import { imgUrl, useMe } from "../lib";

export function QrPage() {
  const me = useMe();
  const r = me.data?.restaurant;
  const definitive = !!(r?.public_url && r.public_url_ready_at);
  const target = definitive ? r!.public_url! : me.data?.test_url ?? "";
  const [svg, setSvg] = useState("");

  useEffect(() => {
    if (!target) return;
    QRCode.toString(target, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#000000", light: "#ffffff" } }).then(setSvg);
  }, [target]);
  if (!r || !svg) return <Loading />;

  const fileBase = `qr-${r.slug}${definitive ? "" : "-PRUEBA"}`;
  const download = (href: string, name: string) => { const a = document.createElement("a"); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
  const png = async () => download(await QRCode.toDataURL(target, { errorCorrectionLevel: "M", margin: 2, width: 1600 }), `${fileBase}.png`);
  const svgFile = () => download(URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })), `${fileBase}.svg`);

  return (
    <>
      <div className="page-head"><h1>Código QR</h1><p className="muted small">El QR apunta a una dirección fija. Cambia precios y productos cuando quieras: el QR impreso sigue funcionando.</p></div>
      {definitive ? (
        <div className="notice ok"><Icon name="check" size={22} /><span><strong>QR definitivo, listo para imprimir.</strong> Apunta a {r.public_url}.</span></div>
      ) : (
        <div className="notice bad"><Icon name="alert" size={22} /><div className="stack-sm"><strong>Este es un QR de PRUEBA. No lo imprimas.</strong>
          <span>Apunta a la URL de prueba ({me.data!.test_url}), que sirve para revisar tu carta. {r.public_url ? "Verifica tu dominio para obtener el QR definitivo." : "Configura tu dominio para obtener el QR definitivo."}</span>
          <Link to="/panel/dominio">Ir a Dominio →</Link></div></div>
      )}
      <div className="two-col">
        <section className="card stack">
          <div className={`qr-wrap ${definitive ? "" : "test"}`} aria-label={`Código QR hacia ${target}`} role="img" dangerouslySetInnerHTML={{ __html: svg }} />
          <div className="url-box"><span className="tiny muted">{definitive ? "Dirección del QR" : "Dirección de prueba"}</span><div className="mono">{target}</div></div>
        </section>
        <section className="card stack">
          <h2>{definitive ? "Descargar" : "Descargar QR de prueba"}</h2>
          <button className="btn btn-primary btn-block" onClick={png}><Icon name="download" />PNG alta resolución</button>
          <button className="btn btn-block" onClick={svgFile}><Icon name="download" />SVG (para imprenta)</button>
          <button className="btn btn-block" onClick={() => window.print()} disabled={!definitive} title={definitive ? undefined : "Disponible cuando el dominio esté verificado"}><Icon name="printer" />Imprimir afiche A5</button>
          <p className="tiny muted">Consejo: imprime el QR de al menos 3 × 3 cm y pruébalo con tu celular antes de plastificar.</p>
        </section>
      </div>
      {definitive && (
        <div className="print-sheet" aria-hidden="true">
          {r.logo_image_id && <img className="logo" src={imgUrl(r.logo_image_id)} alt="" />}
          <h1>{r.name}</h1>
          <p>Escanea para ver nuestra carta</p>
          <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} />
          <p>{r.public_url!.replace(/^https:\/\//, "").replace(/\/$/, "")}</p>
        </div>
      )}
    </>
  );
}
