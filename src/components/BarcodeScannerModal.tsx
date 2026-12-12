import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Product } from '../types';
import {
  Camera,
  X,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Barcode,
  ShoppingCart,
  Volume2,
  VolumeX,
  History,
  Trash2,
  Search,
  Store,
  ExternalLink,
} from 'lucide-react';
import { VENEZUELA_LOCALE, VENEZUELA_TIMEZONE } from '../utils/venezuelaTime';
import { useSubsectionTranslation } from './LanguageSettings';
import { translateUnitLabel } from '../utils/platformLabelsI18n';
import { playScannerBeepSound } from '../utils/alertNotifications';
import { extractStoreTargetFromQrText } from '../utils/socialLinks';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  exchangeRate: number;
  onAddToCart?: (product: Product) => void;
  onUpdateStock?: (productId: string, delta: number) => void;
  onSelectProduct?: (product: Product) => void;
  onOpenStoreSlug?: (slug: string, catalogOnly?: boolean) => void;
}

interface RecentScannedItem {
  productId: string;
  name: string;
  sku: string;
  barcode: string;
  priceUSD: number;
  stock: number;
  minStock: number;
  unit: string;
  scannedAt: string;
}

const RECENT_SCANS_SESSION_KEY = 'smith_scanner_recent_products_v1';
const MAX_RECENT_SCANS = 5;

function loadRecentScansFromSession(): RecentScannedItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(RECENT_SCANS_SESSION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentScannedItem =>
          Boolean(item && typeof item.productId === 'string' && typeof item.name === 'string')
      )
      .slice(0, MAX_RECENT_SCANS);
  } catch {
    return [];
  }
}

function saveRecentScansToSession(items: RecentScannedItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(
      RECENT_SCANS_SESSION_KEY,
      JSON.stringify(items.slice(0, MAX_RECENT_SCANS))
    );
  } catch {
    // Ignore storage quota errors
  }
}

// Audio feedback uses shared AudioContext in alertNotifications.ts to avoid hardware context limits

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  products,
  exchangeRate,
  onAddToCart,
  onUpdateStock,
  onSelectProduct,
  onOpenStoreSlug,
}) => {
  const { lang, tr } = useSubsectionTranslation('warehouse');
  const [scannerActive, setScannerActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastScannedCode, setLastScannedCode] = useState<string | null>(null);
  const [matchedProduct, setMatchedProduct] = useState<Product | null>(null);
  const [matchedStoreTarget, setMatchedStoreTarget] = useState<{
    slug: string;
    catalogOnly: boolean;
  } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [recentScans, setRecentScans] = useState<RecentScannedItem[]>(() =>
    loadRecentScansFromSession()
  );

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerContainerId = 'mobile-barcode-reader';
  const scanLockRef = useRef<boolean>(false);
  const scanLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep latest products & preferences accessible to camera decode callbacks
  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const onSelectProductRef = useRef(onSelectProduct);
  onSelectProductRef.current = onSelectProduct;

  const pushRecentScan = (product: Product) => {
    const nowTime = new Date().toLocaleTimeString(VENEZUELA_LOCALE, {
      timeZone: VENEZUELA_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const entry: RecentScannedItem = {
      productId: product.id,
      name: product.name,
      sku: product.sku,
      barcode: product.barcode,
      priceUSD: product.priceUSD,
      stock: product.stock,
      minStock: product.minStock,
      unit: product.unit,
      scannedAt: nowTime,
    };

    setRecentScans((prev) => {
      const next = [entry, ...prev.filter((item) => item.productId !== product.id)].slice(
        0,
        MAX_RECENT_SCANS
      );
      saveRecentScansToSession(next);
      return next;
    });
  };

  // Handle scanned code
  const handleCodeDetected = (code: string) => {
    if (scanLockRef.current) return;
    scanLockRef.current = true;

    if (soundEnabledRef.current) {
      playScannerBeepSound();
    }
    if (navigator.vibrate) {
      navigator.vibrate(80);
    }

    setLastScannedCode(code);

    const storeTarget = extractStoreTargetFromQrText(code);
    if (storeTarget) {
      setMatchedStoreTarget(storeTarget);
      setMatchedProduct(null);
      if (scanLockTimerRef.current) {
        clearTimeout(scanLockTimerRef.current);
      }
      scanLockTimerRef.current = setTimeout(() => {
        scanLockRef.current = false;
        scanLockTimerRef.current = null;
      }, 1500);
      return;
    }

    setMatchedStoreTarget(null);
    const normalizedCode = code.trim().toLowerCase();
    const found = productsRef.current.find(
      (p) => p.barcode.toLowerCase() === normalizedCode || p.sku.toLowerCase() === normalizedCode
    );

    if (found) {
      setMatchedProduct(found);
      pushRecentScan(found);
      onSelectProductRef.current?.(found);
    } else {
      setMatchedProduct(null);
    }

    // Release scan lock after 1.5 seconds so user can scan next bottle
    if (scanLockTimerRef.current) {
      clearTimeout(scanLockTimerRef.current);
    }
    scanLockTimerRef.current = setTimeout(() => {
      scanLockRef.current = false;
      scanLockTimerRef.current = null;
    }, 1500);
  };

  const handleSelectRecentItem = (recent: RecentScannedItem) => {
    const liveProduct =
      products.find((p) => p.id === recent.productId) ||
      products.find((p) => p.barcode === recent.barcode) ||
      null;

    if (liveProduct) {
      setMatchedProduct(liveProduct);
      setLastScannedCode(liveProduct.barcode);
      onSelectProduct?.(liveProduct);
    } else {
      setLastScannedCode(recent.barcode);
      setMatchedProduct(null);
    }
  };

  const handleClearRecentScans = () => {
    setRecentScans([]);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(RECENT_SCANS_SESSION_KEY);
      } catch {
        // ignore
      }
    }
  };

  // Keep matchedProduct synced with live stock updates while modal is open
  const liveMatchedProduct = matchedProduct
    ? products.find((p) => p.id === matchedProduct.id) || matchedProduct
    : null;

  // Start the camera
  useEffect(() => {
    if (!isOpen) {
      if (scanLockTimerRef.current) {
        clearTimeout(scanLockTimerRef.current);
        scanLockTimerRef.current = null;
      }
      scanLockRef.current = false;
      if (scannerRef.current) {
        if (scannerRef.current.isScanning) {
          scannerRef.current.stop().catch(console.error);
        }
        scannerRef.current = null;
      }
      setScannerActive(false);
      setCameraError(null);
      setLastScannedCode(null);
      setMatchedProduct(null);
      setMatchedStoreTarget(null);
      return;
    }

    const startScanner = async () => {
      try {
        setCameraError(null);

        if (typeof window !== 'undefined' && !window.isSecureContext) {
          setCameraError(
            tr(
              'La cámara en móvil/iPhone requiere conexión HTTPS segura. Usa el campo manual o lector USB abajo.',
              'Mobile/iPhone camera requires a secure HTTPS connection. Use manual input or USB scanner below.',
              '手机端调用摄像头需要安全的 HTTPS 连接，请使用下方手动输入或 USB 扫码枪。'
            )
          );
          return;
        }
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
          setCameraError(
            tr(
              'Este navegador no expone cámara en vivo. Puedes escribir el código de barras o usar lector USB abajo.',
              'This browser does not expose a live camera. Type the barcode or use a USB scanner below.',
              '当前浏览器不支持实时调用摄像头，可在下方手动输入条码或使用 USB 扫码枪。'
            )
          );
          return;
        }

        let devices: { id: string; label: string }[] = [];
        let preferredCameraId: string | null = null;
        try {
          devices = await Html5Qrcode.getCameras();
          if (devices && devices.length > 0) {
            setCameras(devices);
            const backCam = devices.find(
              (d) =>
                d.label.toLowerCase().includes('back') ||
                d.label.toLowerCase().includes('rear') ||
                d.label.toLowerCase().includes('ambiente') ||
                d.label.toLowerCase().includes('trasera')
            );
            preferredCameraId = backCam ? backCam.id : devices[0].id;
            setSelectedCameraId(preferredCameraId);
          }
        } catch {
          // On iOS Safari before permission is granted, getCameras may fail until start() prompts
        }

        const scanner = new Html5Qrcode(scannerContainerId, {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
          verbose: false,
        });
        scannerRef.current = scanner;

        const scanConfig = {
          fps: 12,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1.333,
        };

        const cameraTargets: Array<string | { facingMode: string }> = [
          { facingMode: 'environment' },
        ];
        if (preferredCameraId) cameraTargets.push(preferredCameraId);
        cameraTargets.push({ facingMode: 'user' });

        let started = false;
        let lastErr: unknown = null;
        for (const target of cameraTargets) {
          try {
            await scanner.start(
              target,
              scanConfig,
              (decodedText) => {
                handleCodeDetected(decodedText.trim());
              },
              () => {
                // normal frame without code
              }
            );
            started = true;
            break;
          } catch (attemptErr) {
            lastErr = attemptErr;
            const msg = attemptErr instanceof Error ? attemptErr.message : String(attemptErr);
            if (msg.includes('NotAllowedError') || msg.includes('Permission')) {
              throw attemptErr;
            }
          }
        }

        if (!started) {
          throw lastErr || new Error('Camera init failed');
        }

        setScannerActive(true);
      } catch (err: unknown) {
        console.warn('Camera start error:', err);
        setScannerActive(false);
        const errMsg = err instanceof Error ? err.message : String(err);
        if (errMsg.includes('NotAllowedError') || errMsg.includes('Permission')) {
          setCameraError(
            tr(
              'Permiso de cámara denegado. Usa el lector USB / entrada manual o los códigos de muestra abajo.',
              'Camera permission denied. Use USB scanner / manual input or sample codes below.',
              '摄像头权限被拒绝，请使用 USB 扫码枪 / 手动输入或点击下方测试条码。'
            )
          );
        } else {
          setCameraError(
            tr(
              'No se detectó cámara activa. En PC o móvil puedes usar el campo manual / lector USB abajo.',
              'No active camera detected. Use manual input or a USB barcode scanner below.',
              '未检测到可用摄像头，请使用下方手动输入框或 USB 扫码枪。'
            )
          );
        }
      }
    };

    const timer = setTimeout(() => {
      startScanner();
    }, 200);

    // Ensure iPhone Safari always keeps <video> inline (never opens fullscreen native player)
    const enforceInlineVideo = () => {
      const container = document.getElementById(scannerContainerId);
      const vid = container?.querySelector('video');
      if (vid) {
        vid.setAttribute('playsinline', 'true');
        vid.setAttribute('webkit-playsinline', 'true');
        vid.setAttribute('muted', 'true');
        vid.playsInline = true;
        vid.muted = true;
      }
    };
    const obs = new MutationObserver(enforceInlineVideo);
    const targetEl = document.getElementById(scannerContainerId);
    if (targetEl) {
      obs.observe(targetEl, { childList: true, subtree: true });
      enforceInlineVideo();
    }

    return () => {
      clearTimeout(timer);
      if (scanLockTimerRef.current) {
        clearTimeout(scanLockTimerRef.current);
        scanLockTimerRef.current = null;
      }
      scanLockRef.current = false;
      obs.disconnect();
      if (scannerRef.current) {
        if (scannerRef.current.isScanning) {
          scannerRef.current.stop().catch(console.error);
        }
        scannerRef.current = null;
      }
    };
  }, [isOpen]);

  const handleCycleCamera = async () => {
    if (cameras.length < 2 || !scannerRef.current) return;
    const currentIdx = cameras.findIndex((c) => c.id === selectedCameraId);
    const nextCam = cameras[(currentIdx + 1) % cameras.length];
    try {
      if (scannerRef.current.isScanning) {
        await scannerRef.current.stop();
      }
      setSelectedCameraId(nextCam.id);
      await scannerRef.current.start(
        nextCam.id,
        { fps: 12, qrbox: { width: 260, height: 160 }, aspectRatio: 1.333 },
        (decodedText) => handleCodeDetected(decodedText.trim()),
        () => {}
      );
      const vid = document.getElementById(scannerContainerId)?.querySelector('video');
      if (vid) {
        vid.setAttribute('playsinline', 'true');
        vid.playsInline = true;
        vid.muted = true;
      }
    } catch (err) {
      console.warn('Error switching camera:', err);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] bg-[#0B0F1E]/84 backdrop-blur-md flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 safe-area-bottom">
      {/* Container */}
      <div className="aurora-glass-deep border-t sm:border border-[#22D3EE]/30 rounded-t-3xl sm:rounded-2xl max-w-lg w-full max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-200">
        {/* Top Header */}
        <div className="p-3.5 sm:p-4 bg-[#0B0F1E]/85 border-b border-[#22D3EE]/15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#22D3EE]/12 border border-[#22D3EE]/30 flex items-center justify-center text-[#22D3EE] shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-[#F1F5F9] text-sm sm:text-base font-display truncate">
                {tr('Lector de Códigos de Barra', 'Barcode Scanner', '条形码与二维码扫描')}
              </h3>
              <p className="text-[11px] text-[#94A3B8] truncate">
                {tr(
                  'Apunta la cámara del móvil a la botella o caja',
                  'Point your camera at the product barcode or box',
                  '请将摄像头对准商品包装上的条形码'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {cameras.length > 1 && scannerActive && (
              <button
                type="button"
                onClick={handleCycleCamera}
                className="min-w-[44px] min-h-[44px] p-2 text-[#94A3B8] hover:text-[#22D3EE] rounded-xl hover:bg-[#141A33] transition-colors flex items-center justify-center"
                title={tr('Cambiar lente / cámara', 'Switch camera lens', '切换摄像头')}
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="min-w-[44px] min-h-[44px] p-2 text-[#94A3B8] hover:text-[#F1F5F9] rounded-xl hover:bg-[#141A33] transition-colors flex items-center justify-center"
              title={
                soundEnabled
                  ? tr('Silenciar pitido', 'Mute beep', '静音提示音')
                  : tr('Activar sonido', 'Enable beep', '开启提示音')
              }
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#22D3EE]" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] p-2 text-[#94A3B8] hover:text-[#F1F5F9] rounded-xl hover:bg-[#141A33] transition-colors flex items-center justify-center"
              aria-label={tr('Cerrar escáner', 'Close scanner', '关闭扫描器')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Camera Viewport & Reticle Area */}
        <div className="relative bg-black flex-1 min-h-[210px] sm:min-h-[260px] flex items-center justify-center overflow-hidden">
          <div
            id={scannerContainerId}
            className="w-full h-full [&_video]:object-cover [&_video]:w-full [&_video]:h-full"
          />

          {/* Scanner Overlay */}
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6">
            <div className="w-56 h-56 border-2 border-[#22D3EE]/75 rounded-2xl relative shadow-[0_0_0_9999px_rgba(11,15,30,0.62)]">
              <div className="absolute -top-1 -left-1 w-5 h-5 border-t-4 border-l-4 border-[#22D3EE] rounded-tl-lg" />
              <div className="absolute -top-1 -right-1 w-5 h-5 border-t-4 border-r-4 border-[#8B5CF6] rounded-tr-lg" />
              <div className="absolute -bottom-1 -left-1 w-5 h-5 border-b-4 border-l-4 border-[#8B5CF6] rounded-bl-lg" />
              <div className="absolute -bottom-1 -right-1 w-5 h-5 border-b-4 border-r-4 border-[#22D3EE] rounded-br-lg" />

              <div className="absolute left-2 right-2 h-0.5 bg-gradient-to-r from-[#22D3EE] via-[#8B5CF6] to-[#22D3EE] shadow-[0_0_10px_#22D3EE] animate-bounce duration-1000 top-1/2 -translate-y-1/2" />
            </div>

            <span className="text-[11px] text-[#22D3EE] font-medium bg-[#0B0F1E]/85 px-3 py-1 rounded-full mt-4 backdrop-blur-sm border border-[#22D3EE]/25">
              {tr('Enfoca el QR de tienda o código de barras', 'Align store QR or barcode inside frame', '将店铺二维码或条码对准框内')}
            </span>
          </div>

          {cameraError && (
            <div className="absolute inset-0 bg-[#0B0F1E]/95 flex flex-col items-center justify-center p-6 text-center space-y-3">
              <AlertCircle className="w-10 h-10 text-[#FBBF24]" />
              <p className="text-xs text-[#94A3B8] max-w-xs leading-relaxed">{cameraError}</p>
              <span className="text-[11px] text-[#22D3EE] font-semibold">
                {tr(
                  '¡Puedes tocar los códigos de muestra abajo para probar!',
                  'Tap any sample barcode below to test!',
                  '您可以点击下方快速条码立即测试！'
                )}
              </span>
            </div>
          )}
        </div>

        {/* Result, Manual/USB Input, Session History (Last 5) & Quick Actions Drawer */}
        <div className="p-4 bg-[#0B0F1E]/92 border-t border-[#22D3EE]/15 space-y-3.5 overflow-y-auto max-h-[45dvh]">
          {/* Manual / PC USB Barcode Pistol Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!manualCodeInput.trim()) return;
              scanLockRef.current = false;
              handleCodeDetected(manualCodeInput.trim());
              setManualCodeInput('');
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Barcode className="w-4 h-4 text-[#22D3EE]/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="text"
                value={manualCodeInput}
                onChange={(e) => setManualCodeInput(e.target.value)}
                placeholder={tr(
                  'Escribir código de barras / SKU o usar pistola USB...',
                  'Type barcode / SKU or scan with USB gun...',
                  '输入条形码 / SKU 或使用 USB 扫码枪...'
                )}
                className="w-full min-h-[42px] pl-9 pr-3 py-2 aurora-input rounded-xl text-xs"
              />
            </div>
            <button
              type="submit"
              className="min-h-[42px] px-3.5 py-2 aurora-btn-primary rounded-xl text-xs flex items-center gap-1.5 shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{tr('Buscar', 'Search', '查找')}</span>
            </button>
          </form>

          {/* Matched store QR card OR matched product card */}
          {matchedStoreTarget ? (
            <div className="p-3.5 aurora-card rounded-2xl border border-[#22D3EE]/45 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[#22D3EE] text-xs font-semibold">
                    <Store className="w-4 h-4 shrink-0" />
                    <span>
                      {tr(
                        'QR de tienda reconocido',
                        'Store QR detected',
                        '已识别店铺专属二维码'
                      )}
                    </span>
                  </div>
                  <h4 className="text-[#F1F5F9] font-semibold text-sm mt-0.5 font-mono truncate">
                    {matchedStoreTarget.catalogOnly
                      ? `/catalogo/@${matchedStoreTarget.slug}`
                      : `/@${matchedStoreTarget.slug}`}
                  </h4>
                </div>
                {onOpenStoreSlug && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenStoreSlug(matchedStoreTarget.slug, matchedStoreTarget.catalogOnly);
                      onClose();
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 aurora-btn-primary rounded-xl text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>
                      {matchedStoreTarget.catalogOnly
                        ? tr('Abrir Catálogo', 'Open Catalog', '打开目录')
                        : tr('Abrir Tienda', 'Open Store', '进入店铺')}
                    </span>
                  </button>
                )}
              </div>
            </div>
          ) : liveMatchedProduct ? (
            <div className="p-3.5 aurora-card rounded-2xl border border-[#34D399]/40 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[#34D399] text-xs font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{tr('Producto identificado', 'Product matched', '已识别商品')}</span>
                  </div>
                  <h4 className="text-[#F1F5F9] font-semibold text-sm mt-0.5 font-display truncate">
                    {liveMatchedProduct.name}
                  </h4>
                  <span className="text-[#94A3B8] text-[11px] font-mono block truncate">
                    {tr('Código:', 'Barcode:', '条码：')} {liveMatchedProduct.barcode} · SKU:{' '}
                    {liveMatchedProduct.sku}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono font-bold text-[#22D3EE] text-base tabular-nums">
                    ${liveMatchedProduct.priceUSD.toFixed(2)}
                  </div>
                  <span className="text-[10px] font-mono text-[#94A3B8] block tabular-nums">
                    {(liveMatchedProduct.priceUSD * exchangeRate).toFixed(0)} Bs.
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-[#94A3B8] pt-2 border-t border-[#22D3EE]/15">
                <span className="text-[#94A3B8] font-mono tabular-nums">
                  {tr('Stock actual:', 'Current stock:', '当前库存：')}{' '}
                  <strong
                    className={
                      liveMatchedProduct.stock <= liveMatchedProduct.minStock
                        ? 'text-[#FBBF24]'
                        : 'text-[#F1F5F9]'
                    }
                  >
                    {liveMatchedProduct.stock} {translateUnitLabel(liveMatchedProduct.unit, lang, liveMatchedProduct.stock !== 1)}
                  </strong>
                </span>

                <div className="flex items-center gap-2">
                  {onAddToCart && (
                    <button
                      type="button"
                      onClick={() => {
                        onAddToCart(liveMatchedProduct);
                        onClose();
                      }}
                      className="px-3 py-1.5 min-h-[36px] aurora-btn-primary rounded-xl text-xs flex items-center gap-1.5"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>{tr('Agregar a Caja', 'Add to POS', '加入收银台')}</span>
                    </button>
                  )}

                  {onUpdateStock && (
                    <button
                      type="button"
                      onClick={() => onUpdateStock(liveMatchedProduct.id, 1)}
                      className="px-2.5 py-1.5 min-h-[36px] aurora-btn-secondary text-[#34D399] hover:border-[#34D399]/45 rounded-xl font-semibold text-xs"
                      title={tr('Sumar 1 unidad recibida', 'Add 1 unit in', '入库 +1 件')}
                    >
                      {tr('+1 Entrada', '+1 Stock In', '+1 入库')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : lastScannedCode ? (
            <div className="p-3 bg-[#141A33]/75 rounded-xl border border-[#FBBF24]/35 text-xs flex items-center justify-between">
              <div>
                <span className="text-[#94A3B8] block">
                  {tr('Código escaneado:', 'Scanned code:', '已扫描条码：')}
                </span>
                <span className="font-mono text-[#F1F5F9] font-bold">{lastScannedCode}</span>
                <span className="text-[#FBBF24] block text-[11px]">
                  {tr(
                    'No coincide con ningún producto en almacén ni enlace de tienda',
                    'Does not match any warehouse product or store QR link',
                    '未匹配到仓库商品或店铺二维码'
                  )}
                </span>
              </div>
            </div>
          ) : null}

          {/* Local Session History: Last 5 Scanned Products */}
          <div className="space-y-2 border-t border-[#22D3EE]/15 pt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F9]">
                <History className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                <span>
                  {tr('Últimos escaneos', 'Recent scans', '最近扫描')} ({recentScans.length}/
                  {MAX_RECENT_SCANS})
                </span>
              </div>

              {recentScans.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearRecentScans}
                  className="text-[11px] text-[#94A3B8] hover:text-[#FB7185] flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#141A33] transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{tr('Limpiar', 'Clear', '清空')}</span>
                </button>
              )}
            </div>

            {recentScans.length === 0 ? (
              <p className="text-[11px] text-[#94A3B8] py-1">
                {tr(
                  'Los últimos 5 productos que escanees en esta sesión aparecerán aquí para consulta rápida.',
                  'The last 5 products you scan this session will appear here for quick access.',
                  '本次会话最近扫描的 5 件商品将显示在此处以便快速查看。'
                )}
              </p>
            ) : (
              <div className="divide-y divide-[#22D3EE]/10 rounded-xl border border-[#22D3EE]/15 bg-[#141A33]/65 overflow-hidden">
                {recentScans.map((entry) => {
                  const liveItem = products.find((p) => p.id === entry.productId);
                  const currentStock = liveItem ? liveItem.stock : entry.stock;
                  const currentPrice = liveItem ? liveItem.priceUSD : entry.priceUSD;
                  const currentMinStock = liveItem ? liveItem.minStock : entry.minStock;
                  const isActive = liveMatchedProduct?.id === entry.productId;

                  return (
                    <div
                      key={entry.productId}
                      className={`flex items-center justify-between gap-2 px-3 py-2 min-h-[44px] transition-colors ${
                        isActive ? 'bg-[#22D3EE]/12' : 'hover:bg-[#141A33]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectRecentItem(entry)}
                        className="flex-1 min-w-0 text-left py-0.5"
                      >
                        <div className="text-xs font-semibold text-[#F1F5F9] truncate">
                          {entry.name}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] font-mono tabular-nums truncate">
                          <span>{entry.sku}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{entry.scannedAt}</span>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={
                              currentStock <= currentMinStock ? 'text-[#FBBF24]' : 'text-[#94A3B8]'
                            }
                          >
                            {currentStock} {translateUnitLabel(entry.unit, lang, currentStock !== 1)}
                          </span>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-mono font-bold text-[#22D3EE] tabular-nums">
                          ${currentPrice.toFixed(2)}
                        </span>
                        {onAddToCart && liveItem && (
                          <button
                            type="button"
                            onClick={() => {
                              onAddToCart(liveItem);
                              onClose();
                            }}
                            className="p-2 min-w-[36px] min-h-[36px] rounded-xl aurora-btn-secondary text-[#22D3EE] hover:bg-gradient-to-r hover:from-[#22D3EE] hover:to-[#8B5CF6] hover:text-[#070B16] transition-all flex items-center justify-center"
                            title={tr(
                              `Agregar ${liveItem.name} a Caja`,
                              `Add ${liveItem.name} to POS`,
                              `将 ${liveItem.name} 加入收银台`
                            )}
                            aria-label={tr(
                              `Agregar ${liveItem.name} a Caja`,
                              `Add ${liveItem.name} to POS`,
                              `将 ${liveItem.name} 加入收银台`
                            )}
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick Test Barcode Buttons */}
          {products.length > 0 && (
            <div className="space-y-1.5 border-t border-[#22D3EE]/12 pt-3">
              <span className="text-[11px] text-[#94A3B8] font-medium block">
                {tr(
                  'Lectura rápida de inventario (1 toque):',
                  'Quick inventory scan (1 tap):',
                  '库存快速扫码测试（一键）：'
                )}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {products.slice(0, 4).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleCodeDetected(p.barcode)}
                    className="p-2 min-h-[44px] rounded-xl bg-[#141A33]/70 hover:bg-[#141A33] border border-[#22D3EE]/15 hover:border-[#22D3EE]/45 text-left transition-colors flex items-center justify-between"
                  >
                    <div className="truncate pr-1">
                      <span className="text-[#F1F5F9] text-[11px] font-medium block truncate">
                        {p.name.split('(')[0]}
                      </span>
                      <span className="text-[10px] font-mono text-[#22D3EE]/85">{p.barcode}</span>
                    </div>
                    <Barcode className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
