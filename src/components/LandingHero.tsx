import React, { useMemo, useState } from 'react';
import { ArrowRight, Store, ShoppingBag, Compass, Activity, QrCode, TrendingUp } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { MaterialAssembleLogo } from './MaterialAssembleLogo';
import { AnimatedNumber } from './AnimatedNumber';
import { UserPlatformRole } from '../types';

interface LandingHeroProps {
  onOpenApp: () => void;
  onOpenMerchant?: () => void;
  onOpenMarketplace?: () => void;
  onAskVectorSellerGuide?: () => void;
  userRole?: UserPlatformRole;
  showWarehousePos?: boolean;
  exchangeRate: number;
  bcvRate?: number;
  paraleloRate?: number;
}

type BusinessStreamMode = 'commerce' | 'bcv' | 'qr';

const MODE_POINTS: Record<BusinessStreamMode, number[]> = {
  commerce: [26, 34, 31, 45, 52, 49, 63, 71, 68, 82, 89, 96],
  bcv: [54, 55, 56, 56.5, 57.2, 58.1, 58.6, 59.4, 60.1, 61.2, 61.8, 62.4],
  qr: [18, 24, 29, 38, 44, 53, 61, 66, 74, 81, 88, 94],
};

function buildSmoothSvgPath(values: number[], width: number, height: number): {
  linePath: string;
  areaPath: string;
} {
  const minVal = Math.min(...values) * 0.92;
  const maxVal = Math.max(...values) * 1.05;
  const span = maxVal - minVal || 1;
  const padY = 10;
  const usableH = height - padY * 2;
  const stepX = width / Math.max(1, values.length - 1);

  const pts = values.map((v, idx) => ({
    x: idx * stepX,
    y: padY + ((maxVal - v) / span) * usableH,
  }));

  let linePath = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const cur = pts[i];
    const next = pts[i + 1];
    const midX = ((cur.x + next.x) / 2).toFixed(1);
    linePath += ` C ${midX} ${cur.y.toFixed(1)}, ${midX} ${next.y.toFixed(1)}, ${next.x.toFixed(1)} ${next.y.toFixed(1)}`;
  }

  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;
  return { linePath, areaPath };
}

export const LandingHero: React.FC<LandingHeroProps> = ({
  onOpenApp,
  onOpenMerchant,
  onOpenMarketplace,
  onAskVectorSellerGuide,
  userRole = 'buyer',
  showWarehousePos = false,
  exchangeRate,
  bcvRate = 916.65,
}) => {
  const { t, tr } = useLanguage();
  const [streamMode, setStreamMode] = useState<BusinessStreamMode>('commerce');

  const svgCurve = useMemo(() => {
    return buildSmoothSvgPath(MODE_POINTS[streamMode], 320, 88);
  }, [streamMode]);

  const activeRateDisplay = bcvRate > 1 ? bcvRate : exchangeRate;

  return (
    <section className="relative overflow-hidden pt-6 pb-10 sm:pt-10 sm:pb-16 lg:pt-16 lg:pb-24 border-b border-[#22D3EE]/15 bg-aurora-canvas">
      {/* Soft Aurora corner ambient glow */}
      <div className="absolute -top-28 left-1/2 -translate-x-1/2 w-[min(880px,100vw)] h-[340px] bg-gradient-to-r from-[#22D3EE]/[0.12] via-[#8B5CF6]/[0.10] to-[#22D3EE]/[0.08] blur-[150px] rounded-full pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 min-w-0">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-7 min-w-0 flex flex-col justify-between space-y-8 py-2 aurora-enter">
            <div className="space-y-6 min-w-0">
              {/* Unboxed clean metadata eyebrow */}
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#94A3B8]">
                <span className="text-[#22D3EE] font-mono font-semibold">Aurora Digital</span>
                <span aria-hidden="true" className="text-[#8B5CF6]/70">·</span>
                <span className="font-mono text-[#F1F5F9]/90">Multi-SaaS Venezuela 2026</span>
                <span aria-hidden="true" className="text-[#8B5CF6]/70">·</span>
                <span className="text-[#94A3B8]">{t.hero.tagline}</span>
              </div>

              <h1
                className="font-semibold text-[#F1F5F9] tracking-tight leading-[1.08] font-display text-balance max-w-2xl break-words"
                style={{ fontSize: 'clamp(1.85rem, 4.2vw, 3.65rem)' }}
              >
                {t.hero.headlinePrefix}{' '}
                <span className="bg-gradient-to-r from-[#22D3EE] via-[#60A5FA] to-[#8B5CF6] bg-clip-text text-transparent">
                  Smith Solutions E-Commerce
                </span>
              </h1>

              <p className="text-base sm:text-lg text-[#94A3B8] max-w-2xl leading-relaxed">
                {t.hero.subheadline}
              </p>

              <div className="pt-2 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
                {onOpenMerchant && (
                  <button
                    onClick={onOpenMerchant}
                    className="px-5 py-3 text-sm sm:text-base aurora-btn-primary rounded-2xl flex items-center justify-center gap-2 sm:whitespace-nowrap text-center min-h-[46px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
                  >
                    <Store className="w-4 h-4 stroke-[2.2] shrink-0" />
                    <span>{t.hero.ctaCreateStore}</span>
                  </button>
                )}

                {onOpenMarketplace && (
                  <button
                    onClick={onOpenMarketplace}
                    className="px-5 py-3 text-sm sm:text-base font-semibold aurora-btn-secondary rounded-2xl flex items-center justify-center gap-2 sm:whitespace-nowrap text-center min-h-[46px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]/60"
                  >
                    <ShoppingBag className="w-4 h-4 text-[#22D3EE] shrink-0" />
                    <span>{t.hero.ctaViewStores}</span>
                  </button>
                )}

                {showWarehousePos && (
                  <button
                    onClick={onOpenApp}
                    className="px-5 py-3 text-sm sm:text-base font-medium text-[#F1F5F9] hover:text-[#22D3EE] bg-[#141A33]/65 hover:bg-[#141A33]/90 backdrop-blur-md border border-[#22D3EE]/20 hover:border-[#22D3EE]/45 rounded-2xl transition-all duration-200 flex items-center justify-center gap-2 sm:whitespace-nowrap text-center min-h-[46px]"
                  >
                    <span>{t.hero.ctaOpenWarehouse}</span>
                    <ArrowRight className="w-4 h-4 text-[#22D3EE] shrink-0" />
                  </button>
                )}
              </div>

              {/* Dual-Audience Role Split: Buyers vs. Sellers */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
                {/* Buyer Card */}
                <div
                  className={`min-w-0 rounded-2xl p-4 aurora-card flex flex-col justify-between gap-3 ${
                    userRole === 'buyer' ? 'neon-glow-cyan' : ''
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono font-semibold text-[#22D3EE]">
                      <ShoppingBag className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                      <span>{t.hero.buyerCardLabel}</span>
                    </div>
                    <h2 className="text-sm font-semibold text-[#F1F5F9] font-display">
                      {t.hero.buyerCardTitle}
                    </h2>
                    <p className="text-xs text-[#94A3B8] leading-relaxed">
                      {t.hero.buyerCardDesc}
                    </p>
                  </div>
                  {onOpenMarketplace && (
                    <button
                      type="button"
                      onClick={onOpenMarketplace}
                      className="w-full py-2.5 px-3.5 rounded-xl aurora-btn-secondary text-xs font-semibold flex items-center justify-between gap-2 min-h-[44px] mt-auto"
                    >
                      <span className="truncate">{t.hero.buyerCardCta}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                    </button>
                  )}
                </div>

                {/* Seller Card */}
                <div
                  className={`min-w-0 rounded-2xl p-4 aurora-card flex flex-col justify-between gap-3 ${
                    userRole === 'seller' ? 'neon-glow-violet' : ''
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono font-semibold text-[#8B5CF6]">
                      <Store className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
                      <span>{t.hero.sellerCardLabel}</span>
                    </div>
                    <h2 className="text-sm font-semibold text-[#F1F5F9] font-display">
                      {t.hero.sellerCardTitle}
                    </h2>
                    <p className="text-xs text-[#94A3B8] leading-relaxed">
                      {t.hero.sellerCardDesc}
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 mt-auto">
                    {onOpenMerchant && (
                      <button
                        type="button"
                        onClick={onOpenMerchant}
                        className="flex-1 py-2.5 px-3.5 rounded-xl aurora-btn-primary text-xs flex items-center justify-center gap-1.5 min-h-[44px] text-center"
                      >
                        <span>{t.hero.sellerCardCta}</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}
                    {onAskVectorSellerGuide && (
                      <button
                        type="button"
                        onClick={onAskVectorSellerGuide}
                        className="py-2.5 px-3.5 rounded-xl aurora-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[44px] shrink-0"
                        title={t.hero.sellerGuideCta}
                      >
                        <Compass className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                        <span>{t.hero.sellerGuideCta}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Clean hairline tabular KPI strip */}
            <div className="pt-6 border-t border-[#22D3EE]/15 grid grid-cols-3 gap-2.5 sm:gap-6 text-[11px] sm:text-sm text-[#94A3B8]">
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-mono font-semibold text-base sm:text-2xl text-[#F1F5F9] tabular-nums">
                  {t.hero.stat1Val}
                </span>
                <span className="text-[#94A3B8] leading-snug">{t.hero.stat1Desc}</span>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-mono font-semibold text-base sm:text-2xl text-[#22D3EE] tabular-nums">
                  {t.hero.stat2Val}
                </span>
                <span className="text-[#94A3B8] leading-snug">{t.hero.stat2Desc}</span>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-mono font-semibold text-base sm:text-2xl text-[#34D399] tabular-nums">
                  {t.hero.stat3Val}
                </span>
                <span className="text-[#94A3B8] leading-snug">{t.hero.stat3Desc}</span>
              </div>
            </div>
          </div>

          {/* Aurora Digital Business Network & Live Growth Showcase Card */}
          <div className="lg:col-span-5 min-w-0 relative flex aurora-enter">
            <div className="relative w-full min-h-[340px] sm:min-h-[420px] lg:h-full rounded-2xl overflow-hidden aurora-card flex flex-col justify-between p-4 sm:p-6 gap-4">
              {/* Subtle radial Aurora Cyan-Violet aura behind emblem */}
              <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-56 h-56 rounded-full bg-gradient-to-tr from-[#22D3EE]/[0.16] to-[#8B5CF6]/[0.16] blur-[72px] pointer-events-none aurora-energy-aura" />

              {/* Interactive 3D Kinetic Platform Emblem */}
              <div className="relative flex-1 flex items-center justify-center py-6 sm:py-8">
                <MaterialAssembleLogo size="xl" showText={false} heroShowcase />
              </div>

              {/* Aurora Digital Commerce Growth & Rate Preview (No trading candlesticks) */}
              <div className="relative z-10 p-3.5 sm:p-4 rounded-2xl aurora-glass-deep text-xs space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[#F1F5F9] font-semibold">
                    <Activity className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                    <span>{t.hero.overlayTitle}</span>
                  </div>

                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-[#0B0F1E]/85 border border-[#22D3EE]/20">
                    {(
                      [
                        { id: 'commerce', label: tr('Tiendas', 'Stores', '商店') },
                        { id: 'bcv', label: 'BCV' },
                        { id: 'qr', label: 'QR' },
                      ] as const
                    ).map((modeTab) => (
                      <button
                        key={modeTab.id}
                        type="button"
                        onClick={() => setStreamMode(modeTab.id)}
                        className={`px-2.5 py-1 rounded-lg font-mono text-[10px] font-semibold transition-all duration-200 whitespace-nowrap ${
                          streamMode === modeTab.id
                            ? 'bg-gradient-to-r from-[#22D3EE] to-[#8B5CF6] text-[#070B16]'
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {modeTab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Smooth Cyan-to-Violet Aurora Area Curve (Zero gridlines) */}
                <div className="relative h-24 sm:h-28 w-full rounded-xl bg-[#0B0F1E]/85 border border-[#22D3EE]/15 overflow-hidden px-1 pt-4">
                  <svg
                    viewBox="0 0 320 88"
                    preserveAspectRatio="none"
                    className="w-full h-full block"
                  >
                    <defs>
                      <linearGradient id="auroraHeroLineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#22D3EE" />
                        <stop offset="100%" stopColor="#8B5CF6" />
                      </linearGradient>
                      <linearGradient id="auroraHeroAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.28" />
                        <stop offset="55%" stopColor="#8B5CF6" stopOpacity="0.14" />
                        <stop offset="100%" stopColor="#0B0F1E" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path d={svgCurve.areaPath} fill="url(#auroraHeroAreaGrad)" />
                    <path
                      d={svgCurve.linePath}
                      fill="none"
                      stroke="url(#auroraHeroLineGrad)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  </svg>

                  <div className="absolute top-2 left-2.5 right-2.5 flex items-center justify-between gap-2 text-[10px] font-mono pointer-events-none">
                    <span className="text-[#94A3B8] flex items-center gap-1">
                      {streamMode === 'qr' ? (
                        <QrCode className="w-3 h-3 text-[#22D3EE]" />
                      ) : (
                        <TrendingUp className="w-3 h-3 text-[#22D3EE]" />
                      )}
                      {streamMode === 'commerce'
                        ? tr('Red Comercial Activa', 'Active Business Network', '活跃商业网络')
                        : streamMode === 'qr'
                          ? tr('Cobros Binance & Bybit QR', 'Binance & Bybit QR Flows', 'Binance / Bybit 二维码收款')
                          : tr('Referencia Oficial BCV', 'Official BCV Reference', '官方 BCV 参考汇率')}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[#34D399]/15 text-[#34D399] font-semibold tabular-nums">
                      {streamMode === 'qr' ? '+98.4%' : streamMode === 'bcv' ? 'BCV Sync' : '+24.6%'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[#94A3B8] pt-1 border-t border-[#22D3EE]/15">
                  <span>{t.hero.overlayRate}</span>
                  <span className="font-mono text-[#22D3EE] font-semibold">
                    <AnimatedNumber value={activeRateDisplay} decimals={2} suffix=" Bs" />
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[#94A3B8]">
                  <span>{t.hero.overlayValue}</span>
                  <span className="font-mono text-[#34D399] font-semibold">
                    <AnimatedNumber value={7420} decimals={2} prefix="$" suffix=" USD" locale="en-US" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
