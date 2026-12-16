import {
  extractStoreSlugFromRequest,
  injectStorefrontSeoIntoHtml,
  listActiveStoresForSitemap,
  resolveActiveStoreServer,
} from '../lib/storefrontSeoServer';
import { inspectEdgeRequestSecurity } from '../lib/securityShieldServer';
import {
  CloudflarePagesContext,
  syncCloudflareEnvToProcess,
  withCloudflareSecurityHeaders,
} from './_cfTypes';

const FIREBASE_AUTH_PROXY_ORIGIN = 'https://banded-avatar-w7cvm.firebaseapp.com';
const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|css|map|png|jpg|jpeg|svg|gif|webp|ico|woff2?|ttf|eot|pdf|json|webmanifest|txt|xml)$/i;

export async function onRequest(context: CloudflarePagesContext): Promise<Response> {
  syncCloudflareEnvToProcess(context.env);

  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;
  const clientIp = (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    'unknown'
  )
    .split(',')[0]
    .trim();

  const edgeCheck = inspectEdgeRequestSecurity({
    path: pathname,
    rawUrl: `${url.pathname}${url.search}`,
    method: request.method.toUpperCase(),
    ip: clientIp,
    userAgent: request.headers.get('user-agent') || '',
    origin: request.headers.get('origin') || undefined,
    referer: request.headers.get('referer') || undefined,
  });

  if (!edgeCheck.allowed) {
    const extraHeaders = new Headers({
      'Content-Type': edgeCheck.plainText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    });
    if (edgeCheck.retryAfterSeconds) {
      extraHeaders.set('Retry-After', String(edgeCheck.retryAfterSeconds));
    }
    return withCloudflareSecurityHeaders(
      new Response(
        edgeCheck.plainText
          ? edgeCheck.error || 'Forbidden'
          : JSON.stringify({ ok: false, error: edgeCheck.error || 'Forbidden' }),
        { status: edgeCheck.status || 403, headers: extraHeaders }
      ),
      true
    );
  }

  // 1. Proxy Firebase Auth same-origin routes (/__/auth/* and /__/firebase/*)
  if (pathname.startsWith('/__/auth/') || pathname.startsWith('/__/firebase/')) {
    const upstreamUrl = `${FIREBASE_AUTH_PROXY_ORIGIN}${pathname}${url.search}`;
    const proxyHeaders = new Headers(request.headers);
    proxyHeaders.delete('host');
    const upstreamResp = await fetch(upstreamUrl, {
      method: request.method,
      headers: proxyHeaders,
      body:
        request.method !== 'GET' && request.method !== 'HEAD' ? request.body : undefined,
      redirect: 'manual',
    });
    return withCloudflareSecurityHeaders(upstreamResp);
  }

  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host;
  const proto = (
    request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '')
  )
    .split(',')[0]
    .trim();
  const baseOrigin = `${proto}://${host}`;

  // 2. Dynamic robots.txt
  if (pathname === '/robots.txt' && request.method === 'GET') {
    const robotsBody = `# Robots.txt — Smith Solutions E-Commerce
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

Sitemap: ${baseOrigin}/sitemap.xml
`;
    return withCloudflareSecurityHeaders(
      new Response(robotsBody, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    );
  }

  // 3. Dynamic sitemap.xml with live active stores
  if (pathname === '/sitemap.xml' && request.method === 'GET') {
    const today = new Date().toISOString().split('T')[0];
    const staticRoutes = [
      { path: '/', priority: '1.0', changefreq: 'daily' },
      { path: '/tiendas', priority: '0.95', changefreq: 'daily' },
      { path: '/mi-tienda', priority: '0.9', changefreq: 'weekly' },
      { path: '/almacen', priority: '0.9', changefreq: 'daily' },
      { path: '/pos', priority: '0.9', changefreq: 'daily' },
      { path: '/fiados', priority: '0.8', changefreq: 'weekly' },
      { path: '/caja', priority: '0.8', changefreq: 'daily' },
      { path: '/rentabilidad', priority: '0.85', changefreq: 'daily' },
    ];
    const activeStores = await listActiveStoresForSitemap().catch(() => []);
    const storeRoutes = activeStores.flatMap((s) => [
      { path: `/@${s.slug}`, priority: '0.9', changefreq: 'daily' },
      { path: `/catalogo/@${s.slug}`, priority: '0.9', changefreq: 'daily' },
    ]);
    const urlsXml = [...staticRoutes, ...storeRoutes]
      .map(
        (r) => `  <url>
    <loc>${baseOrigin}${r.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${r.changefreq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`
      )
      .join('\n');

    return withCloudflareSecurityHeaders(
      new Response(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>`,
        {
          status: 200,
          headers: { 'Content-Type': 'application/xml; charset=utf-8' },
        }
      )
    );
  }

  // 4. Static assets check
  const assetResp = await env.ASSETS.fetch(request);
  const isRootOrHtml = pathname === '/' || pathname === '/index.html';
  if (assetResp.status !== 404 && !isRootOrHtml && !pathname.endsWith('/404.html')) {
    return withCloudflareSecurityHeaders(assetResp);
  }

  if (assetResp.status === 404 && STATIC_ASSET_EXT_RE.test(pathname)) {
    return withCloudflareSecurityHeaders(assetResp);
  }

  // 5. SPA Fallback (200 OK) + Dynamic Per-Store OpenGraph SEO Injection (/@tienda, /catalogo/@tienda)
  const indexResp = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin)));
  const indexHtml = await indexResp.text();

  const queryObj: Record<string, unknown> = {};
  url.searchParams.forEach((v, k) => {
    queryObj[k] = v;
  });
  const storeSlug = extractStoreSlugFromRequest(pathname, queryObj, host);

  if (storeSlug) {
    const resolvedStore = await resolveActiveStoreServer(storeSlug).catch(() => null);
    if (resolvedStore) {
      const isCatalogOnly = pathname.startsWith('/catalogo/');
      const personalizedHtml = injectStorefrontSeoIntoHtml(
        indexHtml,
        resolvedStore,
        baseOrigin,
        isCatalogOnly
      );
      return withCloudflareSecurityHeaders(
        new Response(personalizedHtml, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
          },
        })
      );
    }
  }

  const isPrivateAdminPath =
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/superadmin' ||
    pathname.startsWith('/superadmin/');

  return withCloudflareSecurityHeaders(
    new Response(indexHtml, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      },
    }),
    isPrivateAdminPath
  );
}
