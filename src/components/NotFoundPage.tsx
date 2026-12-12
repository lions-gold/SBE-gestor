import React from 'react';
import {
  Home,
  Package,
  Receipt,
  Coins,
  ArrowLeft,
  SearchX,
  Compass,
} from 'lucide-react';
import { MaterialAssembleLogo } from './MaterialAssembleLogo';
import { useLanguage } from '../i18n/LanguageContext';

interface NotFoundPageProps {
  attemptedPath: string;
  onNavigateHome: () => void;
  onNavigateModule: (tab: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales') => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  attemptedPath,
  onNavigateHome,
  onNavigateModule,
}) => {
  const { t } = useLanguage();

  const quickRoutes: Array<{
    title: string;
    desc: string;
    tab: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales';
    icon: React.ReactNode;
  }> = [
    {
      title: t.notFound.routes.inventoryTitle,
      desc: t.notFound.routes.inventoryDesc,
      tab: 'inventory',
      icon: <Package className="w-5 h-5 text-[#22D3EE]" />,
    },
    {
      title: t.notFound.routes.posTitle,
      desc: t.notFound.routes.posDesc,
      tab: 'pos',
      icon: <Receipt className="w-5 h-5 text-[#8B5CF6]" />,
    },
    {
      title: t.notFound.routes.cashierTitle,
      desc: t.notFound.routes.cashierDesc,
      tab: 'cashier',
      icon: <Coins className="w-5 h-5 text-[#34D399]" />,
    },
  ];

  return (
    <section
      aria-labelledby="error-404-title"
      className="min-h-[75vh] flex items-center justify-center px-4 sm:px-6 lg:px-8 py-16 relative overflow-hidden"
    >
      <div className="max-w-4xl w-full mx-auto relative z-10 space-y-10 aurora-enter">
        <div className="aurora-card rounded-2xl p-6 sm:p-10 shadow-2xl shadow-black/60 text-center space-y-6">
          <div className="flex justify-center">
            <MaterialAssembleLogo size="lg" variant="compact" />
          </div>

          <div className="flex flex-col items-center justify-center space-y-3">
            <div className="inline-flex items-center gap-2 text-xs font-mono text-[#22D3EE] bg-[#22D3EE]/12 border border-[#22D3EE]/25 px-3 py-1 rounded-full">
              <SearchX className="w-4 h-4" />
              <span>{t.notFound.badge}</span>
            </div>

            <h1
              id="error-404-title"
              className="text-6xl sm:text-8xl font-semibold font-display tracking-tight bg-gradient-to-r from-[#F1F5F9] via-[#22D3EE] to-[#8B5CF6] bg-clip-text text-transparent tabular-nums select-none"
            >
              404
            </h1>

            <h2 className="text-xl sm:text-2xl font-semibold text-[#F1F5F9] font-display text-balance max-w-xl">
              {t.notFound.heading}
            </h2>

            <p className="text-xs sm:text-sm text-[#94A3B8] max-w-lg leading-relaxed">
              {t.notFound.descBefore}{' '}
              <code className="px-2 py-0.5 rounded bg-[#0B0F1E]/85 border border-[#22D3EE]/25 text-[#22D3EE] font-mono text-xs break-all">
                {attemptedPath || '/404'}
              </code>{' '}
              {t.notFound.descAfter}{' '}
              <strong className="text-[#F1F5F9]">Smith Solutions E-Commerce</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={onNavigateHome}
              className="px-6 py-3 aurora-btn-primary rounded-xl text-sm flex items-center gap-2 min-h-[44px]"
            >
              <Home className="w-4 h-4" />
              <span>{t.notFound.backHome}</span>
            </button>

            <button
              onClick={() => onNavigateModule('pos')}
              className="px-5 py-3 aurora-btn-secondary rounded-xl text-sm flex items-center gap-2 min-h-[44px]"
            >
              <ArrowLeft className="w-4 h-4 text-[#22D3EE]" />
              <span>{t.notFound.routes.posTitle}</span>
            </button>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-[#94A3B8] px-1">
            <span className="font-semibold text-[#F1F5F9] flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#22D3EE]" />
              <span>{t.notFound.quickTitle}</span>
            </span>
            <span className="hidden sm:inline font-mono text-[#94A3B8]/80">{t.notFound.quickSubtitle}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {quickRoutes.map((item) => (
              <button
                key={item.tab}
                onClick={() => onNavigateModule(item.tab)}
                className="aurora-card rounded-2xl p-4 text-left flex items-start gap-3 group min-h-[44px]"
              >
                <div className="p-2.5 rounded-xl bg-[#0B0F1E]/75 border border-[#22D3EE]/20 shrink-0 transition-colors">
                  {item.icon}
                </div>
                <div>
                  <div className="text-sm font-semibold text-[#F1F5F9] group-hover:text-[#22D3EE] transition-colors font-display">
                    {item.title}
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-0.5 leading-snug">{item.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
