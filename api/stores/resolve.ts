import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  extractStoreSlugFromRequest,
  resolveActiveStoreServer,
} from '../../lib/storefrontSeoServer';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, found: false, error: 'Method Not Allowed' });
  }

  try {
    const rawSlug = typeof req.query.slug === 'string' ? req.query.slug : '';
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    const candidateSlug =
      rawSlug.trim() ||
      extractStoreSlugFromRequest(
        req.url || '/api/stores/resolve',
        req.query as Record<string, unknown>,
        hostHeader
      ) ||
      '';

    const host = hostHeader || 'sistema-de-gestion-para-negocios.vercel.app';
    const proto = String(
      req.headers['x-forwarded-proto'] || (host.includes('localhost') ? 'http' : 'https')
    )
      .split(',')[0]
      .trim();
    const baseOrigin = `${proto}://${host}`;

    if (!candidateSlug) {
      return res.status(400).json({ ok: false, found: false, error: 'Slug de tienda requerido.' });
    }

    const store = await resolveActiveStoreServer(candidateSlug);
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({
      ok: true,
      found: Boolean(store),
      tlsCertified: proto === 'https' || host.includes('.run.app') || host.includes('.vercel.app'),
      canonicalUrl: store ? `${baseOrigin}/@${store.slug}` : `${baseOrigin}/@${candidateSlug}`,
      catalogUrl: store
        ? `${baseOrigin}/catalogo/@${store.slug}`
        : `${baseOrigin}/catalogo/@${candidateSlug}`,
      store,
    });
  } catch (err) {
    console.error('Vercel /api/stores/resolve error:', err);
    return res.status(500).json({
      ok: false,
      found: false,
      error: 'Error interno al resolver tienda pública.',
    });
  }
}
