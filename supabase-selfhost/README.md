# Supabase Autohospedado (Respaldo / Switch de Autenticación)

Esta carpeta contiene la infraestructura lista para Docker (**PostgreSQL + GoTrue Auth + PostgREST + Kong Gateway**) para desplegar tu respaldo de Supabase desde GitHub hacia **Coolify, Railway, Render o un VPS** (separado de Cloudflare Pages, ya que ahí solo corren el frontend estático y Edge Functions).

## Generación real de secretos y llaves JWT (sin placeholders)

Antes de levantar Docker, genera `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY` y `SERVICE_ROLE_KEY` reales con Node.js en tu servidor o máquina local (nunca los subas al repositorio):

```bash
node -e '
const crypto = require("crypto");
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const sign = (payload, secret) => {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64(payload);
  const sig = crypto.createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
};
const jwtSecret = crypto.randomBytes(32).toString("hex");
const pgPass = crypto.randomBytes(24).toString("hex");
const iat = Math.floor(Date.now() / 1000);
const exp = iat + 60 * 60 * 24 * 365 * 10;
console.log("POSTGRES_PASSWORD=" + pgPass);
console.log("JWT_SECRET=" + jwtSecret);
console.log("ANON_KEY=" + sign({ role: "anon", iss: "supabase", iat, exp }, jwtSecret));
console.log("SERVICE_ROLE_KEY=" + sign({ role: "service_role", iss: "supabase", iat, exp }, jwtSecret));
'
```

## Despliegue seguro en 4 pasos

1. **Sube esta configuración a GitHub (sin `.env`)**
   - `.gitignore` bloquea cualquier `.env` real; solo se versiona `.env.example`.
2. **Configura las variables secretas en tu panel de contenedores (Coolify / Railway / VPS)**
   - Define `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY` y `SERVICE_ROLE_KEY` generados arriba.
   - Define tu dominio público real con HTTPS en `SUPABASE_PUBLIC_URL=https://supabase.tu-dominio.com` y `SITE_URL=https://smith-solutions-ecommerce.pages.dev`.
   - Configura `GOOGLE_OAUTH_CLIENT_ID` y `GOOGLE_OAUTH_CLIENT_SECRET`.
3. **Agrega el Callback en Google Cloud Console**
   - En **Credenciales → Cliente OAuth Web → URIs de redirección autorizados**, añade:
     `https://supabase.tu-dominio.com/auth/v1/callback`
4. **Conecta tu Frontend y Backend en Cloudflare Pages / Express**
   - Variables **públicas** de cliente (`VITE_*`):
     - `VITE_SUPABASE_URL=https://supabase.tu-dominio.com`
     - `VITE_SUPABASE_ANON_KEY=<ANON_KEY_FIRMADO>`
   - Variables **exclusivas de servidor** en Cloudflare Pages / Express (NUNCA usar prefijo `VITE_`):
     - `SUPABASE_URL=https://supabase.tu-dominio.com`
     - `SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY_FIRMADO>`

## Cómo opera el Switch automático en la app
- **Login principal:** Usa Firebase Authentication (con soporte same-origin `/__/auth/handler` mediante `VITE_USE_SAME_ORIGIN_AUTH=true`).
- **Failover automático:** Si Firebase falla por error de red/caída de servicio y `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` están configurados, el sistema conmuta a `@supabase/supabase-js` con flujo **OAuth PKCE**.
- **Espejo sincronizado en backend:** Cuando `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` están configurados en Cloudflare Pages o Express, `/api/auth/sync-backup` sincroniza cuentas verificadas hacia `public.synced_users` (protegida por RLS).
