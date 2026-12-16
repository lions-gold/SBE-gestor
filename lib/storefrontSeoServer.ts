import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import firebaseConfig from '../firebase-applet-config.json';

function getSafeDirname(): string {
  try {
    if (typeof import.meta !== 'undefined' && typeof import.meta.url === 'string' && import.meta.url) {
      return path.dirname(fileURLToPath(import.meta.url));
    }
  } catch {
    // bundled worker runtime without file URL
  }
  return '.';
}

interface FirebaseServerCfg {
  projectId?: string;
  firestoreDatabaseId?: string;
  apiKey?: string;
}

let cachedFirebaseCfg: FirebaseServerCfg | null = null;

function getFirebaseServerCfg(): FirebaseServerCfg {
  if (cachedFirebaseCfg) return cachedFirebaseCfg;

  let fileCfg: FirebaseServerCfg = {
    projectId: typeof firebaseConfig?.projectId === 'string' ? firebaseConfig.projectId : undefined,
    firestoreDatabaseId:
      typeof firebaseConfig?.firestoreDatabaseId === 'string'
        ? firebaseConfig.firestoreDatabaseId
        : undefined,
    apiKey: typeof firebaseConfig?.apiKey === 'string' ? firebaseConfig.apiKey : undefined,
  };

  if (!fileCfg.projectId || !fileCfg.firestoreDatabaseId) {
    const baseDir = getSafeDirname();
    const candidatePaths = [
      path.resolve(baseDir, '..', 'firebase-applet-config.json'),
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(baseDir, 'firebase-applet-config.json'),
    ];
    for (const cfgPath of candidatePaths) {
      try {
        if (fs.existsSync(cfgPath)) {
          const raw = fs.readFileSync(cfgPath, 'utf8');
          fileCfg = JSON.parse(raw) as FirebaseServerCfg;
          break;
        }
      } catch {
        // try next path
      }
    }
  }

  cachedFirebaseCfg = {
    projectId:
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      fileCfg.projectId,
    firestoreDatabaseId:
      process.env.FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
      fileCfg.firestoreDatabaseId,
    apiKey:
      process.env.FIREBASE_API_KEY?.trim() ||
      process.env.VITE_FIREBASE_API_KEY?.trim() ||
      fileCfg.apiKey,
  };
  return cachedFirebaseCfg;
}

export interface ResolvedPublicStore {
  id: string;
  slug: string;
  ownerUid?: string;
  storeName: string;
  registeredOwnerName?: string;
  rif?: string;
  logoUrl?: string;
  bannerUrl?: string;
  businessWhatsapp?: string;
  category?: string;
  description?: string;
  physicalAddress?: string;
  businessHours?: string;
  socialLinks?: Record<string, string>;
  status: 'active';
  subscriptionPriceUSD?: number;
  nationalShippingEnabled?: boolean;
  nationalCouriers?: string;
  localDeliveryEnabled?: boolean;
  localDeliveryFeeUSD?: number;
  localDeliveryZone?: string;
  pickupEnabled?: boolean;
  clothingSizesEnabled?: boolean;
  defaultClothingSizes?: string[];
  referralCode?: string;
  planTier?: string;
  customDomain?: string;
  customDomainVerified?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

interface StoreCacheEntry {
  store: ResolvedPublicStore | null;
  expiresAt: number;
}

const storeResolveCache = new Map<string, StoreCacheEntry>();
let activeStoreListCache: { stores: ResolvedPublicStore[]; expiresAt: number } | null = null;
const CACHE_TTL_MS = 60 * 1000;

export function normalizeSlugServer(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function isSharedHostingOrLocalHostServer(hostname: string): boolean {
  const host = (hostname || '').toLowerCase().split(':')[0];
  return (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.local') ||
    host.endsWith('.run.app') ||
    host.endsWith('.web.app') ||
    host.endsWith('.firebaseapp.com') ||
    host.endsWith('.github.io') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.workers.dev') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.onrender.com') ||
    host.endsWith('.up.railway.app') ||
    host.endsWith('.fly.dev') ||
    host.endsWith('.koyeb.app') ||
    host.endsWith('.zeabur.app')
  );
}

const RESERVED_PATHS = new Set([
  'admin',
  'superadmin',
  'api',
  'app',
  'www',
  'mail',
  'ftp',
  'tiendas',
  'tienda',
  'mi-tienda',
  'almacen',
  'inventario',
  'pos',
  'punto-de-venta',
  'fiados',
  'cobranzas',
  'caja',
  'cierre',
  'fiscalidad',
  'rentabilidad',
  'kpis',
  'ventas',
  'inicio',
  'marketplace',
  'catalogo',
  'registro-tienda',
  'suscripcion',
  '404',
  'robots',
  'sitemap',
]);

export function extractStoreSlugFromRequest(
  pathname: string,
  query: Record<string, unknown>,
  hostname: string
): string | null {
  const queryCandidate =
    typeof query?.tienda === 'string'
      ? query.tienda
      : typeof query?.store === 'string'
        ? query.store
        : '';
  if (queryCandidate) {
    const clean = normalizeSlugServer(queryCandidate.replace(/^@+/, ''));
    if (clean && clean.length >= 2 && !RESERVED_PATHS.has(clean)) {
      return clean;
    }
  }

  let decodedPath = pathname || '/';
  try {
    decodedPath = decodeURIComponent(decodedPath);
  } catch {
    decodedPath = pathname || '/';
  }
  const cleanPath = decodedPath.replace(/\/+$/, '') || '/';
  if (cleanPath.startsWith('/@')) {
    const seg = cleanPath.slice(2).trim();
    if (seg && !seg.includes('/')) {
      const clean = normalizeSlugServer(seg);
      if (clean && clean.length >= 2) return clean;
    }
  }

  if (cleanPath.startsWith('/catalogo/')) {
    const seg = cleanPath.slice('/catalogo/'.length).replace(/^@+/, '').trim();
    if (seg && !seg.includes('/')) {
      const clean = normalizeSlugServer(seg);
      if (clean && clean.length >= 2) return clean;
    }
  }

  if (cleanPath.startsWith('/tienda/')) {
    const seg = cleanPath.slice('/tienda/'.length).replace(/^@+/, '').trim();
    if (seg && !seg.includes('/')) {
      const clean = normalizeSlugServer(seg);
      if (clean && clean.length >= 2) return clean;
    }
  }

  if (cleanPath.startsWith('/s/')) {
    const seg = cleanPath.slice('/s/'.length).replace(/^@+/, '').trim();
    if (seg && !seg.includes('/')) {
      const clean = normalizeSlugServer(seg);
      if (clean && clean.length >= 2) return clean;
    }
  }

  // Wildcard custom domain subdomain (e.g. boutique.midominio.com)
  if (hostname && !isSharedHostingOrLocalHostServer(hostname) && cleanPath === '/') {
    const cleanHost = hostname.toLowerCase().split(':')[0];
    const parts = cleanHost.split('.').filter(Boolean);
    if (parts.length >= 3 && parts[0] !== 'www') {
      const clean = normalizeSlugServer(parts[0]);
      if (clean && clean.length >= 2 && !RESERVED_PATHS.has(clean)) {
        return clean;
      }
    }
  }

  return null;
}

type FirestoreFieldMap = Record<string, Record<string, unknown>>;

function decodeFirestoreFields(fields?: FirestoreFieldMap): ResolvedPublicStore | null {
  if (!fields) return null;
  const str = (key: string): string => {
    const v = fields[key]?.stringValue;
    return typeof v === 'string' ? v : '';
  };
  const bool = (key: string): boolean => Boolean(fields[key]?.booleanValue);
  const num = (key: string): number | undefined => {
    const intV = fields[key]?.integerValue;
    if (intV !== undefined) {
      const n = Number(intV);
      return Number.isFinite(n) ? n : undefined;
    }
    const dblV = fields[key]?.doubleValue;
    if (typeof dblV === 'number' && Number.isFinite(dblV)) return dblV;
    return undefined;
  };
  const ts = (key: string): string | undefined => {
    const v = fields[key]?.timestampValue;
    return typeof v === 'string' ? v : undefined;
  };

  const status = str('status');
  const slug = str('slug');
  const storeName = str('storeName');
  if (!slug || !storeName || status !== 'active') return null;

  let socialLinks: Record<string, string> | undefined;
  const socialFields = (fields.socialLinks?.mapValue as { fields?: FirestoreFieldMap } | undefined)
    ?.fields;
  if (socialFields) {
    const parsedSocial: Record<string, string> = {};
    for (const [k, rawVal] of Object.entries(socialFields)) {
      if (typeof rawVal?.stringValue === 'string' && rawVal.stringValue.trim()) {
        parsedSocial[k] = rawVal.stringValue.trim();
      }
    }
    if (Object.keys(parsedSocial).length > 0) {
      socialLinks = parsedSocial;
    }
  }

  let defaultClothingSizes: string[] | undefined;
  const sizeValues = (
    fields.defaultClothingSizes?.arrayValue as { values?: Array<Record<string, unknown>> } | undefined
  )?.values;
  if (Array.isArray(sizeValues)) {
    const list = sizeValues
      .map((item) => (typeof item?.stringValue === 'string' ? item.stringValue : ''))
      .filter(Boolean);
    if (list.length > 0) {
      defaultClothingSizes = list;
    }
  }

  return {
    id: str('id') || slug,
    slug,
    ownerUid: str('ownerUid') || undefined,
    storeName,
    registeredOwnerName: str('registeredOwnerName') || storeName,
    rif: str('rif') || undefined,
    logoUrl: str('logoUrl') || undefined,
    bannerUrl: str('bannerUrl') || undefined,
    businessWhatsapp: str('businessWhatsapp') || '',
    category: str('category') || undefined,
    description: str('description') || undefined,
    physicalAddress: str('physicalAddress') || undefined,
    businessHours: str('businessHours') || undefined,
    socialLinks,
    status: 'active',
    subscriptionPriceUSD: num('subscriptionPriceUSD') ?? 25,
    nationalShippingEnabled: bool('nationalShippingEnabled'),
    nationalCouriers: str('nationalCouriers') || undefined,
    localDeliveryEnabled: bool('localDeliveryEnabled'),
    localDeliveryFeeUSD: num('localDeliveryFeeUSD'),
    localDeliveryZone: str('localDeliveryZone') || undefined,
    pickupEnabled: bool('pickupEnabled'),
    clothingSizesEnabled: fields.clothingSizesEnabled ? bool('clothingSizesEnabled') : undefined,
    defaultClothingSizes,
    referralCode: str('referralCode') || undefined,
    planTier: str('planTier') || undefined,
    customDomain: str('customDomain') || undefined,
    customDomainVerified: fields.customDomainVerified ? bool('customDomainVerified') : undefined,
    createdAt: ts('createdAt'),
    updatedAt: ts('updatedAt'),
  };
}

export async function resolveActiveStoreServer(
  slugOrId: string
): Promise<ResolvedPublicStore | null> {
  const clean = normalizeSlugServer((slugOrId || '').replace(/^@+/, ''));
  if (!clean) return null;

  const cached = storeResolveCache.get(clean);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.store;
  }

  const { projectId, firestoreDatabaseId, apiKey } = getFirebaseServerCfg();
  if (!projectId) return null;
  const dbId = firestoreDatabaseId || '(default)';

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(dbId)}/documents:runQuery${
      apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
    }`;

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'stores' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'active' },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'slug' },
                    op: 'EQUAL',
                    value: { stringValue: clean },
                  },
                },
              ],
            },
          },
          limit: 1,
        },
      }),
      signal: AbortSignal.timeout(3500),
    });

    if (!resp.ok) {
      return null;
    }

    const rows = (await resp.json()) as Array<{
      document?: { name?: string; fields?: FirestoreFieldMap };
    }>;

    const docItem = rows.find((r) => r.document?.fields);
    let parsed = decodeFirestoreFields(docItem?.document?.fields);

    // Fallback: direct document lookup by store ID if URL used store ID instead of slug
    if (!parsed && /^[a-zA-Z0-9_-]{4,128}$/.test(slugOrId.trim())) {
      try {
        const directUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          projectId
        )}/databases/${encodeURIComponent(dbId)}/documents/stores/${encodeURIComponent(
          slugOrId.trim()
        )}${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`;
        const directResp = await fetch(directUrl, { signal: AbortSignal.timeout(2500) });
        if (directResp.ok) {
          const directDoc = (await directResp.json()) as { fields?: FirestoreFieldMap };
          parsed = decodeFirestoreFields(directDoc?.fields);
        }
      } catch {
        // ignore direct ID fallback failure
      }
    }

    storeResolveCache.set(clean, {
      store: parsed,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return parsed;
  } catch {
    return null;
  }
}

export async function resolveStoreByCustomDomainServer(
  hostname: string
): Promise<ResolvedPublicStore | null> {
  const cleanHost = (hostname || '').toLowerCase().split(':')[0].replace(/\.+$/, '');
  if (!cleanHost || isSharedHostingOrLocalHostServer(cleanHost)) return null;

  const cacheKey = `domain:${cleanHost}`;
  const cached = storeResolveCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.store;
  }

  const { projectId, firestoreDatabaseId, apiKey } = getFirebaseServerCfg();
  if (!projectId) return null;
  const dbId = firestoreDatabaseId || '(default)';

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(dbId)}/documents:runQuery${
      apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
    }`;

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'stores' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'active' },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'customDomain' },
                    op: 'EQUAL',
                    value: { stringValue: cleanHost },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'customDomainVerified' },
                    op: 'EQUAL',
                    value: { booleanValue: true },
                  },
                },
              ],
            },
          },
          limit: 1,
        },
      }),
      signal: AbortSignal.timeout(3500),
    });

    if (!resp.ok) return null;
    const rows = (await resp.json()) as Array<{
      document?: { name?: string; fields?: FirestoreFieldMap };
    }>;
    const docItem = rows.find((r) => r.document?.fields);
    const parsed = decodeFirestoreFields(docItem?.document?.fields);
    storeResolveCache.set(cacheKey, {
      store: parsed,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return parsed;
  } catch {
    return null;
  }
}

export async function listActiveStoresForSitemap(): Promise<ResolvedPublicStore[]> {
  if (activeStoreListCache && activeStoreListCache.expiresAt > Date.now()) {
    return activeStoreListCache.stores;
  }

  const { projectId, firestoreDatabaseId, apiKey } = getFirebaseServerCfg();
  if (!projectId) return [];
  const dbId = firestoreDatabaseId || '(default)';

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(dbId)}/documents:runQuery${
      apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
    }`;

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'stores' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'active' },
            },
          },
          limit: 100,
        },
      }),
      signal: AbortSignal.timeout(3500),
    });

    if (!resp.ok) return [];

    const rows = (await resp.json()) as Array<{
      document?: { fields?: Record<string, Record<string, unknown>> };
    }>;

    const list: ResolvedPublicStore[] = [];
    for (const r of rows) {
      const store = decodeFirestoreFields(r.document?.fields);
      if (store) {
        list.push(store);
        storeResolveCache.set(normalizeSlugServer(store.slug), {
          store,
          expiresAt: Date.now() + CACHE_TTL_MS,
        });
      }
    }

    activeStoreListCache = {
      stores: list,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
    return list;
  } catch {
    return [];
  }
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function injectStorefrontSeoIntoHtml(
  html: string,
  store: ResolvedPublicStore,
  baseOrigin: string,
  isCatalogOnly: boolean = false
): string {
  const cleanSlug = normalizeSlugServer(store.slug) || store.id;
  const canonicalUrl = isCatalogOnly
    ? `${baseOrigin}/catalogo/@${cleanSlug}`
    : `${baseOrigin}/@${cleanSlug}`;
  const title = isCatalogOnly
    ? `${store.storeName} · Catálogo Online de Compra`
    : `${store.storeName} (@${cleanSlug}) · Tienda Oficial | Smith Solutions`;
  const desc = isCatalogOnly
    ? store.description?.trim()
      ? `${store.description.trim()} — Explora el catálogo online de ${store.storeName} y compra directo con Binance Pay QR, Bybit QR, Pago Móvil o delivery.`
      : `Explora el catálogo online de ${store.storeName} (${store.category || 'Tienda Verificada'}). Agrega productos al carrito y compra directo con Binance Pay QR, Bybit QR o Pago Móvil.`
    : store.description?.trim()
      ? `${store.description.trim()} — ${store.category || 'Tienda Verificada'}. Compra con Binance Pay QR, Bybit QR y Pago Móvil.`
      : `Visita ${store.storeName} (@${cleanSlug}) en Smith Solutions E-Commerce. Catálogo oficial con Binance Pay QR, Bybit QR, Pago Móvil y entrega rápida.`;
  const image =
    store.logoUrl && /^https?:\/\//i.test(store.logoUrl)
      ? store.logoUrl
      : store.bannerUrl && /^https?:\/\//i.test(store.bannerUrl)
        ? store.bannerUrl
        : `${baseOrigin}/pwa-512x512.png`;

  const eTitle = escapeHtmlAttr(title);
  const eDesc = escapeHtmlAttr(desc);
  const eUrl = escapeHtmlAttr(canonicalUrl);
  const eImg = escapeHtmlAttr(image);

  let out = html;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${eTitle}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${eDesc}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${eTitle}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${eDesc}" />`
  );
  out = out.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${eUrl}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${eImg}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${eTitle}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${eDesc}" />`
  );
  out = out.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${eUrl}" />`
  );
  return out;
}
