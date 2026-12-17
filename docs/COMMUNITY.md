# Instalar CartaQR Community (gratis, en tu cuenta de Cloudflare)

Tiempo estimado: 15 minutos, más la propagación del dominio. Todo se hace desde el navegador, sin terminal.

## 1. Crea tu cuenta de Cloudflare
1. Entra a https://dash.cloudflare.com/sign-up y regístrate con tu correo. Confirma el correo.
2. Plan: **Free**. CartaQR no necesita tarjeta: usa Workers Free y D1 Free (no usa R2).

## 2. Crea tu cuenta de GitHub (si no tienes)
El botón copia el código de CartaQR a **tu** cuenta de GitHub para que Cloudflare lo compile. Regístrate gratis en https://github.com/signup.

## 3. Presiona «Deploy to Cloudflare»
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Norwrongcl/cartaqr)

En la pantalla de Cloudflare:
1. Conecta tu cuenta de GitHub cuando lo pida y elige el nombre del repositorio (puede ser privado).
2. Revisa los recursos que se crearán: un Worker llamado **cartaqr** y una base de datos D1 **cartaqr-db**. Puedes dejar los nombres por defecto.
3. Te pedirá el secreto **SETUP_CODE** («Clave de instalación»). Invéntalo (mínimo 8 caracteres) y **guárdalo**: lo usarás para crear tu cuenta y para recuperar el acceso si olvidas tu contraseña.
4. Presiona **Create and deploy** (Crear y desplegar). Cloudflare compila (`npm run build`) y despliega (`npm run deploy`). Tarda 1–3 minutos.

Al terminar verás una dirección como `https://cartaqr.<tu-cuenta>.workers.dev`. Esa es tu **URL de prueba**.

> Qué automatiza el botón: copia el repositorio, crea la base D1, la conecta al Worker, pide la clave y despliega. Las tablas las crea la propia carta en la primera visita, así que no hay que correr migraciones.

## 4. Crea la cuenta del dueño
1. Abre la URL de prueba. Verás «¡Tu carta está instalada!» → **Ir al panel**.
2. Escribe la clave de instalación, el nombre de tu local, tu correo y una contraseña (mínimo 12 caracteres).
3. Listo: ya estás en el panel. Solo existe una cuenta por instalación.

¿Olvidaste la clave? En Cloudflare: **Workers y Pages → cartaqr → Configuración → Variables y secretos → SETUP_CODE → Editar**.

## 5. Carga y publica tu carta
1. **Diseño**: nombre, logo, colores y tipografía.
2. **Carta**: crea categorías y platos (precio, foto, descripción).
3. **Publicar**: revisa la vista previa y presiona «Publicar». La URL de prueba ya muestra tu carta.

## 6. Conecta tu dominio (opcional, recomendado antes de imprimir el QR)

### Opción A: subdominio `carta.tulocal.cl` (recomendada)
Requisito: tu dominio debe estar en **la misma cuenta de Cloudflare** como zona activa.
1. Si tu dominio está en NIC Chile u otro proveedor: en Cloudflare **Agregar un dominio** → escribe `tulocal.cl` → plan **Free**. Cloudflare copia tus registros DNS actuales; revisa que estén todos (correo, sitio web).
2. Cloudflare te da dos servidores de nombres (por ejemplo `xxx.ns.cloudflare.com`). En **NIC Chile → Mis dominios → tu dominio → Servidores DNS**, reemplaza los actuales por esos dos. Espera a que Cloudflare marque la zona como **Activa** (de minutos a 24 h).
3. En Cloudflare: **Workers y Pages → cartaqr → Configuración → Dominios y rutas → Agregar → Dominio personalizado** → `carta.tulocal.cl`. Cloudflare crea el registro DNS y el certificado. Si ya existía un CNAME `carta`, bórralo antes.
4. En el panel de CartaQR: **Dominio** → «Subdominio» → escribe `carta.tulocal.cl` → Guardar → **Verificar conexión**.

### Opción B: una página de tu sitio, `tulocal.cl/carta`
Requisitos: la zona `tulocal.cl` activa en esta cuenta de Cloudflare y el registro DNS de tu sitio **proxied** (nube naranja). Tu sitio sigue en tu hosting de siempre: solo `/carta` va a CartaQR.
1. **Workers y Pages → cartaqr → Configuración → Dominios y rutas → Agregar → Ruta**, zona `tulocal.cl`, y crea dos rutas:
   - `tulocal.cl/carta`
   - `tulocal.cl/carta/*`
   No uses `tulocal.cl/carta*`: también captaría `/cartagena` o `/carta-de-vinos` (si pasa, CartaQR las devuelve a tu sitio, pero es más limpio evitarlo).
2. En el panel: **Dominio** → «Una página de tu sitio» → `tulocal.cl/carta` → **Verificar conexión**. Revisamos que la carta abra y que la portada de tu sitio siga respondiendo.
3. En este modo el panel se usa desde la URL `workers.dev`.

### Sin dominio
Usa la URL de prueba para revisar y compartir. **No imprimas su QR**: el panel lo marca como PRUEBA. Puedes registrar un `.cl` en https://www.nic.cl.

## 7. Descarga e imprime el QR
Cuando la verificación esté en verde, **Código QR** muestra el QR definitivo: PNG, SVG o afiche A5. Pruébalo con tu celular antes de plastificar. Desde ahora cambia precios y publica cuando quieras: el QR sigue sirviendo.

## Actualizaciones
Tu copia en GitHub no se actualiza sola. Para traer mejoras de TrustTech, en GitHub abre tu repositorio → **Sync fork** (si lo creaste como fork) o pide ayuda a TrustTech. Cada cambio en tu repositorio se vuelve a desplegar automáticamente.

## Pasar a Premium
Panel → **Exportar e importar** → «Descargar mi carta». Crea tu cuenta Premium, importa el archivo y, cuando TrustTech la active, cambia el DNS de `carta.tulocal.cl` según las instrucciones del panel Premium. La dirección impresa en el QR se mantiene.

## Límites del plan gratuito
Workers Free permite 100.000 solicitudes al día y D1 Free 5 GB. Una carta pública es 1 solicitud y cada foto 1 más (la mayoría quedan en la caché del celular). Si una noche se alcanza el límite, la carta vuelve a funcionar al reiniciarse el cupo (medianoche UTC).
