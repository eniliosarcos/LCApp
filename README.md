# L'Essence de Cerise — Catálogo

Catálogo público de una tienda artesanal con carrito persistente y compra por código vía redes sociales. El cliente arma su pedido, recibe un código (`CAR-XXXXX`) y finaliza la compra contactando al negocio por WhatsApp, Instagram o Telegram con ese código. El admin administra el catálogo, confirma o cancela pedidos, registra ventas manuales y créditos con sus abonos, y edita el contacto del sitio desde el panel.

## Stack

| Capa | Tecnología | Dónde vive |
|---|---|---|
| Frontend | **Angular 15** (NgModules clásicos, lazy loading, SCSS con tokens, RxJS + `HttpClient`) | `src/` |
| Backend | **Node.js ≥20 + Express + Mongoose** | `backend/` |
| Base de datos | **MongoDB Atlas** (cluster M0 free; prod DB `lcapp`, local DB `lcapp-dev`) | nube |
| Imágenes | **Cloudflare R2** (S3-compatible, bucket `lcapp-images` prod / `lcapp-images-dev` local) | nube |
| Despliegue | **Cloudflare Pages** (front) + **Render** (API) | Auto deploy vía GitHub integration |

## Funcionalidades

- **Inicio tipo link-in-bio + catálogo**: la landing (`/`) es un perfil con logo circular (`assets/images/logo2.webp`, 160px), título, tagline, línea de ubicación y accesos en píldora al Canal de WhatsApp, TikTok, Instagram y al catálogo; de fondo lleva un mosaico decorativo con fotos de hasta 10 productos (desde la API, con fallback al gradiente si no hay imágenes). El catálogo (`/catalog` y `/catalog/:categoryId`) tiene cinta de categorías con scroll horizontal (chips "Todos" + cada categoría, degradados y flechas), buscador por nombre (sin distinguir acentos ni mayúsculas) y grid de tarjetas con reveal al scrollear; el detalle (`/catalog/:categoryId/product/:productId`) muestra galería con lightbox, badge de descuento, stock, SKU y "Consultar por WhatsApp".
- **Carrito persistente**: entidad con código en `localStorage`; resumen con subtotal, total y código del pedido (`CAR-XXXXX`), botones de contacto (WhatsApp/Instagram/Telegram, solo si el canal está configurado) con mensaje prefabricado. Al contactar, el pedido se registra en el backend; si el carrito cambia después, "Actualizar pedido" (o el auto-sync al volver a contactar) envía los items con `PATCH /api/orders/:code/items`. Al volver al carrito se consulta el estado real (`confirmed`/`cancelled`/404) con modales y snackbar. Los productos agotados no se pueden agregar y la cantidad se topa al stock.
- **Panel admin** (`/admin`) y **login** (`/login`): accesibles por URL para el dueño, ocultos al cliente; autenticación con JWT contra el backend.
- **Dashboard**: métricas (`GET /api/orders/stats`) + últimas 5 órdenes pendientes.
- **Ventas** (`/admin/ventas`): resumen por período calendario (diario/semanal/mensual) con ventas confirmadas, ingresos, unidades, ticket promedio, canceladas, tasa de cancelación y pendientes, tablas de productos más vendidos y por categoría; botón "+ Registrar venta" (`ManualSaleModalComponent`, doble confirmación) para ventas fuera de la página (`MAN-XXXXX`, descuenta stock al registrar).
- **Órdenes** (`/admin/orders`): lista paginada con filtro por estado y búsqueda por código, confirmar/cancelar con diálogo de reconfirmación (al confirmar valida y descuenta stock) y detalle (`/admin/orders/detail/:code`) con items, total y fechas.
- **Créditos** (`/admin/credit`): ventas a crédito con nombre y teléfono obligatorios (`FIA-XXXXX`), lista filtrable por estado de pago y búsqueda por cliente/código, detalle (`/admin/credit/detail/:code`) con historial de abonos, "Registrar abono" y "Corregir total" del crédito.
- **Catálogo admin** (`/admin/products`, `/admin/categories`): alta/edición en modal, activar/desactivar, eliminar producto (limpia sus imágenes de R2), resaltado y filtros de stock agotado o bajo (`LOW_STOCK_THRESHOLD = 4`), validaciones de SKU único, precio, descuento y stock.
- **Contacto configurable** (`/admin/contact`): WhatsApp, Instagram y Telegram leídos por el sitio (`GET /api/config`); un canal vacío no muestra botón.
- **Imágenes auto-hospedadas**: el admin sube imágenes desde el form de productos → backend procesa (sharp → WebP 400/800/1200w) → sube variantes a Cloudflare R2. Las URLs públicas de R2 se usan directo en `srcset`; al eliminar un producto o quitar imágenes se limpian las huérfanas de R2.
- **Vistas previas OpenGraph de productos**: `functions/catalog/[[path]].js` (Cloudflare Pages Function en la raíz del repo) intercepta solo peticiones de crawlers sociales (WhatsApp, facebookexternalhit, Facebot, Twitterbot, TelegramBot, LinkedInBot, Discordbot, Slackbot) a `/catalog/:categoryId/product/:productId`. Consulta `GET ${API_URL}/products/:id` (timeout 3s) y con `HTMLRewriter` inyecta/reemplaza en el `<head>` de `index.html`: `<title>` y `og:title` (`Nombre — $precio | L'Essence de Cerise`), `og:description`/`meta[name="description"]` (limpiada y truncada a 160 caracteres), `og:image` (variante 800w o URL principal de la imagen primaria; fallback al logo), `og:url`, `og:type=product` y `twitter:card=summary_large_image`. Navegadores normales, productos inexistentes/inactivos o fallos de la API reciben `context.next()` (SPA Angular intacta).

## Cómo correr

El proyecto son **dos procesos**: backend y frontend.

### 1. Backend (API)

```bash
cd backend
npm install
cp .env.example .env   # completar MONGODB_URI, ADMIN_USER, ADMIN_PASSWORD_HASH, JWT_SECRET, R2_* (ver abajo)
npm run dev            # http://localhost:3000/api
```

> **Requisito:** Node ≥20 (necesario para `sharp@0.35` y `@aws-sdk/client-s3`). Verificar con `node -v`.

> Para desarrollo local, `MONGODB_URI` debe apuntar a una base separada (`lcapp-dev`). Así `npm run seed` y las pruebas no tocan la base de producción (`lcapp`).

Scripts disponibles (ejecutar desde `backend/`):

```bash
npm run seed             # carga categorías y productos desde src/assets/data/*.json a MongoDB (+ Config de contacto y 12 órdenes demo)
npm run hash -- "clave"  # genera hash bcrypt para ADMIN_PASSWORD_HASH (mín 8 chars)
npm test                 # tests del backend con node:test (sin conexión a Mongo)
node clean.js            # ⚠️ vacía categorías, productos y órdenes de la DB de MONGODB_URI (solo dev)
node seed-real.js        # carga 12 categorías y 24 productos reales vía API (backend corriendo; requiere API_URL, ADMIN_USER y ADMIN_PASSWORD en el entorno)
```

### 2. Frontend

```bash
npm install
ng serve        # http://localhost:4200
```

El frontend apunta a `http://localhost:3000/api` en desarrollo (`src/environments/environment.ts`). Con el backend corriendo, `ng serve` levanta la app completa contra la API local.

Pruebas del frontend: `npm test` (Karma + Jasmine; requiere Chrome).

Build de producción (local, para verificar):

```bash
ng build --configuration production   # output en dist/
```

> En Cloudflare Pages, el build se ejecuta automáticamente vía `scripts/cloudflare-build.sh` que inyecta `environment.prod.ts` desde variables de entorno.

### 3. Pruebas locales sin internet (Mockoon, opcional)

Para probar el frontend sin backend, sin MongoDB Atlas y sin Cloudflare R2 se incluye un entorno Mockoon en `mockoon/catalog-public.json` que responde la API pública en `http://localhost:3000/api`.

1. Abrir `mockoon/catalog-public.json` con Mockoon Desktop y arrancar el entorno (botón ▶).
2. Asegurarse de que el backend local **no** esté corriendo (Mockoon ocupa el mismo puerto 3000).
3. `ng serve` normal: `src/environments/environment.ts` ya apunta a `http://localhost:3000/api`, no hay que cambiar código.

Qué replica (solo flujo cliente; el panel admin **no** está mockeado):

| Endpoint | Comportamiento en el mock |
|---|---|
| `GET /api/health` | `{ status: 'ok' }` |
| `GET /api/categories` | Datos de `src/assets/data/categories.json` |
| `GET /api/products` | Datos de `src/assets/data/products.json` con URLs de imágenes locales `/api/mock-images/*.svg`. Casos especiales: `p4` sin imágenes (avatar de letra en la tarjeta, fallback `LC` en el detalle) y `p7` con `variants` 400/800 (ejercita `srcset` en tarjeta y galería) |
| `GET /api/mock-images/*.svg` | Imágenes placeholder locales (archivos en `mockoon/assets/`, servidos por Mockoon; sin internet ni R2) |
| `GET /api/config` | Datos de contacto dummy (mismos defaults que `Config`) |
| `GET /api/mock/order/confirm` | Control del mock: pone el estado de la orden simulada en `confirmed` |
| `GET /api/mock/order/cancel` | Control del mock: lo pone en `cancelled` |
| `GET /api/mock/order/reset` | Control del mock: lo vuelve a `pending` |
| `POST /api/orders` | Orden con código fijo `CAR-MOCK1`, `status: 'pending'`, eco de los items enviados; resetea el estado del mock a `pending` |
| `GET /api/orders/:code/status` | Devuelve el estado del mock (`pending`/`confirmed`/`cancelled`). Por prefijo del código además: `CAR-CONF*` → `confirmed` (con `confirmedAt`), `CAR-CANC*` → `cancelled`, `CAR-404*` → 404 `Orden no encontrada` |
| `PATCH /api/orders/:code/items` | Eco de los items enviados, `status: 'pending'` |

Notas: Mockoon responde automáticamente los preflight `OPTIONS` (CORS) y las rutas usan el prefijo `/api`. El estado de la orden simulada vive en memoria (data bucket) y vuelve a `pending` al reiniciar Mockoon o al crear una orden nueva.

Cómo probar los estados de orden (flujo real, sin recargar la página):

1. En `/cart` con productos, tocar un canal de contacto: se registra la orden `CAR-MOCK1` (queda `pending`) y se abre el canal (podés volver a la pestaña del carrito).
2. En otra pestaña (o con curl) abrir `http://localhost:3000/api/mock/order/confirm` (o `/api/mock/order/cancel`, `/api/mock/order/reset`).
3. De vuelta en el carrito, tocar otro canal de contacto: se re-consulta el estado y aparece el modal de compra confirmada, pedido cancelado o pedido no encontrado.

> No recargues `/cart` con F5 cuando la orden esté `confirmed`/`cancelled`: `AppComponent.syncCartWithOrderStatus()` limpia el carrito al arrancar y no llegás a ver el modal (comportamiento real de la app, no del mock).

El único request externo del front es la hoja de Google Fonts en `src/index.html` (decorativa; si se quiere 100% offline, el navegador cae a la fuente del sistema).

## Configuración y secretos

### Frontend — `src/environments/`

| Archivo | Uso |
|---|---|
| `environment.ts` | Desarrollo: `apiUrl` → `http://localhost:3000/api` |
| `environment.prod.ts` | Producción: `apiUrl` **inyectado por build** desde la variable de entorno `API_URL` de Cloudflare Pages (nunca con datos reales en el repo) |

### Backend — `backend/.env`

Variables (ver `.env.example`): `PORT`, `MONGODB_URI`, `CORS_ORIGIN`, `ADMIN_USER`, `ADMIN_PASSWORD_HASH`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `ORDER_TTL_HOURS` (opcional; horas de vida de una orden `pending` antes de auto-cancelarse, default `48`), `LOG_LEVEL` (opcional; nivel de log de pino, default `info`), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (`lcapp-images-dev` local / `lcapp-images` producción), `R2_PUBLIC_URL` (URL pública del bucket).

**Nunca commitear `backend/.env` ni `src/environments/*` con datos reales.** Los valores reales viven en las env vars de Cloudflare Pages (front, inyectadas por `scripts/cloudflare-build.sh`) y en las env vars de Render (backend).

## Despliegue

| Pieza | Plataforma | Cómo se actualiza |
|---|---|---|
| Frontend | Cloudflare Pages (`https://lessencerise.com`) | Push a `master` → Cloudflare Pages ejecuta `scripts/cloudflare-build.sh` (inyecta envs, build Angular) |
| Backend | Render | Push a `master` (branch del servicio) → Render rebuilda; env vars desde el panel |
| Datos | MongoDB Atlas | `npm run seed` manual desde local |
| Imágenes | Cloudflare R2 | upload automático desde el admin (POST /api/images) |

> El backend corre en una instancia paga de Render, siempre activa: no hay suspensión por inactividad ni cold starts.

URLs de referencia: frontend `https://lessencerise.com`, API `https://lcapp-backend-o0jt.onrender.com/api`, health `GET /api/health`.

### Vistas previas OpenGraph (Cloudflare Pages Function)

`functions/catalog/[[path]].js` es una Pages Function nativa que vive en la raíz del repo (fuera de `dist/catalog`; ni `angular.json` ni `scripts/cloudflare-build.sh` la copian, ignoran ni borran — Cloudflare Pages la detecta automáticamente al desplegar y la ejecuta antes de servir estáticos en `/catalog/*`).

Comportamiento:

- **Solo crawlers sociales en rutas de producto**: si la ruta no coincide con `/catalog/:categoryId/product/:productId` o el `User-Agent` no contiene `WhatsApp`, `facebookexternalhit`, `Facebot`, `Twitterbot`, `TelegramBot`, `LinkedInBot`, `Discordbot` o `Slackbot`, responde `return context.next()` sin tocar la respuesta (la SPA Angular se sirve intacta).
- **Datos del producto**: `GET ${API_URL}/products/:id` leyendo únicamente `context.env.API_URL` (la misma variable de entorno que usa `scripts/cloudflare-build.sh` para Angular; sin URLs de API hardcodeadas) con `AbortSignal.timeout(3000)`. Si `context.env.API_URL` no está definida, ejecuta `return context.next()` inmediatamente sin hacer ninguna petición. También hace `return context.next()` si la API responde 404, el producto está inactivo (`isActive === false`) o la petición falla/expira.
- **Inyección de metaetiquetas**: obtiene el `index.html` base con `const response = await context.next()` y usa `HTMLRewriter` para reemplazar `<title>` y añadir en `<head>` (escapando HTML/comillas): `og:type=product`, `og:title` y `<title>` = `Nombre — $precio | L'Essence de Cerise` (`discountPrice ?? price` a 2 decimales), `og:description` y `meta[name="description"]` (descripción sin saltos de línea, truncada a ~160 caracteres, con texto atractivo de fallback), `og:image` (primera imagen: variante 800w si existe, si no su URL principal de R2; fallback al logo `/assets/images/logo2.webp` resuelto contra el `origin` de la petición, sin dominio hardcodeado), `og:url` (URL canónica del producto usando `new URL(context.request.url).origin`, p. ej. `https://lessencerise.com`) y `twitter:card=summary_large_image`. Antes de inyectar elimina `title`/`og:*`/`description`/`twitter:card` previos para evitar duplicados.

### Metadatos por defecto (home y rutas estáticas)

`src/index.html` incluye `meta description`, `og:site_name`, `og:title`, `og:description`, `og:url`, `og:type=website`, `twitter:card=summary_large_image` y `og:image` apuntando a `https://lessencerise.com/assets/images/og-home.webp` (banner 1200×630, ~39 KB, generado en `src/assets/images/og-home.webp`). Así el enlace de la home deja de mostrar el preview mínimo de WhatsApp y muestra un card grande con imagen. En rutas de producto, la Pages Function elimina esos `og:*`, `meta[name="description"]` y `twitter:card` del `index.html` antes de inyectar los del producto, por lo que no hay duplicados.

Probar en producción (o en preview de Pages):

```bash
# Debe devolver <title> y og:* con los datos del producto
curl -s -A "WhatsApp/2.23" https://lessencerise.com/catalog/<categoryId>/product/<productId> | grep -E "og:|<title>|description"

# Navegador normal: debe devolver el index.html de Angular sin og:*
curl -s -A "Mozilla/5.0" https://lessencerise.com/catalog/<categoryId>/product/<productId> | grep -E "og:|<title>"
```

## Estructura

```
src/app/
  core/         # modelos, servicios (única frontera de datos: HttpClient), interceptor JWT, guard, estrategias, utils
    models/     # ProductImageVariant, ProductImage, Order, Cart, Category, Contact, etc.
    services/   # CatalogService, CartService, OrderService, AuthService, ContactService, ImageService, SnackbarService
    guards/ interceptors/ strategies/ utils/
  shared/       # header, breadcrumbs, category-strip, product-card, product-image-carousel, modal, confirm-dialog, loading-spinner, snackbar; directiva scrollReveal (SharedModule)
  home/         # landing (inicio link-in-bio en /) y catálogo (HomeComponent en /catalog y /catalog/:categoryId)
  catalog/      # detalle de producto (/catalog/:categoryId/product/:productId) + product-gallery
  cart/         # carrito (cart-view, cart-item, cart-summary; registra y sincroniza la orden al contactar)
  auth/         # login
  admin/        # layout + dashboard, ventas (resumen + venta manual), órdenes + detalle, créditos + detalle, productos, categorías, contacto (AuthGuard + JWT)
backend/
  server.js     # Express, helmet, CORS, rutas, conexión a Mongo
  lib/r2.js     # S3Client para Cloudflare R2
  lib/logger.js # pino: logging estructurado (JSON prod)
  routes/       # auth, categories, products, orders (+ manual, credit, summary, stats...), config, images
  models/       # Category, Product, Order, Config (Mongoose)
  middleware/   # auth.js (verify JWT), rateLimit.js (express-rate-limit por IP), errorHandler.js (CastError → 400, resto → 500)
  utils/        # slugify.js
  test/         # tests de rutas con node:test (helpers.js + orders.*, security.*, public-cache, server.errors)
  seed.js       # carga catálogo + config de contacto + órdenes demo a MongoDB
  seed-real.js  # carga datos reales vía API (script operativo)
  clean.js      # vacía colecciones de MongoDB (script operativo, solo dev)
  hash-password.js  # genera hash bcrypt para el admin
mockoon/        # entorno local offline (catalog-public.json + assets/)
scripts/        # cloudflare-build.sh (inyecta environments y build de prod)
functions/catalog/[[path]].js  # Pages Function: metadatos OpenGraph dinámicos para crawlers sociales en /catalog/:categoryId/product/:productId
docs/adr/       # decisiones de arquitectura
HISTORIAL.md    # bitácora de cambios
docs/ARCHITECTURE.md  # mapa del sistema completo
```

## API — endpoints

| Método | Ruta | Acceso |
|---|---|---|
| GET | `/api/health` | público |
| POST | `/api/auth/login` | público (devuelve JWT) |
| GET | `/api/categories`, `/api/categories/:id` | público |
| POST | `/api/categories` | admin (JWT) |
| PUT | `/api/categories/:id` | admin (JWT) |
| GET | `/api/products` | público (solo activos) |
| GET | `/api/products?all=true` | admin (JWT; incluye inactivos) |
| GET | `/api/products/:id` | público |
| POST | `/api/products` | admin (JWT) |
| PUT | `/api/products/:id` | admin (JWT) |
| DELETE | `/api/products/:id` | admin (JWT; limpia imágenes de R2) |
| GET | `/api/config` | público (datos de contacto) |
| PUT | `/api/config` | admin (JWT; actualiza contacto) |
| POST | `/api/orders` | público (registro de pedido desde el carrito) |
| GET | `/api/orders/:code/status` | público (estado de la orden registrada) |
| PATCH | `/api/orders/:code/items` | público (actualiza items de una orden `pending`; valida stock) |
| GET | `/api/orders` | admin (JWT; paginado: `?page&limit&status&q`) |
| GET | `/api/orders/stats`, `/api/orders/summary?range=day\|week\|month` | admin (JWT) |
| GET | `/api/orders/:code` | admin (JWT; detalle de orden) |
| POST | `/api/orders/manual` | admin (JWT; venta manual `MAN-XXXXX`, descuenta stock) |
| POST | `/api/orders/credit`, GET `/api/orders/credit` | admin (JWT; venta a crédito `FIA-XXXXX` y lista paginada) |
| POST | `/api/orders/:id/payments` | admin (JWT; abono a crédito) |
| PATCH | `/api/orders/:id/total` | admin (JWT; corrige total de crédito) |
| PATCH | `/api/orders/:id/confirm`, `/api/orders/:id/cancel` | admin (JWT; confirmar descuenta stock) |
| POST | `/api/images` | admin (JWT, multipart: upload → R2 → variantes WebP) |
| DELETE | `/api/images` | admin (JWT, limpia URLs de R2) |

## Convenciones

- NgModules clásicos (no standalone), lazy loading por feature.
- Inyección por constructor; estado reactivo con Observables + `async` pipe.
- SCSS con tokens de `styles/_variables.scss` (`@use 'styles/variables' as v;`).
- `ChangeDetectionStrategy.OnPush` y `trackBy` en componentes.
- Cambios menores van a `HISTORIAL.md`; decisiones de arquitectura, a `docs/adr/`.
- Nunca commitear secrets; todo cambio espera aprobación explícita antes de commitear.

## Flujo de trabajo con Git

`master` está protegida: no se puede pushear directo ni forzar. Todo cambio pasa por una rama + Pull Request con al menos una aprobación.

1. Crear rama desde `master`: `git checkout -b feat/cart-checkout` (naming: `type/descripcion`).
2. Commits convencionales: `feat`, `fix`, `chore`, `docs`, `refactor`, `style`, `test` — un feature/fix = un commit.
3. Push: `git push -u origin feat/cart-checkout`.
4. Abrir PR desde GitHub y esperar aprobación.
5. Merge con squash (o merge normal) — nunca pushear a `master` directamente.
