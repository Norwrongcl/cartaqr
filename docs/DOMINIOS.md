# Dominios y verificación

La **dirección definitiva** es la que va en el QR (por ejemplo `https://carta.pepito.cl/`). Se guarda normalizada (https, minúsculas, sin barra final salvo la raíz) y no cambia al publicar.

| Modo | Community | Premium | Requisitos |
|---|---|---|---|
| `carta.pepito.cl` | Dominio personalizado del Worker | CNAME a `cartas.trusttechsolutions.cl` (Cloudflare for SaaS) | Community: zona `pepito.cl` activa en la misma cuenta de Cloudflare. Premium: poder crear un CNAME en el DNS |
| `pepito.cl/carta` | Rutas `pepito.cl/carta` y `pepito.cl/carta/*` | Proxy inverso del sitio hacia `APP_HOST/c/<slug>` | Community: zona proxied en Cloudflare. Premium: el hosting debe permitir reenviar una ruta |
| Sin dominio | `https://cartaqr.<cuenta>.workers.dev/` | `https://APP_HOST/c/<slug>` | — (URL de prueba, no para imprimir) |

Referencias oficiales (consultadas el 16-12-2026): Custom Domains exige una zona activa en Cloudflare y no se puede crear sobre un hostname con un CNAME existente; las Routes exigen zona activa y registro DNS proxied, con `*` solo como comodín inicial/final; Cloudflare for SaaS está en plan Free (100 hostnames), usa fallback origin (`AAAA 100::` para Workers) y la ruta `*/*` envía todos los custom hostnames al Worker.

## Cómo enruta el Worker
- **Community, modo ruta**: si el host coincide con el de la dirección definitiva y la ruta es `/carta` o `/carta/...`, sirve la carta (`/carta/img/...`, `/carta/__cartaqr/verify`). Cualquier otra ruta del mismo host se devuelve al origen con `fetch(request)`: así, aunque la Ruta se configure de más (`pepito.cl/carta*` o incluso `pepito.cl/*`), `/`, `/contacto` o `/cartagena` siguen llegando al hosting del restaurante. Probado en `test/path-mode.test.ts`.
- **Premium**: hosts que no son `APP_HOST` se buscan en la tabla `domains`. Las fotos usan URL absoluta de `APP_HOST`, para que funcionen igual con dominio propio, URL de prueba o proxy.

## Qué revisa «Verificar conexión»
1. **DNS**: el host resuelve (consulta DNS-over-HTTPS a `cloudflare-dns.com`). Informativo.
2. **Publicada**: hay al menos una versión publicada.
3. **La carta abre en la dirección**: `GET <dirección>/__cartaqr/verify` responde con el id de *este* local. Lo intenta el servidor y también el navegador del dueño (el endpoint permite CORS), porque un Worker no siempre puede llamarse a sí mismo por su propio dominio.
4. **Modo ruta**: la portada `https://pepito.cl/` responde < 400 y **no** es la carta.
5. **Premium con API**: el custom hostname está `active` y su certificado `active`.

Con 2, 3, 4 y 5 en verde la dirección queda **lista para imprimir**: el panel habilita el QR definitivo y el afiche. Antes de eso el QR apunta a la URL de prueba y se marca «PRUEBA · NO IMPRIMIR».
