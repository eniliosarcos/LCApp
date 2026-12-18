# L'Essence de Cerise — Catálogo

Catálogo público de una tienda artesanal con carrito persistente y compra por código vía redes sociales. El cliente arma su pedido, recibe un código (`CAR-XXXXX`) y finaliza la compra contactando al negocio por WhatsApp, Instagram o Telegram con ese código. El admin ve los pedidos en un panel y los confirma (descontando stock) o cancela.

## Stack

| Capa | Tecnología | Dónde vive |
|---|---|---|
| Frontend | **Angular 15** (NgModules clásicos, lazy loading, SCSS con tokens, RxJS + `HttpClient`) | `src/` |
| Backend | **Node.js ≥20 + Express + Mongoose** | `backend/` |
| Base de datos | **MongoDB Atlas** (cluster M0 free; prod DB `lcapp`, local DB `lcapp-dev`) | nube |
| Imágenes | **Cloudflare R2** (S3-compatible, bucket `lcapp-images` prod / `lcapp-images-dev` local) | nube |
| Despliegue | **Cloudflare Pages** (front) + **Render** (API) | Auto deploy vía GitHub integration |

## Funcionalidades

- **Inicio tipo link-in-bio + catálogo por categorías**: el inicio (`/`) ofrece accesos al Canal de WhatsApp, TikTok, Instagram y al catálogo; el catálogo (`/catalog`) lista por categorías → detalle con galería, descuentos y stock (datos desde la API).
- **Carrito persistente**: entidad con código en `localStorage`; resumen con subtotal, envío gratis y botones de contacto con mensaje prefabricado. Al contactar, el pedido se registra en el backend y se usa el código real (`CAR-XXXXX`).
- **Panel admin** (`/admin`) y **login** (`/login`): accesibles por URL para el dueño, ocultos al cliente. Autenticación con JWT contra el backend.
- **Gestión de pedidos**: el admin lista pedidos, ve estadísticas, confirma (valida y descuenta stock) o cancela.
- **Imágenes auto-hospedadas**: el admin sube imágenes desde el form de productos → backend procesa (sharp → WebP 400/800/1200w) → sube variantes a Cloudflare R2. Las URLs públicas de R2 se usan directo en `srcset`.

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

Scripts disponibles:

```bash
npm run seed   # carga categorías y productos desde src/assets/data/*.json a MongoDB
npm run hash -- "clave"   # genera hash bcrypt para ADMIN_PASSWORD_HASH (mín 8 chars)
```

### 2. Frontend

```bash
npm install
ng serve        # http://localhost:4200
```

El frontend apunta a `http://localhost:3000/api` en desarrollo (`src/environments/environment.ts`). Con el backend corriendo, `ng serve` levanta la app completa contra la API local.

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
| `environment.prod.ts` | Producción: `apiUrl` **inyectado por build** desde variables de entorno de Cloudflare (nunca con datos reales en el repo) |

### Backend — `backend/.env`

Variables (ver `.env.example`): `PORT`, `MONGODB_URI`, `CORS_ORIGIN`, `ADMIN_USER`, `ADMIN_PASSWORD_HASH`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `ORDER_TTL_HOURS` (opcional; horas de vida de una orden `pending` antes de auto-cancelarse, default `48`), `LOG_LEVEL` (opcional; nivel de log de pino, default `info`), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (`lcapp-images-dev` local / `lcapp-images` producción), `R2_PUBLIC_URL` (URL pública del bucket).

**Nunca commitear `backend/.env` ni `src/environments/*` con datos reales.** Los valores reales viven en las env vars de Cloudflare Pages (front, inyectadas por `scripts/cloudflare-build.sh`) y en las env vars de Render (backend).

## Despliegue

| Pieza | Plataforma | Cómo se actualiza |
|---|---|---|
| Frontend | Cloudflare Pages (`lessencerise.pages.dev`) | Push a `master` → Cloudflare Pages ejecuta `scripts/cloudflare-build.sh` (inyecta envs, build Angular) |
| Backend | Render | Push a `master` (branch del servicio) → Render rebuilda; env vars desde el panel |
| Datos | MongoDB Atlas | `npm run seed` manual desde local |
| Imágenes | Cloudflare R2 | upload automático desde el admin (POST /api/images) |

URLs de referencia: frontend `https://lessencerise.pages.dev`, API `https://lcapp-backend-o0jt.onrender.com/api`, health `GET /api/health`.

## Estructura

```
src/app/
  core/         # modelos, servicios (única frontera de datos: HttpClient), interceptor JWT, guard
    models/     # ProductImageVariant, ProductImage, etc.
    services/   # image.service.ts (upload multipart a /api/images)
  shared/       # header, breadcrumbs, product-card, product-image-carousel (SharedModule)
  home/         # landing (inicio link-in-bio) y catálogo (HomeComponent en /catalog)
  catalog/      # detalle de producto
  cart/         # carrito, cart-item, cart-summary (registra orden al contactar)
  auth/         # login
  admin/        # dashboard + configuración de contacto (protegido por AuthGuard + JWT)
backend/
  server.js     # Express, CORS, rutas, conexión a Mongo
  lib/r2.js     # S3Client para Cloudflare R2
  lib/logger.js # pino: logging estructurado (JSON prod)
  routes/       # auth, categories, products, orders, config, images
  models/       # Category, Product, Order, Config (Mongoose)
  middleware/   # auth.js (verify JWT)
  seed.js       # carga catálogo + config de contacto a MongoDB
  hash-password.js  # genera hash bcrypt para el admin
docs/adr/       # decisiones de arquitectura
HISTORIAL.md    # bitácora de cambios
docs/ARCHITECTURE.md  # mapa del sistema completo
```

## API — endpoints

| Método | Ruta | Acceso |
|---|---|---|
| GET | `/api/health` | público |
| GET | `/api/categories` | público |
| GET | `/api/products` | público |
| POST | `/api/orders` | público (registro de pedido desde el carrito) |
| GET | `/api/config` | público (datos de contacto) |
| POST | `/api/auth/login` | público (devuelve JWT) |
| GET | `/api/orders`, `/api/orders/stats`, `/api/orders/:code` | admin (JWT) |
| PATCH | `/api/orders/:id/confirm`, `/api/orders/:id/cancel` | admin (JWT) |
| PUT | `/api/config` | admin (JWT, actualiza contacto) |
| POST | `/api/products`, `/api/categories` | admin (JWT) |
| PUT | `/api/products/:id`, `/api/categories/:id` | admin (JWT) |
| DELETE | `/api/products/:id` | admin (JWT, limpia R2) |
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
