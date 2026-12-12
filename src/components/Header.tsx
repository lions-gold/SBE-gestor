import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Globe,
  Camera,
  Store,
  ShieldCheck,
  ShoppingBag,
  Package,
  Menu,
  X,
  LogOut,
  Wifi,
  WifiOff,
  Layers,
  BarChart3,
  MessageCircle,
  ChevronRight,
  FileDown,
  Video,
} from 'lucide-react';
import { MaterialAssembleLogo } from './MaterialAssembleLogo';
import { AppMainView } from '../utils/seoAndAnalytics';
import { useLanguage } from '../i18n/LanguageContext';
import { LanguageSwitcher } from '../i18n/LanguageSwitcher';
import { PWAInstallButton } from './PWAInstallButton';
import { GoogleAuthButton } from './GoogleAuthButton';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { getOfflineQueue, subscribeOfflineQueue } from '../services/offlineSyncService';
import { downloadTrilingualPlatformGuidePDF } from '../utils/platformGuideExport';

interface HeaderProps {
  currentView: AppMainView;
  onNavigate: (view: AppMainView) => void;
  exchangeRate: number;
  onOpenGitHub: () => void;
  onOpenScanner?: () => void;
  showWarehousePos?: boolean;
  authUser?: User | null;
  onSignOut?: () => Promise<void>;
  isOfflinePanelOpen?: boolean;
  onToggleOfflinePanel?: () => void;
  onOpenVideoGuides?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentView,
  onNavigate,
  onOpenScanner,
  showWarehousePos = false,
  authUser = null,
  onSignOut,
  isOfflinePanelOpen = false,
  onToggleOfflinePanel,
  onOpenVideoGuides,
}) => {
  const { t, tr } = useLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const { isOnline } = useOnlineStatus();
  const [pendingOfflineCount, setPendingOfflineCount] = useState<number>(() => getOfflineQueue().length);

  useEffect(() => {
    const unsub = subscribeOfflineQueue((next) => setPendingOfflineCount(next.length));
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const menuItemClass = (active: boolean) =>
    `w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border text-left text-sm font-medium flex items-center justify-between gap-3 active:scale-[0.99] transition-all duration-200 ${
      active
        ? 'aurora-nav-active font-semibold'
        : 'bg-[#141A33]/65 border-[#22D3EE]/12 text-[#F1F5F9] hover:bg-[#141A33]/90 hover:border-[#22D3EE]/35'
    }`;

  const handleMenuNav = (view: AppMainView) => {
    setMenuOpen(false);
    onNavigate(view);
  };

  const handleNavigateServiceSection = (sectionId: string) => {
    setMenuOpen(false);
    if (currentView !== 'landing') {
      onNavigate('landing');
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-50 w-full bg-[#0B0F1E]/82 backdrop-blur-xl border-b border-[#22D3EE]/15 shadow-[0_12px_36px_-18px_rgba(4,7,18,0.88)] safe-area-top safe-area-x transition-colors duration-250"
    >
      <div className="relative max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-3 lg:gap-4 min-w-0">
        {/* Zone 1: Brand Wordmark */}
        <button
          onClick={() => handleMenuNav('landing')}
          className="flex items-center text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]/60 rounded-lg min-w-0 shrink h-9 sm:h-10"
          title="Smith Solutions E-Commerce"
        >
          <MaterialAssembleLogo size="sm" variant="compact" />
        </button>

        {/* Zone 2 & 3: Utility Controls + Primary Action + Unified Horizontal-Bars Menu (All Devices) */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onToggleOfflinePanel && (
            <button
              type="button"
              onClick={onToggleOfflinePanel}
              aria-pressed={isOfflinePanelOpen}
              title={
                !isOnline
                  ? tr(
                      'Modo Offline Activo — Ver datos y ventas locales',
                      'Offline Mode Active — View local data and sales',
                      '离线模式已启用 — 查看本地数据与销售'
                    )
                  : pendingOfflineCount > 0
                    ? tr(
                        `${pendingOfflineCount} operación(es) locales por sincronizar`,
                        `${pendingOfflineCount} local operation(s) pending sync`,
                        `${pendingOfflineCount} 项本地操作待同步`
                      )
                    : tr(
                        'Respaldo y Modo Offline',
                        'Backup & Offline Mode',
                        '离线模式与本地备份'
                      )
              }
              className={`hidden sm:inline-flex items-center justify-center gap-1.5 px-2.5 h-9 sm:h-10 rounded-xl border text-xs font-medium transition-colors shrink-0 whitespace-nowrap ${
                !isOnline || pendingOfflineCount > 0
                  ? 'bg-[#FBBF24]/15 border-[#FBBF24]/40 text-[#FBBF24] hover:bg-[#FBBF24]/25'
                  : isOfflinePanelOpen
                    ? 'bg-[#141A33] border-[#22D3EE]/45 text-[#22D3EE]'
                    : 'bg-[#141A33]/70 hover:bg-[#141A33] border-[#22D3EE]/18 text-[#F1F5F9] hover:text-white'
              }`}
            >
              {!isOnline ? (
                <WifiOff className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              )}
              <span className="hidden 2xl:inline">
                {!isOnline
                  ? tr('Offline', 'Offline', '离线')
                  : tr('Respaldo', 'Backup', '备份')}
              </span>
              {pendingOfflineCount > 0 && (
                <span className="font-mono font-bold text-[11px] bg-[#FBBF24] text-[#070B16] px-1.5 rounded tabular-nums">
                  {pendingOfflineCount}
                </span>
              )}
            </button>
          )}

          <PWAInstallButton />
          <LanguageSwitcher compact />

          {authUser ? (
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 h-10 rounded-xl bg-[#141A33]/70 border border-[#22D3EE]/18 max-w-[150px] xl:max-w-[180px]">
              {authUser.photoURL ? (
                <img
                  src={authUser.photoURL}
                  alt={authUser.displayName || authUser.email || 'Google'}
                  className="w-6 h-6 rounded-full object-cover shrink-0 ring-1 ring-[#22D3EE]/40"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-[#22D3EE]/20 text-[#22D3EE] font-bold text-xs flex items-center justify-center shrink-0">
                  {(authUser.displayName || authUser.email || 'U').charAt(0).toUpperCase()}
                </span>
              )}
              <span className="text-xs text-[#F1F5F9] truncate font-medium">
                {authUser.displayName?.split(' ')[0] || authUser.email?.split('@')[0]}
              </span>
              {onSignOut && (
                <button
                  type="button"
                  onClick={() => {
                    onSignOut().catch(() => {});
                  }}
                  className="p-1 rounded text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#141A33] transition-colors shrink-0"
                  title={tr('Cerrar sesión de Google', 'Sign out of Google', '退出 Google 登录')}
                  aria-label={tr('Cerrar sesión de Google', 'Sign out of Google', '退出 Google 登录')}
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="hidden lg:flex items-center">
              <GoogleAuthButton
                label={tr('Acceder', 'Sign In', '登录')}
                variant="compact"
                showDeviceNotice={false}
                className="!h-10 !min-h-[40px] !py-0"
              />
            </div>
          )}

          {onOpenScanner && (
            <button
              onClick={onOpenScanner}
              className="hidden sm:flex lg:hidden w-10 h-10 text-[#22D3EE] bg-[#141A33]/75 border border-[#22D3EE]/25 rounded-xl hover:bg-[#141A33] active:scale-95 transition-all items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]/60 shrink-0"
              title={t.header.scannerTitle}
              aria-label={t.header.scannerTitle}
            >
              <Camera className="w-4 h-4" />
            </button>
          )}

          <button
            onClick={() => onNavigate(currentView === 'landing' ? 'merchant' : 'landing')}
            className="hidden xl:inline-flex px-3.5 h-10 text-xs xl:text-sm aurora-btn-primary rounded-xl whitespace-nowrap shrink-0 items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
          >
            {currentView === 'landing' ? (
              <>
                <Store className="w-4 h-4 shrink-0" />
                <span>{t.header.createStoreFull}</span>
              </>
            ) : (
              <>
                <Globe className="w-4 h-4 shrink-0" />
                <span>{t.header.home}</span>
              </>
            )}
          </button>

          {/* Horizontal-Bars Menu Toggle (All Viewports: Mobile, Tablet, Laptop & PC) */}
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className={`h-9 sm:h-10 px-2.5 lg:px-3.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all duration-200 active:scale-95 shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]/60 ${
              menuOpen
                ? 'bg-[#22D3EE]/15 border-[#22D3EE]/50 text-[#22D3EE] neon-glow-cyan'
                : 'bg-[#141A33]/75 hover:bg-[#141A33] border-[#22D3EE]/25 text-[#F1F5F9]'
            }`}
            aria-label={menuOpen ? t.common.close : t.header.storesAndServices}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
          >
            {menuOpen ? (
              <X className="w-4 h-4 sm:w-5 sm:h-5 text-[#22D3EE] shrink-0" />
            ) : (
              <Menu className="w-4 h-4 sm:w-5 sm:h-5 text-[#22D3EE] shrink-0" />
            )}
            <span className="hidden lg:inline">{t.header.storesAndServices}</span>
          </button>
        </div>

        {/* Desktop & Laptop Floating Horizontal-Bars Dropdown (lg+) */}
        {menuOpen && (
          <div
            role="menu"
            className="hidden lg:block absolute right-6 lg:right-8 top-[calc(100%+8px)] w-[400px] max-w-[calc(100vw-2rem)] rounded-2xl aurora-glass-deep p-4 space-y-4 max-h-[82vh] overflow-y-auto z-50"
          >
            {/* Group 1: Tiendas y Portales */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-[#94A3B8] px-1 tracking-wide">
                {t.header.storesGroup}
              </div>

              <button
                onClick={() => handleMenuNav('landing')}
                className={menuItemClass(currentView === 'landing')}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Globe className="w-4 h-4 text-[#22D3EE] shrink-0" />
                  <span className="truncate">{t.header.home}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
              </button>

              <button
                onClick={() => handleMenuNav('marketplace')}
                className={menuItemClass(currentView === 'marketplace')}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <ShoppingBag className="w-4 h-4 text-[#22D3EE] shrink-0" />
                  <span className="truncate">{t.header.stores}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
              </button>

              <button
                onClick={() => handleMenuNav('merchant')}
                className={menuItemClass(currentView === 'merchant')}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Store className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                  <span className="truncate">{t.header.myStore}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
              </button>

              {showWarehousePos && (
                <button
                  onClick={() => handleMenuNav('app')}
                  className={menuItemClass(currentView === 'app')}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Package className="w-4 h-4 text-[#22D3EE] shrink-0" />
                    <span className="truncate">{t.header.warehousePos}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                </button>
              )}

              <button
                onClick={() => handleMenuNav('admin')}
                className={menuItemClass(currentView === 'admin')}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                  <span className="truncate">{t.header.admin}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
              </button>
            </div>

            <div className="border-t border-[#22D3EE]/12" />

            {/* Group 2: Servicios y Soluciones */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-[#94A3B8] px-1 tracking-wide">
                {t.header.servicesGroup}
              </div>

              <button
                type="button"
                onClick={() => handleNavigateServiceSection('inventario')}
                className={menuItemClass(false)}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Layers className="w-4 h-4 text-[#22D3EE] shrink-0" />
                  <span className="truncate">{t.header.serviceModules}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => handleNavigateServiceSection('comparativa')}
                className={menuItemClass(false)}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <BarChart3 className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                  <span className="truncate">{t.header.serviceComparison}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => handleNavigateServiceSection('contacto')}
                className={menuItemClass(false)}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <MessageCircle className="w-4 h-4 text-[#22D3EE] shrink-0" />
                  <span className="truncate">{t.header.serviceContact}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  downloadTrilingualPlatformGuidePDF('all');
                }}
                className={menuItemClass(false)}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <FileDown className="w-4 h-4 text-[#34D399] shrink-0" />
                  <span className="truncate">{t.header.downloadGuide}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
              </button>

              {onOpenVideoGuides && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenVideoGuides();
                  }}
                  className={menuItemClass(false)}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Video className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                    <span className="truncate">
                      {tr('Video Guías de Uso', 'Video Tutorials', '视频使用教程')}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                </button>
              )}

              {onOpenScanner && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenScanner();
                  }}
                  className={menuItemClass(false)}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Camera className="w-4 h-4 text-[#22D3EE] shrink-0" />
                    <span className="truncate">{t.header.scannerTitle}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                </button>
              )}

              {onToggleOfflinePanel && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleOfflinePanel();
                  }}
                  className={menuItemClass(isOfflinePanelOpen)}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {!isOnline ? (
                      <WifiOff className="w-4 h-4 text-[#FBBF24] shrink-0" />
                    ) : (
                      <Wifi className="w-4 h-4 text-[#34D399] shrink-0" />
                    )}
                    <span className="truncate">
                      {!isOnline
                        ? tr('Modo Offline Activo', 'Offline Mode Active', '离线模式已启用')
                        : tr('Respaldo y Modo Offline', 'Backup & Offline Mode', '离线模式与本地备份')}
                    </span>
                  </span>
                  {pendingOfflineCount > 0 ? (
                    <span className="font-mono font-bold text-xs bg-[#FBBF24] text-[#070B16] px-2 py-0.5 rounded tabular-nums shrink-0">
                      {pendingOfflineCount}
                    </span>
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile & Tablet Full Navigation Drawer (< lg) */}
      {menuOpen && (
        <div className="lg:hidden border-t border-[#22D3EE]/15 bg-[#0B0F1E]/95 backdrop-blur-xl px-4 py-4 space-y-2.5 max-h-[78dvh] overflow-y-auto">
          {/* Google Account Card / Quick Sign-In inside mobile drawer */}
          <div className="p-3 rounded-2xl aurora-card">
            {authUser ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {authUser.photoURL ? (
                    <img
                      src={authUser.photoURL}
                      alt={authUser.displayName || ''}
                      className="w-9 h-9 rounded-full object-cover shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="w-9 h-9 rounded-full bg-[#22D3EE]/20 text-[#22D3EE] font-bold text-sm flex items-center justify-center shrink-0">
                      {(authUser.displayName || authUser.email || 'U').charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F1F5F9] truncate">
                      {authUser.displayName || tr('Cuenta Google', 'Google Account', 'Google 账号')}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] truncate">{authUser.email}</div>
                  </div>
                </div>
                {onSignOut && (
                  <button
                    type="button"
                    onClick={() => {
                      onSignOut().catch(() => {});
                      setMenuOpen(false);
                    }}
                    className="px-3 py-2 min-h-[40px] rounded-xl aurora-btn-secondary text-xs font-medium flex items-center gap-1.5 shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{tr('Salir', 'Sign Out', '退出')}</span>
                  </button>
                )}
              </div>
            ) : (
              <GoogleAuthButton
                label={tr(
                  'Iniciar sesión / Registrarse con Google',
                  'Sign in / Register with Google',
                  '使用 Google 登录 / 注册'
                )}
                variant="primary"
                fullWidth
                onSuccess={() => setMenuOpen(false)}
              />
            )}
          </div>

          <div className="text-[11px] font-semibold text-[#94A3B8] px-1 pt-1">
            {t.header.storesGroup}
          </div>

          <button onClick={() => handleMenuNav('landing')} className={menuItemClass(currentView === 'landing')}>
            <span className="flex items-center gap-3 min-w-0">
              <Globe className="w-5 h-5 text-[#22D3EE] shrink-0" />
              <span className="truncate">{t.header.home}</span>
            </span>
          </button>

          <button onClick={() => handleMenuNav('marketplace')} className={menuItemClass(currentView === 'marketplace')}>
            <span className="flex items-center gap-3 min-w-0">
              <ShoppingBag className="w-5 h-5 text-[#22D3EE] shrink-0" />
              <span className="truncate">{t.header.stores}</span>
            </span>
          </button>

          <button onClick={() => handleMenuNav('merchant')} className={menuItemClass(currentView === 'merchant')}>
            <span className="flex items-center gap-3 min-w-0">
              <Store className="w-5 h-5 text-[#8B5CF6] shrink-0" />
              <span className="truncate">{t.header.myStore}</span>
            </span>
          </button>

          {showWarehousePos && (
            <button onClick={() => handleMenuNav('app')} className={menuItemClass(currentView === 'app')}>
              <span className="flex items-center gap-3 min-w-0">
                <Package className="w-5 h-5 text-[#22D3EE] shrink-0" />
                <span className="truncate">{t.header.warehousePos}</span>
              </span>
            </button>
          )}

          <button onClick={() => handleMenuNav('admin')} className={menuItemClass(currentView === 'admin')}>
            <span className="flex items-center gap-3 min-w-0">
              <ShieldCheck className="w-5 h-5 text-[#8B5CF6] shrink-0" />
              <span className="truncate">{t.header.admin}</span>
            </span>
          </button>

          <div className="text-[11px] font-semibold text-[#94A3B8] px-1 pt-2">
            {t.header.servicesGroup}
          </div>

          <button
            type="button"
            onClick={() => handleNavigateServiceSection('inventario')}
            className={menuItemClass(false)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Layers className="w-5 h-5 text-[#22D3EE] shrink-0" />
              <span className="truncate">{t.header.serviceModules}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigateServiceSection('comparativa')}
            className={menuItemClass(false)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <BarChart3 className="w-5 h-5 text-[#8B5CF6] shrink-0" />
              <span className="truncate">{t.header.serviceComparison}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigateServiceSection('contacto')}
            className={menuItemClass(false)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <MessageCircle className="w-5 h-5 text-[#22D3EE] shrink-0" />
              <span className="truncate">{t.header.serviceContact}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              downloadTrilingualPlatformGuidePDF('all');
            }}
            className={menuItemClass(false)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <FileDown className="w-5 h-5 text-[#34D399] shrink-0" />
              <span className="truncate">{t.header.downloadGuide}</span>
            </span>
          </button>

          {onOpenVideoGuides && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenVideoGuides();
              }}
              className={menuItemClass(false)}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Video className="w-5 h-5 text-[#8B5CF6] shrink-0" />
                <span className="truncate">
                  {tr('Video Guías de Uso', 'Video Tutorials', '视频使用教程')}
                </span>
              </span>
            </button>
          )}

          {onToggleOfflinePanel && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onToggleOfflinePanel();
              }}
              className="w-full min-h-[48px] px-4 py-3 rounded-2xl aurora-card text-[#F1F5F9] hover:border-[#22D3EE]/45 text-left text-sm font-medium flex items-center justify-between gap-3 transition-colors"
            >
              <span className="flex items-center gap-3 min-w-0">
                {!isOnline ? (
                  <WifiOff className="w-5 h-5 text-[#FBBF24] shrink-0" />
                ) : (
                  <Wifi className="w-5 h-5 text-[#34D399] shrink-0" />
                )}
                <span className="truncate">
                  {!isOnline
                    ? tr('Modo Offline Activo', 'Offline Mode Active', '离线模式已启用')
                    : tr('Respaldo y Modo Offline', 'Backup & Offline Mode', '离线模式与本地备份')}
                </span>
              </span>
              {pendingOfflineCount > 0 && (
                <span className="font-mono font-bold text-xs bg-[#FBBF24] text-[#070B16] px-2 py-0.5 rounded tabular-nums shrink-0">
                  {pendingOfflineCount}
                </span>
              )}
            </button>
          )}

          {onOpenScanner && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenScanner();
              }}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl aurora-btn-primary text-sm flex items-center justify-center gap-2"
            >
              <Camera className="w-5 h-5" />
              <span>{t.header.scannerTitle}</span>
            </button>
          )}

          <PWAInstallButton variant="drawer" />

          <div className="p-3 rounded-2xl aurora-card flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#94A3B8]">
              {t.header.languageLabel}
            </span>
            <LanguageSwitcher placement="up" align="right" />
          </div>
        </div>
      )}
    </header>
  );
};
