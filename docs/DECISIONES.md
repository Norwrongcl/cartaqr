# Decisiones técnicas

- **Un código, dos ediciones** (`EDITION`). El esquema es siempre multi-local; Community simplemente tiene uno. Exportar/importar usa el mismo formato en ambas.
- **Migraciones dentro del Worker** (`src/server/schema.ts`), una vez por isolate y en `batch()` transaccional. El botón «Deploy to Cloudflare» crea la base vacía y la carta se inicializa sola: el dueño no necesita terminal. El `wrangler.jsonc` de Community no fija `database_id`, para que el despliegue cree la base en la cuenta del restaurante.
- **Fotos en D1**, comprimidas en el navegador (≤ 700 KB, normalmente mucho menos). R2 exige tarjeta registrada y KV sería un recurso más que respaldar. El id de la foto es un hash del contenido y del local, así que se sirve con `Cache-Control: immutable`. Un cron diario borra fotos sin uso (> 24 h, ni en el borrador ni en versiones publicadas guardadas).
- **Exportación con fotos armada en el navegador**: el Worker devuelve el JSON y la lista de fotos; el navegador descarga cada foto y arma el archivo. Al importar, sube cada foto y luego envía el documento. Así ninguna petición se acerca al límite de 10 ms de CPU de Workers Free.
- **Publicación por instantáneas** (`published_menus`): la carta pública lee 1 fila y no depende del borrador. Se guardan las últimas 20 versiones. La versión se incrementa de forma optimista; dos publicaciones simultáneas no se pisan.
- **Carta pública sin JavaScript** y con `ETag`: siempre se revalida (un cambio de precio se ve al recargar), pero responde 304 si no cambió.
- **Contraseñas** como en MyHub (PBKDF2 en el navegador + HMAC con pepper). En Community, si no se define `AUTH_PEPPER`, se genera uno aleatorio y se guarda en D1 para no pedir secretos técnicos al dueño; un volcado de esa base permitiría intentar contraseñas offline, aunque cada intento cuesta 600.000 iteraciones. Premium exige `AUTH_PEPPER` como secreto.
- **Clave de instalación (`SETUP_CODE`)** en Community: evita que quien descubra la URL `workers.dev` tome la carta antes que el dueño, y sirve para recuperar el acceso sin correo saliente.
- **Sin correos salientes** en el MVP: Premium restablece contraseñas con enlaces que genera TrustTech.
- **Tipografías del sistema** (sin Google Fonts): cero solicitudes externas y sin cookies de terceros en la carta.
- **Firma**: Community siempre la muestra (se fuerza al renderizar, no solo en la interfaz). Premium solo la oculta con plan activo.
- **Dominio Premium**: Cloudflare for SaaS con validación HTTP del certificado (recomendada por Cloudflare cuando el CNAME ya existe). Integración por API opcional; sin token, TrustTech crea los hostnames a mano.
