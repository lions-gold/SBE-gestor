# Smith Solutions E-Commerce

> **Plataforma Multi-SaaS de comercio electrónico, almacenes, punto de venta multidivisa (BCV / USDT Binance P2P), catálogos sociales con QR individual y modo offline PWA.**

---

## Arquitectura de Despliegue

- **Frontend SPA + PWA:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (`npm run build` → `dist/`).
- **Cloudflare Pages + Functions (`wrangler.toml` + `functions/`):** Soporte nativo para Cloudflare Pages con `nodejs_compat`, enrutador `/api/*`, proxy ` /__/auth/*`, fallback SPA 200 (evitando errores 404 en rutas `/@tienda`), SEO dinámico y guía paso a paso descargable (`/guia-despliegue-cloudflare.pdf` o desde el botón en el pie de página).
- **Funciones Serverless en Vercel (`api/**/*.ts`):** Endpoints independientes que comparten lógica de negocio desde `lib/*.ts` (BCV/Binance, correo administrativo/tienda, recordatorios persistentes, OAuth PKCE, anti-bot HMAC, respaldo Supabase y resolución de tiendas).
- **Servidor Node/Express (`server.ts`):** Usado en desarrollo local (`npm run dev`), Cloud Run o Railway. Escucha dinámicamente en `process.env.PORT || 3000`.
- **GitHub Pages (Estático):** Workflow `.github/workflows/deploy-pages.yml` usando `npm ci` + `npm run build:gh`.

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

## Variables de Entorno Requeridas en Vercel (Producción)

### Secretos Exclusivos de Servidor (SIN prefijo `VITE_`)
Configúralos únicamente en **Vercel → Project Settings → Environment Variables** (o Railway/Cloud Run):

| Variable | Uso |
| --- | --- |
| `AUTH_SECRET` | Firma HMAC de sesiones HTTP-only y tokens anti-bot (`>= 32` bytes aleatorios) |
| `AUTH_URL` | URL pública canónica (ej. `https://tu-dominio.vercel.app`) |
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
| `VITE_USE_SAME_ORIGIN_AUTH` | `true` en Vercel (requiere agregar `https://<tu-dominio>/__/auth/handler` en Google Cloud OAuth) |
| `VITE_SUPABASE_URL` | URL pública de Supabase para failover cliente |
| `VITE_SUPABASE_ANON_KEY` | JWT público `anon` de Supabase |
| `VITE_GA_MEASUREMENT_ID` | ID de Google Analytics 4 |
| `VITE_GSC_VERIFICATION` | Token de verificación de Google Search Console |

---

## Seguridad de Firebase en Producción

El archivo `firebase-applet-config.json` contiene la configuración pública estándar del SDK web de Firebase (`apiKey` de navegador). Para evitar uso no autorizado fuera de tus dominios en producción, restringe esa clave en **Google Cloud Console → APIs y servicios → Credenciales → Restricciones de aplicación (Referentes HTTP)** permitiendo únicamente tus dominios de Vercel, GitHub Pages y Cloud Run.
