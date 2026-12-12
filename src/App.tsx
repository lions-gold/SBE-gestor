import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Product,
  Debtor,
  CashMovement,
  Sale,
  InventoryAuditLog,
  ProductBatchTrace,
  PurchaseInvoice,
  CashClosingRecord,
  PlatformBillingSettings,
  StoreCartItem,
  StoreProduct,
  StoreTenant,
  UserPlatformRole,
  GuideVideoAudience,
} from './types';
import { INITIAL_EXCHANGE_RATE } from './data/mockData';
import { Header } from './components/Header';
import { LiveRateBar } from './components/LiveRateBar';
import { LandingHero } from './components/LandingHero';
import { FeatureBento } from './components/FeatureBento';
import { ComparisonSection } from './components/ComparisonSection';
import { TestimonialsSection } from './components/TestimonialsSection';
import { ContactSection } from './components/ContactSection';
import { Footer } from './components/Footer';
import { VideoTutorialsSection } from './components/VideoTutorialsSection';
import { MobileBottomNav } from './components/MobileBottomNav';
import { fetchLiveExchangeRates, BCVRatesState } from './services/bcvApi';
import { getStoredEmailConfig, recordSimulatedEmailDispatch } from './utils/alertNotifications';
import { dispatchStoreEmail, getLocalStoreEmailConfig } from './services/emailDeliveryService';
import { CookieBanner } from './components/CookieBanner';
import { NotFoundPage } from './components/NotFoundPage';
import { AuroraNetworkBackdrop } from './components/AuroraNetworkBackdrop';
import type { VectorOpenSignal } from './components/VectorAssistantWidget';

const WarehouseApp = lazy(() =>
  import('./components/WarehouseApp').then((m) => ({ default: m.WarehouseApp }))
);
const GitHubModal = lazy(() =>
  import('./components/GitHubModal').then((m) => ({ default: m.GitHubModal }))
);
const BarcodeScannerModal = lazy(() =>
  import('./components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);
const MarketplaceDirectory = lazy(() =>
  import('./components/MarketplaceDirectory').then((m) => ({ default: m.MarketplaceDirectory }))
);
const MerchantPortal = lazy(() =>
  import('./components/MerchantPortal').then((m) => ({ default: m.MerchantPortal }))
);
const SuperAdminPanel = lazy(() =>
  import('./components/SuperAdminPanel').then((m) => ({ default: m.SuperAdminPanel }))
);
const VectorAssistantWidget = lazy(() =>
  import('./components/VectorAssistantWidget').then((m) => ({ default: m.VectorAssistantWidget }))
);
import {
  applyRouteMetaTags,
  applyStorefrontMetaTags,
  trackAnalyticsPageView,
  resolvePathToRoute,
  ROUTE_SEO_MAP,
  AppRouteKey,
  AppMainView,
} from './utils/seoAndAnalytics';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, SUPER_ADMIN_EMAIL } from './firebase';
import {
  DEFAULT_BILLING_SETTINGS,
  GoogleAuthFriendlyError,
  importWarehouseProductsBatchInCloud,
  isSuperAdminUser,
  resolveGoogleRedirectOnMount,
  saveStoreWarehouseLedgerInCloud,
  saveWarehouseProductInCloud,
  signInWithGoogleAccount,
  signOutAccount,
  subscribeAllStoresForAdmin,
  subscribeOwnerStoreProducts,
  subscribeOwnerStores,
  subscribePlatformBillingSettings,
  subscribeStoreWarehouseLedgers,
  subscribeStoreWarehouseProducts,
  syncAllWarehouseProductsToStorefront,
  syncWarehouseProductToStorefront,
  updateWarehouseAndLinkedStorefrontStock,
} from './services/saasService';
import {
  consumeOpenSourceAuthErrorFromUrl,
  mirrorFirebaseUserToBackupServer,
  resolveSupabaseSessionOnMount,
  syncFirebaseAuthLanguage,
} from './services/authService';
import { Lock, MessageCircle, ShieldCheck, X } from 'lucide-react';
import { useLanguage } from './i18n/LanguageContext';
import { OfflineSyncBanner } from './components/OfflineSyncBanner';
import { getCaracasDateString, getCaracasDateTimeStamp } from './utils/venezuelaTime';
import {
  clearCachedAuthSnapshot,
  getOfflineQueue,
  getStoreWarehouseState,
  hydrateOfflineStoreFromIDB,
  isAppEffectivelyOffline,
  loadCachedAdminStores,
  loadCachedAuthSnapshot,
  loadCachedBcvRates,
  loadCachedOwnerStores,
  loadCachedPlatformBilling,
  loadCachedStoreProducts,
  loadSelectedWarehouseStoreId,
  queueOfflineMutation,
  saveCachedAdminStores,
  saveCachedAuthSnapshot,
  saveCachedOwnerStores,
  saveCachedPlatformBilling,
  saveCachedStorefrontWarehouseProducts,
  saveCachedStoreProducts,
  saveLocalWarehouseState,
  saveSelectedWarehouseStoreId,
  syncPendingOfflineActions,
  CachedAuthSnapshot,
} from './services/offlineSyncService';
import {
  notifyCashClosingBrowserAlert,
  notifyCriticalStockBrowserAlert,
  subscribeNotificationNavigation,
} from './services/browserNotificationService';

const EMPTY_VECTOR_CONTEXT: {
  store: StoreTenant | null;
  products: StoreProduct[];
  cart: StoreCartItem[];
  addToCart?: (p: StoreProduct) => void;
  openCart?: () => void;
} = {
  store: null,
  products: [],
  cart: [],
};
const EMPTY_DIRECTORY_PRODUCTS: StoreProduct[] = [];

export default function App() {
  const { lang, t, tr } = useLanguage();
  const initialRoute = resolvePathToRoute(
    typeof window !== 'undefined' ? window.location.pathname : '/',
    typeof window !== 'undefined' ? window.location.search : '',
    typeof window !== 'undefined' ? window.location.hostname : ''
  );

  const [currentView, setCurrentView] = useState<AppMainView>(
    initialRoute.is404 ? 'not_found' : initialRoute.view
  );
  const [selectedStoreSlug, setSelectedStoreSlug] = useState<string | undefined>(
    initialRoute.storeSlug
  );
  const [isCatalogOnlyMode, setIsCatalogOnlyMode] = useState<boolean>(
    Boolean(initialRoute.catalogOnly)
  );
  const isCatalogOnlyModeRef = useRef(isCatalogOnlyMode);
  isCatalogOnlyModeRef.current = isCatalogOnlyMode;
  const [activeDirectoryStore, setActiveDirectoryStore] = useState<StoreTenant | null>(null);
  const [activeDirectoryProducts, setActiveDirectoryProducts] = useState<StoreProduct[]>(
    EMPTY_DIRECTORY_PRODUCTS
  );
  const [attemptedPath, setAttemptedPath] = useState<string>(
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const initialCachedBcv = loadCachedBcvRates();

  const [exchangeRate, setExchangeRate] = useState<number>(
    initialCachedBcv?.bcv || INITIAL_EXCHANGE_RATE
  );
  const [bcvData, setBcvData] = useState<BCVRatesState>(
    initialCachedBcv || {
      bcv: INITIAL_EXCHANGE_RATE,
      paralelo: 1189.0,
      binanceUsdt: 1189.0,
      binanceUsdtMarket: 1089.0,
      binanceExpressSpreadBs: 100,
      binanceSource: 'Binance P2P Express USDT/Bs (+100 Bs.)',
      lastUpdated: 'Conectando...',
      source: 'BCV Oficial',
      isLive: true,
      activeRateType: 'bcv',
    }
  );
  const [isRateLoading, setIsRateLoading] = useState(false);

  // Strictly isolated & initially empty per-store Warehouse & POS state
  const [products, setProducts] = useState<Product[]>([]);
  const [debtors, setDebtors] = useState<Debtor[]>([]);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [audits, setAudits] = useState<InventoryAuditLog[]>([]);
  const [traces, setTraces] = useState<ProductBatchTrace[]>([]);
  const [purchases, setPurchases] = useState<PurchaseInvoice[]>([]);
  const [closings, setClosings] = useState<CashClosingRecord[]>([]);

  const [warehouseStorefrontProducts, setWarehouseStorefrontProducts] = useState<StoreProduct[]>([]);
  const [isSyncingToStore, setIsSyncingToStore] = useState(false);

  const [appInitialTab, setAppInitialTab] = useState<
    'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales'
  >(initialRoute.tab);
  const [isGitHubModalOpen, setIsGitHubModalOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isVideoGuideOpen, setIsVideoGuideOpen] = useState(false);
  const [videoGuideAudience, setVideoGuideAudience] = useState<GuideVideoAudience | 'all'>('all');

  const openVideoGuidesModal = useCallback((audience: GuideVideoAudience | 'all' = 'all') => {
    setVideoGuideAudience(audience);
    setIsVideoGuideOpen(true);
  }, []);

  // Admin-controlled Almacén & POS access state (hydrated from cache if offline)
  const [authUser, setAuthUser] = useState<User | null>(auth.currentUser);
  const [cachedAuthSnapshot, setCachedAuthSnapshot] = useState<CachedAuthSnapshot | null>(() =>
    loadCachedAuthSnapshot()
  );
  const [isOfflinePanelOpen, setIsOfflinePanelOpen] = useState(false);
  const [redirectAuthError, setRedirectAuthError] = useState<GoogleAuthFriendlyError | null>(null);
  const [platformBilling, setPlatformBilling] = useState<PlatformBillingSettings>(
    () => loadCachedPlatformBilling() || DEFAULT_BILLING_SETTINGS
  );
  const [ownerStores, setOwnerStores] = useState<StoreTenant[]>(() => {
    const snap = loadCachedAuthSnapshot();
    return snap?.uid ? loadCachedOwnerStores(snap.uid) : [];
  });
  const [adminStores, setAdminStores] = useState<StoreTenant[]>(() => loadCachedAdminStores());
  const [selectedWarehouseStoreId, setSelectedWarehouseStoreId] = useState<string>(() =>
    loadSelectedWarehouseStoreId()
  );
  const [activeVectorContext, setActiveVectorContext] = useState<{
    store: StoreTenant | null;
    products: StoreProduct[];
    cart: StoreCartItem[];
    addToCart?: (p: StoreProduct) => void;
    openCart?: () => void;
  }>(EMPTY_VECTOR_CONTEXT);

  const handleMerchantVectorContext = useCallback(
    (ctx: { store: StoreTenant | null; products: StoreProduct[] }) => {
      setActiveVectorContext((prev) =>
        prev.store === ctx.store && prev.products === ctx.products && prev.cart.length === 0
          ? prev
          : {
              store: ctx.store,
              products: ctx.products,
              cart: [],
            }
      );
    },
    []
  );

  const handleActiveDirectoryStoreChange = useCallback(
    (store: StoreTenant | null, storeProds: StoreProduct[], forceResetUrl?: boolean) => {
      setActiveDirectoryStore((prev) => (prev === store ? prev : store));
      setActiveDirectoryProducts((prev) =>
        prev === storeProds || (prev.length === 0 && storeProds.length === 0)
          ? prev
          : storeProds
      );
      if (typeof window !== 'undefined') {
        const basePrefix = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
        if (store) {
          const slugOrId = store.slug || store.id;
          if (!slugOrId) return;
          setSelectedStoreSlug(slugOrId);
          const keepCatalogPrefix =
            isCatalogOnlyModeRef.current || window.location.pathname.includes('/catalogo/');
          const nextPath = keepCatalogPrefix ? `/catalogo/@${slugOrId}` : `/@${slugOrId}`;
          const prefixed =
            basePrefix && basePrefix !== '.' ? `${basePrefix}${nextPath}` : nextPath;
          const params = new URLSearchParams(window.location.search);
          const hasStoreQuery = params.has('tienda') || params.has('store');
          if (hasStoreQuery) {
            params.delete('tienda');
            params.delete('store');
          }
          const restSearch = params.toString();
          const targetUrl = `${prefixed}${restSearch ? `?${restSearch}` : ''}`;
          if (
            hasStoreQuery ||
            (window.location.pathname !== prefixed &&
              (window.location.pathname.endsWith('/tiendas') ||
                window.location.pathname.includes('/tienda/') ||
                window.location.pathname.includes('/catalogo/') ||
                window.location.pathname.includes('/s/') ||
                window.location.pathname.includes('/@') ||
                window.location.pathname.includes('/%40')))
          ) {
            window.history.pushState({}, '', targetUrl);
          }
        } else if (forceResetUrl) {
          setSelectedStoreSlug(undefined);
          setIsCatalogOnlyMode(false);
          const dirPath = '/tiendas';
          const prefixed =
            basePrefix && basePrefix !== '.' ? `${basePrefix}${dirPath}` : dirPath;
          if (
            window.location.pathname !== prefixed ||
            window.location.search.includes('tienda=') ||
            window.location.search.includes('store=')
          ) {
            window.history.pushState({}, '', prefixed);
          }
        }
      }
    },
    []
  );

  const [userRole, setUserRole] = useState<UserPlatformRole>(() => {
    if (initialRoute.view === 'merchant') return 'seller';
    if (initialRoute.view === 'marketplace') return 'buyer';
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('smith_platform_role_v1');
        if (saved === 'buyer' || saved === 'seller') return saved;
      } catch {
        // ignore storage errors
      }
    }
    return 'buyer';
  });

  const handleChangeUserRole = useCallback((role: UserPlatformRole) => {
    setUserRole(role);
    try {
      localStorage.setItem('smith_platform_role_v1', role);
    } catch {
      // ignore storage errors
    }
  }, []);

  const [vectorOpenSignal, setVectorOpenSignal] = useState<VectorOpenSignal | null>(null);

  const openVectorGuide = useCallback(
    (role?: UserPlatformRole, autoPrompt?: string) => {
      if (role) {
        handleChangeUserRole(role);
      }
      setVectorOpenSignal({
        nonce: Date.now(),
        role,
        autoPrompt,
      });
    },
    [handleChangeUserRole]
  );
  const [capturedReferralCode, setCapturedReferralCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      const urlRef = new URLSearchParams(window.location.search).get('ref');
      if (urlRef && urlRef.trim().length >= 4) {
        const normalized = urlRef.trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '').slice(0, 32);
        localStorage.setItem('smith_referral_code_v1', normalized);
        return normalized;
      }
      return localStorage.getItem('smith_referral_code_v1') || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    syncFirebaseAuthLanguage(lang);
  }, [lang]);

  const navigateToRef = useRef<
    (
      view: AppMainView,
      tab?: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales',
      customPath?: string
    ) => void
  >(() => {});

  useEffect(() => {
    return subscribeNotificationNavigation((tab) => {
      navigateToRef.current('app', tab);
    });
  }, []);

  useEffect(() => {
    hydrateOfflineStoreFromIDB().then(() => {
      const restoredBilling = loadCachedPlatformBilling();
      if (restoredBilling) setPlatformBilling(restoredBilling);
      const restoredAuth = loadCachedAuthSnapshot();
      if (restoredAuth) {
        setCachedAuthSnapshot(restoredAuth);
        if (restoredAuth.uid) {
          const restoredOwnerStores = loadCachedOwnerStores(restoredAuth.uid);
          if (restoredOwnerStores.length > 0) setOwnerStores(restoredOwnerStores);
        }
      }
      const restoredAdminStores = loadCachedAdminStores();
      if (restoredAdminStores.length > 0) setAdminStores(restoredAdminStores);
    });

    const unsubBilling = subscribePlatformBillingSettings((nextBilling) => {
      setPlatformBilling(nextBilling);
      saveCachedPlatformBilling(nextBilling);
    });
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setAuthUser(u);
      if (u) {
        setRedirectAuthError(null);
        const snap: CachedAuthSnapshot = {
          uid: u.uid,
          email: u.email || '',
          displayName: u.displayName || '',
          emailVerified: Boolean(u.emailVerified),
          isSuperAdmin: isSuperAdminUser(u),
          cachedAt: new Date().toISOString(),
        };
        setCachedAuthSnapshot(snap);
        saveCachedAuthSnapshot(snap);
        mirrorFirebaseUserToBackupServer(u).catch(() => {});
      }
    });
    const openSourceUrlError = consumeOpenSourceAuthErrorFromUrl();
    if (openSourceUrlError) {
      setRedirectAuthError(
        new GoogleAuthFriendlyError({
          code: 'auth/opensource-oauth-error',
          message: openSourceUrlError,
        })
      );
    }
    resolveGoogleRedirectOnMount().then(({ user, error }) => {
      if (user) setAuthUser(user);
      if (error) setRedirectAuthError(error);
    });
    resolveSupabaseSessionOnMount().catch(() => null);
    return () => {
      unsubBilling();
      unsubAuth();
    };
  }, []);

  const effectiveUid =
    authUser && authUser.emailVerified
      ? authUser.uid
      : !authUser && cachedAuthSnapshot?.emailVerified
        ? cachedAuthSnapshot.uid
        : '';

  useEffect(() => {
    if (!authUser || !authUser.emailVerified) {
      if (cachedAuthSnapshot?.uid && isAppEffectivelyOffline()) {
        const cached = loadCachedOwnerStores(cachedAuthSnapshot.uid);
        if (cached.length > 0) setOwnerStores(cached);
        return;
      }
      if (!cachedAuthSnapshot) {
        setOwnerStores([]);
      }
      return;
    }
    const cached = loadCachedOwnerStores(authUser.uid);
    if (cached.length > 0) {
      setOwnerStores((prev) => (prev.length === 0 ? cached : prev));
    }
    const unsubStores = subscribeOwnerStores(authUser.uid, (list) => {
      setOwnerStores(list);
      saveCachedOwnerStores(authUser.uid, list);
    });
    return () => unsubStores();
  }, [authUser, cachedAuthSnapshot]);

  const isSuperAdmin =
    isSuperAdminUser(authUser) ||
    (!authUser && isAppEffectivelyOffline() && Boolean(cachedAuthSnapshot?.isSuperAdmin));

  useEffect(() => {
    if (!isSuperAdmin) {
      if (!cachedAuthSnapshot?.isSuperAdmin) {
        setAdminStores([]);
      }
      return;
    }
    const cached = loadCachedAdminStores();
    if (cached.length > 0) {
      setAdminStores((prev) => (prev.length === 0 ? cached : prev));
    }
    if (!authUser) return;
    const unsubAdminStores = subscribeAllStoresForAdmin((list) => {
      setAdminStores(list);
      saveCachedAdminStores(list);
    });
    return () => unsubAdminStores();
  }, [isSuperAdmin, authUser, cachedAuthSnapshot]);

  const availableWarehouseStores = useMemo(() => {
    const map = new Map<string, StoreTenant>();
    ownerStores.forEach((s) => map.set(s.id, s));
    if (isSuperAdmin) {
      adminStores.forEach((s) => {
        if (!map.has(s.id)) map.set(s.id, s);
      });
    }
    return Array.from(map.values());
  }, [ownerStores, adminStores, isSuperAdmin]);

  useEffect(() => {
    if (availableWarehouseStores.length > 0 && !selectedWarehouseStoreId) {
      setSelectedWarehouseStoreId(availableWarehouseStores[0].id);
    }
  }, [availableWarehouseStores, selectedWarehouseStoreId]);

  useEffect(() => {
    if (selectedWarehouseStoreId) {
      saveSelectedWarehouseStoreId(selectedWarehouseStoreId);
    }
  }, [selectedWarehouseStoreId]);

  const activeWarehouseStore = useMemo(
    () =>
      availableWarehouseStores.find((s) => s.id === selectedWarehouseStoreId) ||
      availableWarehouseStores[0] ||
      null,
    [availableWarehouseStores, selectedWarehouseStoreId]
  );

  // Subscribe strictly to the active store's isolated Almacén & POS data (always works offline too)
  useEffect(() => {
    if (!activeWarehouseStore || !effectiveUid) {
      setProducts([]);
      setDebtors([]);
      setMovements([]);
      setSales([]);
      setAudits([]);
      setTraces([]);
      setPurchases([]);
      setClosings([]);
      setWarehouseStorefrontProducts([]);
      return;
    }

    const storeId = activeWarehouseStore.id;
    const ownerUid = activeWarehouseStore.ownerUid;

    // 1. Instant local per-store hydration (IndexedDB + localStorage)
    const local = getStoreWarehouseState(storeId, exchangeRate);
    setProducts(local.products);
    setDebtors(local.debtors);
    setMovements(local.movements);
    setSales(local.sales);
    setAudits(local.audits || []);
    setTraces(local.traces || []);
    setPurchases(local.purchases || []);
    setClosings(local.closings || []);

    if (!authUser || !authUser.emailVerified) {
      return;
    }

    // 2. Cloud Firestore live listeners scoped to storeId + ownerUid (preserving unsynced offline mutations)
    let hasInitialCloudProducts = false;
    const lastCloudStockMap = new Map<string, number>();
    let hasInitialCloudClosings = false;
    const seenCloudClosingIds = new Set<string>(
      (local.closings || []).map((c) => c.id)
    );

    const unsubWhProds = subscribeStoreWarehouseProducts(storeId, ownerUid, (cloudProducts) => {
      if (cloudProducts.length > 0) {
        if (!hasInitialCloudProducts) {
          cloudProducts.forEach((cp) => lastCloudStockMap.set(cp.id, cp.stock));
          hasInitialCloudProducts = true;
        } else {
          const newlyCritical = cloudProducts.filter((cp) => {
            const prevStock = lastCloudStockMap.get(cp.id);
            if (prevStock === undefined) return false;
            return (
              cp.stock <= cp.minStock &&
              (prevStock > cp.minStock || (cp.stock === 0 && prevStock > 0))
            );
          });
          cloudProducts.forEach((cp) => lastCloudStockMap.set(cp.id, cp.stock));
          if (newlyCritical.length > 0) {
            notifyCriticalStockBrowserAlert({
              products: newlyCritical,
              storeId,
              storeName: activeWarehouseStore.storeName,
            }).catch(() => {});
          }
        }

        const queuedStockAdjustments = getOfflineQueue().filter(
          (q) =>
            (q.type === 'stock_adjustment' && q.payload.storeId === storeId) ||
            (q.type === 'pos_sale' && q.payload.storeId === storeId)
        );
        if (queuedStockAdjustments.length > 0) {
          const currentLocal = getStoreWarehouseState(storeId, exchangeRate).products;
          const localMap = new Map(currentLocal.map((p) => [p.id, p]));
          const merged = cloudProducts.map((cp) => localMap.get(cp.id) || cp);
          setProducts(merged);
        } else {
          setProducts(cloudProducts);
        }
      }
    });

    const unsubWhLedgers = subscribeStoreWarehouseLedgers(storeId, ownerUid, (cloudLedgers) => {
      const pendingQueue = getOfflineQueue();
      const pendingPosSales = pendingQueue
        .filter((q) => q.type === 'pos_sale' && q.payload.storeId === storeId)
        .map((q) => (q.type === 'pos_sale' ? q.payload.sale : null))
        .filter(Boolean) as Sale[];

      if (Array.isArray(cloudLedgers.debtors)) setDebtors(cloudLedgers.debtors);
      if (Array.isArray(cloudLedgers.movements)) setMovements(cloudLedgers.movements);
      if (Array.isArray(cloudLedgers.sales)) {
        const cloudIds = new Set(cloudLedgers.sales.map((s) => s.id));
        const unsynced = pendingPosSales.filter((ps) => !cloudIds.has(ps.id));
        setSales(unsynced.length > 0 ? [...unsynced, ...cloudLedgers.sales] : cloudLedgers.sales);
      }
      if (Array.isArray(cloudLedgers.audits)) setAudits(cloudLedgers.audits);
      if (Array.isArray(cloudLedgers.traces)) setTraces(cloudLedgers.traces);
      if (Array.isArray(cloudLedgers.purchases)) setPurchases(cloudLedgers.purchases);
      if (Array.isArray(cloudLedgers.closings)) {
        if (!hasInitialCloudClosings) {
          cloudLedgers.closings.forEach((cl) => seenCloudClosingIds.add(cl.id));
          hasInitialCloudClosings = true;
        } else {
          const newClosings = cloudLedgers.closings.filter(
            (cl) => !seenCloudClosingIds.has(cl.id)
          );
          cloudLedgers.closings.forEach((cl) => seenCloudClosingIds.add(cl.id));
          if (newClosings.length > 0) {
            notifyCashClosingBrowserAlert({
              closing: newClosings[0],
              storeId,
              storeName: activeWarehouseStore.storeName,
            }).catch(() => {});
          }
        }
        setClosings(cloudLedgers.closings);
      }
    });

    const unsubSfProds = subscribeOwnerStoreProducts(storeId, ownerUid, (sfList) => {
      setWarehouseStorefrontProducts(sfList);
      saveCachedStorefrontWarehouseProducts(storeId, sfList);
    });

    return () => {
      unsubWhProds();
      unsubWhLedgers();
      unsubSfProds();
    };
  }, [activeWarehouseStore?.id, activeWarehouseStore?.ownerUid, authUser?.uid, effectiveUid]);

  const canAccessWarehousePos =
    isSuperAdmin ||
    Boolean(platformBilling.warehousePosEnabled) ||
    ownerStores.some((s) => Boolean(s.warehousePosEnabled));

  const activeRateTypeRef = useRef<'bcv' | 'paralelo' | 'custom'>(bcvData.activeRateType || 'bcv');
  activeRateTypeRef.current = bcvData.activeRateType || 'bcv';

  // Fetch real-time official BCV dollar rate from API
  const refreshBCVRate = async (forceRefresh = false) => {
    setIsRateLoading(true);
    try {
      const data = await fetchLiveExchangeRates(forceRefresh);
      const preservedType = activeRateTypeRef.current;
      setBcvData({
        ...data,
        activeRateType: preservedType,
      });
      if (preservedType === 'bcv') {
        setExchangeRate(data.bcv);
      } else if (preservedType === 'paralelo') {
        setExchangeRate(data.binanceUsdt ?? data.paralelo);
      }
    } catch (err) {
      console.error('Error fetching live BCV rate:', err);
    } finally {
      setIsRateLoading(false);
    }
  };

  useEffect(() => {
    refreshBCVRate(false);
    // Auto refresh every 10 minutes
    const interval = setInterval(() => refreshBCVRate(false), 10 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Persist Warehouse/POS state locally keyed strictly by storeId so offline work never leaks across stores
  useEffect(() => {
    if (!activeWarehouseStore?.id) return;
    saveLocalWarehouseState(
      {
        products,
        debtors,
        movements,
        sales,
        audits,
        traces,
        purchases,
        closings,
        exchangeRate,
      },
      activeWarehouseStore.id
    );
  }, [
    activeWarehouseStore?.id,
    products,
    debtors,
    movements,
    sales,
    audits,
    traces,
    purchases,
    closings,
    exchangeRate,
  ]);

  // Auto-sync queued offline operations whenever network returns, manual offline ends, or periodically
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const trySyncNow = () => {
      if (!isAppEffectivelyOffline() && authUser && authUser.emailVerified) {
        syncPendingOfflineActions(authUser).catch(() => {});
      }
    };

    trySyncNow();

    const handleOnline = () => {
      refreshBCVRate();
      trySyncNow();
    };
    const handleOfflineModeChanged = () => {
      if (!isAppEffectivelyOffline()) {
        refreshBCVRate();
        trySyncNow();
      }
    };

    const retryTimer = setInterval(() => {
      if (!isAppEffectivelyOffline() && getOfflineQueue().length > 0) {
        trySyncNow();
      }
    }, 30000);

    window.addEventListener('online', handleOnline);
    window.addEventListener('smith:offline-mode-changed', handleOfflineModeChanged);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('smith:offline-mode-changed', handleOfflineModeChanged);
      clearInterval(retryTimer);
    };
  }, [authUser]);

  // Sync browser back/forward navigation (popstate)
  useEffect(() => {
    const handlePopState = () => {
      const resolved = resolvePathToRoute(
        window.location.pathname,
        window.location.search,
        window.location.hostname
      );
      setAttemptedPath(window.location.pathname);
      setSelectedStoreSlug(resolved.storeSlug);
      setIsCatalogOnlyMode(Boolean(resolved.catalogOnly));
      if (resolved.is404) {
        setCurrentView('not_found');
      } else {
        setAppInitialTab(resolved.tab);
        setCurrentView(resolved.view);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Clear storefront directory & assistant context cleanly when navigating outside marketplace/merchant
  useEffect(() => {
    if (currentView !== 'marketplace' && currentView !== 'merchant') {
      setActiveVectorContext((prev) =>
        !prev.store && prev.products.length === 0 && prev.cart.length === 0
          ? prev
          : EMPTY_VECTOR_CONTEXT
      );
      setActiveDirectoryStore((prev) => (prev === null ? prev : null));
      setActiveDirectoryProducts((prev) =>
        prev.length === 0 ? prev : EMPTY_DIRECTORY_PRODUCTS
      );
    }
  }, [currentView]);

  // Update dynamic Title tags, Meta descriptions, Canonical URL, and track Google Analytics page_view
  useEffect(() => {
    const routeKey: AppRouteKey =
      currentView === 'not_found'
        ? 'not_found'
        : currentView === 'landing'
          ? 'landing'
          : currentView === 'marketplace'
            ? 'marketplace'
            : currentView === 'merchant'
              ? 'merchant'
              : currentView === 'admin'
                ? 'admin'
                : appInitialTab;

    if (currentView === 'marketplace' && activeDirectoryStore) {
      applyStorefrontMetaTags(
        activeDirectoryStore,
        activeDirectoryProducts,
        lang,
        isCatalogOnlyMode
      );
    } else {
      applyStorefrontMetaTags(null, [], lang);
      applyRouteMetaTags(routeKey, lang);
    }

    const trackPath =
      currentView === 'not_found'
        ? attemptedPath
        : currentView === 'marketplace' && (activeDirectoryStore?.slug || selectedStoreSlug)
          ? isCatalogOnlyMode
            ? `/catalogo/@${activeDirectoryStore?.slug || selectedStoreSlug}`
            : `/@${activeDirectoryStore?.slug || selectedStoreSlug}`
          : ROUTE_SEO_MAP[routeKey].path;
    trackAnalyticsPageView(routeKey, trackPath);
  }, [
    currentView,
    appInitialTab,
    attemptedPath,
    selectedStoreSlug,
    isCatalogOnlyMode,
    activeDirectoryStore,
    activeDirectoryProducts,
    lang,
  ]);

  const navigateTo = (
    view: AppMainView,
    tab?: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales',
    customPath?: string
  ) => {
    const nextTab = tab || appInitialTab;
    if (tab) {
      setAppInitialTab(tab);
    }
    setCurrentView(view);

    let nextPath = '/';
    if (view === 'not_found') {
      nextPath = customPath || '/404';
      setAttemptedPath(nextPath);
      setIsCatalogOnlyMode(false);
    } else if (view === 'landing') {
      nextPath = '/';
      setSelectedStoreSlug(undefined);
      setIsCatalogOnlyMode(false);
    } else if (view === 'marketplace') {
      handleChangeUserRole('buyer');
      nextPath = customPath || '/tiendas';
      if (customPath && customPath.startsWith('/catalogo/@')) {
        setSelectedStoreSlug(customPath.slice('/catalogo/@'.length));
        setIsCatalogOnlyMode(true);
      } else if (customPath && customPath.startsWith('/catalogo/')) {
        setSelectedStoreSlug(customPath.slice('/catalogo/'.length).replace(/^@+/, ''));
        setIsCatalogOnlyMode(true);
      } else if (customPath && customPath.startsWith('/@')) {
        setSelectedStoreSlug(customPath.slice(2));
        setIsCatalogOnlyMode(false);
      } else if (customPath && customPath.startsWith('/tienda/')) {
        setSelectedStoreSlug(customPath.replace('/tienda/', ''));
        setIsCatalogOnlyMode(false);
      } else {
        setSelectedStoreSlug(undefined);
        setIsCatalogOnlyMode(false);
      }
    } else if (view === 'merchant') {
      handleChangeUserRole('seller');
      nextPath = '/mi-tienda';
      setSelectedStoreSlug(undefined);
      setIsCatalogOnlyMode(false);
    } else if (view === 'admin') {
      nextPath = '/admin';
      setSelectedStoreSlug(undefined);
      setIsCatalogOnlyMode(false);
    } else {
      nextPath = ROUTE_SEO_MAP[nextTab].path;
      setIsCatalogOnlyMode(false);
    }

    if (typeof window !== 'undefined') {
      const basePrefix = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
      const prefixedPath =
        basePrefix && basePrefix !== '.' ? `${basePrefix}${nextPath === '/' ? '/' : nextPath}` : nextPath;
      if (window.location.pathname !== prefixedPath) {
        window.history.pushState({}, '', prefixedPath);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  navigateToRef.current = navigateTo;

  // Helper to persist warehouse ledgers to cloud or enqueue cleanly when offline
  const syncLedgerWithOfflineFallback = (
    ledgerKey: 'debtors' | 'movements' | 'sales' | 'audits' | 'traces' | 'purchases' | 'closings',
    label: string,
    entries: unknown[]
  ) => {
    if (!activeWarehouseStore) return;
    const storeId = activeWarehouseStore.id;
    const ownerUid = activeWarehouseStore.ownerUid;
    if (isAppEffectivelyOffline()) {
      queueOfflineMutation({
        type: 'warehouse_ledger_sync',
        label: `${label} (${activeWarehouseStore.storeName})`,
        payload: { storeId, ownerUid, ledgerKey, entries },
      });
      return;
    }
    saveStoreWarehouseLedgerInCloud(storeId, ownerUid, ledgerKey, entries).catch(() => {
      queueOfflineMutation({
        type: 'warehouse_ledger_sync',
        label: `${label} (${activeWarehouseStore.storeName})`,
        payload: { storeId, ownerUid, ledgerKey, entries },
      });
    });
  };

  // Inventory stock updater (syncs Warehouse + linked Storefront product + offline queue)
  const handleUpdateProductStock = (id: string, delta: number) => {
    const target = products.find((p) => p.id === id);
    if (!target) return;
    const nextStock = Math.max(0, target.stock + delta);
    setProducts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, stock: nextStock } : p))
    );
    if (
      nextStock <= target.minStock &&
      (target.stock > target.minStock || (nextStock === 0 && target.stock > 0))
    ) {
      notifyCriticalStockBrowserAlert({
        products: [{ ...target, stock: nextStock }],
        storeId: activeWarehouseStore?.id || 'default-warehouse',
        storeName: activeWarehouseStore?.storeName || 'Almacén & POS',
      }).catch(() => {});
    }
    if (activeWarehouseStore) {
      if (isAppEffectivelyOffline()) {
        queueOfflineMutation({
          type: 'stock_adjustment',
          label: `Stock ${target.name}: ${nextStock} ${target.unit}`,
          payload: {
            storeId: activeWarehouseStore.id,
            product: target,
            nextStock,
            delta,
          },
        });
      } else {
        updateWarehouseAndLinkedStorefrontStock(activeWarehouseStore.id, target, nextStock).catch(
          () => {
            queueOfflineMutation({
              type: 'stock_adjustment',
              label: `Stock ${target.name}: ${nextStock} ${target.unit}`,
              payload: {
                storeId: activeWarehouseStore.id,
                product: target,
                nextStock,
                delta,
              },
            });
          }
        );
      }
    }
  };

  // Add new product to this store's Almacén (and optionally publish straight to Storefront)
  const handleAddProduct = async (
    newProd: Omit<Product, 'id'>,
    publishToStore: boolean = true
  ) => {
    const product: Product = {
      ...newProd,
      id: `wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    setProducts((prev) => [product, ...prev]);

    if (activeWarehouseStore) {
      if (isAppEffectivelyOffline() || !authUser) {
        queueOfflineMutation({
          type: 'warehouse_product_upsert',
          label: `Producto Almacén: ${product.name}`,
          payload: {
            storeId: activeWarehouseStore.id,
            ownerUid: activeWarehouseStore.ownerUid,
            product,
            publishToStore,
            store: activeWarehouseStore,
          },
        });
        return;
      }

      try {
        await saveWarehouseProductInCloud(
          activeWarehouseStore.id,
          activeWarehouseStore.ownerUid,
          product
        );
        if (publishToStore) {
          const sfId = await syncWarehouseProductToStorefront(
            activeWarehouseStore,
            activeWarehouseStore.ownerUid,
            product
          );
          setProducts((prev) =>
            prev.map((p) => (p.id === product.id ? { ...p, storefrontProductId: sfId } : p))
          );
        }
      } catch (err) {
        console.warn('Error guardando producto de almacén en nube, encolando offline:', err);
        queueOfflineMutation({
          type: 'warehouse_product_upsert',
          label: `Producto Almacén: ${product.name}`,
          payload: {
            storeId: activeWarehouseStore.id,
            ownerUid: activeWarehouseStore.ownerUid,
            product,
            publishToStore,
            store: activeWarehouseStore,
          },
        });
      }
    }
  };

  // Bulk import products from CSV / JSON (and optionally sync straight to Storefront)
  const handleImportProducts = async (
    importedItems: Omit<Product, 'id'>[],
    mergeBySku: boolean = true,
    publishToStore: boolean = true
  ) => {
    const nowTs = Date.now();
    let computedList: Product[];

    if (!mergeBySku) {
      const created = importedItems.map((item, idx) => ({
        ...item,
        id: `wh-imp-${nowTs}-${idx}`,
      }));
      computedList = [...created, ...products];
    } else {
      const next = [...products];
      const toPrepend: Product[] = [];
      importedItems.forEach((item, idx) => {
        const cleanSku = item.sku.trim().toLowerCase();
        const existingIdx = cleanSku
          ? next.findIndex((p) => p.sku.trim().toLowerCase() === cleanSku)
          : -1;
        if (existingIdx >= 0) {
          next[existingIdx] = {
            ...next[existingIdx],
            ...item,
            id: next[existingIdx].id,
          };
        } else {
          toPrepend.push({
            ...item,
            id: `wh-imp-${nowTs}-${idx}`,
          });
        }
      });
      computedList = [...toPrepend, ...next];
    }

    setProducts(computedList);

    if (activeWarehouseStore && computedList.length > 0) {
      if (isAppEffectivelyOffline() || !authUser) {
        computedList.forEach((prod) => {
          queueOfflineMutation({
            type: 'warehouse_product_upsert',
            label: `Importación Producto: ${prod.name}`,
            payload: {
              storeId: activeWarehouseStore.id,
              ownerUid: activeWarehouseStore.ownerUid,
              product: prod,
              publishToStore,
              store: activeWarehouseStore,
            },
          });
        });
        return;
      }
      try {
        await importWarehouseProductsBatchInCloud(
          activeWarehouseStore.id,
          activeWarehouseStore.ownerUid,
          computedList
        );
        if (publishToStore) {
          const res = await syncAllWarehouseProductsToStorefront(
            activeWarehouseStore,
            activeWarehouseStore.ownerUid,
            computedList,
            warehouseStorefrontProducts
          );
          setProducts(res.updatedWarehouseProducts);
        }
      } catch (err) {
        console.warn('Error sincronizando importación masiva en nube:', err);
      }
    }
  };

  const handlePublishProductToStore = async (prod: Product) => {
    if (!activeWarehouseStore) return;
    if (isAppEffectivelyOffline()) {
      queueOfflineMutation({
        type: 'warehouse_product_upsert',
        label: `Publicar en tienda: ${prod.name}`,
        payload: {
          storeId: activeWarehouseStore.id,
          ownerUid: activeWarehouseStore.ownerUid,
          product: prod,
          publishToStore: true,
          store: activeWarehouseStore,
        },
      });
      return;
    }
    const matchedSf =
      warehouseStorefrontProducts.find((sp) => sp.id === prod.storefrontProductId) ||
      (prod.sku
        ? warehouseStorefrontProducts.find(
            (sp) => sp.sku && sp.sku.trim().toLowerCase() === prod.sku.trim().toLowerCase()
          )
        : undefined);
    const sfId = await syncWarehouseProductToStorefront(
      activeWarehouseStore,
      activeWarehouseStore.ownerUid,
      prod,
      matchedSf
    );
    setProducts((prev) =>
      prev.map((p) => (p.id === prod.id ? { ...p, storefrontProductId: sfId } : p))
    );
  };

  const handleSyncAllToStore = async () => {
    if (!activeWarehouseStore || products.length === 0) return;
    setIsSyncingToStore(true);
    try {
      const res = await syncAllWarehouseProductsToStorefront(
        activeWarehouseStore,
        activeWarehouseStore.ownerUid,
        products,
        warehouseStorefrontProducts
      );
      setProducts(res.updatedWarehouseProducts);
    } finally {
      setIsSyncingToStore(false);
    }
  };

  // Process completed sale from POS (with full Offline Guard for sold products, stock & cash/fiados)
  const handleCompleteSale = (sale: Sale) => {
    const nextSales = [sale, ...sales];
    setSales(nextSales);

    const offlineNow = isAppEffectivelyOffline();
    const stockDeltas: Array<{
      productId: string;
      storefrontProductId?: string;
      quantitySold: number;
      nextStock: number;
    }> = [];

    // Check if any product dropped to critical stock & compute next stock
    const criticalProducts: Product[] = [];
    const nextProducts = products.map((p) => {
      const itemSold = sale.items.find((i) => i.product.id === p.id);
      if (itemSold) {
        const nextStock = Math.max(0, p.stock - itemSold.quantity);
        if (nextStock <= p.minStock && p.stock > p.minStock) {
          criticalProducts.push({ ...p, stock: nextStock });
        }
        stockDeltas.push({
          productId: p.id,
          storefrontProductId: p.storefrontProductId,
          quantitySold: itemSold.quantity,
          nextStock,
        });
        return { ...p, stock: nextStock };
      }
      return p;
    });
    setProducts(nextProducts);

    // Also keep cached storefront catalog stock consistent locally
    if (activeWarehouseStore) {
      const cachedSf = loadCachedStoreProducts(activeWarehouseStore.id);
      if (cachedSf.length > 0) {
        const updatedSf = cachedSf.map((sp) => {
          const matchedDelta = stockDeltas.find((d) => d.storefrontProductId === sp.id);
          return matchedDelta ? { ...sp, stock: matchedDelta.nextStock } : sp;
        });
        saveCachedStoreProducts(activeWarehouseStore.id, updatedSf);
      }
    }

    // Build cash movement OR fiado debtor update
    let createdMovement: CashMovement | undefined;
    let updatedDebtor: Debtor | undefined;
    let nextMovementsSnapshot = movements;
    let nextDebtorsSnapshot = debtors;

    if (sale.paymentMethod !== 'Fiado (Crédito)') {
      createdMovement = {
        id: `mov-${Date.now()}`,
        type: 'ingreso',
        category: 'Venta',
        description: `Venta Mostrador #${sale.receiptNumber} (${sale.paymentMethod})`,
        amountUSD: sale.subtotalUSD,
        date: sale.date,
      };
      nextMovementsSnapshot = [createdMovement, ...movements];
      setMovements(nextMovementsSnapshot);
    } else {
      const existing = debtors.find(
        (d) => d.name.toLowerCase() === sale.customerName.toLowerCase()
      );
      if (existing) {
        updatedDebtor = {
          ...existing,
          balanceUSD: existing.balanceUSD + sale.subtotalUSD,
          lastPurchaseDate: sale.date.split(' ')[0],
          history: [
            {
              date: sale.date.split(' ')[0],
              description: `Compra fiada #${sale.receiptNumber}`,
              amountUSD: sale.subtotalUSD,
              type: 'cargo' as const,
            },
            ...existing.history,
          ],
        };
        nextDebtorsSnapshot = debtors.map((d) => (d.id === existing.id ? updatedDebtor! : d));
      } else {
        updatedDebtor = {
          id: `deb-${Date.now()}`,
          name: sale.customerName,
          phone: '584140000000',
          balanceUSD: sale.subtotalUSD,
          lastPurchaseDate: sale.date.split(' ')[0],
          notes: `Cuenta fiada creada desde POS (#${sale.receiptNumber})`,
          history: [
            {
              date: sale.date.split(' ')[0],
              description: `Compra fiada #${sale.receiptNumber}`,
              amountUSD: sale.subtotalUSD,
              type: 'cargo' as const,
            },
          ],
        };
        nextDebtorsSnapshot = [updatedDebtor, ...debtors];
      }
      setDebtors(nextDebtorsSnapshot);
    }

    const storeId = activeWarehouseStore?.id || 'default-warehouse';
    const ownerUid = activeWarehouseStore?.ownerUid || effectiveUid || 'offline_local_user';
    const storeName = activeWarehouseStore?.storeName || 'Almacén & POS';

    const enqueuePosSale = () => {
      queueOfflineMutation({
        type: 'pos_sale',
        label: `Venta POS #${sale.receiptNumber} ($${(sale.totalWithIgtfUSD || sale.subtotalUSD).toFixed(2)})`,
        payload: {
          storeId,
          ownerUid,
          storeName,
          sale,
          stockDeltas,
          cashMovement: createdMovement,
          debtorSnapshot: updatedDebtor,
        },
      });
    };

    if (offlineNow || !activeWarehouseStore) {
      enqueuePosSale();
    } else {
      // Attempt cloud sync; automatically enqueue if any cloud write drops due to weak signal
      Promise.all([
        saveStoreWarehouseLedgerInCloud(storeId, ownerUid, 'sales', nextSales),
        createdMovement
          ? saveStoreWarehouseLedgerInCloud(storeId, ownerUid, 'movements', nextMovementsSnapshot)
          : saveStoreWarehouseLedgerInCloud(storeId, ownerUid, 'debtors', nextDebtorsSnapshot),
        ...stockDeltas.map((d) => {
          const prodObj = nextProducts.find((p) => p.id === d.productId);
          return prodObj
            ? updateWarehouseAndLinkedStorefrontStock(storeId, prodObj, d.nextStock)
            : Promise.resolve();
        }),
      ]).catch(() => {
        enqueuePosSale();
      });
    }

    // Email stock alerts & per-sale reports (queue automatically when offline)
    const storeEmailCfg = getLocalStoreEmailConfig(
      storeId,
      activeWarehouseStore?.ownerUid || '',
      authUser?.email || ''
    );
    const hasRealEmailProvider =
      storeEmailCfg.isEnabled &&
      Boolean(storeEmailCfg.recipientEmail) &&
      ((storeEmailCfg.provider === 'resend' && Boolean(storeEmailCfg.resendApiKey)) ||
        (storeEmailCfg.provider === 'smtp' &&
          Boolean(storeEmailCfg.smtpHost && storeEmailCfg.smtpPass)));

    if (criticalProducts.length > 0) {
      notifyCriticalStockBrowserAlert({
        products: criticalProducts,
        storeId,
        storeName,
      }).catch(() => {});

      if (hasRealEmailProvider && storeEmailCfg.alertOnCriticalStock && storeEmailCfg.notifyOnPOS) {
        const alertPayload = {
          action: 'stock_alert' as const,
          storeId,
          storeName,
          exchangeRate,
          config: storeEmailCfg,
          triggerEvent: `Venta procesada en Caja POS #${sale.receiptNumber}`,
          products: criticalProducts,
        };
        if (offlineNow) {
          queueOfflineMutation({
            type: 'email_dispatch',
            label: `Alerta Stock Crítico #${sale.receiptNumber}`,
            payload: alertPayload,
          });
        } else {
          dispatchStoreEmail(alertPayload)
            .then((res) => {
              if (!res.ok && res.queuedOffline) {
                queueOfflineMutation({
                  type: 'email_dispatch',
                  label: `Alerta Stock Crítico #${sale.receiptNumber}`,
                  payload: alertPayload,
                });
              }
            })
            .catch(() => {
              queueOfflineMutation({
                type: 'email_dispatch',
                label: `Alerta Stock Crítico #${sale.receiptNumber}`,
                payload: alertPayload,
              });
            });
        }
      } else {
        const emailConfig = getStoredEmailConfig();
        if (emailConfig.isEnabled && emailConfig.notifyOnPOS) {
          recordSimulatedEmailDispatch(
            criticalProducts,
            `Venta procesada en Caja POS #${sale.receiptNumber}`,
            emailConfig
          );
        }
      }
    }

    if (
      hasRealEmailProvider &&
      storeEmailCfg.sendSalesReports &&
      storeEmailCfg.salesReportFrequency === 'per_sale'
    ) {
      const reportPayload = {
        action: 'sales_report' as const,
        storeId,
        storeName,
        exchangeRate,
        config: storeEmailCfg,
        triggerEvent: `Venta procesada en Caja POS #${sale.receiptNumber}`,
        sale,
      };
      if (offlineNow) {
        queueOfflineMutation({
          type: 'email_dispatch',
          label: `Reporte Venta #${sale.receiptNumber}`,
          payload: reportPayload,
        });
      } else {
        dispatchStoreEmail(reportPayload)
          .then((res) => {
            if (!res.ok && res.queuedOffline) {
              queueOfflineMutation({
                type: 'email_dispatch',
                label: `Reporte Venta #${sale.receiptNumber}`,
                payload: reportPayload,
              });
            }
          })
          .catch(() => {
            queueOfflineMutation({
              type: 'email_dispatch',
              label: `Reporte Venta #${sale.receiptNumber}`,
              payload: reportPayload,
            });
          });
      }
    }
  };

  // Add debtor
  const handleAddDebtor = (debtorData: Omit<Debtor, 'id' | 'history'>) => {
    const newDebtor: Debtor = {
      ...debtorData,
      id: `deb-${Date.now()}`,
      history: [
        {
          date: debtorData.lastPurchaseDate,
          description: 'Apertura de saldo pendiente',
          amountUSD: debtorData.balanceUSD,
          type: 'cargo',
        },
      ],
    };
    const nextDebtors = [newDebtor, ...debtors];
    setDebtors(nextDebtors);
    syncLedgerWithOfflineFallback('debtors', 'Clientes / Fiados', nextDebtors);
  };

  // Record payment / abono on debt
  const handleRecordPayment = (debtorId: string, amountUSD: number, description: string) => {
    const today = getCaracasDateString();
    let debtorName = '';

    const nextDebtors = debtors.map((d) => {
      if (d.id === debtorId) {
        debtorName = d.name;
        const newBal = Math.max(0, d.balanceUSD - amountUSD);
        return {
          ...d,
          balanceUSD: newBal,
          history: [
            {
              date: today,
              description: `${description} (-$${amountUSD.toFixed(2)})`,
              amountUSD,
              type: 'abono' as const,
            },
            ...d.history,
          ],
        };
      }
      return d;
    });
    setDebtors(nextDebtors);

    // Record cash entry for the payment received
    const newMov: CashMovement = {
      id: `mov-${Date.now()}`,
      type: 'ingreso',
      category: 'Venta',
      description: `Abono de deuda: ${debtorName || 'Cliente'} (${description})`,
      amountUSD,
      date: getCaracasDateTimeStamp(),
    };
    const nextMovements = [newMov, ...movements];
    setMovements(nextMovements);

    syncLedgerWithOfflineFallback('debtors', 'Abono de deuda', nextDebtors);
    syncLedgerWithOfflineFallback('movements', 'Movimiento de Caja', nextMovements);
  };

  // Add manual cash movement
  const handleAddMovement = (movData: Omit<CashMovement, 'id' | 'date'>) => {
    const newMov: CashMovement = {
      ...movData,
      id: `mov-${Date.now()}`,
      date: getCaracasDateTimeStamp(),
    };
    const nextMovements = [newMov, ...movements];
    setMovements(nextMovements);
    syncLedgerWithOfflineFallback('movements', 'Movimiento de Caja', nextMovements);
  };

  const handleAuditsChange = (nextAudits: InventoryAuditLog[]) => {
    setAudits(nextAudits);
    syncLedgerWithOfflineFallback('audits', 'Auditorías de Inventario', nextAudits);
  };

  const handleTracesChange = (nextTraces: ProductBatchTrace[]) => {
    setTraces(nextTraces);
    syncLedgerWithOfflineFallback('traces', 'Trazabilidad de Lotes', nextTraces);
  };

  const handlePurchasesChange = (nextPurchases: PurchaseInvoice[]) => {
    setPurchases(nextPurchases);
    syncLedgerWithOfflineFallback('purchases', 'Facturas de Compra', nextPurchases);
  };

  const handleClosingsChange = (nextClosings: CashClosingRecord[]) => {
    const prevIds = new Set(closings.map((c) => c.id));
    const newlyAdded = nextClosings.find((c) => !prevIds.has(c.id));
    setClosings(nextClosings);
    syncLedgerWithOfflineFallback('closings', 'Cierres de Caja', nextClosings);
    if (newlyAdded) {
      notifyCashClosingBrowserAlert({
        closing: newlyAdded,
        storeId: activeWarehouseStore?.id || 'default-warehouse',
        storeName: activeWarehouseStore?.storeName || 'Almacén & POS',
      }).catch(() => {});
    }
  };

  const handleOpenAppToModule = (
    module?: 'inventory' | 'pos' | 'debtors' | 'cashier' | 'sales'
  ) => {
    navigateTo('app', module || appInitialTab);
  };

  const handleSignOutWithCacheClear = async () => {
    clearCachedAuthSnapshot();
    setCachedAuthSnapshot(null);
    setOwnerStores([]);
    setAdminStores([]);
    await signOutAccount();
  };

  const hidePlatformChrome = currentView === 'marketplace' && isCatalogOnlyMode;

  return (
    <div className="relative min-h-screen w-full max-w-full overflow-x-clip bg-[#0B0F1E] text-[#F1F5F9] flex flex-col selection:bg-[#22D3EE]/25 selection:text-[#22D3EE]">
      {!hidePlatformChrome && (
        <AuroraNetworkBackdrop dimmed={currentView !== 'landing'} />
      )}
      <div className="relative z-10 flex flex-col flex-1 min-w-0 w-full">
      {/* Top Header (hidden in standalone Catalog-Only buying web mode) */}
      {!hidePlatformChrome && (
        <Header
          currentView={currentView}
          onNavigate={(view) => navigateTo(view)}
          exchangeRate={exchangeRate}
          onOpenGitHub={() => setIsGitHubModalOpen(true)}
          onOpenScanner={() => setIsScannerOpen(true)}
          showWarehousePos={canAccessWarehousePos}
          authUser={authUser}
          onSignOut={handleSignOutWithCacheClear}
          isOfflinePanelOpen={isOfflinePanelOpen}
          onToggleOfflinePanel={() => setIsOfflinePanelOpen((prev) => !prev)}
          onOpenVideoGuides={() => openVideoGuidesModal('all')}
        />
      )}

      {redirectAuthError && (
        <div
          role="alert"
          className="bg-[#FB7185]/12 border-b border-[#FB7185]/35 backdrop-blur-md px-4 py-2.5 text-xs text-[#F1F5F9]"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div>
              <span className="font-semibold">{redirectAuthError.message}</span>
              {redirectAuthError.hint && (
                <span className="ml-2 text-red-200/85">{redirectAuthError.hint}</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setRedirectAuthError(null)}
              className="p-1.5 rounded-lg hover:bg-red-900/50 text-red-200 shrink-0"
              aria-label={tr('Cerrar alerta de sesión', 'Close session alert', '关闭登录提示')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* GitHub Connection Modal */}
      {isGitHubModalOpen && (
        <Suspense fallback={null}>
          <GitHubModal
            isOpen={isGitHubModalOpen}
            onClose={() => setIsGitHubModalOpen(false)}
            userEmail="zambranogonzalezcarlossmith@gmail.com"
          />
        </Suspense>
      )}

      {/* Mobile Barcode Scanner Camera Modal */}
      {isScannerOpen && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            isOpen={isScannerOpen}
            onClose={() => setIsScannerOpen(false)}
            products={products}
            exchangeRate={exchangeRate}
            onAddToCart={() => {
              setAppInitialTab('pos');
              setCurrentView('app');
              setIsScannerOpen(false);
            }}
            onUpdateStock={(prodId, delta) => {
              handleUpdateProductStock(prodId, delta);
            }}
            onOpenStoreSlug={(slug, catalogOnly) => {
              const targetPath = catalogOnly ? `/catalogo/@${slug}` : `/@${slug}`;
              navigateTo('marketplace', undefined, targetPath);
            }}
          />
        </Suspense>
      )}

      {/* Real-time BCV Exchange Rate bar and converter (hidden in standalone Catalog-Only mode) */}
      {!hidePlatformChrome && (
        <LiveRateBar
          rate={exchangeRate}
          onUpdateRate={(newRate) => setExchangeRate(newRate)}
          bcvRate={bcvData.bcv}
          paraleloRate={bcvData.paralelo}
          binanceUsdtRate={bcvData.binanceUsdt ?? bcvData.paralelo}
          binanceUsdtMarketRate={bcvData.binanceUsdtMarket}
          binanceSource={bcvData.binanceSource}
          lastUpdated={bcvData.lastUpdated}
          source={bcvData.source}
          isLive={bcvData.isLive}
          isLoading={isRateLoading}
          onRefresh={() => refreshBCVRate(true)}
          activeRateType={bcvData.activeRateType}
          onSelectRateType={(type) => {
            setBcvData((prev) => ({ ...prev, activeRateType: type }));
            if (type === 'bcv') setExchangeRate(bcvData.bcv);
            if (type === 'paralelo') setExchangeRate(bcvData.binanceUsdt ?? bcvData.paralelo);
          }}
        />
      )}

      {/* Offline Mode & Local Sync Status Banner */}
      {!hidePlatformChrome && (
        <OfflineSyncBanner
          user={authUser}
          onRequestLogin={signInWithGoogleAccount}
          isPanelOpen={isOfflinePanelOpen}
          onTogglePanel={() => setIsOfflinePanelOpen((prev) => !prev)}
        />
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 w-full">
        <Suspense
          fallback={
            <div className="max-w-7xl mx-auto px-4 py-20 flex flex-col items-center justify-center gap-3 text-slate-300">
              <div className="w-9 h-9 rounded-full border-2 border-cyan-400/25 border-t-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.4)] animate-spin" />
              <span className="text-xs font-mono tracking-wide text-cyan-300/90">
                {tr('Cargando módulo...', 'Loading module...', '正在加载模块...')}
              </span>
            </div>
          }
        >
        {currentView === 'not_found' ? (
          <NotFoundPage
            attemptedPath={attemptedPath}
            onNavigateHome={() => navigateTo('landing')}
            onNavigateModule={(tab) => navigateTo('app', tab)}
          />
        ) : currentView === 'marketplace' ? (
          <MarketplaceDirectory
            exchangeRate={exchangeRate}
            initialStoreSlug={selectedStoreSlug}
            catalogOnly={isCatalogOnlyMode}
            onNavigateMerchant={() => navigateTo('merchant')}
            onOpenVideoGuides={(aud) => openVideoGuidesModal(aud || 'buyers')}
            onActiveStoreChange={handleActiveDirectoryStoreChange}
            onVectorContextChange={setActiveVectorContext}
          />
        ) : currentView === 'merchant' ? (
          <MerchantPortal
            exchangeRate={exchangeRate}
            initialReferralCode={capturedReferralCode}
            onClearCapturedReferral={() => {
              setCapturedReferralCode('');
              try {
                localStorage.removeItem('smith_referral_code_v1');
              } catch {
                // ignore storage errors
              }
            }}
            onOpenStorefront={(slug) => navigateTo('marketplace', undefined, `/@${slug}`)}
            onOpenCatalogWeb={(slug) => navigateTo('marketplace', undefined, `/catalogo/@${slug}`)}
            onOpenWarehouseApp={(storeId) => {
              if (storeId) setSelectedWarehouseStoreId(storeId);
              navigateTo('app', 'inventory');
            }}
            onNavigateMarketplace={() => navigateTo('marketplace')}
            onOpenVideoGuides={(aud) => openVideoGuidesModal(aud || 'sellers')}
            onOpenVectorSellerGuide={(autoPrompt) =>
              openVectorGuide(
                'seller',
                autoPrompt ||
                  tr(
                    'Guía paso a paso para registrar mi tienda',
                    'Step-by-step guide to register my store',
                    '逐步指导我如何注册我的店铺'
                  )
              )
            }
            onActiveBrandContext={handleMerchantVectorContext}
          />
        ) : currentView === 'admin' ? (
          <SuperAdminPanel
            onOpenWarehouseApp={(storeId) => {
              if (storeId) setSelectedWarehouseStoreId(storeId);
              navigateTo('app', 'inventory');
            }}
          />
        ) : currentView === 'landing' ? (
          <div>
            <LandingHero
              onOpenApp={() => handleOpenAppToModule('inventory')}
              onOpenMerchant={() => navigateTo('merchant')}
              onOpenMarketplace={() => navigateTo('marketplace')}
              onAskVectorSellerGuide={() =>
                openVectorGuide(
                  'seller',
                  tr(
                    'Guía paso a paso para registrar mi tienda',
                    'Step-by-step guide to register my store',
                    '逐步指导我如何注册我的店铺'
                  )
                )
              }
              userRole={userRole}
              showWarehousePos={canAccessWarehousePos}
              exchangeRate={exchangeRate}
              bcvRate={bcvData.bcv}
              paraleloRate={bcvData.paralelo}
            />

            <FeatureBento
              onOpenApp={(mod) => handleOpenAppToModule(mod)}
              exchangeRate={exchangeRate}
            />

            <ComparisonSection />

            <TestimonialsSection
              onOpenMerchant={() => navigateTo('merchant')}
              onOpenMarketplace={() => navigateTo('marketplace')}
            />

            <VideoTutorialsSection variant="section" />

            <ContactSection />
          </div>
        ) : !canAccessWarehousePos ? (
          <section className="max-w-xl mx-auto px-4 py-16">
            <div className="aurora-card aurora-enter rounded-2xl p-8 text-center space-y-5">
              <div className="w-16 h-16 rounded-2xl bg-[#0B0F1E]/80 border border-[#22D3EE]/30 flex items-center justify-center mx-auto neon-glow-cyan">
                <Lock className="w-8 h-8 text-[#22D3EE]" />
              </div>
              <div className="space-y-2">
                <h1 className="text-xl sm:text-2xl font-semibold text-[#F1F5F9] font-display">
                  {t.warehouse.lockedTitle}
                </h1>
                <p className="text-xs sm:text-sm text-[#94A3B8] break-words">
                  {t.warehouse.lockedDesc} (
                  <span className="font-mono text-[#22D3EE] break-all">{SUPER_ADMIN_EMAIL}</span>)
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  onClick={() => navigateTo('merchant')}
                  className="px-4 py-2.5 rounded-xl aurora-btn-primary text-xs"
                >
                  {t.warehouse.goMerchant}
                </button>
                <button
                  onClick={() => navigateTo('admin')}
                  className="px-4 py-2.5 rounded-xl aurora-btn-secondary text-xs font-semibold flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4 text-[#22D3EE]" />
                  <span>{t.warehouse.goAdmin}</span>
                </button>
              </div>
            </div>
          </section>
        ) : (
          <WarehouseApp
            products={products}
            debtors={debtors}
            movements={movements}
            sales={sales}
            exchangeRate={exchangeRate}
            initialTab={appInitialTab}
            activeTab={appInitialTab}
            onTabChange={(tab) => navigateTo('app', tab)}
            onUpdateProductStock={handleUpdateProductStock}
            onAddProduct={handleAddProduct}
            onImportProducts={handleImportProducts}
            onCompleteSale={handleCompleteSale}
            onAddDebtor={handleAddDebtor}
            onRecordPayment={handleRecordPayment}
            onAddMovement={handleAddMovement}
            onOpenScanner={() => setIsScannerOpen(true)}
            onBackToLanding={() => navigateTo('landing')}
            activeStore={activeWarehouseStore}
            availableStores={availableWarehouseStores}
            onSelectStore={(id) => setSelectedWarehouseStoreId(id)}
            storefrontProducts={warehouseStorefrontProducts}
            audits={audits}
            traces={traces}
            purchases={purchases}
            closings={closings}
            onAuditsChange={handleAuditsChange}
            onTracesChange={handleTracesChange}
            onPurchasesChange={handlePurchasesChange}
            onClosingsChange={handleClosingsChange}
            onPublishProductToStore={handlePublishProductToStore}
            onSyncAllToStore={handleSyncAllToStore}
            isSyncingToStore={isSyncingToStore}
          />
        )}
        </Suspense>
      </main>

      {/* Footer (hidden in standalone Catalog-Only buying web mode) */}
      {!hidePlatformChrome && (
        <Footer
          onOpenApp={(tab) => handleOpenAppToModule(tab || 'inventory')}
          onNavigateView={(view) => navigateTo(view)}
          onTrigger404={() => navigateTo('not_found', undefined, '/404')}
          showWarehousePos={canAccessWarehousePos}
          onOpenVideoGuides={() => openVideoGuidesModal('all')}
        />
      )}

      {/* Platform YouTube Tutorial Videos Modal */}
      <VideoTutorialsSection
        variant="modal"
        isOpen={isVideoGuideOpen}
        onClose={() => setIsVideoGuideOpen(false)}
        initialAudience={videoGuideAudience}
      />

      {/* Mobile Fixed Bottom Navigation Bar (hidden in standalone Catalog-Only buying web mode) */}
      {!hidePlatformChrome && (
        <MobileBottomNav
          currentView={currentView}
          activeTab={appInitialTab}
          onSelectTab={(tab) => navigateTo('app', tab)}
          onNavigateView={(view) => navigateTo(view)}
          onOpenScanner={() => setIsScannerOpen(true)}
          showWarehousePos={canAccessWarehousePos}
          cartCount={sales.length}
          lowStockCount={products.filter((p) => p.stock <= p.minStock).length}
        />
      )}

      {/* Direct WhatsApp Floating Support Button (hidden in standalone Catalog-Only mode) */}
      {!hidePlatformChrome && (
        <a
          href={`https://wa.me/584220273766?text=${encodeURIComponent(
            tr(
              'Hola Smith Solutions, deseo información sobre Smith Solutions E-Commerce',
              'Hello Smith Solutions, I would like information about Smith Solutions E-Commerce',
              '您好 Smith Solutions，我想了解关于 Smith Solutions E-Commerce 平台的信息'
            )
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 right-3 md:right-5 z-40 bg-emerald-500/90 hover:bg-emerald-400 backdrop-blur-xl border border-emerald-300/40 text-slate-950 min-w-[48px] min-h-[48px] p-3 md:p-3.5 rounded-full neon-glow-emerald hover:scale-105 active:scale-95 transition-transform flex items-center justify-center group"
          title={t.common.waFloatingTitle}
        >
          <MessageCircle className="w-5 h-5 md:w-6 md:h-6" />
          <span className="max-w-0 overflow-hidden whitespace-nowrap group-hover:max-w-xs group-hover:ml-2 transition-all duration-300 text-xs font-bold hidden sm:inline">
            {t.common.waFloatingLabel}
          </span>
        </a>
      )}

      {/* Vector Commercial Assistant (hidden in standalone Catalog-Only mode so buyers focus on purchasing) */}
      {!hidePlatformChrome && (
        <Suspense fallback={null}>
          <VectorAssistantWidget
            user={authUser}
            activeStore={activeVectorContext.store}
            activeProducts={activeVectorContext.products}
            activeCart={activeVectorContext.cart}
            exchangeRate={exchangeRate}
            currentView={currentView}
            userRole={userRole}
            onChangeUserRole={handleChangeUserRole}
            onNavigateView={(view) => navigateTo(view)}
            ownedStores={ownerStores}
            openSignal={vectorOpenSignal}
            onAddProductToCart={activeVectorContext.addToCart}
            onOpenCartDrawer={activeVectorContext.openCart}
          />
        </Suspense>
      )}

      {/* Material Cookie Consent Banner (Kookies) */}
      <CookieBanner />
      </div>
    </div>
  );
}
