# Smith Solutions E-Commerce

> **Plataforma Multi-SaaS de comercio electrónico, almacenes, punto de venta multidivisa (BCV / USDT Binance P2P), catálogos sociales con QR individual y modo offline PWA.**

---

## Arquitectura de Despliegue Multiplataforma (desde GitHub)

- **Frontend SPA + PWA:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (`npm run build` → `dist/`).
- **CI/CD en GitHub (`.github/workflows/ci.yml`):** Valida automáticamente TypeScript, reglas de seguridad Firestore (`eslint`) y compilaciones en cada push/PR.
- **GitHub Pages (Estático con SPA Fallback):** Workflow automático `.github/workflows/deploy-pages.yml` usando `npm ci` + `npm run build:gh` y redirección `404.html` para rutas `/@tienda`.
- **Cloudflare Pages + Functions (`wrangler.toml` + `functions/` + `.github/workflows/deploy-cloudflare.yml`):** Soporte nativo con `nodejs_compat`, enrutador `/api/*`, proxy `/__/auth/*`, fallback SPA 200 y SEO dinámico por tienda.
- **Netlify (`netlify.toml`):** Conecta el repo de GitHub con SPA fallback 200, cabeceras de seguridad y proxy `/__/auth/*` + `/__/firebase/*`.
- **Firebase Hosting + Firestore (`firebase.json` + `.firebaserc`):** Despliegue estático SPA + reglas de seguridad `firestore.rules` sobre la base de datos configurada.
- **Render / Railway / Fly.io / Cloud Run (`render.yaml`, `railway.json`, `fly.toml`, `cloudbuild.yaml`, `server.ts`):** Servidor Node/Express completo (`npm run build && npm start`) con `/api/*`, proxy `/__/auth/*`, SEO dinámico, apagado elegante (`SIGTERM`) y healthcheck `/api/health`.
- **Docker / VPS / Coolify (`Dockerfile`, `.dockerignore`, `docker-compose.yml`):** Imagen multi-etapa Node 22 Alpine no-root lista para cualquier servidor o contenedor.

---

## Instalación y Desarrollo Local

1. Clonar el repositorio (ajusta `<TU_USUARIO>` y el nombre real de tu repo si lo renombraste en GitHub):
   ```bash
   git clone https://github.com/<TU_USUARIO>/smith-solutions-ecommerce.git
   cd smith-solutions-ecommerce
   ```

2. Instalar dependencias respetando el lockfile:
   ```bash
   npm ci
   ```

3. Configurar variables locales (opcional; nunca subas `.env` a Git):
   ```bash
   cp .env.example .env
   ```

4. Iniciar servidor de desarrollo (puerto `3000` o `PORT` asignado):
   ```bash
   npm run dev
   ```
   > El Service Worker de desarrollo está desactivado (`devOptions.enabled: false` en `vite.config.ts`) para evitar generar artefactos en `dev-dist/`; el Service Worker completo se genera únicamente al compilar para producción (`npm run build`).

5. Verificar tipos y construir para producción:
   ```bash
   npm run lint
   npm run build
   ```

6. Verificar estado de integraciones tras desplegar:
   - Consulta `GET /api/health` para comprobar qué capacidades (`geminiAi`, `transactionalEmail`, `openSourceGoogleOAuth`, `supabaseServerBackup`) están activas sin exponer secretos.

---

## Variables de Entorno Requeridas en Producción

### Secretos Exclusivos de Servidor (SIN prefijo `VITE_`)
Configúralos únicamente en **Cloudflare Pages → Settings → Environment variables** (o Railway / Cloud Run):

| Variable | Uso |
| --- | --- |
| `AUTH_SECRET` | Firma HMAC de sesiones HTTP-only y tokens anti-bot (`>= 32` bytes aleatorios) |
| `AUTH_URL` | URL pública canónica (ej. `https://smith-solutions-ecommerce.pages.dev`) |
| `GOOGLE_CLIENT_ID` | Client ID de Google OAuth 2.0 para `/api/auth/google` |
| `GOOGLE_CLIENT_SECRET` | Client Secret de Google OAuth 2.0 (solo servidor) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Envío SMTP real de alertas, recordatorios y correos administrativos (o `RESEND_API_KEY`) |
| `SUPABASE_URL` | URL pública de tu instancia Supabase self-hosted |
| `SUPABASE_SERVICE_ROLE_KEY` | JWT `service_role` de Supabase para `/api/auth/sync-backup` |
| `GEMINI_API_KEY` | Clave de servidor para Vector AI (chat, campañas y TTS) |
| `FIREBASE_API_KEY` | Opcional en servidor para verificar tokens sin depender solo del JSON |

### Variables Públicas de Cliente (`VITE_*`)
| Variable | Uso |
| --- | --- |
| `VITE_USE_SAME_ORIGIN_AUTH` | `true` en Cloudflare Pages / Express (requiere agregar `https://<tu-dominio>/__/auth/handler` en Google Cloud OAuth) |
| `VITE_SUPABASE_URL` | URL pública de Supabase para failover cliente |
| `VITE_SUPABASE_ANON_KEY` | JWT público `anon` de Supabase |
| `VITE_GA_MEASUREMENT_ID` | ID de Google Analytics 4 |
| `VITE_GSC_VERIFICATION` | Token de verificación de Google Search Console |

---

## Seguridad de Firebase en Producción

El archivo `firebase-applet-config.json` contiene la configuración pública estándar del SDK web de Firebase (`apiKey` de navegador). Para evitar uso no autorizado fuera de tus dominios en producción, restringe esa clave en **Google Cloud Console → APIs y servicios → Credenciales → Restricciones de aplicación (Referentes HTTP)** permitiendo únicamente tus dominios de Cloudflare Pages, GitHub Pages y Cloud Run.
