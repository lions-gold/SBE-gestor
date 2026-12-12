import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  Product,
  Debtor,
  CashMovement,
  Sale,
  SalesPaymentMethod,
  StoreTenant,
  StorePaymentMethod,
  StoreProduct,
  InventoryAuditLog,
  ProductBatchTrace,
  PurchaseInvoice,
  CashClosingRecord,
} from '../types';
import type { POSCustomPaymentOption } from './POSModule';
import { dispatchStoreEmail, getLocalStoreEmailConfig } from '../services/emailDeliveryService';

const InventoryModule = lazy(() =>
  import('./InventoryModule').then((m) => ({ default: m.InventoryModule }))
);
const POSModule = lazy(() =>
  import('./POSModule').then((m) => ({ default: m.POSModule }))
);
const FiadosModule = lazy(() =>
  import('./FiadosModule').then((m) => ({ default: m.FiadosModule }))
);
const CashierModule = lazy(() =>
  import('./CashierModule').then((m) => ({ default: m.CashierModule }))
);
const AnalyticsModule = lazy(() =>
  import('./AnalyticsModule').then((m) => ({ default: m.AnalyticsModule }))
);
const EmailProviderConfigPanel = lazy(() =>
  import('./EmailProviderConfigPanel').then((m) => ({ default: m.EmailProviderConfigPanel }))
);
import {
  subscribeActiveSalesPaymentMethods,
  subscribePublicStorePaymentMethods,
} from '../services/saasService';
import {
  loadCachedSalesPaymentMethods,
  loadCachedStorePaymentMethods,
  saveCachedSalesPaymentMethods,
  saveCachedStorePaymentMethods,
} from '../services/offlineSyncService';
import {
  Package,
  Receipt,
  BookOpen,
  Coins,
  ArrowLeft,
  Store,
  TrendingUp,
  Camera,
  Server,
  Bell,
  BellOff,
} from 'lucide-react';
import {
  GranularTranslationScopeProvider,
  useSubsectionTranslation,
} from './LanguageSettings';
import {
  BrowserNotificationPermissionState,
  BrowserNotificationPrefs,
  getBrowserNotificationPermission,
  getBrowserNotificationPrefs,
  requestBrowserNotificationPermission,
  sendTestBrowserNotification,
  subscribeBrowserNotificationState,
} from '../services/browserNotificationService';
import { AnimatedNumber } from './AnimatedNumber';

interface WarehouseAppProps {
  products: Product[];
  debtors: Debtor[];
  movements: CashMovement[];
  sales: Sale[];
  exchangeRate: number;
  initialTab?: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales';
  onUpdateProductStock: (id: string, delta: number) => void;
  onAddProduct: (product: Omit<Product, 'id'>, publishToStore?: boolean) => void;
  onImportProducts?: (
    products: Omit<Product, 'id'>[],
    mergeBySku?: boolean,
    publishToStore?: boolean
  ) => void;
  onCompleteSale: (sale: Sale) => void;
  onAddDebtor: (debtor: Omit<Debtor, 'id' | 'history'>) => void;
  onRecordPayment: (debtorId: string, amountUSD: number, description: string) => void;
  onAddMovement: (movement: Omit<CashMovement, 'id' | 'date'>) => void;
  onBackToLanding: () => void;
  onOpenScanner: () => void;
  activeTab?: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales';
  onTabChange?: (tab: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales') => void;
  activeStore?: StoreTenant | null;
  availableStores?: StoreTenant[];
  onSelectStore?: (storeId: string) => void;
  storefrontProducts?: StoreProduct[];
  audits?: InventoryAuditLog[];
  traces?: ProductBatchTrace[];
  purchases?: PurchaseInvoice[];
  closings?: CashClosingRecord[];
  onAuditsChange?: (audits: InventoryAuditLog[]) => void;
  onTracesChange?: (traces: ProductBatchTrace[]) => void;
  onPurchasesChange?: (purchases: PurchaseInvoice[]) => void;
  onClosingsChange?: (closings: CashClosingRecord[]) => void;
  onPublishProductToStore?: (product: Product) => Promise<void>;
  onSyncAllToStore?: () => Promise<void>;
  isSyncingToStore?: boolean;
}

export const WarehouseApp: React.FC<WarehouseAppProps> = ({
  products,
  debtors,
  movements,
  sales,
  exchangeRate,
  initialTab = 'inventory',
  onUpdateProductStock,
  onAddProduct,
  onImportProducts,
  onCompleteSale,
  onAddDebtor,
  onRecordPayment,
  onAddMovement,
  onBackToLanding,
  onOpenScanner,
  activeTab: controlledTab,
  onTabChange,
  activeStore = null,
  availableStores = [],
  onSelectStore,
  storefrontProducts = [],
  audits = [],
  traces = [],
  purchases = [],
  closings = [],
  onAuditsChange,
  onTracesChange,
  onPurchasesChange,
  onClosingsChange,
  onPublishProductToStore,
  onSyncAllToStore,
  isSyncingToStore = false,
}) => {
  const { section: warehouseSection, tr } = useSubsectionTranslation('warehouse');
  const [internalTab, setInternalTab] = useState<'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales'>(initialTab);
  const [showEmailPanel, setShowEmailPanel] = useState(false);
  const [emailSubTab, setEmailSubTab] = useState<'config' | 'payment_methods' | 'history'>('config');
  const [notifPerm, setNotifPerm] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission()
  );
  const [notifPrefs, setNotifPrefs] = useState<BrowserNotificationPrefs>(() =>
    getBrowserNotificationPrefs()
  );
  const [salesPaymentMethods, setSalesPaymentMethods] = useState<SalesPaymentMethod[]>(() =>
    loadCachedSalesPaymentMethods()
  );
  const [storePaymentMethods, setStorePaymentMethods] = useState<StorePaymentMethod[]>(() =>
    loadCachedStorePaymentMethods(activeStore?.id || 'default-warehouse')
  );
  const activeTab = controlledTab || internalTab;

  useEffect(() => {
    setShowEmailPanel(false);
  }, [controlledTab]);

  useEffect(() => {
    const unsubGlobal = subscribeActiveSalesPaymentMethods((list) => {
      setSalesPaymentMethods(list);
      saveCachedSalesPaymentMethods(list);
    });
    return () => unsubGlobal();
  }, []);

  useEffect(() => {
    const targetStoreId = activeStore?.id || 'default-warehouse';
    const cached = loadCachedStorePaymentMethods(targetStoreId);
    setStorePaymentMethods(cached);
    if (!activeStore?.id) {
      return;
    }
    const unsubStore = subscribePublicStorePaymentMethods(activeStore.id, (list) => {
      setStorePaymentMethods(list);
      saveCachedStorePaymentMethods(activeStore.id, list);
    });
    return () => unsubStore();
  }, [activeStore?.id]);

  const posCustomPaymentMethods = useMemo<POSCustomPaymentOption[]>(() => {
    const map = new Map<string, POSCustomPaymentOption>();
    // Store's own active configured payment accounts take precedence with their account details
    storePaymentMethods
      .filter((m) => m.isActive)
      .forEach((m) => {
        const key = m.name.trim().toLowerCase();
        if (!key) return;
        map.set(key, {
          name: m.name.trim(),
          currency: m.currency,
          appliesIgtf: Boolean(m.appliesIgtf),
          accountHolder: m.accountHolder,
          accountDetails: m.accountDetails,
          instructions: m.instructions,
          qrImageUrl: m.qrImageUrl,
          source: 'store',
        });
      });
    // Merge Admin-defined custom sales payment methods not already customized by store
    salesPaymentMethods.forEach((m) => {
      const key = m.name.trim().toLowerCase();
      if (!key || map.has(key)) return;
      map.set(key, {
        name: m.name.trim(),
        currency: m.currency,
        appliesIgtf: Boolean(m.appliesIgtf),
        instructions: m.description,
        source: 'admin',
      });
    });
    return Array.from(map.values());
  }, [storePaymentMethods, salesPaymentMethods]);

  useEffect(() => {
    const syncState = () => {
      setNotifPerm(getBrowserNotificationPermission());
      setNotifPrefs(getBrowserNotificationPrefs());
    };
    syncState();
    return subscribeBrowserNotificationState(syncState);
  }, []);

  const handleHeaderBrowserNotifClick = async () => {
    if (notifPerm === 'default') {
      const result = await requestBrowserNotificationPermission();
      setNotifPerm(result);
      setNotifPrefs(getBrowserNotificationPrefs());
      if (result === 'granted') {
        await sendTestBrowserNotification(
          activeStore?.storeName || tr('Almacén & POS', 'Warehouse & POS', '仓库与 POS')
        );
      }
      return;
    }
    setShowEmailPanel(true);
  };

  const handleTabSelect = (tab: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales') => {
    setShowEmailPanel(false);
    setInternalTab(tab);
    if (onTabChange) {
      onTabChange(tab);
    }
  };

  const handleDailyClosingEmail = (closing: CashClosingRecord) => {
    const storeId = activeStore?.id || 'default-warehouse';
    const storeName =
      activeStore?.storeName || tr('Almacén & POS', 'Warehouse & POS', '仓库与 POS');
    const cfg = getLocalStoreEmailConfig(storeId, activeStore?.ownerUid || '');
    const hasProvider =
      cfg.isEnabled &&
      cfg.sendSalesReports &&
      cfg.salesReportFrequency === 'daily_closing' &&
      Boolean(cfg.recipientEmail) &&
      ((cfg.provider === 'resend' && Boolean(cfg.resendApiKey)) ||
        (cfg.provider === 'smtp' && Boolean(cfg.smtpHost && cfg.smtpPass)));

    if (!hasProvider) return;

    dispatchStoreEmail({
      action: 'sales_report',
      storeId,
      storeName,
      exchangeRate,
      config: cfg,
      triggerEvent: `${tr('Cierre de Caja Z', 'Cash Closing Z-Report', '收银日结 Z 报表')} (${closing.closingNumber} · ${closing.zReportNumber})`,
      salesSummary: {
        periodLabel: `${tr('Cierre Diario', 'Daily Closing', '日结')} ${closing.date} (${closing.closingNumber})`,
        totalOrders: closing.totalTransactions,
        grossRevenueUSD: closing.totalSalesUSD,
        paymentBreakdown: Object.entries(closing.byPaymentMethod)
          .filter(([, v]) => v.count > 0)
          .map(([method, v]) => ({
            method,
            count: v.count,
            totalUSD: v.totalUSD,
          })),
      },
    }).catch(() => {});
  };

  const totalSalesUSD = sales.reduce((acc, s) => acc + s.subtotalUSD, 0);
  const lowStockCount = products.filter((p) => p.stock <= p.minStock).length;

  const tabClass = (active: boolean) =>
    `px-3.5 sm:px-4 py-2 min-h-[42px] rounded-xl font-medium text-xs sm:text-sm flex items-center gap-2 whitespace-nowrap shrink-0 transition-all duration-200 active:scale-[0.98] ${
      active
        ? 'aurora-btn-primary font-semibold'
        : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#141A33]/70 border border-transparent hover:border-[#22D3EE]/25'
    }`;

  return (
    <div className="min-h-screen w-full min-w-0 bg-transparent text-[#F1F5F9] pb-10 md:pb-16">
      {/* Top App Subheader */}
      <div className="bg-[#0B0F1E]/82 backdrop-blur-xl border-b border-[#22D3EE]/15 px-4 sm:px-6 lg:px-8 py-3 safe-area-x">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              onClick={onBackToLanding}
              className="px-3 py-1.5 min-h-[40px] rounded-xl aurora-btn-secondary flex items-center gap-1.5 text-xs font-medium shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span>{warehouseSection.backToWeb}</span>
            </button>
            <div className="h-4 w-px bg-[#22D3EE]/20 hidden sm:block" />
            <span className="font-semibold text-[#F1F5F9] text-sm font-display flex items-center gap-1.5 min-w-0">
              <Store className="w-4 h-4 text-[#22D3EE] shrink-0" />
              <span className="truncate max-w-[200px] sm:max-w-none">
                {activeStore ? activeStore.storeName : `${warehouseSection.panelTitle} (${tr('Individual', 'Standalone', '独立模式')})`}
              </span>
            </span>

            {availableStores.length > 1 && onSelectStore && (
              <select
                value={activeStore?.id || ''}
                onChange={(e) => onSelectStore(e.target.value)}
                className="px-3 py-1.5 min-h-[40px] max-w-full rounded-xl aurora-input text-xs text-[#22D3EE] font-semibold"
                aria-label={tr('Cambiar almacén por tienda', 'Switch warehouse by store', '按店铺切换仓库')}
              >
                {availableStores.map((st) => (
                  <option key={st.id} value={st.id} className="bg-[#0B0F1E] text-[#F1F5F9]">
                    {st.storeName}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
            {notifPerm !== 'unsupported' && (
              <button
                type="button"
                onClick={handleHeaderBrowserNotifClick}
                className={`px-3 py-1.5 min-h-[40px] rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors duration-200 ${
                  notifPerm === 'granted' && notifPrefs.enabled
                    ? 'bg-[#34D399]/12 border-[#34D399]/35 text-[#34D399] hover:bg-[#34D399]/20'
                    : notifPerm === 'denied'
                      ? 'bg-[#FB7185]/12 border-[#FB7185]/35 text-[#FB7185] hover:bg-[#FB7185]/20'
                      : 'bg-[#FBBF24]/12 border-[#FBBF24]/35 text-[#FBBF24] hover:bg-[#FBBF24]/20'
                }`}
                title={tr(
                  'Notificaciones del navegador para stock crítico y cierres de caja',
                  'Browser notifications for critical stock and cash closings',
                  '用于低库存与日结提醒的浏览器通知'
                )}
              >
                {notifPerm === 'granted' && notifPrefs.enabled ? (
                  <Bell className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <BellOff className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {notifPerm === 'granted' && notifPrefs.enabled
                    ? tr('Push ON', 'Push ON', '推送已开')
                    : notifPerm === 'denied'
                      ? tr('Push Bloqueado', 'Push Blocked', '推送已拦截')
                      : notifPerm === 'granted'
                        ? tr('Push Pausado', 'Push Paused', '推送已暂停')
                        : tr('Activar Alertas', 'Enable Alerts', '启用通知')}
                </span>
              </button>
            )}
            <span className="text-[#94A3B8]">{warehouseSection.rateLabel}</span>
            <span className="font-mono font-semibold text-[#22D3EE] tabular-nums">
              {exchangeRate.toFixed(2)} Bs / USD
            </span>
            <span className="text-[#94A3B8]/40" aria-hidden="true">|</span>
            <span className="text-[#94A3B8]">{warehouseSection.salesToday}</span>
            <span className="font-mono font-semibold text-[#34D399] tabular-nums">
              $<AnimatedNumber value={totalSalesUSD} decimals={2} /> USD
            </span>
          </div>
        </div>
      </div>

      {/* Tabs navigation */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 min-w-0">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-3 border-b border-[#22D3EE]/15">
          <button onClick={() => handleTabSelect('inventory')} className={tabClass(!showEmailPanel && activeTab === 'inventory')}>
            <Package className="w-4 h-4" />
            <span>{warehouseSection.tabInventory}</span>
            {lowStockCount > 0 && (
              <span
                className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[11px] font-bold rounded-full tabular-nums ${
                  !showEmailPanel && activeTab === 'inventory'
                    ? 'bg-[#070B16]/25 text-[#070B16]'
                    : 'bg-[#FB7185]/15 text-[#FB7185] border border-[#FB7185]/35'
                }`}
              >
                {lowStockCount}
              </span>
            )}
          </button>

          <button onClick={() => handleTabSelect('pos')} className={tabClass(!showEmailPanel && activeTab === 'pos')}>
            <Receipt className="w-4 h-4" />
            <span>{warehouseSection.tabPos}</span>
          </button>

          <button onClick={() => handleTabSelect('debtors')} className={tabClass(!showEmailPanel && activeTab === 'debtors')}>
            <BookOpen className="w-4 h-4" />
            <span>{warehouseSection.tabDebtors}</span>
          </button>

          <button onClick={() => handleTabSelect('cashier')} className={tabClass(!showEmailPanel && activeTab === 'cashier')}>
            <Coins className="w-4 h-4" />
            <span>{warehouseSection.tabCashier}</span>
          </button>

          <button onClick={() => handleTabSelect('sales')} className={tabClass(!showEmailPanel && activeTab === 'sales')}>
            <TrendingUp className="w-4 h-4" />
            <span>{warehouseSection.tabSales}</span>
          </button>

          <button
            onClick={() => {
              setEmailSubTab('config');
              setShowEmailPanel(true);
            }}
            className={tabClass(showEmailPanel)}
          >
            <Server className="w-4 h-4" />
            <span>{tr('SMTP / Cobros', 'SMTP / Payments', 'SMTP 与收款')}</span>
          </button>

          <button
            onClick={onOpenScanner}
            className="px-3.5 py-2 min-h-[42px] rounded-xl font-semibold text-xs sm:text-sm flex items-center gap-2 whitespace-nowrap aurora-btn-secondary text-[#22D3EE] shrink-0 ml-auto"
            title={tr('Lector de código de barras con cámara', 'Camera barcode scanner', '相机条码扫描')}
          >
            <Camera className="w-4 h-4" />
            <span className="hidden sm:inline">{warehouseSection.scanCamera}</span>
          </button>
        </div>

        {/* Tab Body wrapped in reactive GranularTranslationScopeProvider */}
        <GranularTranslationScopeProvider section="warehouse">
          <div className="pt-6 min-w-0 aurora-enter">
          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center text-[#94A3B8] text-xs gap-2">
                <div className="w-5 h-5 rounded-full border-2 border-[#22D3EE]/30 border-t-[#22D3EE] animate-spin" />
                <span>{tr('Cargando sección...', 'Loading section...', '正在加载栏目...')}</span>
              </div>
            }
          >
          {showEmailPanel ? (
            <EmailProviderConfigPanel
              storeId={activeStore?.id || 'default-warehouse'}
              ownerUid={activeStore?.ownerUid || ''}
              storeName={
                activeStore?.storeName || tr('Almacén & POS', 'Warehouse & POS', '仓库与 POS')
              }
              exchangeRate={exchangeRate}
              products={products}
              sales={sales}
              initialSubTab={emailSubTab}
              onStorePaymentMethodsChange={(list) => setStorePaymentMethods(list)}
            />
          ) : (
            <>
              {activeTab === 'inventory' && (
                <InventoryModule
                  products={products}
                  onUpdateProductStock={onUpdateProductStock}
                  onAddProduct={onAddProduct}
                  onImportProducts={onImportProducts}
                  exchangeRate={exchangeRate}
                  onOpenScanner={onOpenScanner}
                  sales={sales}
                  activeStore={activeStore}
                  storefrontProducts={storefrontProducts}
                  audits={audits}
                  traces={traces}
                  onAuditsChange={onAuditsChange}
                  onTracesChange={onTracesChange}
                  onPublishProductToStore={onPublishProductToStore}
                  onSyncAllToStore={onSyncAllToStore}
                  isSyncingToStore={isSyncingToStore}
                />
              )}

              {activeTab === 'pos' && (
                <POSModule
                  products={products}
                  exchangeRate={exchangeRate}
                  activeStore={activeStore}
                  onCompleteSale={onCompleteSale}
                  onOpenScanner={onOpenScanner}
                  customPaymentMethods={posCustomPaymentMethods}
                  onOpenPaymentSettings={() => {
                    setEmailSubTab('payment_methods');
                    setShowEmailPanel(true);
                  }}
                />
              )}

              {activeTab === 'debtors' && (
                <FiadosModule
                  debtors={debtors}
                  exchangeRate={exchangeRate}
                  onAddDebtor={onAddDebtor}
                  onRecordPayment={onRecordPayment}
                />
              )}

              {activeTab === 'cashier' && (
                <CashierModule
                  movements={movements}
                  exchangeRate={exchangeRate}
                  onAddMovement={onAddMovement}
                  sales={sales}
                  purchases={purchases}
                  closings={closings}
                  activeStore={activeStore}
                  onPurchasesChange={onPurchasesChange}
                  onClosingsChange={onClosingsChange}
                  onClosingCompleted={handleDailyClosingEmail}
                />
              )}

              {activeTab === 'sales' && (
                <AnalyticsModule
                  sales={sales}
                  products={products}
                  exchangeRate={exchangeRate}
                  audits={audits}
                  activeStore={activeStore}
                  onOpenEmailConfig={() => setShowEmailPanel(true)}
                  onGoToPOS={() => handleTabSelect('pos')}
                />
              )}
            </>
          )}
          </Suspense>
          </div>
        </GranularTranslationScopeProvider>
      </div>
    </div>
  );
};
