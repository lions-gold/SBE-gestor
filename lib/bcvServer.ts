import https from 'node:https';

export interface OfficialBCVPayload {
  bcv: number;
  bcvExact?: number;
  paralelo: number;
  binanceUsdt?: number;
  binanceUsdtMarket?: number;
  binanceExpressSpreadBs?: number;
  binanceSource?: string;
  lastUpdated: string;
  fechaValor?: string;
  source: string;
  timestamp: number;
  cached?: boolean;
}

const DEFAULT_FALLBACK_BCV = 916.65;
const BINANCE_EXPRESS_SPREAD_BS = 100;
const DEFAULT_FALLBACK_BINANCE_MARKET = 1089.0;
const DEFAULT_FALLBACK_BINANCE_USDT = DEFAULT_FALLBACK_BINANCE_MARKET + BINANCE_EXPRESS_SPREAD_BS;
const EXCLUDED_P2P_METHODS = new Set(['recargapines', 'mobiletopup']);

interface BinanceP2PAdvItem {
  adv?: {
    price?: string;
    tradableQuantity?: string;
    tradeMethods?: Array<{ identifier?: string; payType?: string; tradeMethodName?: string }>;
  };
}

async function queryBinanceP2POffers(
  tradeType: 'BUY' | 'SELL',
  payTypes: string[],
  timeoutMs = 4500
): Promise<number[]> {
  try {
    const response = await fetch('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; SmithSolutionsBinanceSync/1.0)',
      },
      body: JSON.stringify({
        fiat: 'VES',
        page: 1,
        rows: 20,
        tradeType,
        asset: 'USDT',
        countries: [],
        proMerchantAds: false,
        shieldMerchantAds: false,
        publisherType: 'merchant',
        payTypes,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return [];
    const payload = (await response.json()) as { data?: BinanceP2PAdvItem[] };
    if (!Array.isArray(payload?.data)) return [];

    const prices: number[] = [];
    for (const item of payload.data) {
      const adv = item?.adv;
      if (!adv) continue;
      const price = Number.parseFloat(String(adv.price || ''));
      const qty = Number.parseFloat(String(adv.tradableQuantity || '0'));
      if (!Number.isFinite(price) || price <= 1 || price > 1_000_000) continue;
      if (Number.isFinite(qty) && qty < 15) continue;

      const methods = Array.isArray(adv.tradeMethods) ? adv.tradeMethods : [];
      const hasBankOrPagoMovil =
        methods.length === 0 ||
        methods.some((m) => {
          const id = (m.identifier || m.payType || '').toLowerCase();
          return id && !EXCLUDED_P2P_METHODS.has(id);
        });
      if (!hasBankOrPagoMovil) continue;

      prices.push(price);
    }
    return prices;
  } catch {
    return [];
  }
}

async function fetchBinanceP2PUsdtHighestVes(
  bcvReference: number,
  timeoutMs = 4500
): Promise<{ marketRate: number; expressRate: number; source: string } | null> {
  const [buyAllRes, buyPagoMovilRes, sellAllRes] = await Promise.allSettled([
    queryBinanceP2POffers('BUY', [], timeoutMs),
    queryBinanceP2POffers('BUY', ['PagoMovil'], timeoutMs),
    queryBinanceP2POffers('SELL', [], timeoutMs),
  ]);

  const candidates = [
    ...(buyAllRes.status === 'fulfilled' ? buyAllRes.value : []),
    ...(buyPagoMovilRes.status === 'fulfilled' ? buyPagoMovilRes.value : []),
    ...(sellAllRes.status === 'fulfilled' ? sellAllRes.value : []),
  ].filter((price) => {
    if (!Number.isFinite(price) || price <= 1) return false;
    if (bcvReference > 10) {
      return price >= bcvReference * 0.5 && price <= bcvReference * 3.5;
    }
    return true;
  });

  if (candidates.length === 0) return null;
  const highest = Number(Math.max(...candidates).toFixed(2));
  return {
    marketRate: highest,
    expressRate: Number((highest + BINANCE_EXPRESS_SPREAD_BS).toFixed(2)),
    source: 'Binance P2P Express USDT/Bs (+100 Bs.)',
  };
}

function parseVenezuelanNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  // Venezuelan format: 1.234,5678 -> remove thousand dots, convert decimal comma to dot
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned;
  const num = Number.parseFloat(normalized);
  if (!Number.isFinite(num) || num <= 1 || num > 1_000_000) return null;
  return num;
}

function extractBcvRateFromHtml(html: string): { rate: number; fechaValor?: string } | null {
  const dolarMatch = html.match(/id="dolar"[\s\S]{0,600}?<strong[^>]*>\s*([\d.,]+)\s*<\/strong>/i);
  if (!dolarMatch) return null;
  const parsedRate = parseVenezuelanNumber(dolarMatch[1]);
  if (!parsedRate) return null;
  const fechaMatch = html.match(/Fecha\s+Valor:\s*<span[^>]*content="([^"]+)"/i);
  return {
    rate: parsedRate,
    fechaValor: fechaMatch?.[1],
  };
}

async function fetchBcvOfficialHtml(timeoutMs = 4500): Promise<{ rate: number; fechaValor?: string } | null> {
  const viaNodeHttps = await new Promise<{ rate: number; fechaValor?: string } | null>((resolve) => {
    try {
      const req = https.request(
        'https://www.bcv.org.ve/',
        {
          method: 'GET',
          timeout: timeoutMs,
          // bcv.org.ve often omits its intermediate CA certificate on Linux trust stores
          rejectUnauthorized: false,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; SmithSolutionsBCVSync/1.0)',
            Accept: 'text/html,application/xhtml+xml',
          },
        },
        (res) => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 400) {
            res.resume();
            resolve(null);
            return;
          }
          let html = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            html += chunk;
            if (html.length > 512 * 1024) {
              req.destroy();
            }
          });
          res.on('end', () => {
            resolve(extractBcvRateFromHtml(html));
          });
        }
      );

      req.on('timeout', () => {
        req.destroy();
        resolve(null);
      });
      req.on('error', () => {
        resolve(null);
      });
      req.end();
    } catch {
      resolve(null);
    }
  });

  if (viaNodeHttps) return viaNodeHttps;

  try {
    const resp = await fetch('https://www.bcv.org.ve/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SmithSolutionsBCVSync/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    return extractBcvRateFromHtml(html);
  } catch {
    return null;
  }
}

async function fetchDolarApiRates(timeoutMs = 4500): Promise<{
  oficial?: number;
  oficialExact?: number;
  paralelo?: number;
  fechaActualizacion?: string;
} | null> {
  try {
    const response = await fetch('https://ve.dolarapi.com/v1/dolares', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!Array.isArray(data)) return null;

    const oficial = data.find(
      (d: { fuente?: string; nombre?: string }) =>
        d.fuente === 'oficial' ||
        d.nombre?.toLowerCase().includes('oficial') ||
        d.nombre?.toLowerCase().includes('bcv')
    );
    const paralelo = data.find(
      (d: { fuente?: string; nombre?: string }) =>
        d.fuente === 'paralelo' || d.nombre?.toLowerCase().includes('paralelo')
    );

    const oficialNum = typeof oficial?.promedio === 'number' && oficial.promedio > 1 ? oficial.promedio : undefined;
    const paraleloNum = typeof paralelo?.promedio === 'number' && paralelo.promedio > 1 ? paralelo.promedio : undefined;

    return {
      oficial: oficialNum ? Number(oficialNum.toFixed(2)) : undefined,
      oficialExact: oficialNum,
      paralelo: paraleloNum ? Number(paraleloNum.toFixed(2)) : undefined,
      fechaActualizacion: oficial?.fechaActualizacion,
    };
  } catch {
    return null;
  }
}

export async function fetchOfficialBCVData(
  previousCached?: OfficialBCVPayload | null
): Promise<OfficialBCVPayload> {
  const now = Date.now();
  const referenceBcv = previousCached?.bcv || DEFAULT_FALLBACK_BCV;

  const [bcvSiteRes, dolarApiRes, binanceP2PRes] = await Promise.allSettled([
    fetchBcvOfficialHtml(4500),
    fetchDolarApiRates(4500),
    fetchBinanceP2PUsdtHighestVes(referenceBcv, 4800),
  ]);

  const bcvSite = bcvSiteRes.status === 'fulfilled' ? bcvSiteRes.value : null;
  const dolarApi = dolarApiRes.status === 'fulfilled' ? dolarApiRes.value : null;
  const binanceP2P = binanceP2PRes.status === 'fulfilled' ? binanceP2PRes.value : null;

  const exactRate = bcvSite?.rate || dolarApi?.oficialExact || previousCached?.bcvExact || DEFAULT_FALLBACK_BCV;
  const bcvRounded = bcvSite?.rate
    ? Number(bcvSite.rate.toFixed(2))
    : dolarApi?.oficial || previousCached?.bcv || DEFAULT_FALLBACK_BCV;

  let binanceUsdtMarket: number;
  let binanceUsdtRounded: number;

  if (binanceP2P) {
    binanceUsdtMarket = binanceP2P.marketRate;
    binanceUsdtRounded = binanceP2P.expressRate;
  } else if (dolarApi?.paralelo) {
    binanceUsdtMarket = Number(dolarApi.paralelo.toFixed(2));
    binanceUsdtRounded = Number((binanceUsdtMarket + BINANCE_EXPRESS_SPREAD_BS).toFixed(2));
  } else if (previousCached?.binanceUsdtMarket) {
    binanceUsdtMarket = Number(previousCached.binanceUsdtMarket.toFixed(2));
    binanceUsdtRounded = Number((binanceUsdtMarket + BINANCE_EXPRESS_SPREAD_BS).toFixed(2));
  } else if (
    previousCached?.binanceExpressSpreadBs === BINANCE_EXPRESS_SPREAD_BS &&
    (previousCached.binanceUsdt || previousCached.paralelo)
  ) {
    binanceUsdtRounded = Number((previousCached.binanceUsdt || previousCached.paralelo).toFixed(2));
    binanceUsdtMarket = Number(Math.max(1, binanceUsdtRounded - BINANCE_EXPRESS_SPREAD_BS).toFixed(2));
  } else if (previousCached?.paralelo) {
    binanceUsdtMarket = Number(previousCached.paralelo.toFixed(2));
    binanceUsdtRounded = Number((binanceUsdtMarket + BINANCE_EXPRESS_SPREAD_BS).toFixed(2));
  } else {
    binanceUsdtMarket = Number((bcvRounded * 1.18).toFixed(2)) || DEFAULT_FALLBACK_BINANCE_MARKET;
    binanceUsdtRounded = Number((binanceUsdtMarket + BINANCE_EXPRESS_SPREAD_BS).toFixed(2)) || DEFAULT_FALLBACK_BINANCE_USDT;
  }

  const source = bcvSite?.rate
    ? 'BCV Oficial (bcv.org.ve)'
    : dolarApi?.oficial
      ? 'DolarApi Oficial (BCV)'
      : previousCached?.source || 'Respaldo BCV';

  const binanceSource =
    binanceP2P?.source ||
    (dolarApi?.paralelo
      ? 'Referencia Express USDT/Bs (+100 Bs.)'
      : previousCached?.binanceSource || 'Respaldo Binance Express USDT/Bs (+100 Bs.)');

  const lastUpdated =
    bcvSite?.fechaValor ||
    dolarApi?.fechaActualizacion ||
    previousCached?.lastUpdated ||
    new Date().toISOString();

  return {
    bcv: bcvRounded,
    bcvExact: Number(exactRate.toFixed(4)),
    paralelo: binanceUsdtRounded,
    binanceUsdt: binanceUsdtRounded,
    binanceUsdtMarket,
    binanceExpressSpreadBs: BINANCE_EXPRESS_SPREAD_BS,
    binanceSource,
    lastUpdated,
    fechaValor: bcvSite?.fechaValor || dolarApi?.fechaActualizacion,
    source,
    timestamp: now,
    cached: false,
  };
}

let sharedBcvCache: OfficialBCVPayload | null = null;
const SHARED_BCV_CACHE_TTL_MS = 5 * 60 * 1000;

export async function getCachedOrLiveBCVData(
  forceRefresh = false
): Promise<OfficialBCVPayload> {
  const now = Date.now();
  if (!forceRefresh && sharedBcvCache && now - sharedBcvCache.timestamp < SHARED_BCV_CACHE_TTL_MS) {
    return { ...sharedBcvCache, cached: true };
  }
  const latest = await fetchOfficialBCVData(sharedBcvCache);
  sharedBcvCache = latest;
  return latest;
}

