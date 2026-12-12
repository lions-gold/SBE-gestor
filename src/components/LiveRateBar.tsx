import React, { useState } from 'react';
import {
  RefreshCw,
  Calculator,
  Check,
  Wifi,
  WifiOff,
  SlidersHorizontal,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

interface LiveRateBarProps {
  rate: number;
  onUpdateRate: (newRate: number) => void;
  bcvRate?: number;
  paraleloRate?: number;
  binanceUsdtRate?: number;
  binanceUsdtMarketRate?: number;
  binanceSource?: string;
  lastUpdated?: string;
  source?: string;
  isLive?: boolean;
  isLoading?: boolean;
  onRefresh?: () => void;
  activeRateType?: 'bcv' | 'paralelo' | 'custom';
  onSelectRateType?: (type: 'bcv' | 'paralelo' | 'custom') => void;
}

export const LiveRateBar: React.FC<LiveRateBarProps> = ({
  rate,
  onUpdateRate,
  bcvRate = 916.65,
  paraleloRate = 1189.0,
  binanceUsdtRate,
  binanceUsdtMarketRate,
  binanceSource,
  lastUpdated,
  source,
  isLive = true,
  isLoading = false,
  onRefresh,
  activeRateType = 'bcv',
  onSelectRateType,
}) => {
  const { t, tr } = useLanguage();
  const effectiveBinanceUsdt =
    typeof binanceUsdtRate === 'number' && binanceUsdtRate > 0 ? binanceUsdtRate : paraleloRate;
  const effectiveMarketRate =
    typeof binanceUsdtMarketRate === 'number' && binanceUsdtMarketRate > 0
      ? binanceUsdtMarketRate
      : Number(Math.max(1, effectiveBinanceUsdt - 100).toFixed(2));
  const displayLastUpdated = (() => {
    const raw = (lastUpdated || '').trim();
    if (!raw || raw === 'Hoy') return tr('Hoy', 'Today', '今天');
    if (raw === 'Conectando...') return tr('Conectando...', 'Connecting...', '连接中...');
    return raw;
  })();
  const displaySource = (() => {
    if (activeRateType === 'paralelo') {
      const bSrc = (binanceSource || '').trim();
      if (!bSrc || bSrc.includes('Binance P2P')) {
        return tr(
          'Binance Express USDT/Bs (Máx +100 Bs.)',
          'Binance Express USDT/VES (High +100 Bs.)',
          'Binance 快捷 USDT/Bs (最高价 +100 Bs.)'
        );
      }
      if (bSrc.includes('Offline') || bSrc.includes('Respaldo')) {
        return tr(
          'Respaldo Binance Express (+100 Bs.)',
          'Binance Express Backup (+100 Bs.)',
          'Binance 快捷缓存 (+100 Bs.)'
        );
      }
      return bSrc;
    }
    const raw = (source || '').trim();
    if (!raw || raw === 'BCV Oficial') {
      return tr('BCV Oficial', 'Official BCV', 'BCV 官方汇率');
    }
    if (raw === 'Paralelo') {
      return tr(
        'Binance Express USDT/Bs (+100 Bs.)',
        'Binance Express USDT/VES (+100 Bs.)',
        'Binance 快捷 USDT/Bs (+100 Bs.)'
      );
    }
    if (raw.includes('Offline') || raw.includes('offline') || raw.includes('Respaldo')) {
      return tr('Modo Offline / Respaldo Local', 'Offline Mode / Local Backup', '离线模式 / 本地缓存');
    }
    return raw;
  })();
  const [isEditing, setIsEditing] = useState(false);
  const [tempRate, setTempRate] = useState(rate.toString());
  const [calcUSD, setCalcUSD] = useState<number>(20);

  const handleSave = () => {
    const val = parseFloat(tempRate);
    if (!isNaN(val) && val > 0) {
      onUpdateRate(val);
      if (onSelectRateType) {
        onSelectRateType('custom');
      }
      setIsEditing(false);
    }
  };

  const selectRate = (type: 'bcv' | 'paralelo') => {
    if (onSelectRateType) {
      onSelectRateType(type);
    }
    if (type === 'bcv') {
      onUpdateRate(bcvRate);
    } else {
      onUpdateRate(effectiveBinanceUsdt);
    }
    setIsEditing(false);
  };

  return (
    <div className="w-full overflow-x-clip bg-[#0B0F1E]/82 backdrop-blur-xl border-b border-[#22D3EE]/15 py-2.5 px-3 sm:px-6 lg:px-8 safe-area-x">
      <div className="max-w-7xl mx-auto flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 text-xs min-w-0">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
          {/* Unboxed clean connection label */}
          <div
            className="flex items-center gap-1.5 text-[11px] font-medium shrink-0 h-8 sm:h-9 px-0.5"
            title={
              displaySource ||
              tr('Banco Central de Venezuela', 'Central Bank of Venezuela (BCV)', '委内瑞拉中央银行 (BCV)')
            }
          >
            {isLive ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                <span className="text-[#34D399] font-mono font-semibold whitespace-nowrap">
                  {t.liveRate.apiLive}
                </span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
                <span className="text-[#FBBF24] font-mono font-semibold whitespace-nowrap">
                  {t.liveRate.offline}
                </span>
              </>
            )}
          </div>

          {/* Segmented control for rate source */}
          <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 bg-[#141A33]/75 p-1 rounded-xl border border-[#22D3EE]/20 w-full sm:w-auto min-w-0">
            <button
              type="button"
              onClick={() => selectRate('bcv')}
              className={`px-2 sm:px-2.5 h-7 rounded-lg font-mono font-medium text-[11px] sm:text-xs transition-all duration-200 tabular-nums flex items-center justify-center min-w-0 ${
                activeRateType === 'bcv'
                  ? 'bg-[#22D3EE] text-[#070B16] font-bold shadow-[0_0_16px_-4px_rgba(34,211,238,0.65)]'
                  : 'text-[#94A3B8] hover:text-[#22D3EE]'
              }`}
            >
              <span className="truncate">{t.liveRate.bcvOfficial}: {bcvRate.toFixed(2)} Bs.</span>
            </button>

            <button
              type="button"
              onClick={() => selectRate('paralelo')}
              title={tr(
                `Mercado Binance P2P (${effectiveMarketRate.toFixed(2)} Bs.) + 100 Bs. cobertura Express = ${effectiveBinanceUsdt.toFixed(2)} Bs.`,
                `Binance P2P market (${effectiveMarketRate.toFixed(2)} Bs.) + 100 Bs. Express coverage = ${effectiveBinanceUsdt.toFixed(2)} Bs.`,
                `Binance P2P 市场最高价 (${effectiveMarketRate.toFixed(2)} Bs.) + 100 Bs. 快捷汇率缓冲 = ${effectiveBinanceUsdt.toFixed(2)} Bs.`
              )}
              className={`px-2 sm:px-2.5 h-7 rounded-lg font-mono font-medium text-[11px] sm:text-xs transition-all duration-200 tabular-nums flex items-center justify-center min-w-0 ${
                activeRateType === 'paralelo'
                  ? 'bg-[#8B5CF6] text-[#F1F5F9] font-bold shadow-[0_0_16px_-4px_rgba(139,92,246,0.65)]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              <span className="truncate">{t.liveRate.parallel}: {effectiveBinanceUsdt.toFixed(2)} Bs.</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isEditing ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={tempRate}
                  onChange={(e) => setTempRate(e.target.value)}
                  className="w-24 h-9 px-2.5 aurora-input rounded-xl text-[#22D3EE] font-mono text-xs tabular-nums"
                />
                <button
                  type="button"
                  onClick={handleSave}
                  className="w-9 h-9 aurora-btn-primary rounded-xl transition-all duration-200 flex items-center justify-center shrink-0"
                  title={t.liveRate.saveManualTitle}
                >
                  <Check className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTempRate(rate.toString());
                  setIsEditing(true);
                }}
                className="text-[#F1F5F9] hover:text-[#22D3EE] text-[11px] font-medium transition-colors duration-200 flex items-center gap-1.5 shrink-0 whitespace-nowrap h-9 px-2.5 rounded-xl aurora-btn-secondary"
                title={t.liveRate.adjustManualTitle}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                <span>{t.liveRate.customize}</span>
              </button>
            )}

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={isLoading}
                className="w-9 h-9 text-[#F1F5F9] hover:text-[#22D3EE] rounded-xl aurora-btn-secondary transition-colors duration-200 shrink-0 disabled:opacity-50 flex items-center justify-center"
                title={t.liveRate.refreshTitle}
                aria-label={t.liveRate.refreshTitle}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#22D3EE]' : ''}`} />
              </button>
            )}
          </div>

          <span className="text-[#94A3B8] text-[11px] hidden xl:inline font-mono tabular-nums whitespace-nowrap">
            {displaySource ? `${displaySource} · ` : ''}
            {t.liveRate.updated}: {displayLastUpdated}
          </span>
        </div>

        {/* Inline instant USD -> VES converter */}
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-2 bg-[#141A33]/72 px-3 py-1 min-h-[36px] rounded-xl border border-[#22D3EE]/20 w-full lg:w-auto min-w-0 shrink-0">
          <div className="flex items-center gap-1.5 text-[#94A3B8] shrink-0">
            <Calculator className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
            <span className="text-[11px] sm:text-xs whitespace-nowrap text-[#F1F5F9]">{t.liveRate.converter}</span>
          </div>

          <div className="flex items-center gap-1.5 font-mono tabular-nums min-w-0">
            <input
              type="number"
              inputMode="decimal"
              min="1"
              value={calcUSD}
              onChange={(e) => setCalcUSD(parseFloat(e.target.value) || 0)}
              className="w-14 h-7 aurora-input rounded-lg px-1.5 text-center text-[#F1F5F9] text-xs shrink-0"
            />
            <span className="text-[#94A3B8] text-xs whitespace-nowrap shrink-0">USD =</span>
            <span className="font-semibold text-[#22D3EE] tabular-nums truncate">
              {(calcUSD * rate).toLocaleString('es-VE', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{' '}
              Bs.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
