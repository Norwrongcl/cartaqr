# CartaQR Premium: despliegue y operación (TrustTech)

Premium es el mismo Worker con `EDITION=premium` y `wrangler.premium.jsonc`: varios locales en una base D1, panel en un dominio de TrustTech y los dominios de los restaurantes conectados con **Cloudflare for SaaS**.

## Despliegue inicial (una vez)
Cada paso que crea algo en Cloudflare requiere confirmación de quien opera.

1. Base de datos:
   ```bash
   npx wrangler d1 create cartaqr-premium-db
   ```
   Copia el `database_id` en `wrangler.premium.jsonc`. Las tablas se crean solas en la primera petición.
2. Secreto de contraseñas (no se imprime ni se guarda en archivos):
   ```bash
   openssl rand -base64 32 | npx wrangler secret put AUTH_PEPPER -c wrangler.premium.jsonc
   ```
   Rotarlo invalida todas las contraseñas.
3. Revisa `vars` en `wrangler.premium.jsonc`: `APP_HOST`, `ADMIN_EMAILS` (cuentas de TrustTech con acceso a `/admin`; reemplaza el marcador `admin@trusttechsolutions.cl` o defínelo como variable en el panel de Cloudflare para no publicarlo), `CONTACT_EMAIL`, `CONTACT_WHATSAPP`, `PRICE_CLP`, `SAAS_CNAME_TARGET`, `COMMUNITY_URL`.
4. Despliega (typecheck + pruebas + build + deploy):
   ```bash
   npm run deploy:premium
   ```
5. Panel en dominio de TrustTech: descomenta en `routes` la entrada `cartaqr.trusttechsolutions.cl` (`custom_domain: true`) y vuelve a desplegar.
6. Primer administrador de TrustTech: regístrate en `https://APP_HOST/panel/registro` con un correo de `ADMIN_EMAILS` y conviértelo en administrador (queda sin local):
   ```bash
   npx wrangler d1 execute cartaqr-premium-db --remote -c wrangler.premium.jsonc --command "UPDATE users SET role='superadmin', restaurant_id=NULL WHERE email='tu@trusttech.cl'"
   ```
   Desde ahí, `/admin` muestra los locales. El local vacío que creó el registro puede quedar suspendido.

## Dominios de los restaurantes (Cloudflare for SaaS)
Hecho según la documentación oficial (Cloudflare for SaaS: disponible en plan Free con 100 custom hostnames incluidos; luego USD 0,10 c/u).
1. En la zona `trusttechsolutions.cl`: **SSL/TLS → Custom Hostnames → Enable**.
2. Fallback origin para un Worker (sin servidor): registro `AAAA cartas-origen 100::` **proxied**, y defínelo como *Fallback Origin*.
3. Destino que verán los restaurantes: `CNAME cartas → cartas-origen.trusttechsolutions.cl` **proxied**. Debe coincidir con `SAAS_CNAME_TARGET` (`cartas.trusttechsolutions.cl`).
4. Ruta del Worker `*/*` en la zona (descomenta la segunda entrada de `routes`). Con eso todos los custom hostnames llegan al Worker, que busca el local por host.
5. (Opcional, recomendado) Automatizar: crea un API token con permiso **SSL and Certificates — Write** sobre la zona y:
   ```bash
   npx wrangler secret put CF_API_TOKEN -c wrangler.premium.jsonc
   npx wrangler secret put CF_ZONE_ID -c wrangler.premium.jsonc
   ```
   Así, cuando el dueño guarda `carta.pepito.cl`, CartaQR crea el custom hostname (`POST /zones/{zone}/custom_hostnames`, validación `http`) y «Verificar conexión» consulta su estado. Sin token, créalo a mano en **SSL/TLS → Custom Hostnames → Add** con el mismo nombre; el panel igual guía al dueño y verifica.

El restaurante solo crea **un CNAME** `carta → cartas.trusttechsolutions.cl` en su DNS (NIC Chile, su hosting o su Cloudflare con nube gris). Si Cloudflare entrega un TXT de propiedad, el panel lo muestra.

Modo `pepito.cl/carta` en Premium: configuración asistida. El sitio del restaurante reenvía `/carta/*` a `https://APP_HOST/c/<slug>/*` (el panel genera los bloques para Nginx, Apache o un Worker propio). Las fotos se sirven desde `APP_HOST`, así que solo `/carta` debe reenviarse.

## Operación diaria del piloto
- **Altas**: el dueño se registra en `/panel/registro`, carga su carta y la previsualiza. Queda **Pendiente**.
- **Contratación**: el dueño escribe a `CONTACT_EMAIL`/WhatsApp. TrustTech envía los datos de transferencia ($4.990 CLP mensual).
- **Activar**: `/admin` → Locales → **Plan** → Estado «Activo», «Pagado hasta» y una nota (p. ej. «Transferencia 16-12»). El dueño ya puede publicar, conectar su dominio y ocultar la firma.
- **Vencimientos**: revisa «Pagado hasta» en `/admin`. Para suspender: Estado «Suspendido» (la carta pública muestra «no disponible» y la firma vuelve a mostrarse si reactiva sin ocultarla). Sus datos se conservan.
- **Olvido de contraseña**: `/admin` → **Enlace de acceso**. Vale 72 h y un uso; envíalo por un canal privado.
- **Cotizaciones a medida**: `/admin` → Cotizaciones; marca «Contactado» o «Cerrada».
- **Respaldo**: `npx wrangler d1 export cartaqr-premium-db --remote -c wrangler.premium.jsonc --output respaldo.sql`. D1 además tiene Time Travel (restauración a un punto de los últimos días).
- **Rollback de código**: `npx wrangler deployments list -c wrangler.premium.jsonc` y `npx wrangler rollback <version-id>`.

## Aislamiento entre restaurantes
Cada consulta de la carta filtra por el `restaurant_id` de la sesión (`rid(ctx)` en `src/server/core.ts`); un id de otro local responde 404 o 422. Las fotos y categorías se validan como propias antes de asociarlas, el reordenamiento ignora ids ajenos y un dominio ya conectado a otro local se rechaza. `/api/admin/*` exige rol `superadmin`. Probado en `test/premium.test.ts`.

## Cobro recurrente
Fuera del piloto. El estado del plan (`status`, `paid_until`) ya está modelado para conectar después un proveedor (Flow, Mercado Pago, Stripe) con un webhook que actualice esos campos.
