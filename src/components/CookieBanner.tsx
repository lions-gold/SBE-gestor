import React, { useState, useEffect } from 'react';
import {
  Cookie,
  ShieldCheck,
  Check,
  X,
  Settings2,
  Lock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { updateAnalyticsConsent } from '../utils/seoAndAnalytics';
import { useLanguage } from '../i18n/LanguageContext';

export interface CookiePreferences {
  essential: boolean;
  preferences: boolean;
  analytics: boolean;
  acceptedAt: string;
}

const STORAGE_KEY = 'smith_solutions_cookie_consent';

export const CookieBanner: React.FC = () => {
  const { t } = useLanguage();
  const [isVisible, setIsVisible] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);

  const [preferences, setPreferences] = useState<{
    preferences: boolean;
    analytics: boolean;
  }>({
    preferences: true,
    analytics: true,
  });

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) {
      const timer = setTimeout(() => setIsVisible(true), 1200);
      return () => clearTimeout(timer);
    }
  }, []);

  const saveConsent = (
    acceptedAll: boolean,
    customPrefs?: { preferences: boolean; analytics: boolean }
  ) => {
    const consentData: CookiePreferences = {
      essential: true,
      preferences: customPrefs ? customPrefs.preferences : acceptedAll,
      analytics: customPrefs ? customPrefs.analytics : acceptedAll,
      acceptedAt: new Date().toISOString(),
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(consentData));
    updateAnalyticsConsent(consentData.analytics, consentData.preferences);
    setIsVisible(false);
    setShowConfigModal(false);
  };

  const handleOpenPreferences = () => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed: CookiePreferences = JSON.parse(saved);
        setPreferences({
          preferences: parsed.preferences ?? true,
          analytics: parsed.analytics ?? true,
        });
      } catch {
        // ignore
      }
    }
    setShowConfigModal(true);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOpenSettings = () => {
      handleOpenPreferences();
    };
    window.addEventListener('smith_open_cookie_settings', onOpenSettings);
    return () => window.removeEventListener('smith_open_cookie_settings', onOpenSettings);
  }, []);

  return (
    <>
      {!isVisible && (
        <button
          onClick={handleOpenPreferences}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 right-[4.5rem] md:right-20 z-40 aurora-card hover:border-[#22D3EE]/45 text-[#F1F5F9] hover:text-[#22D3EE] min-w-[44px] min-h-[44px] p-2.5 rounded-full shadow-lg transition-all duration-200 active:scale-95 flex items-center justify-center gap-2 group text-xs font-medium"
          title={t.cookie.btnTitle}
        >
          <Cookie className="w-4 h-4 text-[#22D3EE]" />
          <span className="max-w-0 overflow-hidden whitespace-nowrap group-hover:max-w-xs transition-all duration-300 text-[11px] font-mono pr-0 group-hover:pr-1 hidden sm:inline">
            Cookies
          </span>
        </button>
      )}

      {isVisible && (
        <aside
          role="region"
          aria-label={t.cookie.badge}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-4 inset-x-3 md:inset-x-auto md:right-4 md:max-w-xl z-50 aurora-enter"
        >
          <div className="aurora-glass-deep rounded-2xl p-5 shadow-2xl shadow-black/80 text-[#F1F5F9] flex flex-col gap-4 relative overflow-hidden">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-[#22D3EE]/12 text-[#22D3EE] rounded-xl border border-[#22D3EE]/25">
                  <Cookie className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-semibold text-[#F1F5F9] text-sm sm:text-base font-display flex flex-wrap items-center gap-2">
                    <span>Smith Solutions E-Commerce</span>
                    <span className="text-[11px] font-mono text-[#22D3EE]/85 font-normal">
                      · {t.cookie.badge}
                    </span>
                  </h4>
                  <p className="text-[11px] text-[#94A3B8]">{t.cookie.subtitle}</p>
                </div>
              </div>

              <button
                onClick={() => setIsMinimized(!isMinimized)}
                className="text-[#94A3B8] hover:text-[#F1F5F9] p-1.5 rounded-lg hover:bg-[#22D3EE]/10 transition-colors"
              >
                {isMinimized ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>

            {!isMinimized && (
              <>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  {t.cookie.bodyBefore}{' '}
                  <strong className="text-[#22D3EE]">Smith Solutions E-Commerce</strong>{' '}
                  {t.cookie.bodyMid}{' '}
                  <span className="text-[#F1F5F9] font-medium">{t.cookie.bodyRate}</span>{' '}
                  {t.cookie.bodyAfter} <strong className="text-[#34D399]">HTTPS</strong>.
                </p>

                <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#0B0F1E]/65 p-2.5 rounded-xl border border-[#22D3EE]/15 text-[#94A3B8]">
                  <div className="flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                    <span>{t.cookie.httpsLabel}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                    <span>{t.cookie.localLabel}</span>
                  </div>
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#22D3EE]/15">
              <button
                onClick={handleOpenPreferences}
                className="text-xs text-[#94A3B8] hover:text-[#22D3EE] transition-colors flex items-center gap-1 underline underline-offset-4 py-1"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>{t.cookie.customize}</span>
              </button>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  onClick={() => saveConsent(false)}
                  className="px-3.5 py-2 rounded-xl text-xs aurora-btn-secondary min-h-[38px]"
                >
                  {t.cookie.essentialsOnly}
                </button>
                <button
                  onClick={() => saveConsent(true)}
                  className="px-4 py-2 rounded-xl text-xs aurora-btn-primary flex items-center gap-1.5 min-h-[38px]"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>{t.cookie.acceptAll}</span>
                </button>
              </div>
            </div>
          </div>
        </aside>
      )}

      {showConfigModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0B0F1E]/82 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 safe-area-bottom"
          role="dialog"
          aria-modal="true"
        >
          <div className="aurora-glass-deep border-t sm:border border-[#22D3EE]/25 rounded-t-3xl sm:rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl text-[#F1F5F9] flex flex-col gap-5 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#22D3EE]/15 pb-3">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-[#22D3EE]/12 text-[#22D3EE] rounded-xl border border-[#22D3EE]/25">
                  <Cookie className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[#F1F5F9] font-display">
                    {t.cookie.modalTitle}
                  </h3>
                  <p className="text-xs text-[#94A3B8]">{t.cookie.modalSubtitle}</p>
                </div>
              </div>
              <button
                onClick={() => setShowConfigModal(false)}
                className="text-[#94A3B8] hover:text-[#F1F5F9] p-1.5 rounded-lg hover:bg-[#141A33]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-[#94A3B8]">{t.cookie.modalDesc}</p>

            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-[#0B0F1E]/70 border border-[#22D3EE]/15 flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-sm text-[#F1F5F9]">{t.cookie.cat1Title}</span>
                    <span className="text-[#34D399] font-mono">· {t.cookie.cat1Badge}</span>
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-1">{t.cookie.cat1Desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={true}
                  disabled
                  className="rounded text-[#22D3EE] bg-[#141A33] border-[#22D3EE]/25 cursor-not-allowed mt-1"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-[#0B0F1E]/70 border border-[#22D3EE]/15 flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-sm text-[#F1F5F9]">{t.cookie.cat2Title}</span>
                    <span className="text-[#22D3EE] font-mono">· {t.cookie.cat2Badge}</span>
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-1">{t.cookie.cat2Desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.preferences}
                  onChange={(e) => setPreferences({ ...preferences, preferences: e.target.checked })}
                  className="rounded text-[#22D3EE] bg-[#141A33] border-[#22D3EE]/25 mt-1 cursor-pointer w-4 h-4"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-[#0B0F1E]/70 border border-[#22D3EE]/15 flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-sm text-[#F1F5F9]">{t.cookie.cat3Title}</span>
                    <span className="text-[#94A3B8] font-mono">· {t.cookie.cat3Badge}</span>
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-1">{t.cookie.cat3Desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.analytics}
                  onChange={(e) => setPreferences({ ...preferences, analytics: e.target.checked })}
                  className="rounded text-[#22D3EE] bg-[#141A33] border-[#22D3EE]/25 mt-1 cursor-pointer w-4 h-4"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#22D3EE]/15">
              <button
                onClick={() => saveConsent(false)}
                className="px-4 py-2 rounded-xl text-xs aurora-btn-secondary"
              >
                {t.cookie.essentialsOnly}
              </button>
              <button
                onClick={() => saveConsent(false, preferences)}
                className="px-5 py-2.5 rounded-xl text-xs aurora-btn-primary"
              >
                {t.cookie.savePrefs}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
