# CartaQR · TrustTech Solutions

**Tu carta en tu propio dominio. Cambia los precios cuando quieras y conserva el mismo QR.**

Gestor de cartas digitales con QR para restaurantes y cafeterías de Chile. El dueño entra al panel desde el celular, carga su logo y sus platos, previsualiza y publica. Español de Chile y precios en CLP.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Norwrongcl/cartaqr)

> Si el repositorio se mueve (por ejemplo a una organización de TrustTech), actualiza la URL aquí, en `wrangler.premium.jsonc` (`COMMUNITY_URL`), en `src/server/public/landing.ts` y en `docs/COMMUNITY.md`.

| | Community | Premium |
|---|---|---|
| Precio | Gratis | $4.990 CLP al mes (piloto) |
| Dónde corre | Cuenta de Cloudflare **del restaurante** (Workers Free + D1 Free) | Infraestructura de TrustTech |
| Instalación | Botón «Deploy to Cloudflare», sin terminal | El dueño crea su cuenta en el panel |
| Dominio | Dominio personalizado o Ruta del Worker en su cuenta | CNAME a TrustTech (Cloudflare for SaaS) o proxy de su sitio |
| Firma «Desarrollado por TrustTech Solutions» | Siempre | Se puede ocultar |
| «Quiero una carta a medida» | — | Sí |
| Activación | Inmediata | Manual por TrustTech (piloto) |

Las dos versiones son **el mismo código**: el modelo de carta, el editor y la vista pública son compartidos. Solo cambia la variable `EDITION` (`community` o `premium`).

## Funciones

- **Panel privado** (móvil primero): nombre, logo, frase, datos de contacto, tipografía (6 opciones sin descargas externas), colores con combinaciones listas y aviso de contraste.
- **Categorías y productos**: nombre, descripción, precio CLP entero, foto, orden (flechas accesibles), visible/oculto y **agotado sin borrarlo**. Sin tope comercial (límite técnico de 2.000 productos por carta).
- **Tamaños o variantes**: cada producto puede tener precio único o hasta 6 tamaños con precio propio (Chico/Mediano/Grande, Simple/Doble, Individual/Familiar…, con plantillas). Si todos los productos de una categoría comparten los tamaños, la carta los muestra como tabla de cafetería, con una columna por tamaño; si no, como etiquetas en cada producto.
- **Carta a todo el ancho**: una columna en el celular; en pantallas grandes, tarjetas en 2–3 columnas y tablas de tamaños divididas en dos. La vista previa del panel alterna entre «Celular» y «Computador».
- **Fotos**: el navegador las reduce (máx. 1.200 px, WebP/JPEG, normalmente 15–200 KB) y se guardan en D1. Sin R2 ni tarjeta.
- **Vista previa y «Publicar»**: cada publicación es una instantánea inmutable. Los comensales solo ven lo publicado, siempre en la misma dirección.
- **Carta pública**: HTML generado en el Worker, sin JavaScript, CSS en línea, una consulta a D1, `ETag` (304 si no cambió) y fotos con caché inmutable. Abre sin iniciar sesión.
- **QR** en PNG (1.600 px), SVG y afiche A5 imprimible. El QR de **prueba** lleva la marca «PRUEBA · NO IMPRIMIR» y el afiche solo se habilita con el dominio verificado.
- **Dominio guiado**: elige subdominio (`carta.pepito.cl`), ruta (`pepito.cl/carta`) o «aún no tengo dominio» (URL de prueba). Muestra los pasos y registros DNS con botón copiar y **verifica**: DNS, que la dirección sirva *esta* carta por HTTPS, que esté publicada y, en modo ruta, que la portada del sitio siga respondiendo.
- **Exportar / importar** un `.json` con categorías, platos, fotos (data URLs) y personalización. Sirve de respaldo y para pasar de Community a Premium.
- **Premium**: registro libre (queda «pendiente»), edita y previsualiza; publica y conecta dominio cuando TrustTech lo activa. Panel `/admin` para activar/suspender, fecha de pago, notas, enlaces de restablecimiento de contraseña, cotizaciones y dominios. Cada dueño solo puede leer y editar su propio local.

Fuera de alcance (etapas posteriores): pedidos, pagos de comensales, delivery, integración con cajas y cobro recurrente automático.

## Arquitectura

```
src/shared/     modelo de carta (zod), temas, formato CLP, contraseñas: compartido por Worker y panel
src/server/     Worker: index.ts (enrutador por host), schema.ts (migraciones automáticas), auth/, services/, public/ (HTML de la carta y landing)
src/web/        panel React (Vite): editor, diseño, publicar, dominio, QR, respaldo, plan, admin
test/           pruebas de punta a punta contra D1 local real (workerd)
docs/           COMMUNITY.md, PREMIUM.md, DOMINIOS.md, DECISIONES.md
```

Reutilizado de **MyHub** (TrustTech): stack (Workers + Hono + D1 + React/Vite), autenticación por contraseña sin que el servidor la vea (PBKDF2 600.000 iteraciones en el navegador + HMAC con *pepper* en el servidor, cabe en 10 ms de CPU), sesiones `__Host-` HttpOnly con CSRF, límite de intentos, enlaces de un solo uso, auditoría, primitivas de UI (modal accesible, avisos, campos) y el arnés de pruebas con `getPlatformProxy`.

## Desarrollo local

Requisitos: Node 20+ y npm.

```bash
npm install
cp .dev.vars.example .dev.vars   # y completa SETUP_CODE; agrega DEV_LOGIN=true y AUTH_PEPPER para Premium local
npm run dev                      # Community en http://localhost:8787 (compila el panel y levanta wrangler dev)
npm run dev:premium              # Premium en http://localhost:8788
```

- No hay paso de migraciones: el Worker crea las tablas en la primera petición (`src/server/schema.ts`).
- Community: abre `/panel`, usa la `SETUP_CODE` de `.dev.vars` para crear la cuenta del dueño.
- Premium: `/` es la landing, `/panel/registro` crea un local (pendiente), y con `DEV_LOGIN=true` puedes entrar como administrador con un correo de `ADMIN_EMAILS` (botón de desarrollo en `/panel/ingresar`, solo en localhost) para activarlo en `/admin`.
- Panel con recarga en caliente: `npm run dev:web` (Vite en :5173, redirige `/api`, `/auth` e `/img` a :8787).

## Verificaciones

```bash
npm run typecheck   # TypeScript estricto (Worker + panel)
npm test            # 39 pruebas de punta a punta contra D1 local real
npm run build
```

Las pruebas cubren: instalación con clave, crear carta, publicar, abrir la URL del QR sin sesión, **cambiar un precio sin cambiar el enlace** (el precio nuevo no aparece hasta publicar), agotado y oculto, tamaños (validación, tabla vs. etiquetas, volver a precio único, importar archivos v1), `ETag`/304, dominio propio, verificación de conexión, modo `pepito.cl/carta` con el resto del sitio pasando al hosting original (incluidos `/cartagena` y `/carta-de-vinos`), registro y activación Premium, **aislamiento entre restaurantes** (editar, borrar, mover, reordenar, usar fotos o reclamar el dominio de otro local), firma ocultable solo en Premium activo, cotizaciones, enlaces de restablecimiento y **exportar desde Community → importar en Premium** con fotos.

## Documentación

- [docs/COMMUNITY.md](docs/COMMUNITY.md): registro en Cloudflare, despliegue con el botón, primer ingreso y conexión del dominio, paso a paso.
- [docs/PREMIUM.md](docs/PREMIUM.md): despliegue y operación del piloto en la cuenta de TrustTech.
- [docs/DOMINIOS.md](docs/DOMINIOS.md): requisitos de cada modo de dominio y cómo se verifica.
- [docs/DECISIONES.md](docs/DECISIONES.md): decisiones técnicas y límites.
