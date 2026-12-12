import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { LANGUAGE_OPTIONS, SupportedLanguage } from './translations';
import { useLanguage } from './LanguageContext';

interface LanguageSwitcherProps {
  compact?: boolean;
  placement?: 'down' | 'up';
  align?: 'left' | 'right';
  className?: string;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  compact = false,
  placement = 'down',
  align,
  className = '',
}) => {
  const { lang, setLang, t, tr } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const currentOption =
    LANGUAGE_OPTIONS.find((opt) => opt.code === lang) || LANGUAGE_OPTIONS[0];

  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleSelect = (code: SupportedLanguage) => {
    setLang(code);
    setIsOpen(false);
  };

  const resolvedAlign = align ?? (placement === 'up' ? 'left' : 'right');
  const alignClass = resolvedAlign === 'left' ? 'left-0' : 'right-0';
  const menuPositionClass =
    placement === 'up'
      ? `bottom-full mb-1.5 ${alignClass}`
      : `top-full mt-1.5 ${alignClass}`;

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`${t.header.languageLabel}: ${currentOption.nativeName}`}
        title={`${t.header.languageLabel}: ${currentOption.nativeName}`}
        className={`inline-flex items-center justify-between gap-1.5 rounded-xl border text-xs font-medium transition-all duration-200 shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 ${
          compact
            ? 'px-2.5 h-9 sm:h-10'
            : 'px-3 h-10'
        } ${
          isOpen
            ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.18)]'
            : 'bg-[#141A33]/75 hover:bg-[#141A33] border-cyan-400/20 hover:border-cyan-400/35 text-slate-200 hover:text-slate-100'
        }`}
      >
        <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <span className="font-semibold tracking-wide">
          {compact ? currentOption.shortLabel : currentOption.nativeName}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-cyan-400' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label={t.header.languageLabel}
          className={`absolute ${menuPositionClass} z-[70] min-w-[224px] rounded-2xl aurora-glass-deep border border-cyan-400/25 shadow-2xl shadow-[#0B0F1E]/85 p-1.5`}
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {t.header.languageLabel}
          </div>
          <div className="space-y-0.5">
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = lang === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => handleSelect(opt.code)}
                  className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs transition-all duration-200 min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 ${
                    active
                      ? 'bg-gradient-to-r from-cyan-500/18 to-violet-500/18 text-cyan-200 font-semibold border border-cyan-400/25'
                      : 'text-slate-200 hover:text-slate-100 hover:bg-white/[0.06] font-medium border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center justify-center w-7 py-0.5 rounded-md text-[10px] font-bold tracking-wide shrink-0 ${
                        active
                          ? 'bg-gradient-to-r from-cyan-400 to-violet-400 text-slate-950'
                          : 'bg-[#141A33] border border-white/[0.08] text-slate-400'
                      }`}
                    >
                      {opt.shortLabel}
                    </span>
                    <span className="truncate">{opt.nativeName}</span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                </button>
              );
            })}
          </div>
          <div className="mt-1.5 pt-1.5 px-2.5 pb-1 border-t border-white/[0.08] text-[10px] leading-snug text-slate-400">
            {tr(
              'Predeterminado: Español · Tu idioma es privado y no cambia la vista de otros usuarios.',
              'Default: Spanish · Your language is personal and does not change other users’ view.',
              '系统默认：西班牙语 · 切换语言仅影响您个人页面，不会改变其他用户的视图。'
            )}
          </div>
        </div>
      )}
    </div>
  );
};

