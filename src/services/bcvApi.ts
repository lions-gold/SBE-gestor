import { readManualOfflineFlag } from '../hooks/usePWAInstall';
import { formatCaracasDateTime } from '../utils/venezuelaTime';

export interface DolarRateResponse {
  moneda: string;
  fuente: string;
  nombre: string;
  compra?: number | null;
  venta?: number | null;
  promedio: number;
  fechaActualizacion: string;
}

export interface BCVRatesState {
  bcv: number;
  bcvExact?: number;
  paralelo: number;
  binanceUsdt?: number;
  binanceUsdtMarket?: number;
  binanceExpressSpreadBs?: number;
  binanceSource?: string;
  lastUpdated: string;
  source?: string;
  isLive: boolean;
  activeRateType: 'bcv' | 'paralelo' | 'custom';
}

const BCV_CACHE_KEY = 'smith_offline_bcv_v1';
const FALLBACK_BCV = 916.65;
const BINANCE_EXPRESS_SPREAD_BS = 100;
const FALLBACK_BINANCE_MARKET = 1089.0;
const FALLBACK_BINANCE_USDT = FALLBACK_BINANCE_MARKET + BINANCE_EXPRESS_SPREAD_BS;

async function fetchWithTimeout(
  url: string,
  timeoutMs = 4500,
  noStore = false
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: { Accept: 'application/json' },
      cache: noStore ? 'no-store' : 'default',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function readCachedBcv(): BCVRatesState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BCV_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BCVRatesState;
    if (typeof parsed.bcv === 'number' && parsed.bcv > 0) {
      if (parsed.binanceExpressSpreadBs !== BINANCE_EXPRESS_SPREAD_BS) {
        const base = parsed.binanceUsdtMarket ?? parsed.binanceUsdt ?? parsed.paralelo;
        if (typeof base === 'number' && base > 0) {
          const upgraded = Number((base + BINANCE_EXPRESS_SPREAD_BS).toFixed(2));
          return {
            ...parsed,
            binanceUsdtMarket: Number(base.toFixed(2)),
            binanceExpressSpreadBs: BINANCE_EXPRESS_SPREAD_BS,
            binanceUsdt: upgraded,
            paralelo: upgraded,
          };
        }
      }
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveCachedBcv(rates: BCVRatesState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(BCV_CACHE_KEY, JSON.stringify(rates));
  } catch {
    // ignore storage errors
  }
}

/**
 * Fetches real-time official BCV (bcv.org.ve / DolarApi oficial) and live Binance P2P
 * USDT/VES highest quote + 100 Bs Express coverage spread, caching locally for offline resilience.
 */
export async function fetchLiveExchangeRates(forceRefresh = false): Promise<BCVRatesState> {
  // If offline or manual offline mode active, return last locally saved live rate immediately
  if (readManualOfflineFlag() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const cached = readCachedBcv();
    if (cached) {
      return {
        ...cached,
        binanceUsdt: cached.binanceUsdt ?? cached.paralelo,
        isLive: false,
      };
    }
    return {
      bcv: FALLBACK_BCV,
      paralelo: FALLBACK_BINANCE_USDT,
      binanceUsdt: FALLBACK_BINANCE_USDT,
      binanceUsdtMarket: FALLBACK_BINANCE_MARKET,
      binanceExpressSpreadBs: BINANCE_EXPRESS_SPREAD_BS,
      binanceSource: 'Respaldo Binance Express USDT/Bs (+100 Bs.)',
      lastUpdated: formatDate(new Date().toISOString()),
      source: 'Respaldo Offline BCV',
      isLive: false,
      activeRateType: 'bcv',
    };
  }

  // Strategy 0: Same-origin server proxy (/api/bcv -> queries official bcv.org.ve + Binance P2P USDT/VES + 100 Bs Express)
  try {
    const endpoint = forceRefresh ? `/api/bcv?refresh=1&_t=${Date.now()}` : '/api/bcv';
    const res = await fetchWithTimeout(endpoint, 5500, forceRefresh);
    if (res.ok) {
      const data = (await res.json()) as Partial<BCVRatesState>;
      if (typeof data.bcv === 'number' && data.bcv > 0) {
        const hasSpreadApplied = data.binanceExpressSpreadBs === BINANCE_EXPRESS_SPREAD_BS;
        const rawCandidate = Number(
          (data.binanceUsdt || data.paralelo || data.bcv * 1.18).toFixed(2)
        );
        const binanceMarket =
          typeof data.binanceUsdtMarket === 'number' && data.binanceUsdtMarket > 0
            ? Number(data.binanceUsdtMarket.toFixed(2))
            : hasSpreadApplied
              ? Number(Math.max(1, rawCandidate - BINANCE_EXPRESS_SPREAD_BS).toFixed(2))
              : rawCandidate;
        const binanceVal = hasSpreadApplied
          ? rawCandidate
          : Number((binanceMarket + BINANCE_EXPRESS_SPREAD_BS).toFixed(2));

        const result: BCVRatesState = {
          bcv: Number(data.bcv.toFixed(2)),
          bcvExact: typeof data.bcvExact === 'number' ? data.bcvExact : undefined,
          paralelo: binanceVal,
          binanceUsdt: binanceVal,
          binanceUsdtMarket: binanceMarket,
          binanceExpressSpreadBs: BINANCE_EXPRESS_SPREAD_BS,
          binanceSource: data.binanceSource || 'Binance P2P Express USDT/Bs (+100 Bs.)',
          lastUpdated: data.lastUpdated ? formatDate(data.lastUpdated) : formatDate(new Date().toISOString()),
          source: data.source || 'BCV Oficial',
          isLive: true,
          activeRateType: 'bcv',
        };
        saveCachedBcv(result);
        return result;
      }
    }
  } catch {
    // fallback cleanly on static GH Pages or transient errors
  }

  // Strategy 1: Direct DolarApi Venezuela fallback (when static hosting has no /api/bcv proxy)
  try {
    const res = await fetchWithTimeout('https://ve.dolarapi.com/v1/dolares', 4500, forceRefresh);

    if (res.ok) {
      const data: DolarRateResponse[] = await res.json();
      const oficialObj = data.find(
        (d) =>
          d.fuente === 'oficial' ||
          d.nombre.toLowerCase().includes('oficial') ||
          d.nombre.toLowerCase().includes('bcv')
      );
      const paraleloObj = data.find(
        (d) => d.fuente === 'paralelo' || d.nombre.toLowerCase().includes('paralelo')
      );

      const bcvRate = oficialObj?.promedio || FALLBACK_BCV;
      const marketFallback = Number((paraleloObj?.promedio || FALLBACK_BINANCE_MARKET).toFixed(2));
      const binanceExpress = Number((marketFallback + BINANCE_EXPRESS_SPREAD_BS).toFixed(2));
      const dateStr = oficialObj?.fechaActualizacion || new Date().toISOString();

      const result: BCVRatesState = {
        bcv: Number(bcvRate.toFixed(2)),
        bcvExact: Number(bcvRate.toFixed(4)),
        paralelo: binanceExpress,
        binanceUsdt: binanceExpress,
        binanceUsdtMarket: marketFallback,
        binanceExpressSpreadBs: BINANCE_EXPRESS_SPREAD_BS,
        binanceSource: 'Referencia Express USDT/Bs (+100 Bs.)',
        lastUpdated: formatDate(dateStr),
        source: 'DolarApi Oficial (BCV)',
        isLive: true,
        activeRateType: 'bcv',
      };
      saveCachedBcv(result);
      return result;
    }
  } catch (err) {
    console.warn('DolarApi endpoint 1 failed, trying fallback endpoint...', err);
  }

  // Strategy 2: Single oficial endpoint
  try {
    const res = await fetchWithTimeout('https://ve.dolarapi.com/v1/dolares/oficial', 4500, forceRefresh);
    if (res.ok) {
      const data: DolarRateResponse = await res.json();
      const marketFallback = Number((data.promedio * 1.18).toFixed(2));
      const binanceExpress = Number((marketFallback + BINANCE_EXPRESS_SPREAD_BS).toFixed(2));
      const result: BCVRatesState = {
        bcv: Number(data.promedio.toFixed(2)),
        bcvExact: Number(data.promedio.toFixed(4)),
        paralelo: binanceExpress,
        binanceUsdt: binanceExpress,
        binanceUsdtMarket: marketFallback,
        binanceExpressSpreadBs: BINANCE_EXPRESS_SPREAD_BS,
        binanceSource: 'Referencia Express USDT/Bs (+100 Bs.)',
        lastUpdated: formatDate(data.fechaActualizacion),
        source: 'DolarApi Oficial (BCV)',
        isLive: true,
        activeRateType: 'bcv',
      };
      saveCachedBcv(result);
      return result;
    }
  } catch (err) {
    console.warn('DolarApi oficial single endpoint failed', err);
  }

  const cached = readCachedBcv();
  if (cached) {
    return {
      ...cached,
      binanceUsdt: cached.binanceUsdt ?? cached.paralelo,
      isLive: false,
    };
  }

  return {
    bcv: FALLBACK_BCV,
    paralelo: FALLBACK_BINANCE_USDT,
    binanceUsdt: FALLBACK_BINANCE_USDT,
    binanceUsdtMarket: FALLBACK_BINANCE_MARKET,
    binanceExpressSpreadBs: BINANCE_EXPRESS_SPREAD_BS,
    binanceSource: 'Respaldo Binance Express USDT/Bs (+100 Bs.)',
    lastUpdated: formatDate(new Date().toISOString()),
    source: 'Respaldo BCV',
    isLive: false,
    activeRateType: 'bcv',
  };
}

function formatDate(isoString: string): string {
  return formatCaracasDateTime(isoString);
}
