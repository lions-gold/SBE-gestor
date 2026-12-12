import React from 'react';
import { Mail, Phone, ShieldCheck, Cookie, Lock, FileDown, Video } from 'lucide-react';
import { MaterialAssembleLogo } from './MaterialAssembleLogo';
import { AppMainView } from '../utils/seoAndAnalytics';
import { useLanguage } from '../i18n/LanguageContext';
import { LanguageSwitcher } from '../i18n/LanguageSwitcher';

import { PWAInstallButton } from './PWAInstallButton';
import { downloadTrilingualPlatformGuidePDF } from '../utils/platformGuideExport';
import { downloadCloudflareDeployGuidePDF } from '../utils/cloudflareGuideExport';

interface FooterProps {
  onOpenApp: (tab?: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales') => void;
  onNavigateView?: (view: AppMainView) => void;
  onTrigger404?: () => void;
  showWarehousePos?: boolean;
  onOpenVideoGuides?: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  onOpenApp,
  onNavigateView,
  onTrigger404,
  showWarehousePos = false,
  onOpenVideoGuides,
}) => {
  const { t, tr } = useLanguage();

  const handleOpenCookieSettings = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('smith_open_cookie_settings'));
    }
  };

  return (
    <footer className="w-full bg-[#0B0F1E]/85 backdrop-blur-xl border-t border-[#22D3EE]/15 text-[#94A3B8] text-xs pt-12 pb-[calc(6rem+env(safe-area-inset-bottom))] md:py-14 safe-area-x">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10 min-w-0">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          <div className="md:col-span-5 min-w-0 space-y-4">
            <MaterialAssembleLogo size="md" />
            <p className="text-[#94A3B8] text-xs leading-relaxed max-w-sm">
              {t.footer.mission}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[#94A3B8]">
              <span className="flex items-center gap-1.5 text-[#34D399] font-mono">
                <Lock className="w-3.5 h-3.5" />
                <span>{t.footer.httpsSecure}</span>
              </span>
              <span aria-hidden="true">·</span>
              <button
                onClick={handleOpenCookieSettings}
                className="hover:text-[#22D3EE] transition-colors flex items-center gap-1 underline underline-offset-4"
              >
                <Cookie className="w-3.5 h-3.5 text-[#FBBF24]" />
                <span>{t.footer.cookiePrefs}</span>
              </button>
            </div>

            <div className="pt-1 flex flex-wrap items-center gap-2.5">
              <span className="text-[11px] text-[#94A3B8] font-medium">
                {t.footer.languageTitle}
              </span>
              <LanguageSwitcher placement="up" />
              <PWAInstallButton variant="footer" />
            </div>
          </div>

          <div className="md:col-span-3 min-w-0 space-y-2.5">
            <span className="text-[#F1F5F9] font-semibold block text-xs tracking-wide font-display">
              {t.footer.ecosystemTitle}
            </span>
            <ul className="space-y-2 text-xs text-[#94A3B8]">
              {onNavigateView && (
                <>
                  <li>
                    <button
                      onClick={() => onNavigateView('marketplace')}
                      className="hover:text-[#22D3EE] transition-colors font-medium text-[#F1F5F9]"
                    >
                      {t.footer.linkMarketplace}
                    </button>
                  </li>
                  <li>
                    <button
                      onClick={() => onNavigateView('merchant')}
                      className="hover:text-[#22D3EE] transition-colors"
                    >
                      {t.footer.linkMerchant}
                    </button>
                  </li>
                  <li>
                    <button
                      onClick={() => onNavigateView('admin')}
                      className="hover:text-[#22D3EE] transition-colors"
                    >
                      {t.footer.linkAdmin}
                    </button>
                  </li>
                </>
              )}
              {showWarehousePos && (
                <>
                  <li>
                    <button
                      onClick={() => onOpenApp('inventory')}
                      className="hover:text-[#22D3EE] transition-colors"
                    >
                      {t.footer.linkInventory}
                    </button>
                  </li>
                  <li>
                    <button
                      onClick={() => onOpenApp('pos')}
                      className="hover:text-[#22D3EE] transition-colors"
                    >
                      {t.footer.linkPos}
                    </button>
                  </li>
                  <li>
                    <button
                      onClick={() => onOpenApp('debtors')}
                      className="hover:text-[#22D3EE] transition-colors"
                    >
                      {t.footer.linkDebtors}
                    </button>
                  </li>
                  <li>
                    <button
                      onClick={() => onOpenApp('cashier')}
                      className="hover:text-[#22D3EE] transition-colors"
                    >
                      {t.footer.linkCashier}
                    </button>
                  </li>
                </>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => downloadTrilingualPlatformGuidePDF('all')}
                  className="hover:text-[#34D399] text-[#34D399]/90 transition-colors font-medium inline-flex items-center gap-1.5 text-left"
                >
                  <FileDown className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.footer.downloadGuide}</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={downloadCloudflareDeployGuidePDF}
                  className="hover:text-[#22D3EE] text-[#22D3EE]/90 transition-colors font-medium inline-flex items-center gap-1.5 text-left"
                >
                  <FileDown className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {tr(
                      'Guía PDF Despliegue Cloudflare',
                      'Cloudflare Deploy PDF Guide',
                      'Cloudflare 部署 PDF 指南'
                    )}
                  </span>
                </button>
              </li>
              {onOpenVideoGuides && (
                <li>
                  <button
                    type="button"
                    onClick={onOpenVideoGuides}
                    className="hover:text-[#22D3EE] text-[#22D3EE]/90 transition-colors font-medium inline-flex items-center gap-1.5 text-left"
                  >
                    <Video className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr('Video Guías de Uso', 'Video Tutorials', '视频使用教程')}</span>
                  </button>
                </li>
              )}
              <li className="pt-2 flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#94A3B8]/80">
                <a
                  href={`${import.meta.env.BASE_URL}sitemap.xml`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#22D3EE] transition-colors underline underline-offset-2"
                >
                  sitemap.xml
                </a>
                <span aria-hidden="true">·</span>
                <a
                  href={`${import.meta.env.BASE_URL}robots.txt`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#22D3EE] transition-colors underline underline-offset-2"
                >
                  robots.txt
                </a>
                {onTrigger404 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      onClick={onTrigger404}
                      className="hover:text-[#22D3EE] transition-colors underline underline-offset-2"
                    >
                      Error 404
                    </button>
                  </>
                )}
              </li>
            </ul>
          </div>

          <div className="md:col-span-4 min-w-0 space-y-3 aurora-card p-5 rounded-2xl">
            <div className="text-[#F1F5F9] font-semibold text-xs flex items-center gap-1.5 font-display">
              <ShieldCheck className="w-4 h-4 text-[#22D3EE] shrink-0" />
              <span>{t.footer.devCardTitle}</span>
            </div>

            <div className="bg-gradient-to-r from-[#22D3EE] to-[#8B5CF6] bg-clip-text text-transparent font-semibold text-sm">
              Smith Bussines Solutions 2026
            </div>

            <div className="space-y-2 text-xs text-[#F1F5F9]/90 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <Mail className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                <a
                  href="mailto:empresaalhadiqainvest@gmail.com"
                  className="hover:text-[#22D3EE] transition-colors truncate min-w-0"
                >
                  empresaalhadiqainvest@gmail.com
                </a>
              </div>

              <div className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                <a
                  href="https://wa.me/584220273766"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#34D399] transition-colors font-mono tabular-nums"
                >
                  +58 422 027 3766 (Venezuela)
                </a>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-8 border-t border-[#22D3EE]/15 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#94A3B8]">
          <div>{t.footer.rights}</div>
          <div className="flex items-center gap-1.5 text-[#94A3B8]">
            <span>{t.footer.designedBy}</span>
            <span className="text-[#22D3EE] font-semibold">Smith Bussines Solutions 2026</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
