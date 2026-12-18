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
      <div className="page-head">
        <h1>Código QR</h1>
        <p className="muted small">El QR apunta a una dirección fija: cambia precios y productos cuando quieras y el QR impreso sigue funcionando.</p>
      </div>
      <div className="qr-stage">
        <section className="card stack" aria-labelledby="qr-title">
          <div className="card-head">
            <h2 id="qr-title">{definitive ? "QR definitivo" : "QR de prueba"}</h2>
            <span className={`badge ${definitive ? "ok" : "bad"}`}><span className="pip" />{definitive ? "Listo para imprimir" : "No imprimir"}</span>
          </div>
          <div className={`qr-wrap ${definitive ? "" : "test"}`} aria-label={`Código QR hacia ${target}`} role="img" dangerouslySetInnerHTML={{ __html: svg }} />
          <div className="url-row"><span className="tiny muted">Abre</span><a href={target} target="_blank" rel="noopener" title={target}>{target.replace(/^https?:\/\//, "")}</a></div>
        </section>
        <div className="stack">
          {definitive ? (
            <div className="notice ok"><Icon name="check" size={20} /><span><strong>Tu QR definitivo está listo.</strong> Apunta a {r.public_url}, tu dirección verificada.</span></div>
          ) : (
            <div className="notice bad"><Icon name="alert" size={20} /><div className="stack-sm"><strong>Este QR es solo para probar.</strong>
              <span>Apunta a la URL de prueba, que puede cambiar. {r.public_url ? "Verifica tu dominio" : "Conecta tu dominio"} para obtener el QR que sí se imprime. <Link to="/panel/dominio">Ir a Dominio</Link></span></div></div>
          )}
          <section className="card stack">
            <h2>Descargar</h2>
            <div className="stack-sm">
              <button className="btn btn-primary btn-block" onClick={png}><Icon name="download" size={16} />Imagen PNG (alta resolución)</button>
              <button className="btn btn-block" onClick={svgFile}><Icon name="download" size={16} />SVG para imprenta</button>
              <button className="btn btn-block" onClick={() => window.print()} disabled={!definitive} title={definitive ? undefined : "Disponible cuando el dominio esté verificado"}><Icon name="printer" size={16} />Imprimir afiche A5</button>
            </div>
          </section>
          <section className="card stack-sm">
            <h2>Consejos para imprimir</h2>
            <ul className="ticks">
              <li><Icon name="check" size={16} />Imprímelo de al menos 3 × 3 cm, con margen blanco alrededor.</li>
              <li><Icon name="check" size={16} />Pruébalo con dos celulares distintos antes de plastificar.</li>
              <li><Icon name="check" size={16} />Ponlo donde haya buena luz: mesa, vitrina o caja.</li>
            </ul>
          </section>
        </div>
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
