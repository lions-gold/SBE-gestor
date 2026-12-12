import React from 'react';
import { Package, Receipt, Camera, ShoppingBag, Store, Globe, ShieldCheck } from 'lucide-react';
import { AppMainView } from '../utils/seoAndAnalytics';
import { useLanguage } from '../i18n/LanguageContext';

interface MobileBottomNavProps {
  currentView: AppMainView;
  activeTab: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales';
  onSelectTab: (tab: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales') => void;
  onNavigateView: (view: AppMainView) => void;
  onOpenScanner: () => void;
  showWarehousePos?: boolean;
  cartCount?: number;
  lowStockCount?: number;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentView,
  activeTab,
  onSelectTab,
  onNavigateView,
  onOpenScanner,
  showWarehousePos = false,
  cartCount = 0,
  lowStockCount = 0,
}) => {
  const { t } = useLanguage();

  const btnClass = (active: boolean) =>
    `flex flex-col items-center justify-center h-full min-h-[48px] px-1 relative transition-all duration-200 active:scale-95 ${
      active
        ? 'text-[#22D3EE] font-semibold before:content-[""] before:absolute before:top-0 before:left-1/4 before:right-1/4 before:h-[2.5px] before:bg-gradient-to-r before:from-[#22D3EE] before:to-[#8B5CF6] before:shadow-[0_0_12px_rgba(34,211,238,0.85)] before:rounded-b'
        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
    }`;

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0B0F1E]/88 backdrop-blur-2xl border-t border-[#22D3EE]/18 shadow-[0_-12px_32px_rgba(4,7,18,0.82)] safe-area-bottom safe-area-x">
      <div className="grid grid-cols-5 items-center h-16 px-1 max-w-md mx-auto">
        <button
          onClick={() => onNavigateView('marketplace')}
          className={btnClass(currentView === 'marketplace')}
        >
          <ShoppingBag className="w-5 h-5" />
          <span className="text-[10px] tracking-tight mt-1 truncate max-w-full">{t.mobileNav.stores}</span>
        </button>

        <button
          onClick={() => onNavigateView('merchant')}
          className={btnClass(currentView === 'merchant')}
        >
          <Store className="w-5 h-5" />
          <span className="text-[10px] tracking-tight mt-1 truncate max-w-full">{t.mobileNav.myStore}</span>
        </button>

        <div className="flex items-center justify-center h-full">
          <button
            onClick={onOpenScanner}
            className="w-13 h-13 -mt-4 rounded-full aurora-btn-primary flex flex-col items-center justify-center active:scale-95 transition-all duration-200 border-2 border-[#0B0F1E]"
            title={t.mobileNav.scanTitle}
            aria-label={t.mobileNav.scanTitle}
          >
            <Camera className="w-5 h-5 stroke-[2.5]" />
          </button>
        </div>

        {showWarehousePos ? (
          <button
            onClick={() => onSelectTab('inventory')}
            className={btnClass(currentView === 'app' && activeTab === 'inventory')}
          >
            <Package className="w-5 h-5" />
            <span className="text-[10px] tracking-tight mt-1 truncate max-w-full">{t.mobileNav.warehouse}</span>
            {lowStockCount > 0 && (
              <span className="absolute top-1.5 right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FB7185] text-[#070B16] text-[9px] font-bold flex items-center justify-center tabular-nums">
                {lowStockCount}
              </span>
            )}
          </button>
        ) : (
          <button
            onClick={() => onNavigateView('landing')}
            className={btnClass(currentView === 'landing')}
          >
            <Globe className="w-5 h-5" />
            <span className="text-[10px] tracking-tight mt-1 truncate max-w-full">{t.mobileNav.home}</span>
          </button>
        )}

        {showWarehousePos ? (
          <button
            onClick={() => onSelectTab('pos')}
            className={btnClass(currentView === 'app' && activeTab === 'pos')}
          >
            <Receipt className="w-5 h-5" />
            <span className="text-[10px] tracking-tight mt-1 truncate max-w-full">{t.mobileNav.pos}</span>
            {cartCount > 0 && (
              <span className="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#22D3EE] text-[#070B16] text-[9px] font-bold flex items-center justify-center tabular-nums">
                {cartCount}
              </span>
            )}
          </button>
        ) : (
          <button
            onClick={() => onNavigateView('admin')}
            className={btnClass(currentView === 'admin')}
          >
            <ShieldCheck className="w-5 h-5" />
            <span className="text-[10px] tracking-tight mt-1 truncate max-w-full">{t.mobileNav.admin}</span>
          </button>
        )}
      </div>
    </nav>
  );
};
