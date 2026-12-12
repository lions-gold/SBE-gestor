import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Link2,
  QrCode,
  Sparkles,
} from 'lucide-react';
import { StoreTenant } from '../types';
import { useSubsectionTranslation } from './LanguageSettings';
import {
  copyTextToClipboard,
  getStoreUrlBundle,
  isSafeHttpUrl,
  normalizeStoreSubdomainSlug,
} from '../utils/socialLinks';

export interface DynamicStoreQrAssets {
  url: string;
  pngDataUrl: string;
  svgString: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function getInitials(name: string): string {
  const parts = (name || 'SS').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function loadCorsSafeLogo(src?: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    if (!src.startsWith('data:image/') && !isSafeHttpUrl(src)) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 2500);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const probe = document.createElement('canvas');
        probe.width = 4;
        probe.height = 4;
        const pCtx = probe.getContext('2d');
        if (!pCtx) {
          resolve(null);
          return;
        }
        pCtx.drawImage(img, 0, 0, 4, 4);
        probe.toDataURL('image/png');
        resolve(img);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

/**
 * Dynamically generates a high-legibility PNG + SVG QR code for a store URL (e.g. /@tienda)
 * using the `qrcode` library with ISO 4-module quiet zone and Error Correction Level H.
 */
export async function generateDynamicStoreQr(params: {
  url: string;
  storeName: string;
  logoUrl?: string;
  includeEmblem?: boolean;
}): Promise<DynamicStoreQrAssets> {
  const { url, storeName, logoUrl, includeEmblem = true } = params;
  const qrColor = {
    dark: '#090D1A',
    light: '#FFFFFF',
  };

  const [svgString, logoImg] = await Promise.all([
    QRCode.toString(url, {
      type: 'svg',
      width: 560,
      margin: 4,
      errorCorrectionLevel: 'H',
      color: qrColor,
    }),
    includeEmblem ? loadCorsSafeLogo(logoUrl) : Promise.resolve(null),
  ]);

  const canvas = document.createElement('canvas');
  await QRCode.toCanvas(canvas, url, {
    width: 560,
    margin: 4,
    errorCorrectionLevel: 'H',
    color: qrColor,
  });

  if (includeEmblem) {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // Compact 15.7% center emblem preserves >25% error margin under Level H recovery
      const emblemSize = 88;
      const ex = (canvas.width - emblemSize) / 2;
      const ey = (canvas.height - emblemSize) / 2;

      ctx.save();
      drawRoundedRect(ctx, ex - 7, ey - 7, emblemSize + 14, emblemSize + 14, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      drawRoundedRect(ctx, ex, ey, emblemSize, emblemSize, 16);
      const grad = ctx.createLinearGradient(ex, ey, ex + emblemSize, ey + emblemSize);
      grad.addColorStop(0, '#0B0F1E');
      grad.addColorStop(1, '#141A33');
      ctx.fillStyle = grad;
      ctx.fill();

      const borderGrad = ctx.createLinearGradient(ex, ey, ex + emblemSize, ey + emblemSize);
      borderGrad.addColorStop(0, '#22D3EE');
      borderGrad.addColorStop(1, '#8B5CF6');
      ctx.lineWidth = 3;
      ctx.strokeStyle = borderGrad;
      ctx.stroke();

      if (logoImg) {
        ctx.save();
        drawRoundedRect(ctx, ex + 4, ey + 4, emblemSize - 8, emblemSize - 8, 12);
        ctx.clip();
        try {
          ctx.drawImage(logoImg, ex + 4, ey + 4, emblemSize - 8, emblemSize - 8);
        } catch {
          ctx.restore();
        }
        ctx.restore();
      } else {
        ctx.fillStyle = '#22D3EE';
        ctx.font = '700 32px "Sora", "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(getInitials(storeName), canvas.width / 2, canvas.height / 2);
      }
      ctx.restore();
    }
  }

  let pngDataUrl = '';
  try {
    pngDataUrl = canvas.toDataURL('image/png');
  } catch {
    pngDataUrl = await QRCode.toDataURL(url, {
      width: 560,
      margin: 4,
      errorCorrectionLevel: 'H',
      color: qrColor,
    });
  }

  return {
    url,
    pngDataUrl,
    svgString,
  };
}

interface StoreQrGeneratorCardProps {
  store: StoreTenant;
  onOpenStorefront: (slug: string) => void;
  onOpenCatalogWeb?: (slug: string) => void;
  onOpenStudioModal: () => void;
  onOpenCustomizeSettings?: () => void;
  onNotify?: (message: string) => void;
}

export const StoreQrGeneratorCard: React.FC<StoreQrGeneratorCardProps> = ({
  store,
  onOpenStorefront,
  onOpenCatalogWeb,
  onOpenStudioModal,
  onOpenCustomizeSettings,
  onNotify,
}) => {
  const { tr } = useSubsectionTranslation('merchant');
  const [targetMode, setTargetMode] = useState<'profile' | 'catalog'>('profile');
  const [includeEmblem, setIncludeEmblem] = useState(true);
  const [assets, setAssets] = useState<DynamicStoreQrAssets | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const cleanSlug = useMemo(
    () => normalizeStoreSubdomainSlug(store.slug || store.id) || store.id,
    [store.slug, store.id]
  );

  const urlBundle = useMemo(() => getStoreUrlBundle(cleanSlug), [cleanSlug]);
  const activeUrl = targetMode === 'profile' ? urlBundle.canonicalUrl : urlBundle.catalogUrl;
  const activeRelativePath = targetMode === 'profile' ? `/@${cleanSlug}` : `/catalogo/@${cleanSlug}`;

  const buildQr = useCallback(async () => {
    setIsGenerating(true);
    try {
      const next = await generateDynamicStoreQr({
        url: activeUrl,
        storeName: store.storeName,
        logoUrl: store.logoUrl,
        includeEmblem,
      });
      setAssets(next);
    } catch (err) {
      console.warn('Error generando QR dinámico de tienda:', err);
    } finally {
      setIsGenerating(false);
    }
  }, [activeUrl, store.storeName, store.logoUrl, includeEmblem]);

  useEffect(() => {
    void buildQr();
  }, [buildQr]);

  const handleDownloadPng = () => {
    if (!assets?.pngDataUrl) return;
    const link = document.createElement('a');
    link.href = assets.pngDataUrl;
    link.download = `qr-${targetMode}-${cleanSlug}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onNotify?.(
      tr(
        'Código QR PNG descargado con zona de silencio de alta legibilidad.',
        'High-legibility PNG QR code downloaded.',
        '高清 PNG 店铺二维码已下载。'
      )
    );
  };

  const handleDownloadSvg = () => {
    if (!assets?.svgString) return;
    const blob = new Blob([assets.svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `qr-${targetMode}-${cleanSlug}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify?.(
      tr(
        'Código QR vectorial SVG descargado (listo para imprenta).',
        'Vector SVG QR code downloaded (print-ready).',
        '矢量 SVG 店铺二维码已下载（适合印刷）。'
      )
    );
  };

  const handleCopyLink = async () => {
    const ok = await copyTextToClipboard(activeUrl);
    if (ok) {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
      onNotify?.(
        targetMode === 'profile'
          ? tr(
              `Link de perfil ${activeRelativePath} copiado.`,
              `Store profile link ${activeRelativePath} copied.`,
              `店铺主页链接 ${activeRelativePath} 已复制。`
            )
          : tr(
              `Link de catálogo ${activeRelativePath} copiado.`,
              `Store catalog link ${activeRelativePath} copied.`,
              `店铺目录链接 ${activeRelativePath} 已复制。`
            )
      );
    }
  };

  const handleVisitActiveUrl = () => {
    if (targetMode === 'catalog' && onOpenCatalogWeb) {
      onOpenCatalogWeb(cleanSlug);
    } else {
      onOpenStorefront(cleanSlug);
    }
  };

  return (
    <div className="aurora-card aurora-enter rounded-2xl p-4 sm:p-5 relative overflow-hidden">
      {/* Subtle Aurora corner sheen */}
      <div className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full bg-gradient-to-br from-[#22D3EE]/12 via-[#8B5CF6]/10 to-transparent blur-2xl" />

      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center gap-5">
        {/* Live Scannable Crystal QR Display */}
        <div className="flex flex-col items-center gap-2.5 shrink-0 mx-auto lg:mx-0">
          <div className="relative p-2 rounded-2xl bg-gradient-to-br from-[#22D3EE]/45 via-[#8B5CF6]/35 to-[#22D3EE]/40 shadow-[0_0_28px_rgba(34,211,238,0.18)]">
            <div className="bg-[#FFFFFF] p-2.5 rounded-xl w-[156px] h-[156px] sm:w-[168px] sm:h-[168px] flex items-center justify-center overflow-hidden">
              {assets?.pngDataUrl ? (
                <img
                  src={assets.pngDataUrl}
                  alt={`QR ${store.storeName} (${activeRelativePath})`}
                  className="w-full h-full object-contain block"
                />
              ) : (
                <div className="flex flex-col items-center gap-1.5 text-slate-600 text-[11px]">
                  <div className="w-6 h-6 rounded-full border-2 border-[#22D3EE]/40 border-t-[#8B5CF6] animate-spin" />
                  <span>{isGenerating ? tr('Generando...', 'Generating...', '生成中...') : 'QR'}</span>
                </div>
              )}
            </div>
          </div>

          <span className="font-mono text-[11px] font-semibold text-[#22D3EE] bg-[#0B0F1E]/85 border border-[#22D3EE]/25 px-2.5 py-0.5 rounded-lg">
            {activeRelativePath}
          </span>
        </div>

        {/* Store QR Info, Mode Toggle & Actions */}
        <div className="flex-1 min-w-0 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <QrCode className="w-4 h-4 text-[#22D3EE] shrink-0" />
                <h3 className="text-sm sm:text-base font-semibold text-[#F1F5F9] font-display truncate">
                  {tr(
                    'Código QR Dinámico del Perfil de Tu Tienda',
                    'Dynamic Store Profile QR Code',
                    '店铺专属动态主页二维码'
                  )}
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#34D399]/15 text-[#34D399] border border-[#34D399]/30">
                  <Sparkles className="w-3 h-3" />
                  <span>{tr('Escaneo Directo', 'Direct Scan', '直达扫码')}</span>
                </span>
              </div>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                {tr(
                  `Generado dinámicamente para ${store.storeName}. Al escanearlo desde cualquier móvil, tus clientes entran directo a tu perfil (${activeRelativePath}) para ver productos, agregar al carrito y comprar.`,
                  `Dynamically generated for ${store.storeName}. Scanning opens your store (${activeRelativePath}) directly so customers can browse, add to cart, and buy.`,
                  `为 ${store.storeName} 实时生成。客户使用任何手机扫码即可直达店铺主页 (${activeRelativePath}) 浏览商品并下单。`
                )}
              </p>
            </div>

            {/* Destination Selector (Profile /@tienda vs Catalog /catalogo/@tienda) */}
            <div className="inline-grid grid-cols-2 p-1 rounded-xl bg-[#0B0F1E]/85 border border-[#22D3EE]/20 shrink-0 self-start">
              <button
                type="button"
                onClick={() => setTargetMode('profile')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all duration-200 cursor-pointer whitespace-nowrap ${
                  targetMode === 'profile'
                    ? 'aurora-btn-primary'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {tr('Perfil /@tienda', 'Profile /@store', '主页 /@店铺')}
              </button>
              <button
                type="button"
                onClick={() => setTargetMode('catalog')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all duration-200 cursor-pointer whitespace-nowrap ${
                  targetMode === 'catalog'
                    ? 'aurora-btn-primary'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {tr('Catálogo Web', 'Catalog Web', '纯目录网页')}
              </button>
            </div>
          </div>

          {/* Copyable Embedded URL */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex-1 min-w-0 flex items-center gap-2 px-3 py-2 rounded-xl aurora-input text-xs font-mono">
              <Link2 className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
              <span className="truncate text-[#F1F5F9]">{activeUrl}</span>
            </div>

            <label className="inline-flex items-center gap-2 text-[11px] text-[#94A3B8] cursor-pointer select-none px-1 shrink-0">
              <input
                type="checkbox"
                checked={includeEmblem}
                onChange={(e) => setIncludeEmblem(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#22D3EE] rounded"
              />
              <span>{tr('Emblema central', 'Center emblem', '中心徽标')}</span>
            </label>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!assets?.pngDataUrl}
              onClick={handleDownloadPng}
              className="aurora-btn-primary min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tr('Descargar QR PNG', 'Download QR PNG', '下载 PNG 二维码')}</span>
            </button>

            <button
              type="button"
              disabled={!assets?.svgString}
              onClick={handleDownloadSvg}
              className="aurora-btn-secondary min-h-[38px] px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileCode2 className="w-3.5 h-3.5 text-[#8B5CF6]" />
              <span>{tr('Descargar SVG', 'Download SVG', '下载矢量 SVG')}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className="aurora-btn-secondary min-h-[38px] px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedUrl ? (
                <Check className="w-3.5 h-3.5 text-[#34D399]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#22D3EE]" />
              )}
              <span>
                {copiedUrl
                  ? tr('Copiado', 'Copied', '已复制')
                  : tr('Copiar Link', 'Copy Link', '复制链接')}
              </span>
            </button>

            <button
              type="button"
              onClick={handleVisitActiveUrl}
              className="aurora-btn-secondary min-h-[38px] px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span>{tr('Probar URL', 'Open Store', '预览店铺')}</span>
            </button>

            <button
              type="button"
              onClick={onOpenStudioModal}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 border border-[#8B5CF6]/35 text-[#E9D5FF] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#8B5CF6]" />
              <span>{tr('Tarjeta Social QR', 'Social QR Poster', '定制社交海报')}</span>
            </button>

            {onOpenCustomizeSettings && (
              <button
                type="button"
                onClick={onOpenCustomizeSettings}
                className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer transition-colors"
              >
                {tr('Editar /@slug', 'Edit /@slug', '修改 /@slug')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
