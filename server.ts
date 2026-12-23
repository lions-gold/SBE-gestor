import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getCachedOrLiveBCVData } from './lib/bcvServer';
import { buildProductionReadinessReport } from './lib/healthServer';
import {
  AdminEmailDispatchPayload,
  handleAdminEmailDispatch,
} from './lib/adminEmailServer';
import {
  handleVectorCampaignDraft,
  handleVectorChat,
  handleVectorTTS,
  VectorCampaignDraftPayload,
  VectorChatPayload,
  VectorTTSPayload,
} from './lib/vectorServer';
import {
  handlePaymentProofNotification,
  PaymentProofNotifyPayload,
} from './lib/paymentNotifyServer';
import {
  handleStoreEmailDispatch,
  handleVerifySmtpConnection,
  StoreEmailDispatchPayload,
  VerifySmtpPayload,
} from './lib/storeEmailServer';
import {
  ensurePendingReminderSchedulerStarted,
  handlePendingNotificationComplete,
  handlePendingNotificationSend,
  handlePendingNotificationSync,
  PendingReminderCompletePayload,
  PendingReminderSendPayload,
  PendingReminderSyncPayload,
} from './lib/pendingReminderServer';
import {
  AuthBackupSyncPayload,
  handleAuthBackupSync,
} from './lib/authSyncServer';
import {
  handleOpenSourceGoogleCallback,
  handleOpenSourceGoogleStart,
  handleOpenSourceLogout,
  handleOpenSourceSession,
} from './lib/openSourceAuthServer';
import {
  applyAntiScanAndBotShield,
  issueAntiBotChallenge,
  verifyAntiBotChallenge,
} from './lib/securityShieldServer';
import {
  extractStoreSlugFromRequest,
  injectStorefrontSeoIntoHtml,
  isSharedHostingOrLocalHostServer,
  listActiveStoresForSitemap,
  resolveActiveStoreServer,
  resolveStoreByCustomDomainServer,
} from './lib/storefrontSeoServer';
import {
  CourierQuoteInput,
  handleBillingWebhookConciliation,
  handleCourierQuoteRequest,
  handleDispatchStoreWebhookTest,
  handleVerifyCustomDomain,
  VerifyCustomDomainPayload,
  WebhookTestPayload,
} from './lib/saasPlatformExtensionsServer';
import {
  handleServeProductMedia,
  handleUploadProductMedia,
  MAX_SERVER_VIDEO_BYTES,
} from './lib/mediaUploadServer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '1mb' }));
app.use(applyAntiScanAndBotShield);

// Authenticated product image/video upload & HTTP Range streaming
app.post(
  '/api/stores/upload-media',
  express.raw({
    type: [
      'video/mp4',
      'video/webm',
      'video/quicktime',
      'video/x-m4v',
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'application/octet-stream',
    ],
    limit: MAX_SERVER_VIDEO_BYTES + 1024 * 1024,
  }),
  async (req, res) => {
    await handleUploadProductMedia(req, res);
  }
);
app.get('/api/media/:fileName', (req, res) => {
  handleServeProductMedia(req, res);
});
app.head('/api/media/:fileName', (req, res) => {
  handleServeProductMedia(req, res);
});

// Force HTTPS in production / proxy environments & add security headers
app.use((req, res, next) => {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const host = req.headers.host;
  
  // Force HTTPS redirect if requested via plain HTTP (excluding local dev)
  if (
    forwardedProto === 'http' &&
    host &&
    !host.includes('localhost') &&
    !host.includes('127.0.0.1')
  ) {
    return res.redirect(301, `https://${host}${req.originalUrl || req.url}`);
  }

  // Security headers, HSTS & Google Auth Popup compatibility across Safari/Mac/iOS/Android
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});

// Production readiness diagnostics endpoint (boolean-only, shared with Cloudflare Pages Functions)
app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json(buildProductionReadinessReport('express-node'));
});

// Real-time official BCV & Binance P2P Express API proxy route (shared with Cloudflare Pages Functions)
app.get('/api/bcv', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const latest = await getCachedOrLiveBCVData(forceRefresh);
    if (forceRefresh) {
      res.setHeader('Cache-Control', 'no-store');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=60');
    }
    return res.json(latest);
  } catch (err) {
    console.error('Server /api/bcv error:', err);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar la tasa oficial BCV y Binance P2P.',
    });
  }
});

// Super Admin Individual & Collective Email Dispatch Endpoint (shared with Cloudflare Pages Functions)
app.post('/api/admin/send-email', async (req, res) => {
  try {
    const result = await handleAdminEmailDispatch(
      (req.body || {}) as AdminEmailDispatchPayload,
      req.headers.authorization
    );
    const { statusCode, ...body } = result;
    return res.status(statusCode).json(body);
  } catch (err) {
    console.error('Server /api/admin/send-email error:', err);
    return res.status(500).json({
      ok: false,
      error: 'Error interno al procesar envío de correo administrativo.',
    });
  }
});

// Vector AI Commercial Assistant Chat Endpoint (Gemini server-side)
app.post('/api/vector/chat', async (req, res) => {
  try {
    const result = await handleVectorChat(
      (req.body || {}) as VectorChatPayload,
      req.headers.authorization
    );
    return res.json(result);
  } catch (err) {
    console.error('Server /api/vector/chat error:', err);
    return res.json({ ok: false, fallbackRequired: true });
  }
});

// Vector Admin-Only AI Campaign A/B Drafting Endpoint
app.post('/api/vector/campaign-draft', async (req, res) => {
  try {
    const result = await handleVectorCampaignDraft(
      (req.body || {}) as VectorCampaignDraftPayload,
      req.headers.authorization
    );
    if (result && 'status' in result && result.status === 403) {
      return res.status(403).json(result);
    }
    return res.json(result);
  } catch (err) {
    console.error('Server /api/vector/campaign-draft error:', err);
    return res.json({ ok: false, fallbackRequired: true });
  }
});

// Vector Natural HD Voice TTS Endpoint (Gemini 3.8 Flash Lite TTS server-side)
app.post('/api/vector/tts', async (req, res) => {
  try {
    const result = await handleVectorTTS((req.body || {}) as VectorTTSPayload);
    return res.json(result);
  } catch (err) {
    console.error('Server /api/vector/tts error:', err);
    return res.json({ ok: false, fallbackRequired: true });
  }
});

// Subscription Payment Proof Email & WhatsApp Dispatch Endpoint
app.post('/api/payments/notify-proof', async (req, res) => {
  try {
    const result = await handlePaymentProofNotification(
      (req.body || {}) as PaymentProofNotifyPayload,
      req.headers.authorization
    );
    if (result.status === 403) {
      return res.status(403).json(result);
    }
    return res.json(result);
  } catch (err) {
    console.error('Server /api/payments/notify-proof error:', err);
    return res.status(500).json({
      ok: false,
      emailSent: false,
      deliveryChannel: 'client_mailto',
      message: 'Error interno al procesar comprobante en servidor.',
    });
  }
});

// Per-Store Custom SMTP / Resend API Email Dispatch Endpoint (Stock Alerts & Sales Reports)
app.post('/api/stores/send-email', async (req, res) => {
  try {
    const result = await handleStoreEmailDispatch(
      (req.body || {}) as StoreEmailDispatchPayload,
      req.headers.authorization
    );
    if (result.status && result.status >= 400) {
      return res.status(result.status).json(result);
    }
    return res.json(result);
  } catch (err) {
    console.error('Server /api/stores/send-email error:', err);
    return res.status(500).json({
      ok: false,
      message: 'Error interno al enviar el correo desde el servidor.',
      error: err instanceof Error ? err.message : 'INTERNAL_ERROR',
    });
  }
});

// Real-Time SMTP Connection Ping / Credential Verification Endpoint
app.post('/api/stores/verify-smtp', async (req, res) => {
  try {
    const result = await handleVerifySmtpConnection(
      (req.body || {}) as VerifySmtpPayload,
      req.headers.authorization
    );
    if (result.status && result.status >= 400) {
      return res.status(result.status).json(result);
    }
    return res.json(result);
  } catch (err) {
    console.error('Server /api/stores/verify-smtp error:', err);
    return res.status(500).json({
      ok: false,
      message: 'Error interno al verificar la conexión SMTP en el servidor.',
      error: err instanceof Error ? err.message : 'INTERNAL_ERROR',
    });
  }
});

// Per-Store Persistent Pending Notification Email Routes (Until Completed)
app.post('/api/stores/pending-notifications/send', async (req, res) => {
  try {
    const result = await handlePendingNotificationSend(
      (req.body || {}) as PendingReminderSendPayload,
      req.headers.authorization
    );
    if (result.status && result.status >= 400 && result.status !== 400) {
      return res.status(result.status).json(result);
    }
    return res.json(result);
  } catch (err) {
    console.error('Server /api/stores/pending-notifications/send error:', err);
    return res.status(500).json({
      ok: false,
      message: 'Error interno al despachar recordatorio persistente por correo.',
    });
  }
});

app.post('/api/stores/pending-notifications/sync', async (req, res) => {
  try {
    const result = await handlePendingNotificationSync(
      (req.body || {}) as PendingReminderSyncPayload,
      req.headers.authorization
    );
    if (result.status && result.status >= 400) {
      return res.status(result.status).json(result);
    }
    return res.json(result);
  } catch (err) {
    console.error('Server /api/stores/pending-notifications/sync error:', err);
    return res.status(500).json({
      ok: false,
      registeredCount: 0,
      message: 'Error interno al sincronizar cola de recordatorios.',
    });
  }
});

app.post('/api/stores/pending-notifications/complete', async (req, res) => {
  try {
    const result = await handlePendingNotificationComplete(
      (req.body || {}) as PendingReminderCompletePayload,
      req.headers.authorization
    );
    if (result.status && result.status >= 400) {
      return res.status(result.status).json(result);
    }
    return res.json(result);
  } catch (err) {
    console.error('Server /api/stores/pending-notifications/complete error:', err);
    return res.status(500).json({ ok: false, cancelledCount: 0 });
  }
});

// Self-Hosted Supabase User Directory Sync (Mirrors verified Firebase accounts server-side)
app.post('/api/auth/sync-backup', async (req, res) => {
  try {
    const result = await handleAuthBackupSync(
      req.headers.authorization,
      (req.body || {}) as AuthBackupSyncPayload
    );
    return res.status(result.statusCode).json(result.body);
  } catch (err) {
    console.error('Server /api/auth/sync-backup error:', err);
    return res.status(500).json({
      ok: false,
      message: 'Error interno al sincronizar respaldo Supabase.',
    });
  }
});

// Open-Source Google OAuth 2.0 PKCE + HTTP-only Session Routes (/api/auth/*)
app.get('/api/auth/google', (req, res) => {
  handleOpenSourceGoogleStart(req, res);
});

app.get('/api/auth/callback/google', async (req, res) => {
  try {
    await handleOpenSourceGoogleCallback(req, res);
  } catch (err) {
    console.error('Server /api/auth/callback/google error:', err);
    res.redirect('/?auth_error=Error+al+procesar+OAuth+Open+Source');
  }
});

app.get('/api/auth/session', (req, res) => {
  handleOpenSourceSession(req, res);
});

app.post('/api/auth/logout', (req, res) => {
  handleOpenSourceLogout(req, res);
});

// Anti-Bot HMAC Verification Endpoints
app.get('/api/security/bot-challenge', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const challenge = issueAntiBotChallenge();
  return res.json({ ok: true, ...challenge });
});

app.post('/api/security/verify-human', (req, res) => {
  const { token, answer } = (req.body || {}) as {
    token?: string;
    answer?: string | number;
  };
  const verification = verifyAntiBotChallenge(token || '', answer ?? '');
  if (!verification.valid) {
    return res.status(400).json({
      ok: false,
      error: verification.reason || 'Verificación humana incorrecta.',
    });
  }
  return res.json({ ok: true });
});

// Custom Domain DNS Verification, Signed Webhooks Test, Courier Quotes & Billing Webhook
app.post('/api/stores/verify-domain', async (req, res) => {
  try {
    const result = await handleVerifyCustomDomain(
      (req.body || {}) as VerifyCustomDomainPayload,
      req.headers.authorization
    );
    return res.status(result.status).json(result);
  } catch (err) {
    console.error('Server /api/stores/verify-domain error:', err);
    return res.status(500).json({
      ok: false,
      verified: false,
      message: 'Error interno al verificar DNS del dominio personalizado.',
    });
  }
});

app.post('/api/stores/webhooks/test', async (req, res) => {
  try {
    const result = await handleDispatchStoreWebhookTest(
      (req.body || {}) as WebhookTestPayload,
      req.headers.authorization
    );
    return res.status(result.status).json(result);
  } catch (err) {
    console.error('Server /api/stores/webhooks/test error:', err);
    return res.status(500).json({
      ok: false,
      message: 'Error interno al enviar prueba de webhook.',
    });
  }
});

app.post('/api/stores/courier-quote', async (req, res) => {
  try {
    const result = await handleCourierQuoteRequest((req.body || {}) as CourierQuoteInput);
    return res.status(result.status).json(result);
  } catch (err) {
    console.error('Server /api/stores/courier-quote error:', err);
    return res.status(500).json({
      ok: false,
      message: 'Error interno al calcular tarifa de courier.',
    });
  }
});

app.post('/api/billing/webhook', async (req, res) => {
  try {
    const rawBody = JSON.stringify(req.body || {});
    const sig = String(
      req.headers['x-smith-billing-signature'] || req.headers['x-webhook-signature'] || ''
    );
    const result = await handleBillingWebhookConciliation(rawBody, sig);
    return res.status(result.status).json(result);
  } catch (err) {
    console.error('Server /api/billing/webhook error:', err);
    return res.status(500).json({
      ok: false,
      conciliated: false,
      message: 'Error interno al conciliar webhook de facturación.',
    });
  }
});

// Storefront Subdomain / Slug / Custom Domain TLS & Active-Store Resolution Endpoint
app.get('/api/stores/resolve', async (req, res) => {
  const rawSlug =
    typeof req.query.slug === 'string' ? req.query.slug : '';
  const host = req.headers.host || 'ais-pre-hdtyonewfttsukmm6b3ynl-909389987801.us-east1.run.app';
  const proto = String(
    req.headers['x-forwarded-proto'] ||
      (host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https')
  )
    .split(',')[0]
    .trim();
  const baseOrigin = `${proto}://${host}`;

  const customDomainStore = !rawSlug.trim() ? await resolveStoreByCustomDomainServer(host) : null;
  const candidateSlug =
    rawSlug.trim() ||
    customDomainStore?.slug ||
    extractStoreSlugFromRequest(
      req.path,
      req.query as Record<string, unknown>,
      host
    ) ||
    '';

  if (!candidateSlug) {
    return res.status(400).json({ ok: false, found: false, error: 'Slug de tienda requerido.' });
  }

  const store = customDomainStore || (await resolveActiveStoreServer(candidateSlug));
  res.setHeader('Cache-Control', 'public, max-age=30');
  return res.json({
    ok: true,
    found: Boolean(store),
    tlsCertified: proto === 'https' || isSharedHostingOrLocalHostServer(host),
    canonicalUrl: store ? `${baseOrigin}/@${store.slug}` : `${baseOrigin}/@${candidateSlug}`,
    catalogUrl: store
      ? `${baseOrigin}/catalogo/@${store.slug}`
      : `${baseOrigin}/catalogo/@${candidateSlug}`,
    store,
  });
});

// Explicit JSON 404 for unknown API routes
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'Endpoint no encontrado en Smith Solutions E-Commerce API' });
});

// Same-origin Firebase Auth proxy for multi-platform Node/Express deployments (Render, Railway, Cloud Run, Fly.io)
const FIREBASE_AUTH_PROXY_ORIGIN = 'https://banded-avatar-w7cvm.firebaseapp.com';
app.all(['/__/auth/*', '/__/firebase/*'], async (req, res) => {
  try {
    const targetUrl = `${FIREBASE_AUTH_PROXY_ORIGIN}${req.originalUrl}`;
    const headers = new Headers();
    for (const [key, val] of Object.entries(req.headers)) {
      const lower = key.toLowerCase();
      if (lower === 'host' || lower === 'connection' || lower === 'content-length') continue;
      if (typeof val === 'string') headers.set(key, val);
    }
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      redirect: 'manual',
    });
    res.status(upstream.status);
    upstream.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (lower === 'content-encoding' || lower === 'transfer-encoding') return;
      res.setHeader(key, value);
    });
    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.send(buf);
  } catch (err) {
    console.error('Firebase auth proxy error:', err);
    return res.status(502).send('Bad Gateway');
  }
});

// Serve dynamic robots.txt with canonical origin (SEO friendly + Anti-Scraper)
app.get('/robots.txt', (req, res) => {
  const host = req.headers.host || 'ais-pre-hdtyonewfttsukmm6b3ynl-909389987801.us-east1.run.app';
  const proto = String(
    req.headers['x-forwarded-proto'] ||
      (host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https')
  )
    .split(',')[0]
    .trim();
  const baseUrl = `${proto}://${host}`;
  res.type('text/plain').send(
`# Robots.txt — Smith Solutions E-Commerce
# Optimizado para SEO en Google/Bing/Redes Sociales + bloqueo de bots agresivos y escáneres

User-agent: Googlebot
Allow: /

User-agent: Bingbot
Allow: /

User-agent: WhatsApp
Allow: /

User-agent: Twitterbot
Allow: /

User-agent: facebookexternalhit
Allow: /

User-agent: AhrefsBot
Disallow: /

User-agent: SemrushBot
Disallow: /

User-agent: MJ12bot
Disallow: /

User-agent: DotBot
Disallow: /

User-agent: BLEXBot
Disallow: /

User-agent: Bytespider
Disallow: /

User-agent: *
Allow: /
Allow: /tiendas
Allow: /tienda/
Allow: /catalogo/
Allow: /@
Allow: /mi-tienda
Allow: /almacen
Allow: /pos
Allow: /fiados
Allow: /caja
Allow: /rentabilidad

Disallow: /api/
Disallow: /admin
Disallow: /superadmin
Disallow: /404
Disallow: /.env
Disallow: /.git
Disallow: /firebase-applet-config.json

Sitemap: ${baseUrl}/sitemap.xml
`
  );
});

// Serve dynamic sitemap.xml with live origin, current date, and all active store URLs
app.get('/sitemap.xml', async (req, res) => {
  const host = req.headers.host || 'ais-pre-hdtyonewfttsukmm6b3ynl-909389987801.us-east1.run.app';
  const proto = String(
    req.headers['x-forwarded-proto'] ||
      (host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https')
  )
    .split(',')[0]
    .trim();
  const baseUrl = `${proto}://${host}`;
  const today = new Date().toISOString().split('T')[0];

  const routes = [
    { path: '/', priority: '1.0', changefreq: 'daily' },
    { path: '/tiendas', priority: '0.95', changefreq: 'daily' },
    { path: '/mi-tienda', priority: '0.9', changefreq: 'weekly' },
    { path: '/almacen', priority: '0.9', changefreq: 'daily' },
    { path: '/pos', priority: '0.9', changefreq: 'daily' },
    { path: '/fiados', priority: '0.8', changefreq: 'weekly' },
    { path: '/caja', priority: '0.8', changefreq: 'daily' },
    { path: '/rentabilidad', priority: '0.85', changefreq: 'daily' },
  ];

  const activeStores = await listActiveStoresForSitemap();
  const storeRoutes = activeStores.flatMap((s) => [
    {
      path: `/@${s.slug}`,
      priority: '0.9',
      changefreq: 'daily',
    },
    {
      path: `/catalogo/@${s.slug}`,
      priority: '0.9',
      changefreq: 'daily',
    },
  ]);

  const urlsXml = [...routes, ...storeRoutes]
    .map(
      (r) => `  <url>
    <loc>${baseUrl}${r.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${r.changefreq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`
    )
    .join('\n');

  res.type('application/xml').send(
`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlsXml}
</urlset>`
  );
});

async function startServer() {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    const distIndexHtml = fs.existsSync(path.join(distDir, 'index.html'))
      ? fs.readFileSync(path.join(distDir, 'index.html'), 'utf8')
      : '';

    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', async (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      const host = req.headers.host || 'ais-pre-hdtyonewfttsukmm6b3ynl-909389987801.us-east1.run.app';
      const proto = String(
        req.headers['x-forwarded-proto'] ||
          (host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https')
      )
        .split(',')[0]
        .trim();
      const baseOrigin = `${proto}://${host}`;
      const customDomainStore = await resolveStoreByCustomDomainServer(host);
      const storeSlug =
        customDomainStore?.slug ||
        extractStoreSlugFromRequest(
          req.path,
          req.query as Record<string, unknown>,
          host
        );
      if (storeSlug && distIndexHtml) {
        const resolvedStore = customDomainStore || (await resolveActiveStoreServer(storeSlug));
        if (resolvedStore) {
          const isCatalogOnly = req.path.startsWith('/catalogo/');
          const personalizedHtml = injectStorefrontSeoIntoHtml(
            distIndexHtml,
            resolvedStore,
            baseOrigin,
            isCatalogOnly
          );
          return res.type('text/html').send(personalizedHtml);
        }
      }
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: {
          server: httpServer,
        },
        watch: null,
      },
      appType: 'spa',
    });

    // Inject per-store OpenGraph & Canonical tags on direct storefront links in dev mode too
    app.use(async (req, res, next) => {
      if (
        req.method !== 'GET' ||
        req.path.startsWith('/api/') ||
        req.path.startsWith('/@vite') ||
        req.path.startsWith('/@fs') ||
        req.path.startsWith('/@id/') ||
        req.path.startsWith('/@react-refresh') ||
        req.path.includes('.')
      ) {
        return next();
      }
      const accept = String(req.headers.accept || '');
      if (!accept.includes('text/html') && accept !== '*/*' && accept !== '') {
        return next();
      }
      const host = req.headers.host || `localhost:${PORT}`;
      const storeSlug = extractStoreSlugFromRequest(
        req.path,
        req.query as Record<string, unknown>,
        host
      );
      if (!storeSlug) return next();

      try {
        const resolvedStore = await resolveActiveStoreServer(storeSlug);
        if (!resolvedStore) return next();

        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const proto = String(
          req.headers['x-forwarded-proto'] ||
            (host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https')
        )
          .split(',')[0]
          .trim();
        const isCatalogOnly = req.path.startsWith('/catalogo/');
        const personalized = injectStorefrontSeoIntoHtml(
          transformed,
          resolvedStore,
          `${proto}://${host}`,
          isCatalogOnly
        );
        res.status(200).setHeader('Content-Type', 'text/html');
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(personalized);
      } catch {
        return next();
      }
    });

    app.use(vite.middlewares);
  }

  ensurePendingReminderSchedulerStarted();
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, closing HTTP server gracefully...`);
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer();
