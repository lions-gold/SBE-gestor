import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Store,
  Search,
  ShoppingCart,
  Star,
  Truck,
  Bike,
  MapPin,
  ArrowLeft,
  Plus,
  Minus,
  Trash2,
  FileText,
  MessageCircle,
  CheckCircle2,
  ShieldCheck,
  UserCheck,
  Package,
  Copy,
  Check,
  Ruler,
  Eye,
  X,
  Tag,
  Wallet,
  Globe,
  Video,
  Film,
  Play,
  QrCode,
  Maximize2,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  Flame,
  Send,
} from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth } from '../firebase';
import {
  GuideVideoAudience,
  ShippingType,
  StoreApiIntegration,
  StoreCartItem,
  StoreOrder,
  StorePaymentMethod,
  StoreProduct,
  StoreProductReview,
  StorePromoCoupon,
  StoreTenant,
  UserWishlistItem,
} from '../types';
import {
  createStoreOrderInCloud,
  fetchStoreByIdOrSlug,
  getProductImages,
  getProductVideos,
  signInWithGoogleAccount,
  subscribeActiveStores,
  subscribePublicStorePaymentMethods,
  subscribePublicStoreProducts,
} from '../services/saasService';
import { parseProductVideoSource } from '../utils/productMedia';
import {
  incrementPromoCouponUsage,
  requestCourierShippingQuote,
  submitStoreProductReview,
  subscribeStoreProductReviews,
  subscribeUserWishlist,
  toggleUserWishlistItem,
  validateStorePromoCouponCode,
} from '../services/enterpriseSaasService';
import { getEffectiveStoreProductPrice } from '../utils/enterpriseSaasHelpers';
import {
  createCustomerRequest,
  markPendingCheckoutUserCompleted,
  markPendingNotificationCompleted,
  normalizeSafeNotificationId,
  upsertPendingCheckoutUser,
} from '../services/operationsControlService';
import { CustomerRequestType } from '../types';
import { mapGoogleAuthError } from '../services/authService';
import { GoogleAuthButton } from './GoogleAuthButton';
import { QrZoomModal } from './QrCodeModalAndField';
import { StoreQrShareModal } from './StoreQrShareModal';
import { exportStoreOrderInvoicePDF } from '../utils/pdfExport';
import { useLanguage } from '../i18n/LanguageContext';
import { normalizeVenezuelanPhone } from '../utils/venezuelaTime';
import {
  buildCartLineKey,
  isFashionOrApparelCategory,
  normalizeSizeList,
} from '../utils/clothingSizes';
import {
  copyTextToClipboard,
  getSocialPlatformEntries,
  getStoreUrlBundle,
  normalizeStoreSubdomainSlug,
} from '../utils/socialLinks';
import { translateCategoryLabel } from '../utils/categoryI18n';
import {
  translateCommonPaymentInstruction,
  translateDeliveryZoneLabel,
  translatePaymentMethodLabel,
  translateShippingTypeLabel,
  translateSizeTokenLabel,
  translateUnitLabel,
} from '../utils/platformLabelsI18n';
import fashionBoutiqueImg from '../assets/images/fashion_boutique_showcase_1795218110948.jpg';
import editorialStorefrontImg from '../assets/images/editorial_storefront_showcase_1795218110469.jpg';
import {
  applyOfflineOrderStockToCache,
  createLocalOfflineOrderSnapshot,
  isAppEffectivelyOffline,
  isNetworkOrOfflineError,
  loadCachedStorePaymentMethods,
  loadCachedStoreProducts,
  loadCachedStores,
  queueOfflineMutation,
  saveCachedStorePaymentMethods,
  saveCachedStoreProducts,
  saveCachedStores,
} from '../services/offlineSyncService';
import {
  checkSubmissionCooldown,
  isHoneypotTriggered,
  isTooFastSubmission,
  recordSubmissionTimestamp,
} from '../utils/antiBotGuard';

interface MarketplaceDirectoryProps {
  exchangeRate: number;
  initialStoreSlug?: string;
  catalogOnly?: boolean;
  onNavigateMerchant: () => void;
  onOpenVideoGuides?: (audience?: GuideVideoAudience) => void;
  onActiveStoreChange?: (
    store: StoreTenant | null,
    products: StoreProduct[],
    forceResetUrl?: boolean
  ) => void;
  onVectorContextChange?: (ctx: {
    store: StoreTenant | null;
    products: StoreProduct[];
    cart: StoreCartItem[];
    addToCart: (p: StoreProduct) => void;
    openCart: () => void;
  }) => void;
}

const CARTS_STORAGE_KEY = 'smith_saas_store_carts_v1';
const EMPTY_STORE_CART: StoreCartItem[] = [];

export const MarketplaceDirectory: React.FC<MarketplaceDirectoryProps> = ({
  exchangeRate,
  initialStoreSlug,
  catalogOnly = false,
  onNavigateMerchant,
  onOpenVideoGuides,
  onActiveStoreChange,
  onVectorContextChange,
}) => {
  const { lang, setLang, t, tr } = useLanguage();
  const [stores, setStores] = useState<StoreTenant[]>([]);
  const [selectedStore, setSelectedStore] = useState<StoreTenant | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [storePaymentMethods, setStorePaymentMethods] = useState<StorePaymentMethod[]>([]);
  const [copiedPaymentDetails, setCopiedPaymentDetails] = useState(false);
  const [catalogLinkCopied, setCatalogLinkCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [storeCategoryFilter, setStoreCategoryFilter] = useState<string>('all');
  const [productQuery, setProductQuery] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState<string>('all');
  const [productSizeFilter, setProductSizeFilter] = useState<string>('all');
  const [selectedSizesByProduct, setSelectedSizesByProduct] = useState<Record<string, string>>({});
  const [quickViewProduct, setQuickViewProduct] = useState<StoreProduct | null>(null);
  const [cardImageIndexByProduct, setCardImageIndexByProduct] = useState<Record<string, number>>({});
  const [quickViewImageIndex, setQuickViewImageIndex] = useState(0);
  const [failedImageKeys, setFailedImageKeys] = useState<Record<string, boolean>>({});
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [zoomQrData, setZoomQrData] = useState<{
    qrUrl: string;
    title: string;
    subtitle?: string;
    accountDetails?: string;
  } | null>(null);
  const [qrShareStore, setQrShareStore] = useState<StoreTenant | null>(null);

  // Per-store isolated shopping carts persisted in localStorage
  const [cartsByStore, setCartsByStore] = useState<Record<string, StoreCartItem[]>>(() => {
    try {
      const stored = localStorage.getItem(CARTS_STORAGE_KEY);
      if (stored) return JSON.parse(stored);
    } catch {
      // ignore storage errors
    }
    return {};
  });
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Checkout state
  const [customerName, setCustomerName] = useState('');
  const [customerRif, setCustomerRif] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Pago Móvil');
  const [shippingType, setShippingType] = useState<ShippingType>('Retiro en Tienda');
  const [shippingDetails, setShippingDetails] = useState('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [botTrapWebsite, setBotTrapWebsite] = useState('');
  const checkoutMountedAtRef = useRef<number>(Date.now());
  const prevInitialSlugRef = useRef<string | undefined>(initialStoreSlug);
  const prevSelectedStoreRef = useRef<StoreTenant | null>(null);
  const [storesLoaded, setStoresLoaded] = useState(false);
  const [resolvingSlugTarget, setResolvingSlugTarget] = useState<string | null>(null);
  const [slugNotFoundTarget, setSlugNotFoundTarget] = useState<string | null>(null);
  const [completedOrder, setCompletedOrder] = useState<{
    order: StoreOrder;
    items: StoreCartItem[];
    store: StoreTenant;
    registeredInCloud: boolean;
  } | null>(null);

  // Enterprise storefront features: Wishlist, Reviews, Promo Coupons & Courier Quote
  const [wishlistItems, setWishlistItems] = useState<UserWishlistItem[]>([]);
  const [wishlistOnly, setWishlistOnly] = useState(false);
  const [storeReviews, setStoreReviews] = useState<StoreProductReview[]>([]);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [isSavingReview, setIsSavingReview] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    coupon: StorePromoCoupon;
    discountUSD: number;
  } | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [isValidatingPromo, setIsValidatingPromo] = useState(false);
  const [selectedCourier, setSelectedCourier] =
    useState<StoreApiIntegration['defaultCourier']>('MRW');
  const [courierQuote, setCourierQuote] = useState<{
    courier: string;
    totalUSD: number;
    estimatedDays: string;
  } | null>(null);
  const [isQuotingCourier, setIsQuotingCourier] = useState(false);

  useEffect(() => {
    if (isCartOpen) {
      checkoutMountedAtRef.current = Date.now();
    }
  }, [isCartOpen]);

  // Buyer Customer Request Modal State (Solicitudes / Consultas a la Tienda)
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [reqType, setReqType] = useState<CustomerRequestType>('consulta_producto');
  const [reqSubject, setReqSubject] = useState('');
  const [reqMessage, setReqMessage] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqEmail, setReqEmail] = useState('');
  const [reqProductName, setReqProductName] = useState('');
  const [reqOrderRef, setReqOrderRef] = useState('');
  const [isSendingRequest, setIsSendingRequest] = useState(false);
  const [requestFeedback, setRequestFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const storeReputation = useMemo(() => {
    const rated = products.filter((p) => typeof p.rating === 'number' && p.rating > 0);
    if (rated.length === 0) return null;
    const avg =
      rated.reduce((sum, p) => sum + Number(p.rating || 5), 0) / rated.length;
    return {
      avg: Math.min(5, Math.max(1, avg)).toFixed(1),
      count: rated.length,
    };
  }, [products]);

  useEffect(() => {
    try {
      localStorage.setItem(CARTS_STORAGE_KEY, JSON.stringify(cartsByStore));
    } catch {
      // ignore quota errors
    }
  }, [cartsByStore]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u?.displayName) setCustomerName((prev) => prev || u.displayName || '');
      if (u?.email) setCustomerEmail((prev) => prev || u.email || '');
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    const unsub = subscribeUserWishlist(user?.uid, setWishlistItems);
    return () => unsub();
  }, [user?.uid]);

  useEffect(() => {
    // Hydrate cached active stores immediately so offline browsing works smoothly
    const cached = loadCachedStores();
    if (cached.length > 0) {
      setStores((prev) => (prev.length === 0 ? cached : prev));
    }

    const unsub = subscribeActiveStores((activeList) => {
      setStores(activeList);
      setStoresLoaded(true);
      saveCachedStores(activeList);
    });
    return () => unsub();
  }, []);

  // Resolve initialStoreSlug (certified /@slug, /tienda/slug, ?tienda=slug, or wildcard subdomain)
  useEffect(() => {
    const prevSlug = prevInitialSlugRef.current;
    prevInitialSlugRef.current = initialStoreSlug;

    if (!initialStoreSlug) {
      if (prevSlug) {
        setSelectedStore(null);
        setResolvingSlugTarget(null);
        setSlugNotFoundTarget(null);
      }
      return;
    }

    const cleanTarget = normalizeStoreSubdomainSlug(initialStoreSlug.replace(/^@/, ''));
    const match = stores.find(
      (s) =>
        s.slug === initialStoreSlug ||
        (cleanTarget && normalizeStoreSubdomainSlug(s.slug) === cleanTarget) ||
        s.id === initialStoreSlug ||
        (cleanTarget && s.id.toLowerCase() === cleanTarget)
    );
    if (match) {
      setSelectedStore(match);
      setResolvingSlugTarget(null);
      setSlugNotFoundTarget(null);
      return;
    }

    if (isAppEffectivelyOffline()) {
      if (storesLoaded) {
        setResolvingSlugTarget(null);
        setSlugNotFoundTarget(cleanTarget || initialStoreSlug);
      }
      return;
    }

    let cancelled = false;
    setSlugNotFoundTarget(null);
    setResolvingSlugTarget(cleanTarget || initialStoreSlug);
    fetchStoreByIdOrSlug(cleanTarget || initialStoreSlug)
      .then((found) => {
        if (cancelled) return;
        if (found) {
          setSelectedStore(found);
          setSlugNotFoundTarget(null);
        } else if (storesLoaded) {
          setSlugNotFoundTarget(cleanTarget || initialStoreSlug);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setResolvingSlugTarget(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [initialStoreSlug, stores, storesLoaded, user?.uid]);

  // Subscribe to selected store's active products and configured payment methods (with offline cache)
  useEffect(() => {
    if (!selectedStore) {
      setProducts([]);
      setStorePaymentMethods([]);
      return;
    }
    if (selectedStore.nationalShippingEnabled) {
      setShippingType('Envío Nacional');
    } else if (selectedStore.localDeliveryEnabled) {
      setShippingType('Delivery Local');
    } else {
      setShippingType('Retiro en Tienda');
    }

    const cachedProds = loadCachedStoreProducts(selectedStore.id);
    if (cachedProds.length > 0) {
      setProducts(cachedProds);
    }
    const cachedPay = loadCachedStorePaymentMethods(selectedStore.id);
    if (cachedPay.length > 0) {
      setStorePaymentMethods(cachedPay);
      setPaymentMethod(cachedPay[0].name);
    } else {
      setStorePaymentMethods([]);
      setPaymentMethod('Pago Móvil');
    }

    const unsub = subscribePublicStoreProducts(selectedStore.id, (list) => {
      setProducts(list);
      saveCachedStoreProducts(selectedStore.id, list);
    });
    const unsubPay = subscribePublicStorePaymentMethods(selectedStore.id, (list) => {
      setStorePaymentMethods(list);
      saveCachedStorePaymentMethods(selectedStore.id, list);
      if (list.length > 0) {
        setPaymentMethod((prev) =>
          list.some((m) => m.name === prev) ? prev : list[0].name
        );
      }
    });
    const unsubReviews = subscribeStoreProductReviews(selectedStore.id, setStoreReviews);
    return () => {
      unsub();
      unsubPay();
      unsubReviews();
    };
  }, [selectedStore]);

  // Reset product-level filters when switching stores
  useEffect(() => {
    setProductQuery('');
    setProductCategoryFilter('all');
    setProductSizeFilter('all');
    setWishlistOnly(false);
    setSelectedSizesByProduct({});
    setQuickViewProduct(null);
    setAppliedCoupon(null);
    setPromoCodeInput('');
    setPromoError(null);
    setCourierQuote(null);
    setReviewFeedback(null);
  }, [selectedStore?.id]);

  const storeCategories = useMemo(() => {
    const map = new Map<string, string>();
    stores.forEach((s) => {
      const cat = (s.category || '').trim();
      if (cat && !map.has(cat.toLowerCase())) {
        map.set(cat.toLowerCase(), cat);
      }
    });
    return Array.from(map.values());
  }, [stores]);

  const filteredStores = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stores.filter((s) => {
      if (storeCategoryFilter !== 'all') {
        const sc = (s.category || '').trim().toLowerCase();
        if (sc !== storeCategoryFilter.toLowerCase()) return false;
      }
      if (!q) return true;
      const localizedCat = translateCategoryLabel(s.category, lang).toLowerCase();
      return (
        s.storeName.toLowerCase().includes(q) ||
        (s.category || '').toLowerCase().includes(q) ||
        localizedCat.includes(q) ||
        (s.description || '').toLowerCase().includes(q) ||
        s.registeredOwnerName.toLowerCase().includes(q)
      );
    });
  }, [stores, searchQuery, storeCategoryFilter, lang]);

  const productCategories = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((p) => {
      const cat = (p.category || '').trim();
      if (cat && !map.has(cat.toLowerCase())) {
        map.set(cat.toLowerCase(), cat);
      }
    });
    return Array.from(map.values());
  }, [products]);

  const availableStoreSizes = useMemo(() => {
    const allSizes: string[] = [];
    products.forEach((p) => {
      normalizeSizeList(p.availableSizes).forEach((sz) => allSizes.push(sz));
    });
    return normalizeSizeList(allSizes);
  }, [products]);

  const storeWishlistProductIds = useMemo(() => {
    if (!selectedStore) return new Set<string>();
    return new Set(
      wishlistItems
        .filter((w) => w.storeId === selectedStore.id)
        .map((w) => w.productId)
    );
  }, [wishlistItems, selectedStore]);

  const productReviewStatsMap = useMemo(() => {
    const grouped: Record<string, { avg: number; count: number; list: StoreProductReview[] }> = {};
    for (const r of storeReviews) {
      if (!grouped[r.productId]) {
        grouped[r.productId] = { avg: 0, count: 0, list: [] };
      }
      grouped[r.productId].list.push(r);
    }
    Object.values(grouped).forEach((entry) => {
      entry.count = entry.list.length;
      const sum = entry.list.reduce((acc, r) => acc + Number(r.rating || 5), 0);
      entry.avg = entry.count > 0 ? Number((sum / entry.count).toFixed(1)) : 5;
    });
    return grouped;
  }, [storeReviews]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (wishlistOnly && !storeWishlistProductIds.has(p.id)) {
        return false;
      }
      if (productCategoryFilter !== 'all') {
        if ((p.category || '').trim().toLowerCase() !== productCategoryFilter.toLowerCase()) {
          return false;
        }
      }
      if (productSizeFilter !== 'all') {
        const pSizes = normalizeSizeList(p.availableSizes).map((s) => s.toLowerCase());
        if (!pSizes.includes(productSizeFilter.toLowerCase())) {
          return false;
        }
      }
      if (!q) return true;
      const localizedCat = translateCategoryLabel(p.category, lang).toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        localizedCat.includes(q) ||
        normalizeSizeList(p.availableSizes).some((s) => s.toLowerCase().includes(q))
      );
    });
    const toTimeMs = (val: unknown): number => {
      if (!val) return 0;
      if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
      if (typeof val === 'string') {
        const ms = Date.parse(val);
        return Number.isFinite(ms) ? ms : 0;
      }
      if (val instanceof Date) return val.getTime() || 0;
      if (typeof val === 'object' && val !== null) {
        const maybeTs = val as { toMillis?: () => number; seconds?: number };
        if (typeof maybeTs.toMillis === 'function') return maybeTs.toMillis() || 0;
        if (typeof maybeTs.seconds === 'number') return maybeTs.seconds * 1000;
      }
      return 0;
    };
    return [...list].sort((a, b) => {
      const ta = toTimeMs(a.updatedAt ?? a.createdAt);
      const tb = toTimeMs(b.updatedAt ?? b.createdAt);
      return tb - ta;
    });
  }, [products, productQuery, productCategoryFilter, productSizeFilter, wishlistOnly, storeWishlistProductIds, lang]);

  const activeCart = useMemo(() => {
    if (!selectedStore) return EMPTY_STORE_CART;
    return cartsByStore[selectedStore.id] || EMPTY_STORE_CART;
  }, [selectedStore, cartsByStore]);

  const cartItemCount = activeCart.reduce((acc, i) => acc + i.quantity, 0);
  const cartSubtotalUSD = activeCart.reduce(
    (acc, i) => acc + getEffectiveStoreProductPrice(i.product, i.quantity).unitPriceUSD * i.quantity,
    0
  );

  const promoDiscountUSD = appliedCoupon
    ? Math.min(cartSubtotalUSD, appliedCoupon.discountUSD)
    : 0;

  const shippingFeeUSD = useMemo(() => {
    if (!selectedStore) return 0;
    if (shippingType === 'Delivery Local' && selectedStore.localDeliveryEnabled) {
      return selectedStore.localDeliveryFeeUSD || 0;
    }
    if (shippingType === 'Envío Nacional' && courierQuote) {
      return courierQuote.totalUSD;
    }
    return 0;
  }, [selectedStore, shippingType, courierQuote]);

  const totalUSD = Math.max(0, cartSubtotalUSD - promoDiscountUSD) + shippingFeeUSD;
  const totalBs = totalUSD * exchangeRate;

  // Track verified buyers who start checkout with items in cart so Store Admin sees pending users
  useEffect(() => {
    if (
      !isCartOpen ||
      !selectedStore ||
      activeCart.length === 0 ||
      !user ||
      !user.emailVerified ||
      isAppEffectivelyOffline()
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      const itemsSummary = activeCart
        .map((i) => `${i.quantity}x ${i.product.name}`)
        .join(', ')
        .slice(0, 900);
      upsertPendingCheckoutUser(user, selectedStore, {
        source: 'checkout_cart',
        userName: customerName.trim() || user.displayName || 'Comprador',
        userEmail: customerEmail.trim() || user.email || '',
        userPhone: customerPhone.trim() || undefined,
        stageLabel: paymentMethod
          ? `Checkout abierto · Pago elegido: ${paymentMethod}`
          : 'En carrito de compra pendiente por confirmar',
        itemsCount: cartItemCount,
        subtotalUSD: cartSubtotalUSD,
        itemsSummary,
      }).catch(() => {});
    }, 900);

    return () => window.clearTimeout(timer);
  }, [
    isCartOpen,
    selectedStore,
    activeCart,
    cartItemCount,
    cartSubtotalUSD,
    user,
    customerName,
    customerEmail,
    customerPhone,
    paymentMethod,
  ]);

  const getProductQtyInCart = (productId: string, cart: StoreCartItem[]) =>
    cart.reduce((sum, item) => (item.product.id === productId ? sum + item.quantity : sum), 0);

  const resolveChosenSize = (product: StoreProduct, explicitSize?: string): string | undefined => {
    const sizes = normalizeSizeList(product.availableSizes);
    if (sizes.length === 0) return undefined;
    if (explicitSize && sizes.some((s) => s.toLowerCase() === explicitSize.toLowerCase())) {
      return sizes.find((s) => s.toLowerCase() === explicitSize.toLowerCase()) || sizes[0];
    }
    const picked = selectedSizesByProduct[product.id];
    if (picked && sizes.some((s) => s.toLowerCase() === picked.toLowerCase())) {
      return sizes.find((s) => s.toLowerCase() === picked.toLowerCase()) || sizes[0];
    }
    return sizes[0];
  };

  const addToCart = (product: StoreProduct, explicitSize?: string) => {
    if (!selectedStore) return;
    const chosenSize = resolveChosenSize(product, explicitSize);
    const targetKey = buildCartLineKey(product.id, chosenSize);

    setCartsByStore((prev) => {
      const current = prev[selectedStore.id] || [];
      const totalForProduct = getProductQtyInCart(product.id, current);
      const maxStock = product.stock > 0 ? product.stock : 999;
      if (totalForProduct >= maxStock) return prev;

      const existing = current.find(
        (i) => buildCartLineKey(i.product.id, i.selectedSize) === targetKey
      );
      if (existing) {
        return {
          ...prev,
          [selectedStore.id]: current.map((i) =>
            buildCartLineKey(i.product.id, i.selectedSize) === targetKey
              ? { ...i, quantity: i.quantity + 1 }
              : i
          ),
        };
      }
      return {
        ...prev,
        [selectedStore.id]: [
          ...current,
          { product, quantity: 1, ...(chosenSize ? { selectedSize: chosenSize } : {}) },
        ],
      };
    });
  };

  const updateCartQty = (productId: string, delta: number, selectedSize?: string) => {
    if (!selectedStore) return;
    const targetKey = buildCartLineKey(productId, selectedSize);
    setCartsByStore((prev) => {
      const current = prev[selectedStore.id] || [];
      const line = current.find(
        (i) => buildCartLineKey(i.product.id, i.selectedSize) === targetKey
      );
      if (!line) return prev;

      const totalOtherLines = current.reduce(
        (sum, i) =>
          i.product.id === productId &&
          buildCartLineKey(i.product.id, i.selectedSize) !== targetKey
            ? sum + i.quantity
            : sum,
        0
      );
      const maxAllowedForLine =
        line.product.stock > 0 ? Math.max(0, line.product.stock - totalOtherLines) : 999;

      const next = current
        .map((i) => {
          if (buildCartLineKey(i.product.id, i.selectedSize) !== targetKey) return i;
          return { ...i, quantity: Math.min(maxAllowedForLine, i.quantity + delta) };
        })
        .filter((i) => i.quantity > 0);
      return { ...prev, [selectedStore.id]: next };
    });
  };

  const changeCartItemSize = (productId: string, oldSize: string | undefined, newSize: string) => {
    if (!selectedStore) return;
    const oldKey = buildCartLineKey(productId, oldSize);
    const newKey = buildCartLineKey(productId, newSize);
    if (oldKey === newKey) return;

    setCartsByStore((prev) => {
      const current = prev[selectedStore.id] || [];
      const source = current.find(
        (i) => buildCartLineKey(i.product.id, i.selectedSize) === oldKey
      );
      if (!source) return prev;
      const targetExists = current.find(
        (i) => buildCartLineKey(i.product.id, i.selectedSize) === newKey
      );
      let next: StoreCartItem[];
      if (targetExists) {
        next = current
          .filter((i) => buildCartLineKey(i.product.id, i.selectedSize) !== oldKey)
          .map((i) =>
            buildCartLineKey(i.product.id, i.selectedSize) === newKey
              ? { ...i, quantity: i.quantity + source.quantity }
              : i
          );
      } else {
        next = current.map((i) =>
          buildCartLineKey(i.product.id, i.selectedSize) === oldKey
            ? { ...i, selectedSize: newSize }
            : i
        );
      }
      return { ...prev, [selectedStore.id]: next };
    });
  };

  const clearStoreCart = () => {
    if (!selectedStore) return;
    setCartsByStore((prev) => ({ ...prev, [selectedStore.id]: [] }));
  };

  const onVectorContextRef = React.useRef(onVectorContextChange);
  onVectorContextRef.current = onVectorContextChange;
  const onActiveStoreChangeRef = React.useRef(onActiveStoreChange);
  onActiveStoreChangeRef.current = onActiveStoreChange;

  const addToCartRef = React.useRef(addToCart);
  addToCartRef.current = addToCart;
  const stableAddToCart = React.useCallback((p: StoreProduct) => addToCartRef.current(p), []);
  const stableOpenCart = React.useCallback(() => setIsCartOpen(true), []);

  useEffect(() => {
    const prevStore = prevSelectedStoreRef.current;
    prevSelectedStoreRef.current = selectedStore;

    if (selectedStore) {
      onActiveStoreChangeRef.current?.(selectedStore, products, false);
    } else if (prevStore) {
      onActiveStoreChangeRef.current?.(null, [], true);
    }
  }, [selectedStore, products]);

  useEffect(() => {
    onVectorContextRef.current?.({
      store: selectedStore,
      products,
      cart: activeCart,
      addToCart: stableAddToCart,
      openCart: stableOpenCart,
    });
  }, [selectedStore, products, activeCart, stableAddToCart, stableOpenCart]);

  const buildWhatsappOrderLink = (
    store: StoreTenant,
    order: StoreOrder,
    items: StoreCartItem[]
  ) => {
    const cleanPhone = normalizeVenezuelanPhone(store.businessWhatsapp);
    const lines = [
      `*${tr('NUEVO PEDIDO', 'NEW ORDER', '新订单')} #${order.invoiceNumber}*`,
      `*${tr('Tienda:', 'Store:', '店铺：')}* ${store.storeName}`,
      `*${tr('Titular:', 'Owner:', '店主：')}* ${store.registeredOwnerName}${store.rif ? ` (${tr('RIF', 'Tax ID', '税号')}: ${store.rif})` : ''}`,
      ``,
      `*${tr('Cliente:', 'Customer:', '买家：')}* ${order.customerName}`,
      `*${tr('C.I./RIF:', 'ID/Tax ID:', '证件/税号：')}* ${order.customerRif || 'N/A'}`,
      `*${tr('Teléfono:', 'Phone:', '电话：')}* ${order.customerPhone}`,
      ``,
      `*${tr('Productos:', 'Items:', '商品清单：')}*`,
      ...items.map((i) => {
        const eff = getEffectiveStoreProductPrice(i.product, i.quantity).unitPriceUSD;
        return `• ${i.quantity}x ${i.product.name}${i.selectedSize ? ` [${tr('Talla:', 'Size:', '尺码：')} ${translateSizeTokenLabel(i.selectedSize, lang)}]` : ''} ($${(eff * i.quantity).toFixed(2)})`;
      }),
      ``,
      `*${tr('Entrega:', 'Delivery:', '配送方式：')}* ${translateShippingTypeLabel(order.shippingType, lang)}${order.shippingDetails ? ` (${order.shippingDetails})` : ''}`,
      `*${tr('Envío:', 'Shipping:', '运费：')}* $${order.shippingFeeUSD.toFixed(2)} USD`,
      ...(order.promoCouponCode && order.promoDiscountUSD
        ? [`*${tr('Cupón:', 'Coupon:', '优惠券：')}* ${order.promoCouponCode} (-$${order.promoDiscountUSD.toFixed(2)} USD)`]
        : []),
      `*${tr('Método de Pago:', 'Payment Method:', '付款方式：')}* ${translatePaymentMethodLabel(order.paymentMethod, lang)}`,
      `*${tr('TOTAL:', 'TOTAL:', '总计：')}* $${order.totalUSD.toFixed(2)} USD (${order.totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })} Bs.)`,
      ``,
      `_${tr('Pedido generado desde Smith Solutions E-Commerce', 'Order generated via Smith Solutions E-Commerce', '订单生成自 Smith Solutions E-Commerce')}_`,
    ].join('\n');

    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines)}`;
  };

  const handleToggleWishlist = async (product: StoreProduct) => {
    if (!selectedStore) return;
    let activeUser = user;
    if (!activeUser) {
      try {
        activeUser = await signInWithGoogleAccount();
        setUser(activeUser);
      } catch {
        return;
      }
    }
    if (!activeUser) return;
    const saved = storeWishlistProductIds.has(product.id);
    await toggleUserWishlistItem(activeUser, selectedStore, product, saved).catch(() => {});
  };

  const handleApplyPromoCoupon = async () => {
    if (!selectedStore || !promoCodeInput.trim()) return;
    setPromoError(null);
    setIsValidatingPromo(true);
    try {
      const res = await validateStorePromoCouponCode(
        selectedStore.id,
        promoCodeInput,
        cartSubtotalUSD
      );
      if (!res.valid || !res.coupon) {
        setAppliedCoupon(null);
        setPromoError(res.reason || tr('Cupón inválido.', 'Invalid coupon.', '优惠券无效。'));
        return;
      }
      setAppliedCoupon({ coupon: res.coupon, discountUSD: res.discountUSD });
      setPromoError(null);
    } finally {
      setIsValidatingPromo(false);
    }
  };

  const handleRequestCourierQuote = async () => {
    if (!selectedStore) return;
    setIsQuotingCourier(true);
    try {
      const estimatedKg = Math.max(0.5, cartItemCount * 0.5);
      const quote = await requestCourierShippingQuote({
        courier: selectedCourier,
        destinationCity: shippingDetails.trim() || 'Nacional',
        weightKg: estimatedKg,
        declaredValueUSD: cartSubtotalUSD,
      });
      setCourierQuote({
        courier: quote.courier,
        totalUSD: quote.totalUSD,
        estimatedDays: quote.estimatedDays,
      });
      if (!shippingDetails.trim()) {
        setShippingDetails(`${quote.courier} (${quote.estimatedDays})`);
      }
    } finally {
      setIsQuotingCourier(false);
    }
  };

  const handleSubmitProductReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStore || !quickViewProduct) return;
    let activeUser = user;
    if (!activeUser) {
      try {
        activeUser = await signInWithGoogleAccount();
        setUser(activeUser);
      } catch {
        return;
      }
    }
    if (!activeUser) return;
    setIsSavingReview(true);
    setReviewFeedback(null);
    try {
      await submitStoreProductReview(activeUser, selectedStore, quickViewProduct, {
        rating: reviewRating,
        comment: reviewComment,
      });
      setReviewComment('');
      setReviewFeedback(tr('Reseña publicada con éxito.', 'Review published.', '评价已发布。'));
    } catch (err) {
      setReviewFeedback(err instanceof Error ? err.message : tr('Error publicando reseña.', 'Error saving review.', '发布评价失败。'));
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleFinalizeOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStore || activeCart.length === 0) return;
    if (!customerName.trim() || !customerPhone.trim()) return;

    if (isHoneypotTriggered(botTrapWebsite)) {
      setOrderError(
        tr(
          'Solicitud bloqueada por protección anti-bot.',
          'Request blocked by anti-bot protection.',
          '请求已被反机器人保护拦截。'
        )
      );
      return;
    }

    if (isTooFastSubmission(checkoutMountedAtRef.current, 600)) {
      setOrderError(
        tr(
          'Espera un momento antes de confirmar tu pedido.',
          'Please wait a moment before confirming your order.',
          '请稍候再确认订单。'
        )
      );
      return;
    }

    const cooldown = checkSubmissionCooldown('marketplace_checkout', 8000, 20);
    if (!cooldown.allowed) {
      setOrderError(
        tr(
          `Espera ${cooldown.waitSeconds}s antes de enviar otro pedido.`,
          `Please wait ${cooldown.waitSeconds}s before submitting another order.`,
          `请等待 ${cooldown.waitSeconds} 秒后再提交新订单。`
        )
      );
      return;
    }

    setOrderError(null);
    setIsSubmittingOrder(true);
    recordSubmissionTimestamp('marketplace_checkout');
    try {
      const invoiceNumber = `FAC-${Date.now().toString().slice(-6)}`;
      const itemsSummary = activeCart
        .map((i) => {
          const eff = getEffectiveStoreProductPrice(i.product, i.quantity).unitPriceUSD;
          return `${i.quantity}x ${i.product.name}${i.selectedSize ? ` [Talla: ${i.selectedSize}]` : ''} ($${(eff * i.quantity).toFixed(2)})`;
        })
        .join(' | ')
        .slice(0, 1950);

      const snapshotItems = [...activeCart];
      const baseOrderInput = {
        invoiceNumber,
        customerName: customerName.trim(),
        customerRif: customerRif.trim() || undefined,
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim() || user?.email || undefined,
        shippingType,
        shippingDetails: shippingDetails.trim() || undefined,
        shippingFeeUSD,
        paymentMethod,
        subtotalUSD: cartSubtotalUSD,
        promoCouponCode: appliedCoupon?.coupon.code,
        promoDiscountUSD: promoDiscountUSD > 0 ? promoDiscountUSD : undefined,
        totalUSD,
        totalBs,
        exchangeRate,
        itemsSummary,
        saleChannel: 'Carrito Web' as const,
      };

      const isOfflineNow = isAppEffectivelyOffline();
      const saveOfflineMarketplaceOrder = () => {
        queueOfflineMutation({
          type: 'marketplace_order',
          label: `Pedido #${invoiceNumber} (${selectedStore.storeName})`,
          payload: {
            store: selectedStore,
            orderInput: baseOrderInput,
            items: snapshotItems,
          },
        });
        const updatedCatalog = applyOfflineOrderStockToCache(selectedStore.id, snapshotItems);
        if (updatedCatalog.length > 0) {
          setProducts(updatedCatalog);
        }
        const localOrder = createLocalOfflineOrderSnapshot(
          selectedStore,
          baseOrderInput,
          snapshotItems
        );
        setCompletedOrder({
          order: localOrder,
          items: snapshotItems,
          store: selectedStore,
          registeredInCloud: false,
        });
        exportStoreOrderInvoicePDF(selectedStore, localOrder, snapshotItems, 'dual', lang);
        clearStoreCart();
        setIsCartOpen(false);
      };

      if (isOfflineNow) {
        saveOfflineMarketplaceOrder();
        return;
      }

      let activeUser = user;
      if (!activeUser || !activeUser.emailVerified) {
        try {
          activeUser = await signInWithGoogleAccount();
          setUser(activeUser);
        } catch (authErr) {
          const friendly = mapGoogleAuthError(authErr);
          if (friendly.code === 'auth/redirect-initiated') {
            return;
          }
          setOrderError(
            friendly.hint ? `${friendly.message} ${friendly.hint}` : friendly.message || t.marketplace.errLoginRequired
          );
          setIsSubmittingOrder(false);
          return;
        }
      }

      if (!activeUser || !activeUser.emailVerified) {
        setOrderError(t.marketplace.errEmailUnverified);
        setIsSubmittingOrder(false);
        return;
      }

      try {
        const savedOrder = await createStoreOrderInCloud(
          activeUser,
          selectedStore,
          {
            ...baseOrderInput,
            customerEmail: baseOrderInput.customerEmail || activeUser.email || undefined,
          },
          snapshotItems
        );

        setCompletedOrder({
          order: savedOrder,
          items: snapshotItems,
          store: selectedStore,
          registeredInCloud: true,
        });

        // Clear any pending checkout user & reminder once order is created cleanly
        markPendingCheckoutUserCompleted(selectedStore.id, activeUser.uid).catch(() => {});
        markPendingNotificationCompleted(
          selectedStore.id,
          normalizeSafeNotificationId('pending_checkout', `chk_${activeUser.uid}`)
        ).catch(() => {});
        if (appliedCoupon) {
          incrementPromoCouponUsage(selectedStore.id, appliedCoupon.coupon).catch(() => {});
        }

        // Genera el PDF Dual: Página 1 Factura Original Cliente + Página 2 Factura Copia Dueño de Tienda
        exportStoreOrderInvoicePDF(selectedStore, savedOrder, snapshotItems, 'dual', lang);
        clearStoreCart();
        setAppliedCoupon(null);
        setPromoCodeInput('');
        setCourierQuote(null);
        setIsCartOpen(false);
      } catch (cloudErr) {
        if (isNetworkOrOfflineError(cloudErr)) {
          saveOfflineMarketplaceOrder();
          return;
        }
        throw cloudErr;
      }
    } catch (err) {
      console.error('Error procesando orden:', err);
      setOrderError(
        err instanceof Error
          ? `${t.marketplace.errOrderFailed}: ${err.message}`
          : t.marketplace.errOrderFailed
      );
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const getShippingTypeLabel = (type: ShippingType) =>
    type === 'Envío Nacional'
      ? t.marketplace.nationalShipping
      : type === 'Delivery Local'
        ? t.marketplace.localDelivery
        : t.marketplace.localPickup;

  const renderStars = (rating: number) => {
    const rounded = Math.round(Math.max(1, Math.min(5, rating || 5)));
    return (
      <div
        className="flex items-center gap-0.5"
        title={tr(
          `${rating.toFixed(1)} de 5 estrellas`,
          `${rating.toFixed(1)} out of 5 stars`,
          `${rating.toFixed(1)} / 5 星评价`
        )}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className={`w-3.5 h-3.5 ${
              n <= rounded ? 'text-amber-400 fill-amber-400' : 'text-slate-700'
            }`}
          />
        ))}
        <span className="ml-1 text-[11px] font-mono text-[#94A3B8] tabular-nums">
          {Number(rating || 5).toFixed(1)}
        </span>
      </div>
    );
  };

  // ---------------------------------------------------------------------------
  // Storefront Detail View (Selected Store)
  // ---------------------------------------------------------------------------
  if (selectedStore) {
    const storeCatalogUrl = getStoreUrlBundle(selectedStore.slug || selectedStore.id).catalogUrl;
    return (
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 w-full min-w-0">
        {catalogOnly ? (
          /* Standalone Catalog-Only Top Bar (focused solely on browsing & buying from this store) */
          <header className="aurora-glass-deep aurora-enter border border-[#22D3EE]/25 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-3 z-30 shadow-2xl">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#0B0F1E]/85 border border-[#22D3EE]/30 overflow-hidden shrink-0 flex items-center justify-center">
                {selectedStore.logoUrl && !failedImageKeys[`mini-logo-${selectedStore.id}`] ? (
                  <img
                    src={selectedStore.logoUrl}
                    alt={selectedStore.storeName}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImageKeys((prev) => ({
                        ...prev,
                        [`mini-logo-${selectedStore.id}`]: true,
                      }))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Store className="w-5 h-5 text-[#22D3EE]" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-bold text-[#F1F5F9] font-display truncate">
                  {selectedStore.storeName}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {tr(
                    'Catálogo Online · Compra Directa',
                    'Online Catalog · Direct Checkout',
                    '在线购物目录 · 直接下单'
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B0F1E]/75 border border-[#22D3EE]/20 text-xs font-mono text-slate-200 tabular-nums whitespace-nowrap">
                <span className="text-slate-400">BCV</span>
                <span className="text-[#22D3EE] font-semibold">
                  {exchangeRate.toFixed(2)} Bs.
                </span>
              </div>

              <div className="flex items-center bg-[#0B0F1E]/75 border border-[#22D3EE]/20 rounded-xl p-0.5">
                {(['es', 'en', 'zh'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      lang === code
                        ? 'aurora-btn-primary font-bold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {code === 'zh' ? '中文' : code.toUpperCase()}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setRequestFeedback(null);
                  setReqEmail((prev) => prev || customerEmail || user?.email || '');
                  setReqPhone((prev) => prev || customerPhone || '');
                  setIsRequestModalOpen(true);
                }}
                className="min-h-[40px] px-3 py-2 rounded-xl aurora-btn-secondary text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                title={tr(
                  'Enviar solicitud, cotización o pregunta a esta tienda',
                  'Send request, quote or question to this store',
                  '向该店铺发送咨询或报价请求'
                )}
              >
                <MessageCircle className="w-4 h-4 text-[#22D3EE] shrink-0" />
                <span className="hidden sm:inline">{tr('Solicitud', 'Request', '咨询')}</span>
              </button>

              <button
                type="button"
                onClick={() => setQrShareStore(selectedStore)}
                className="min-h-[40px] px-3 py-2 rounded-xl aurora-btn-secondary text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                title={tr(
                  'Compartir QR o enlace de este catálogo',
                  'Share QR or link for this catalog',
                  '分享此店铺购物目录二维码或链接'
                )}
              >
                <QrCode className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                <span className="hidden sm:inline">{tr('QR', 'QR', '二维码')}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                className="min-h-[40px] px-4 py-2 rounded-xl aurora-btn-primary font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ShoppingCart className="w-4 h-4 shrink-0" />
                <span>{t.marketplace.cartBtn} ({cartItemCount})</span>
                {cartItemCount > 0 && (
                  <span className="font-mono bg-[#0B0F1E]/25 px-1.5 py-0.5 rounded text-xs tabular-nums">
                    ${cartSubtotalUSD.toFixed(2)}
                  </span>
                )}
              </button>
            </div>
          </header>
        ) : (
          /* Standard Platform Directory Storefront Bar (preserves all existing buttons + adds Copy Catalog Link) */
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 min-w-0">
            <button
              onClick={() => {
                setSelectedStore(null);
                setIsCartOpen(false);
                setCompletedOrder(null);
                setSlugNotFoundTarget(null);
                setResolvingSlugTarget(null);
              }}
              className="px-3.5 py-2 rounded-xl aurora-btn-secondary text-xs sm:text-sm font-medium flex items-center gap-2 min-h-[44px] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{t.marketplace.backToDir}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void copyTextToClipboard(storeCatalogUrl).then((ok) => {
                    if (ok) {
                      setCatalogLinkCopied(true);
                      window.setTimeout(() => setCatalogLinkCopied(false), 1800);
                    }
                  });
                }}
                className="px-3.5 py-2 rounded-xl bg-[#34D399]/15 hover:bg-[#34D399]/25 border border-[#34D399]/40 text-xs sm:text-sm font-bold text-[#34D399] flex items-center gap-1.5 min-h-[44px] cursor-pointer whitespace-nowrap"
                title={tr(
                  'Copiar enlace web tipo catálogo (solo compra) para redes sociales',
                  'Copy catalog-only buying link for social networks',
                  '复制可分享至社交媒体的纯购物目录链接'
                )}
              >
                {catalogLinkCopied ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <Copy className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {catalogLinkCopied
                    ? tr('Catálogo Copiado', 'Catalog Copied', '已复制目录链接')
                    : tr('Link Catálogo', 'Catalog Link', '目录链接')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRequestFeedback(null);
                  setReqEmail((prev) => prev || customerEmail || user?.email || '');
                  setReqPhone((prev) => prev || customerPhone || '');
                  setIsRequestModalOpen(true);
                }}
                className="px-3.5 py-2 rounded-xl aurora-btn-secondary text-xs sm:text-sm font-bold text-[#22D3EE] flex items-center gap-1.5 min-h-[44px] cursor-pointer whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>{tr('Enviar Solicitud', 'Send Request', '发送咨询请求')}</span>
              </button>

              <button
                type="button"
                onClick={() => setQrShareStore(selectedStore)}
                className="px-3.5 py-2 rounded-xl aurora-btn-secondary text-xs sm:text-sm font-bold text-[#8B5CF6] border-[#8B5CF6]/40 flex items-center gap-1.5 min-h-[44px] cursor-pointer whitespace-nowrap"
                title={tr(
                  'Escanea o descarga el QR para entrar directo a esta tienda',
                  'Scan or download the QR to open this store directly',
                  '扫码或下载二维码直接访问此店铺'
                )}
              >
                <QrCode className="w-4 h-4 shrink-0" />
                <span>{tr('QR Tienda', 'Store QR', '店铺二维码')}</span>
              </button>

              <button
                onClick={() => setIsCartOpen(true)}
                className="px-4 py-2 rounded-xl aurora-btn-primary font-bold text-xs sm:text-sm flex items-center gap-2 min-h-[44px] cursor-pointer whitespace-nowrap"
              >
                <ShoppingCart className="w-4 h-4" />
                <span>{t.marketplace.cartBtn} ({cartItemCount})</span>
                {cartItemCount > 0 && (
                  <span className="font-mono bg-[#0B0F1E]/25 px-1.5 py-0.5 rounded text-xs tabular-nums">
                    ${cartSubtotalUSD.toFixed(2)}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Store Editorial Cover Hero Header */}
        {(() => {
          const isApparelStore =
            Boolean(selectedStore.clothingSizesEnabled) ||
            isFashionOrApparelCategory(selectedStore.category) ||
            availableStoreSizes.length > 0;
          const defaultBackdrop = isApparelStore ? fashionBoutiqueImg : editorialStorefrontImg;
          const heroBackdrop =
            selectedStore.bannerUrl && !failedImageKeys[`store-hero-${selectedStore.id}`]
              ? selectedStore.bannerUrl
              : defaultBackdrop;
          return (
            <div className="relative overflow-hidden aurora-glass-deep aurora-enter rounded-2xl min-w-0 shadow-2xl">
              <div className="relative h-36 sm:h-44 w-full overflow-hidden bg-[#0B0F1E]">
                {!failedImageKeys[`store-hero-fallback-${selectedStore.id}`] ? (
                  <img
                    src={heroBackdrop}
                    alt={selectedStore.storeName}
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (selectedStore.bannerUrl && !failedImageKeys[`store-hero-${selectedStore.id}`]) {
                        setFailedImageKeys((prev) => ({
                          ...prev,
                          [`store-hero-${selectedStore.id}`]: true,
                        }));
                      } else {
                        setFailedImageKeys((prev) => ({
                          ...prev,
                          [`store-hero-fallback-${selectedStore.id}`]: true,
                        }));
                      }
                    }}
                    className="w-full h-full object-cover object-center opacity-55"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#141A33] via-[#0B0F1E] to-[#141A33]" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F1E] via-[#0B0F1E]/65 to-transparent" />
                <div className="absolute top-3.5 left-4 right-4 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-[#22D3EE] font-semibold uppercase tracking-wider">
                    {translateCategoryLabel(selectedStore.category, lang) || tr('Tienda Verificada', 'Verified Store', '认证店铺')}
                    {isApparelStore && availableStoreSizes.length > 0 && (
                      <span className="text-slate-300">
                        {' '}· {tr(`${availableStoreSizes.length} tallas disponibles`, `${availableStoreSizes.length} sizes available`, `${availableStoreSizes.length} 种尺码可选`)}
                      </span>
                    )}
                  </span>
                  <span className="text-slate-300 tabular-nums">
                    {products.length} {tr('productos en catálogo', 'products in catalog', '件在售商品')}
                  </span>
                </div>
              </div>

              <div className="relative px-4 sm:px-6 pb-5 sm:pb-6 -mt-10 sm:-mt-12 flex flex-col md:flex-row md:items-end justify-between gap-5 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-end gap-4 min-w-0 flex-1">
                  <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#0B0F1E] border-2 border-[#0B0F1E] ring-1 ring-[#22D3EE]/45 overflow-hidden shrink-0 flex items-center justify-center shadow-xl">
                    {selectedStore.logoUrl && !failedImageKeys[`store-logo-${selectedStore.id}`] ? (
                      <img
                        src={selectedStore.logoUrl}
                        alt={selectedStore.storeName}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImageKeys((prev) => ({
                            ...prev,
                            [`store-logo-${selectedStore.id}`]: true,
                          }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Store className="w-9 h-9 text-[#22D3EE]" />
                    )}
                  </div>

                  <div className="space-y-1.5 min-w-0 flex-1 pt-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h1 className="text-2xl sm:text-3xl font-bold text-[#F1F5F9] font-display tracking-tight break-words">
                        {selectedStore.storeName}
                      </h1>
                      <span className="inline-flex items-center gap-1 text-[#34D399] text-xs font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{t.marketplace.verifiedBadge}</span>
                      </span>
                      {storeReputation && (
                        <span className="inline-flex items-center gap-1 text-[#FBBF24] text-xs font-mono tabular-nums">
                          <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
                          <span>{storeReputation.avg}</span>
                          <span className="text-slate-400 font-sans">({storeReputation.count})</span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[#22D3EE] text-xs font-medium">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {tr('Checkout seguro', 'Verified checkout', '安全结账')}
                        </span>
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-slate-300">
                      {t.marketplace.registeredTo}{' '}
                      <strong className="text-[#F1F5F9]">{selectedStore.registeredOwnerName}</strong>
                      {selectedStore.rif && (
                        <span className="ml-2 font-mono text-[#22D3EE]">· RIF {selectedStore.rif}</span>
                      )}
                    </p>

                    {selectedStore.description && (
                      <p className="text-xs sm:text-sm text-slate-400 max-w-2xl leading-relaxed">
                        {selectedStore.description}
                      </p>
                    )}

                    {getSocialPlatformEntries(selectedStore.socialLinks).length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {getSocialPlatformEntries(selectedStore.socialLinks).map((entry) => (
                          <a
                            key={entry.meta.key}
                            href={entry.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl aurora-btn-secondary text-[11px] font-semibold"
                            title={entry.displayHandle}
                          >
                            <span className="font-mono text-[#22D3EE]">{entry.meta.badgeText}</span>
                            <span>{entry.meta.label}</span>
                            <ExternalLink className="w-3 h-3 opacity-70" />
                          </a>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-slate-400">
                      {selectedStore.nationalShippingEnabled && (
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          <Truck className="w-3.5 h-3.5 text-[#22D3EE]" />
                          {t.marketplace.nationalShipping} ({selectedStore.nationalCouriers || 'MRW / Zoom / Tealca'})
                        </span>
                      )}
                      {selectedStore.localDeliveryEnabled && (
                        <span className="inline-flex items-center gap-1.5 text-slate-300 tabular-nums">
                          {selectedStore.nationalShippingEnabled && (
                            <span className="text-slate-600" aria-hidden="true">·</span>
                          )}
                          <Bike className="w-3.5 h-3.5 text-[#34D399]" />
                          {t.marketplace.localDelivery} (${(selectedStore.localDeliveryFeeUSD || 0).toFixed(2)} USD)
                        </span>
                      )}
                      {selectedStore.pickupEnabled && (
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          {(selectedStore.nationalShippingEnabled || selectedStore.localDeliveryEnabled) && (
                            <span className="text-slate-600" aria-hidden="true">·</span>
                          )}
                          <MapPin className="w-3.5 h-3.5 text-[#8B5CF6]" />
                          {t.marketplace.localPickup}
                        </span>
                      )}
                      {selectedStore.physicalAddress && (
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          {(selectedStore.nationalShippingEnabled || selectedStore.localDeliveryEnabled || selectedStore.pickupEnabled) && (
                            <span className="text-slate-600" aria-hidden="true">·</span>
                          )}
                          <MapPin className="w-3.5 h-3.5 text-[#22D3EE]" />
                          <span>{selectedStore.physicalAddress}</span>
                        </span>
                      )}
                      {selectedStore.businessHours && (
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          {(selectedStore.nationalShippingEnabled || selectedStore.localDeliveryEnabled || selectedStore.pickupEnabled || selectedStore.physicalAddress) && (
                            <span className="text-slate-600" aria-hidden="true">·</span>
                          )}
                          <Clock className="w-3.5 h-3.5 text-[#34D399]" />
                          <span>{selectedStore.businessHours}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <a
                  href={`https://wa.me/${normalizeVenezuelanPhone(selectedStore.businessWhatsapp)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-[#34D399]/18 hover:bg-[#34D399]/28 text-[#34D399] border border-[#34D399]/40 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shrink-0 min-h-[44px] transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t.marketplace.storeWhatsapp}</span>
                </a>
              </div>
            </div>
          );
        })()}

        {/* Storefront Buyer Clarity Bar (Payment Accounts + Rate + Quick How-To) */}
        <div className="aurora-card rounded-2xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs min-w-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <Wallet className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold text-[#F1F5F9]">
                {tr('Métodos de pago aceptados', 'Accepted payment methods', '本店支持的付款方式')}
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {storePaymentMethods.length > 0
                  ? storePaymentMethods
                      .map(
                        (m) =>
                          `${translatePaymentMethodLabel(m.name, lang)} (${m.currency}${m.qrImageUrl ? ' · QR' : ''})`
                      )
                      .join(' · ')
                  : tr(
                      'Pago Móvil, Transferencia, Binance Pay QR, Bybit QR, Zelle, Efectivo',
                      'Pago Móvil, Bank Transfer, Binance Pay QR, Bybit QR, Zelle, Cash',
                      'Pago Móvil、银行转账、Binance/Bybit 扫码、Zelle、现金'
                    )}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 min-w-0">
            <ShoppingCart className="w-4 h-4 text-[#22D3EE] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold text-[#F1F5F9]">
                {tr('Cómo comprar aquí', 'How to buy here', '如何在此店下单购买')}
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {tr(
                  'Elige artículo y talla, abre tu Carrito, selecciona entrega y descarga tu factura PDF.',
                  'Pick item & size, open Cart, choose delivery & payment, and get your PDF receipt.',
                  '挑选商品与尺码 → 打开购物车选择配送与付款方式 → 生成双联 PDF 发票并用 WhatsApp 确认。'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 min-w-0">
            <Globe className="w-4 h-4 text-[#8B5CF6] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold text-[#F1F5F9] tabular-nums">
                {tr('Tasa BCV:', 'Live BCV Rate:', 'BCV 实时汇率：')} {exchangeRate.toFixed(2)} Bs./USD
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {tr(
                  'Navegas esta tienda en tu idioma elegido sin alterar la vista de otros compradores.',
                  'Browsing in your personal language without affecting other customers.',
                  '您正以个人选定的语言浏览本店，不会影响其他用户的界面语言。'
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Completed Order Banner (Dual Invoice + Store Sales System Confirmation) */}
        {completedOrder && (
          <div className="aurora-card bg-[#34D399]/[0.08] border border-[#34D399]/40 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[#34D399] font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>
                    {t.marketplace.invoiceWord} #{completedOrder.order.invoiceNumber} {t.marketplace.orderBannerTitle} {completedOrder.store.storeName}
                  </span>
                </div>
                <p className="text-xs text-slate-300">
                  {t.common.total}: ${completedOrder.order.totalUSD.toFixed(2)} USD (
                  {completedOrder.order.totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })}{' '}
                  Bs.) · {getShippingTypeLabel(completedOrder.order.shippingType)} ·{' '}
                  {translatePaymentMethodLabel(completedOrder.order.paymentMethod, lang)}
                </p>
                {!completedOrder.registeredInCloud && (
                  <p className="text-[11px] font-mono text-[#FBBF24]">
                    {tr(
                      'Modo Offline: Factura PDF generada localmente y pedido guardado en cola para sincronizar automáticamente al volver internet.',
                      'Offline Mode: Dual PDF invoice generated locally and order queued for automatic cloud sync when internet returns.',
                      '离线模式：已在本地生成双联 PDF 发票，订单已加入队列，联网后将自动同步至云端。'
                    )}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() =>
                    exportStoreOrderInvoicePDF(
                      completedOrder.store,
                      completedOrder.order,
                      completedOrder.items,
                      'cliente',
                      lang
                    )
                  }
                  className="px-3.5 py-2 rounded-xl aurora-btn-secondary text-xs font-semibold text-[#22D3EE] flex items-center gap-1.5 min-h-[40px] cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>{t.marketplace.clientPdfBtn}</span>
                </button>
                <button
                  onClick={() =>
                    exportStoreOrderInvoicePDF(
                      completedOrder.store,
                      completedOrder.order,
                      completedOrder.items,
                      'dueno',
                      lang
                    )
                  }
                  className="px-3.5 py-2 rounded-xl aurora-btn-secondary border-[#34D399]/40 text-xs font-semibold text-[#34D399] flex items-center gap-1.5 min-h-[40px] cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>{t.marketplace.ownerPdfBtn}</span>
                </button>
                <button
                  onClick={() =>
                    exportStoreOrderInvoicePDF(
                      completedOrder.store,
                      completedOrder.order,
                      completedOrder.items,
                      'dual',
                      lang
                    )
                  }
                  className="px-3.5 py-2 rounded-xl aurora-btn-secondary text-xs font-semibold flex items-center gap-1.5 min-h-[40px] cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-slate-300" />
                  <span>{t.marketplace.dualPdfBtn}</span>
                </button>
                <a
                  href={buildWhatsappOrderLink(
                    completedOrder.store,
                    completedOrder.order,
                    completedOrder.items
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl bg-[#34D399]/18 hover:bg-[#34D399]/28 text-[#34D399] border border-[#34D399]/40 text-xs font-bold flex items-center gap-1.5 min-h-[40px]"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t.marketplace.waOrderBtn}</span>
                </a>
              </div>
            </div>
          </div>
        )}

        {/* Product Search, Category Tabs & Size Filters */}
        <div className="space-y-3 aurora-card rounded-2xl p-4 min-w-0">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#22D3EE] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder={t.marketplace.searchProductsPlaceholder}
                className="w-full pl-10 pr-4 py-2.5 aurora-input rounded-xl text-sm placeholder:text-slate-400"
              />
            </div>

            <div className="flex items-center gap-3">
              {user && (
                <button
                  type="button"
                  onClick={() => setWishlistOnly((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 min-h-[36px] cursor-pointer transition-colors ${
                    wishlistOnly ? 'bg-rose-500/20 border border-rose-400/50 text-rose-200' : 'aurora-btn-secondary text-slate-300'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${wishlistOnly || storeWishlistProductIds.size > 0 ? 'text-rose-400 fill-rose-400' : ''}`} />
                  <span className="tabular-nums">
                    {tr('Favoritos', 'Wishlist', '收藏')} ({storeWishlistProductIds.size})
                  </span>
                </button>
              )}
              <div className="text-xs font-mono text-slate-400 tabular-nums">
                {filteredProducts.length}{' '}
                {tr(
                  filteredProducts.length === 1 ? 'producto encontrado' : 'productos encontrados',
                  filteredProducts.length === 1 ? 'product found' : 'products found',
                  '件商品'
                )}
              </div>
            </div>
          </div>

          {productCategories.length > 0 && (
            <div className="flex items-center gap-1.5 pt-1 aurora-scroll-x max-w-full">
              <span className="text-[11px] font-medium text-slate-500 mr-1 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                <Tag className="w-3 h-3 shrink-0" />
                {tr('Categoría:', 'Category:', '分类:')}
              </span>
              <button
                type="button"
                onClick={() => setProductCategoryFilter('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors min-h-[34px] whitespace-nowrap shrink-0 cursor-pointer ${
                  productCategoryFilter === 'all'
                    ? 'aurora-btn-primary'
                    : 'aurora-btn-secondary'
                }`}
              >
                {t.common.all}
              </button>
              {productCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setProductCategoryFilter(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors min-h-[34px] whitespace-nowrap shrink-0 cursor-pointer ${
                    productCategoryFilter.toLowerCase() === cat.toLowerCase()
                      ? 'aurora-btn-primary font-semibold'
                      : 'aurora-btn-secondary'
                  }`}
                >
                  {translateCategoryLabel(cat, lang)}
                </button>
              ))}
            </div>
          )}

          {availableStoreSizes.length > 0 && (
            <div className="flex items-center gap-1.5 pt-1 border-t border-white/[0.06] aurora-scroll-x max-w-full">
              <span className="text-[11px] font-medium text-[#22D3EE] mr-1 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                <Ruler className="w-3.5 h-3.5 shrink-0" />
                {tr('Filtrar por Talla:', 'Filter by Size:', '按尺码筛选:')}
              </span>
              <button
                type="button"
                onClick={() => setProductSizeFilter('all')}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-mono font-semibold transition-colors min-h-[32px] whitespace-nowrap shrink-0 cursor-pointer ${
                  productSizeFilter === 'all'
                    ? 'aurora-btn-primary'
                    : 'aurora-btn-secondary'
                }`}
              >
                {t.common.all}
              </button>
              {availableStoreSizes.map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setProductSizeFilter(size)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-mono font-semibold transition-colors min-h-[32px] min-w-[36px] whitespace-nowrap shrink-0 cursor-pointer ${
                    productSizeFilter.toLowerCase() === size.toLowerCase()
                      ? 'aurora-btn-primary'
                      : 'aurora-btn-secondary'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Store Product Grid */}
        {filteredProducts.length === 0 ? (
          <div className="aurora-card rounded-2xl p-10 text-center space-y-2">
            <Package className="w-10 h-10 text-[#22D3EE]/60 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">
              {t.marketplace.emptyProductsTitle}
            </p>
            <p className="text-xs text-slate-400">
              {t.marketplace.emptyProductsDesc}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {filteredProducts.map((product) => {
              const pSizes = normalizeSizeList(product.availableSizes);
              const activeSize =
                pSizes.length > 0 ? resolveChosenSize(product) : undefined;
              const qtyInCart = getProductQtyInCart(product.id, activeCart);
              const remainingStock =
                product.stock > 0 ? Math.max(0, product.stock - qtyInCart) : 0;
              const productImages = getProductImages(product);
              const productVideos = getProductVideos(product);
              const firstVideoParsed = productVideos[0]
                ? parseProductVideoSource(productVideos[0])
                : null;
              const fallbackVideoThumb =
                firstVideoParsed && firstVideoParsed.kind === 'youtube'
                  ? firstVideoParsed.thumbnailUrl
                  : '';
              const cardImgIdx =
                productImages.length > 0
                  ? Math.min(cardImageIndexByProduct[product.id] ?? 0, productImages.length - 1)
                  : 0;
              const cardImgSrc = productImages[cardImgIdx] || '';

              const openProductQuickView = (initialSlide?: number) => {
                setQuickViewImageIndex(
                  typeof initialSlide === 'number' ? initialSlide : cardImgIdx
                );
                setQuickViewProduct(product);
              };

              return (
                <div
                  key={product.id}
                  className="aurora-card aurora-enter rounded-2xl overflow-hidden flex flex-col transition-all duration-200 group"
                >
                  <div
                    onClick={() => openProductQuickView()}
                    className="aspect-[4/3] bg-[#0B0F1E]/75 relative overflow-hidden flex items-center justify-center cursor-pointer"
                  >
                    {cardImgSrc && !failedImageKeys[`prod-${product.id}-${cardImgIdx}`] ? (
                      <img
                        src={cardImgSrc}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImageKeys((prev) => ({
                            ...prev,
                            [`prod-${product.id}-${cardImgIdx}`]: true,
                          }))
                        }
                        className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500"
                      />
                    ) : fallbackVideoThumb ? (
                      <img
                        src={fallbackVideoThumb}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500 opacity-90"
                      />
                    ) : productVideos.length > 0 ? (
                      <div className="flex flex-col items-center justify-center gap-2 text-violet-300">
                        <span className="w-12 h-12 rounded-full bg-violet-500/20 border border-violet-400/50 flex items-center justify-center">
                          <Play className="w-5 h-5 fill-current ml-0.5" />
                        </span>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-violet-200">
                          {productVideos.length} {productVideos.length === 1 ? 'Video' : 'Videos'}
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1.5 text-slate-500">
                        <Package className="w-11 h-11 text-[#22D3EE]/45" />
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                          {translateCategoryLabel(product.category, lang) || tr('Artículo', 'Item', '商品')}
                        </span>
                      </div>
                    )}
                    {(product.category || productVideos.length > 0) && (
                      <div className="absolute top-2.5 left-2.5 flex flex-col items-start gap-1.5 z-10">
                        {product.category && (
                          <span className="px-2.5 py-0.5 rounded-md bg-[#0B0F1E]/85 backdrop-blur-md border border-[#22D3EE]/25 text-[10px] font-semibold text-[#22D3EE]">
                            {translateCategoryLabel(product.category, lang)}
                          </span>
                        )}
                        {productVideos.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openProductQuickView(productImages.length);
                            }}
                            className="px-2 py-1 rounded-md bg-[#0B0F1E]/90 hover:bg-violet-600/85 backdrop-blur-md border border-violet-400/55 text-[10px] font-semibold text-violet-100 flex items-center gap-1 transition-colors cursor-pointer"
                            title={tr('Ver video del producto', 'Watch product video', '观看商品视频')}
                            aria-label={tr('Ver video del producto', 'Watch product video', '观看商品视频')}
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>
                              {productVideos.length > 1 ? `${productVideos.length} Videos` : 'Video'}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                    {productImages.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardImageIndexByProduct((prev) => ({
                              ...prev,
                              [product.id]:
                                (cardImgIdx - 1 + productImages.length) % productImages.length,
                            }));
                          }}
                          className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#0B0F1E]/80 backdrop-blur-md border border-white/15 hover:border-[#22D3EE]/60 text-slate-100 flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                          aria-label={tr('Foto anterior', 'Previous photo', '上一张')}
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardImageIndexByProduct((prev) => ({
                              ...prev,
                              [product.id]: (cardImgIdx + 1) % productImages.length,
                            }));
                          }}
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#0B0F1E]/80 backdrop-blur-md border border-white/15 hover:border-[#22D3EE]/60 text-slate-100 flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                          aria-label={tr('Siguiente foto', 'Next photo', '下一张')}
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                        <div className="absolute inset-x-0 bottom-2 px-3 flex items-center justify-between pointer-events-none">
                          <div className="flex items-center gap-1 pointer-events-auto">
                            {productImages.map((_, dotIdx) => (
                              <button
                                key={dotIdx}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCardImageIndexByProduct((prev) => ({
                                    ...prev,
                                    [product.id]: dotIdx,
                                  }));
                                }}
                                aria-label={`${tr('Foto', 'Photo', '图片')} ${dotIdx + 1}`}
                                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                                  dotIdx === cardImgIdx
                                    ? 'w-4 bg-[#22D3EE]'
                                    : 'w-1.5 bg-white/45 hover:bg-white/80'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="px-1.5 py-0.5 rounded bg-[#0B0F1E]/85 border border-white/15 text-[10px] font-mono text-slate-200 tabular-nums">
                            {cardImgIdx + 1}/{productImages.length}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleWishlist(product);
                        }}
                        className={`w-8 h-8 rounded-xl bg-[#0B0F1E]/85 backdrop-blur-md border flex items-center justify-center transition-colors cursor-pointer ${
                          storeWishlistProductIds.has(product.id)
                            ? 'border-rose-400/60 text-rose-400'
                            : 'border-[#22D3EE]/25 hover:border-rose-400/60 text-slate-200 hover:text-rose-400'
                        }`}
                        title={tr('Guardar en favoritos', 'Save to wishlist', '加入收藏')}
                        aria-label={tr('Guardar en favoritos', 'Save to wishlist', '加入收藏')}
                      >
                        <Heart className={`w-3.5 h-3.5 ${storeWishlistProductIds.has(product.id) ? 'fill-rose-400' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openProductQuickView();
                        }}
                        className="w-8 h-8 rounded-xl bg-[#0B0F1E]/85 backdrop-blur-md border border-[#22D3EE]/25 hover:border-[#22D3EE]/60 text-slate-200 hover:text-[#22D3EE] flex items-center justify-center transition-colors cursor-pointer"
                        title={tr('Vista rápida y tallas', 'Quick view & sizes', '快速查看与尺码')}
                        aria-label={tr('Vista rápida y tallas', 'Quick view & sizes', '快速查看与尺码')}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        {renderStars(productReviewStatsMap[product.id]?.avg ?? product.rating)}
                        {productReviewStatsMap[product.id]?.count ? (
                          <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                            ({productReviewStatsMap[product.id].count})
                          </span>
                        ) : null}
                      </div>
                      <h3
                        onClick={() => openProductQuickView()}
                        className="text-sm font-bold text-[#F1F5F9] group-hover:text-[#22D3EE] transition-colors line-clamp-2 font-display cursor-pointer"
                      >
                        {product.name}
                      </h3>
                      <p className="text-xs text-slate-400 line-clamp-2">{product.description}</p>
                    </div>

                    {pSizes.length > 0 && (
                      <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400 font-medium inline-flex items-center gap-1">
                            <Ruler className="w-3 h-3 text-[#22D3EE]" />
                            {tr('Talla:', 'Size:', '尺码:')}{' '}
                            <strong className="text-[#22D3EE] font-mono">{activeSize}</strong>
                          </span>
                          {product.sizeGuide && (
                            <button
                              type="button"
                              onClick={() => setQuickViewProduct(product)}
                              className="text-[10px] text-[#22D3EE] hover:text-[#8B5CF6] underline underline-offset-2 cursor-pointer"
                            >
                              {tr('Guía de tallas', 'Size guide', '尺码表')}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {pSizes.map((sz) => {
                            const isSelected = activeSize?.toLowerCase() === sz.toLowerCase();
                            return (
                              <button
                                key={sz}
                                type="button"
                                onClick={() =>
                                  setSelectedSizesByProduct((prev) => ({
                                    ...prev,
                                    [product.id]: sz,
                                  }))
                                }
                                className={`min-w-[34px] min-h-[30px] px-2 rounded-lg text-[11px] font-mono font-semibold transition-all cursor-pointer ${
                                  isSelected
                                    ? 'aurora-btn-primary'
                                    : 'aurora-btn-secondary'
                                }`}
                              >
                                {translateSizeTokenLabel(sz, lang)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
                      {(() => {
                        const eff = getEffectiveStoreProductPrice(product, 1);
                        const isFlash = eff.pricingMode === 'flash_offer';
                        const hasWholesale = Boolean(product.wholesaleMinQty && product.wholesalePriceUSD);
                        return (
                          <div className="space-y-1">
                            {(isFlash || hasWholesale) && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                                {isFlash && (
                                  <span className="text-amber-300 font-bold inline-flex items-center gap-0.5">
                                    <Flame className="w-3 h-3" />
                                    {tr(`Oferta -${eff.savingsPct}%`, `Flash -${eff.savingsPct}%`, `特惠 -${eff.savingsPct}%`)}
                                  </span>
                                )}
                                {hasWholesale && (
                                  <span className="text-violet-300">
                                    {isFlash ? '· ' : ''}{tr(`Mayor ${product.wholesaleMinQty}+: $${Number(product.wholesalePriceUSD).toFixed(2)}`, `Bulk ${product.wholesaleMinQty}+: $${Number(product.wholesalePriceUSD).toFixed(2)}`, `${product.wholesaleMinQty}+件批发 $${Number(product.wholesalePriceUSD).toFixed(2)}`)}
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="flex items-baseline justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-baseline gap-1.5">
                                  <span className="text-lg font-extrabold text-[#22D3EE] font-mono tabular-nums">
                                    ${eff.unitPriceUSD.toFixed(2)}
                                  </span>
                                  {eff.unitPriceUSD < product.priceUSD && (
                                    <span className="text-xs text-slate-500 line-through font-mono tabular-nums">
                                      ${product.priceUSD.toFixed(2)}
                                    </span>
                                  )}
                                </div>
                                <span className="block text-[11px] text-slate-400 font-mono tabular-nums">
                                  {(eff.unitPriceUSD * exchangeRate).toLocaleString('es-VE', {
                                    minimumFractionDigits: 2,
                                  })}{' '}
                                  Bs.
                                </span>
                              </div>
                              <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                                {t.common.stock}: {product.stock} {translateUnitLabel(product.unit || 'und', lang, product.stock !== 1)}
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      <button
                        onClick={() => {
                          addToCart(product, activeSize);
                          setIsCartOpen(true);
                        }}
                        disabled={product.stock <= 0 || remainingStock <= 0}
                        className="w-full py-2.5 rounded-xl aurora-btn-primary disabled:opacity-40 disabled:cursor-not-allowed text-xs flex items-center justify-center gap-1.5 min-h-[44px] cursor-pointer"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                        <span>
                          {product.stock <= 0
                            ? t.marketplace.outOfStock
                            : remainingStock <= 0
                              ? tr('Máximo en carrito', 'Max in cart', '已达库存上限')
                              : activeSize
                                ? `${t.marketplace.addToCart} · ${translateSizeTokenLabel(activeSize, lang)}`
                                : t.marketplace.addToCart}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Quick View PDP Modal */}
        {quickViewProduct && (() => {
          const qvImages = getProductImages(quickViewProduct);
          const qvVideos = getProductVideos(quickViewProduct)
            .map((vSrc) => ({ src: vSrc, parsed: parseProductVideoSource(vSrc) }))
            .filter((item): item is { src: string; parsed: NonNullable<ReturnType<typeof parseProductVideoSource>> } => Boolean(item.parsed));
          const qvMediaSlides = [
            ...qvImages.map((src) => ({ kind: 'image' as const, src })),
            ...qvVideos.map((v) => ({ kind: 'video' as const, src: v.src, parsed: v.parsed })),
          ];
          const qvActiveIdx =
            qvMediaSlides.length > 0 ? Math.min(quickViewImageIndex, qvMediaSlides.length - 1) : 0;
          const qvActiveSlide = qvMediaSlides[qvActiveIdx];
          return (
          <div
            className="fixed inset-0 z-[75] bg-[#0B0F1E]/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
            onClick={() => setQuickViewProduct(null)}
          >
            <div
              className="w-full max-w-3xl aurora-glass-deep aurora-enter border border-[#22D3EE]/30 rounded-2xl overflow-hidden shadow-2xl my-auto max-h-[92dvh] aurora-scroll-y"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="grid grid-cols-1 md:grid-cols-12">
                <div className="md:col-span-5 bg-[#0B0F1E]/80 flex flex-col">
                  <div className="relative aspect-[4/3] md:aspect-auto md:flex-1 md:min-h-[300px] flex items-center justify-center overflow-hidden bg-black/50">
                    {qvActiveSlide?.kind === 'video' ? (
                      qvActiveSlide.parsed.kind === 'direct' ? (
                        <video
                          key={qvActiveSlide.src}
                          src={qvActiveSlide.parsed.src}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-contain bg-black"
                        />
                      ) : (
                        <iframe
                          key={qvActiveSlide.src}
                          src={qvActiveSlide.parsed.embedUrl}
                          title={`${quickViewProduct.name} video`}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                          className="w-full h-full border-0 bg-black"
                        />
                      )
                    ) : qvActiveSlide?.kind === 'image' && !failedImageKeys[`prod-${quickViewProduct.id}-${qvActiveIdx}`] ? (
                      <img
                        src={qvActiveSlide.src}
                        alt={`${quickViewProduct.name} (${qvActiveIdx + 1}/${qvMediaSlides.length})`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImageKeys((prev) => ({
                            ...prev,
                            [`prod-${quickViewProduct.id}-${qvActiveIdx}`]: true,
                          }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-14 h-14 text-[#22D3EE]/45" />
                    )}
                    {qvMediaSlides.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setQuickViewImageIndex(
                              (qvActiveIdx - 1 + qvMediaSlides.length) % qvMediaSlides.length
                            )
                          }
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#0B0F1E]/85 backdrop-blur-md border border-white/15 hover:border-[#22D3EE]/60 text-slate-100 flex items-center justify-center cursor-pointer z-10"
                          aria-label={tr('Anterior', 'Previous', '上一个')}
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setQuickViewImageIndex((qvActiveIdx + 1) % qvMediaSlides.length)
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#0B0F1E]/85 backdrop-blur-md border border-white/15 hover:border-[#22D3EE]/60 text-slate-100 flex items-center justify-center cursor-pointer z-10"
                          aria-label={tr('Siguiente', 'Next', '下一个')}
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                        <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-[#0B0F1E]/90 border border-white/15 text-[11px] font-mono text-slate-100 tabular-nums pointer-events-none">
                          {qvActiveIdx + 1} / {qvMediaSlides.length}
                        </span>
                      </>
                    )}
                  </div>
                  {qvMediaSlides.length > 1 && (
                    <div className="p-2.5 bg-[#0B0F1E]/95 border-t border-white/[0.08] flex items-center gap-2 aurora-scroll-x">
                      {qvMediaSlides.map((slide, thumbIdx) => {
                        const isSelected = thumbIdx === qvActiveIdx;
                        if (slide.kind === 'video') {
                          const ytThumb =
                            slide.parsed.kind === 'youtube' ? slide.parsed.thumbnailUrl : undefined;
                          return (
                            <button
                              key={`vid-${thumbIdx}-${slide.src.slice(0, 20)}`}
                              type="button"
                              onClick={() => setQuickViewImageIndex(thumbIdx)}
                              className={`relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border flex items-center justify-center bg-[#141A33] transition-all cursor-pointer ${
                                isSelected
                                  ? 'ring-2 ring-violet-400 border-violet-400 opacity-100'
                                  : 'border-violet-400/35 opacity-75 hover:opacity-100'
                              }`}
                              aria-label={`${tr('Ver video', 'Watch video', '观看视频')} ${thumbIdx + 1}`}
                            >
                              {ytThumb ? (
                                <img
                                  src={ytThumb}
                                  alt={`Video ${thumbIdx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover opacity-75"
                                />
                              ) : (
                                <Film className="w-4 h-4 text-violet-300" />
                              )}
                              <span className="absolute inset-0 flex items-center justify-center">
                                <span className="w-5 h-5 rounded-full bg-[#0B0F1E]/85 border border-violet-400/70 text-violet-200 flex items-center justify-center">
                                  <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
                                </span>
                              </span>
                            </button>
                          );
                        }
                        return (
                          <button
                            key={`img-${thumbIdx}-${slide.src.slice(0, 20)}`}
                            type="button"
                            onClick={() => setQuickViewImageIndex(thumbIdx)}
                            className={`w-12 h-12 rounded-lg overflow-hidden shrink-0 border transition-all cursor-pointer ${
                              isSelected
                                ? 'ring-2 ring-[#22D3EE] border-[#22D3EE] opacity-100'
                                : 'border-white/15 opacity-60 hover:opacity-100'
                            }`}
                            aria-label={`${tr('Ver foto', 'View photo', '查看图片')} ${thumbIdx + 1}`}
                          >
                            <img
                              src={slide.src}
                              alt={`${quickViewProduct.name} ${thumbIdx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="md:col-span-7 p-5 sm:p-6 flex flex-col justify-between space-y-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#22D3EE]">
                          <span>{translateCategoryLabel(quickViewProduct.category, lang) || tr('Catálogo', 'Catalog', '目录')}</span>
                          {quickViewProduct.sku && (
                            <span className="text-slate-500">· SKU: {quickViewProduct.sku}</span>
                          )}
                        </div>
                        <h2 className="text-xl sm:text-2xl font-bold text-[#F1F5F9] font-display">
                          {quickViewProduct.name}
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setQuickViewProduct(null)}
                        className="w-9 h-9 rounded-xl aurora-btn-secondary flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label={t.common.close}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {renderStars(quickViewProduct.rating)}

                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                      {quickViewProduct.description}
                    </p>

                    {(() => {
                      const qvEff = getEffectiveStoreProductPrice(quickViewProduct, 1);
                      return (
                        <div className="p-3.5 rounded-xl bg-[#0B0F1E]/75 border border-[#22D3EE]/20 flex flex-wrap items-baseline justify-between gap-3">
                          <div>
                            <div className="flex items-baseline gap-2">
                              <span className="text-2xl font-extrabold text-[#22D3EE] font-mono tabular-nums">
                                ${qvEff.unitPriceUSD.toFixed(2)} USD
                              </span>
                              {qvEff.unitPriceUSD < quickViewProduct.priceUSD && (
                                <span className="text-sm text-slate-500 line-through font-mono tabular-nums">
                                  ${quickViewProduct.priceUSD.toFixed(2)}
                                </span>
                              )}
                            </div>
                            <span className="block text-xs text-slate-400 font-mono tabular-nums">
                              {(qvEff.unitPriceUSD * exchangeRate).toLocaleString('es-VE', {
                                minimumFractionDigits: 2,
                              })}{' '}
                              Bs. BCV
                            </span>
                            {quickViewProduct.wholesaleMinQty && quickViewProduct.wholesalePriceUSD ? (
                              <span className="block text-[11px] text-violet-300 font-mono mt-0.5">
                                {tr(
                                  `Precio mayorista (${quickViewProduct.wholesaleMinQty}+ und.): $${Number(quickViewProduct.wholesalePriceUSD).toFixed(2)} c/u`,
                                  `Wholesale (${quickViewProduct.wholesaleMinQty}+ units): $${Number(quickViewProduct.wholesalePriceUSD).toFixed(2)} ea`,
                                  `批发价 (${quickViewProduct.wholesaleMinQty}+件): $${Number(quickViewProduct.wholesalePriceUSD).toFixed(2)}/件`
                                )}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-right text-xs font-mono text-slate-300 tabular-nums">
                            {t.common.stock}: {quickViewProduct.stock} {translateUnitLabel(quickViewProduct.unit || 'und', lang, quickViewProduct.stock !== 1)}
                          </div>
                        </div>
                      );
                    })()}

                    {(() => {
                      const qSizes = normalizeSizeList(quickViewProduct.availableSizes);
                      if (qSizes.length === 0) return null;
                      const picked = resolveChosenSize(quickViewProduct);
                      return (
                        <div className="space-y-2 pt-1">
                          <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                            <Ruler className="w-3.5 h-3.5 text-[#22D3EE]" />
                            <span>
                              {tr('Selecciona tu talla:', 'Select your size:', '选择尺码:')}{' '}
                              <span className="text-[#22D3EE] font-mono">{translateSizeTokenLabel(picked, lang)}</span>
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {qSizes.map((sz) => {
                              const active = picked?.toLowerCase() === sz.toLowerCase();
                              return (
                                <button
                                  key={sz}
                                  type="button"
                                  onClick={() =>
                                    setSelectedSizesByProduct((prev) => ({
                                      ...prev,
                                      [quickViewProduct.id]: sz,
                                    }))
                                  }
                                  className={`min-w-[44px] min-h-[38px] px-3 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                    active
                                      ? 'aurora-btn-primary'
                                      : 'aurora-btn-secondary'
                                  }`}
                                >
                                  {translateSizeTokenLabel(sz, lang)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    {quickViewProduct.sizeGuide && (
                      <div className="p-3 rounded-xl bg-[#22D3EE]/[0.06] border border-[#22D3EE]/25 text-xs text-slate-200 space-y-1">
                        <div className="font-semibold text-[#22D3EE] flex items-center gap-1.5">
                          <Ruler className="w-3.5 h-3.5" />
                          <span>{tr('Guía de tallas / Medidas', 'Size guide / Fit notes', '尺码对照与版型说明')}</span>
                        </div>
                        <p className="text-slate-300 leading-relaxed whitespace-pre-line">
                          {quickViewProduct.sizeGuide}
                        </p>
                      </div>
                    )}

                    {/* Verified Product Reviews */}
                    <div className="p-3.5 rounded-xl bg-[#0B0F1E]/70 border border-white/10 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                          <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                          <span>
                            {tr('Reseñas de compradores', 'Customer reviews', '买家评价')} ({productReviewStatsMap[quickViewProduct.id]?.count || 0})
                          </span>
                        </span>
                        {productReviewStatsMap[quickViewProduct.id]?.count ? (
                          <span className="text-xs font-mono text-amber-300 tabular-nums">
                            {productReviewStatsMap[quickViewProduct.id].avg} / 5.0
                          </span>
                        ) : null}
                      </div>

                      {(productReviewStatsMap[quickViewProduct.id]?.list || []).length > 0 && (
                        <div className="space-y-2 max-h-32 aurora-scroll-y">
                          {(productReviewStatsMap[quickViewProduct.id]?.list || []).slice(0, 8).map((rev) => (
                            <div key={rev.id} className="text-xs bg-white/[0.03] border border-white/[0.06] rounded-lg p-2 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-200">{rev.reviewerName}</span>
                                <span className="text-amber-400 font-mono text-[11px]">{'★'.repeat(rev.rating)}</span>
                              </div>
                              <p className="text-slate-300">{rev.comment}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      <form onSubmit={handleSubmitProductReview} className="space-y-2 pt-2 border-t border-white/[0.07]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-400">{tr('Tu calificación:', 'Your rating:', '您的评分:')}</span>
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setReviewRating(st)}
                                className="p-0.5 cursor-pointer"
                                aria-label={`${st} estrellas`}
                              >
                                <Star className={`w-4 h-4 ${st <= reviewRating ? 'text-amber-400 fill-amber-400' : 'text-slate-600'}`} />
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={reviewComment}
                            onChange={(e) => setReviewComment(e.target.value)}
                            placeholder={tr('Escribe tu opinión sobre este producto...', 'Write a review...', '写下您的评价...')}
                            className="aurora-input flex-1 px-3 py-1.5 rounded-lg text-xs"
                          />
                          <button
                            type="submit"
                            disabled={isSavingReview || reviewComment.trim().length < 2}
                            className="aurora-btn-secondary px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 disabled:opacity-45 cursor-pointer shrink-0"
                          >
                            <Send className="w-3.5 h-3.5 text-cyan-400" />
                            <span>{tr('Publicar', 'Post', '发布')}</span>
                          </button>
                        </div>
                        {reviewFeedback && (
                          <div className="text-[11px] text-cyan-300">{reviewFeedback}</div>
                        )}
                      </form>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
                    {(() => {
                      const qSizes = normalizeSizeList(quickViewProduct.availableSizes);
                      const picked = qSizes.length > 0 ? resolveChosenSize(quickViewProduct) : undefined;
                      const inCart = getProductQtyInCart(quickViewProduct.id, activeCart);
                      const canAdd = quickViewProduct.stock > 0 && inCart < quickViewProduct.stock;
                      return (
                        <button
                          type="button"
                          disabled={!canAdd}
                          onClick={() => {
                            addToCart(quickViewProduct, picked);
                            setQuickViewProduct(null);
                            setIsCartOpen(true);
                          }}
                          className="flex-1 py-3 px-4 rounded-xl aurora-btn-primary disabled:opacity-40 text-xs sm:text-sm flex items-center justify-center gap-2 min-h-[46px] cursor-pointer"
                        >
                          <ShoppingCart className="w-4 h-4" />
                          <span>
                            {quickViewProduct.stock <= 0
                              ? t.marketplace.outOfStock
                              : !canAdd
                                ? tr('Máximo en carrito', 'Max in cart', '已达库存上限')
                                : picked
                                  ? `${t.marketplace.addToCart} (${tr('Talla', 'Size', '尺码')} ${picked})`
                                  : t.marketplace.addToCart}
                          </span>
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </div>
          );
        })()}

        {/* Per-Store Shopping Cart & Custom Invoice Checkout Modal/Drawer */}
        {isCartOpen && (
          <div className="fixed inset-0 z-[70] bg-[#0B0F1E]/85 backdrop-blur-md flex justify-end">
            <div className="w-full max-w-lg aurora-glass-deep border-l border-cyan-400/25 h-[100dvh] safe-area-top safe-area-bottom aurora-scroll-y p-4 sm:p-6 space-y-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-cyan-400/15 pb-4 gap-2">
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-semibold text-slate-100 font-display flex items-center gap-2 truncate">
                    <ShoppingCart className="w-5 h-5 text-cyan-400 shrink-0" />
                    <span className="truncate">{t.marketplace.cartDrawerTitle} · {selectedStore.storeName}</span>
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {t.marketplace.cartDrawerSub}
                  </p>
                </div>
                <button
                  onClick={() => setIsCartOpen(false)}
                  className="aurora-btn-secondary px-3.5 py-2 min-h-[44px] rounded-xl text-xs font-semibold shrink-0"
                >
                  {t.common.close}
                </button>
              </div>

              {activeCart.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-sm space-y-2">
                  <ShoppingCart className="w-10 h-10 text-slate-600 mx-auto" />
                  <p>{t.marketplace.cartEmpty}</p>
                </div>
              ) : (
                <>
                  {/* Items List */}
                  <div className="space-y-3">
                    {activeCart.map((item) => {
                      const lineKey = buildCartLineKey(item.product.id, item.selectedSize);
                      const itemSizes = normalizeSizeList(item.product.availableSizes);
                      return (
                        <div
                          key={lineKey}
                          className="aurora-card rounded-2xl p-3.5 flex items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {item.product.name}
                            </div>
                            {itemSizes.length > 0 ? (
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
                                <span className="text-slate-400">{tr('Talla:', 'Size:', '尺码:')}</span>
                                <select
                                  value={item.selectedSize || itemSizes[0]}
                                  onChange={(e) =>
                                    changeCartItemSize(item.product.id, item.selectedSize, e.target.value)
                                  }
                                  className="aurora-input px-2 py-0.5 rounded-lg text-[11px] font-mono text-cyan-300"
                                >
                                  {itemSizes.map((sz) => (
                                    <option key={sz} value={sz}>
                                      {translateSizeTokenLabel(sz, lang)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ) : item.selectedSize ? (
                              <div className="text-[11px] font-mono text-cyan-300">
                                {tr('Talla:', 'Size:', '尺码:')} {translateSizeTokenLabel(item.selectedSize, lang)}
                              </div>
                            ) : null}
                            {(() => {
                              const lineEff = getEffectiveStoreProductPrice(item.product, item.quantity);
                              const modeTag =
                                lineEff.pricingMode === 'flash_offer'
                                  ? tr('Oferta', 'Flash', '特惠')
                                  : lineEff.pricingMode === 'wholesale'
                                    ? tr('Mayor', 'Bulk', '批发')
                                    : null;
                              return (
                                <div className="text-[11px] text-cyan-300 font-mono tabular-nums">
                                  ${lineEff.unitPriceUSD.toFixed(2)} {t.marketplace.eachUnit}
                                  {modeTag ? ` (${modeTag})` : ''} · {t.common.subtotal}: $
                                  {(lineEff.unitPriceUSD * item.quantity).toFixed(2)}
                                </div>
                              );
                            })()}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.product.id, -1, item.selectedSize)}
                              className="w-10 h-10 rounded-xl bg-[#141A33]/90 border border-cyan-400/20 hover:border-cyan-400/45 active:scale-95 flex items-center justify-center text-slate-100 transition-colors"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="w-7 text-center text-xs font-mono font-bold text-slate-100 tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.product.id, 1, item.selectedSize)}
                              className="w-10 h-10 rounded-xl bg-[#141A33]/90 border border-cyan-400/20 hover:border-cyan-400/45 active:scale-95 flex items-center justify-center text-slate-100 transition-colors"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateCartQty(item.product.id, -item.quantity, item.selectedSize)
                              }
                              className="w-10 h-10 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 active:scale-95 flex items-center justify-center text-rose-300 ml-0.5 transition-colors"
                              title={tr('Quitar', 'Remove', '移除')}
                              aria-label={tr('Quitar', 'Remove', '移除')}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Google sign-in option for cloud persistence */}
                  {!user && (
                    <div className="aurora-card rounded-2xl p-3.5 space-y-2.5 border border-cyan-400/25">
                      <div className="text-[11px] text-slate-300">
                        {t.marketplace.googlePrompt}
                      </div>
                      <GoogleAuthButton
                        label={t.marketplace.googleLoginBtn}
                        variant="compact"
                        fullWidth
                        onSuccess={(signedUser) => {
                          setUser(signedUser);
                          setOrderError(null);
                        }}
                      />
                    </div>
                  )}

                  {user && (
                    <div className="flex items-center gap-2 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-400/30 rounded-xl px-3 py-2">
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {t.marketplace.cloudLinked} {user.email}
                      </span>
                    </div>
                  )}

                  {/* Checkout Form */}
                  <form onSubmit={handleFinalizeOrder} className="space-y-3 pt-2 border-t border-white/[0.08]">
                    {/* Invisible anti-bot honeypot field */}
                    <div className="sr-only" aria-hidden="true">
                      <label htmlFor="checkout-company-website">Website</label>
                      <input
                        id="checkout-company-website"
                        name="companyWebsite"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={botTrapWebsite}
                        onChange={(e) => setBotTrapWebsite(e.target.value)}
                      />
                    </div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                      {t.marketplace.checkoutSection}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">
                          {t.marketplace.buyerNameLabel}
                        </label>
                        <input
                          required
                          type="text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder={t.marketplace.buyerNamePlaceholder}
                          className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">
                          {t.marketplace.buyerRifLabel}
                        </label>
                        <input
                          type="text"
                          value={customerRif}
                          onChange={(e) => setCustomerRif(e.target.value)}
                          placeholder="V-12345678"
                          className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">
                          {t.marketplace.buyerPhoneLabel}
                        </label>
                        <input
                          required
                          type="tel"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="+58 414 0000000"
                          className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">
                          {t.marketplace.paymentMethodLabel}
                        </label>
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                        >
                          {storePaymentMethods.length > 0 ? (
                            storePaymentMethods.map((m) => (
                              <option key={m.id} value={m.name}>
                                {translatePaymentMethodLabel(m.name, lang)} ({m.currency})
                                {m.qrImageUrl ? ' · QR' : ''}
                              </option>
                            ))
                          ) : (
                            <>
                              <option value="Pago Móvil">
                                {translatePaymentMethodLabel('Pago Móvil (Bs.)', lang)}
                              </option>
                              <option value="Transferencia Bancaria">
                                {translatePaymentMethodLabel('Transferencia Bancaria', lang)}
                              </option>
                              <option value="Binance Pay (QR)">{translatePaymentMethodLabel('Binance Pay (QR)', lang)} (USDT)</option>
                              <option value="Bybit Pay (QR)">{translatePaymentMethodLabel('Bybit Pay (QR)', lang)} (USDT)</option>
                              <option value="Zelle">{translatePaymentMethodLabel('Zelle', lang)}</option>
                              <option value="Efectivo USD">
                                {translatePaymentMethodLabel('Efectivo USD', lang)}
                              </option>
                            </>
                          )}
                        </select>
                      </div>
                    </div>

                    {(() => {
                      const activeMethodInfo = storePaymentMethods.find(
                        (m) => m.name === paymentMethod
                      );
                      if (!activeMethodInfo) return null;
                      const holderPrefix = tr('Titular:', 'Holder:', '户名：');
                      const translatedName = translatePaymentMethodLabel(activeMethodInfo.name, lang);
                      const fullCopyText = [
                        `${translatedName} (${activeMethodInfo.currency})`,
                        activeMethodInfo.accountHolder
                          ? `${holderPrefix} ${activeMethodInfo.accountHolder}`
                          : '',
                        activeMethodInfo.accountDetails,
                      ]
                        .filter(Boolean)
                        .join('\n');
                      return (
                        <div className="p-3.5 rounded-2xl aurora-card border border-emerald-400/30 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-emerald-300">
                              {tr('Datos de Cobro', 'Payment Details', '收款账户信息')} · {translatedName} ({activeMethodInfo.currency})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(fullCopyText);
                                setCopiedPaymentDetails(true);
                                setTimeout(() => setCopiedPaymentDetails(false), 2000);
                              }}
                              className="aurora-btn-secondary px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1 shrink-0"
                            >
                              {copiedPaymentDetails ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>
                                {copiedPaymentDetails
                                  ? tr('Copiado', 'Copied', '已复制')
                                  : tr('Copiar', 'Copy', '复制')}
                              </span>
                            </button>
                          </div>
                          {activeMethodInfo.accountHolder && (
                            <div className="text-[11px] text-slate-400">
                              {tr('Titular:', 'Holder:', '户名：')}{' '}
                              <span className="text-slate-200">
                                {activeMethodInfo.accountHolder}
                              </span>
                            </div>
                          )}
                          <div className="text-[11px] font-mono text-slate-100 whitespace-pre-line">
                            {activeMethodInfo.accountDetails}
                          </div>
                          {activeMethodInfo.instructions && (
                            <div className="text-[11px] text-cyan-200/90">
                              {translateCommonPaymentInstruction(activeMethodInfo.instructions, lang)}
                            </div>
                          )}
                          {activeMethodInfo.qrImageUrl && (
                            <div className="pt-2 border-t border-white/[0.08] flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setZoomQrData({
                                    qrUrl: activeMethodInfo.qrImageUrl!,
                                    title: translatedName,
                                    subtitle: activeMethodInfo.accountHolder || selectedStore.storeName,
                                    accountDetails: activeMethodInfo.accountDetails,
                                  })
                                }
                                className="bg-white p-2 rounded-xl border border-white/20 shrink-0 hover:scale-[1.03] transition-transform cursor-pointer"
                                title={tr('Ampliar QR para escanear', 'Zoom QR to scan', '放大二维码扫码')}
                              >
                                <img
                                  src={activeMethodInfo.qrImageUrl}
                                  alt={translatedName}
                                  referrerPolicy="no-referrer"
                                  className="w-20 h-20 object-contain rounded"
                                />
                              </button>
                              <div className="space-y-1.5 min-w-0">
                                <div className="text-[11px] font-semibold text-cyan-300 flex items-center gap-1">
                                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    {tr('Código QR para Pagar Directo', 'Direct Scan Payment QR', '支持直接扫码付款')}
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-400 leading-snug">
                                  {tr(
                                    'Escanea desde Binance, Bybit o tu billetera y luego finaliza tu pedido.',
                                    'Scan from Binance, Bybit, or your wallet app, then confirm your order.',
                                    '使用 Binance、Bybit 或数字钱包扫码转账后确认提交订单。'
                                  )}
                                </p>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setZoomQrData({
                                      qrUrl: activeMethodInfo.qrImageUrl!,
                                      title: translatedName,
                                      subtitle: activeMethodInfo.accountHolder || selectedStore.storeName,
                                      accountDetails: activeMethodInfo.accountDetails,
                                    })
                                  }
                                  className="aurora-btn-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Maximize2 className="w-3 h-3" />
                                  <span>{tr('Ampliar / Escanear QR', 'Zoom / Scan QR', '放大 / 扫码')}</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">
                        {t.marketplace.deliveryMethodLabel}
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {selectedStore.nationalShippingEnabled && (
                          <button
                            type="button"
                            onClick={() => setShippingType('Envío Nacional')}
                            className={`p-2.5 rounded-xl border text-xs font-semibold text-left transition-colors ${
                              shippingType === 'Envío Nacional'
                                ? 'bg-cyan-400/15 border-cyan-400 text-cyan-300'
                                : 'bg-[#141A33]/75 border-cyan-400/20 text-slate-300 hover:border-cyan-400/45'
                            }`}
                          >
                            {t.marketplace.nationalShipping}
                          </button>
                        )}
                        {selectedStore.localDeliveryEnabled && (
                          <button
                            type="button"
                            onClick={() => setShippingType('Delivery Local')}
                            className={`p-2.5 rounded-xl border text-xs font-semibold text-left transition-colors ${
                              shippingType === 'Delivery Local'
                                ? 'bg-emerald-400/15 border-emerald-400 text-emerald-300'
                                : 'bg-[#141A33]/75 border-cyan-400/20 text-slate-300 hover:border-cyan-400/45'
                            }`}
                          >
                            {t.marketplace.localDelivery} (${(selectedStore.localDeliveryFeeUSD || 0).toFixed(2)})
                          </button>
                        )}
                        {selectedStore.pickupEnabled && (
                          <button
                            type="button"
                            onClick={() => setShippingType('Retiro en Tienda')}
                            className={`p-2.5 rounded-xl border text-xs font-semibold text-left transition-colors ${
                              shippingType === 'Retiro en Tienda'
                                ? 'bg-violet-400/15 border-violet-400 text-violet-300'
                                : 'bg-[#141A33]/75 border-cyan-400/20 text-slate-300 hover:border-cyan-400/45'
                            }`}
                          >
                            {t.marketplace.localPickup}
                          </button>
                        )}
                      </div>
                    </div>

                    {shippingType !== 'Retiro en Tienda' && (
                      <div className="space-y-2">
                        <label className="text-[11px] text-slate-400 block">
                          {shippingType === 'Envío Nacional'
                            ? `${t.marketplace.deliveryDetailNational} (${selectedStore.nationalCouriers || 'MRW, Zoom, Tealca'})`
                            : `${t.marketplace.deliveryDetailLocal} (${translateDeliveryZoneLabel(selectedStore.localDeliveryZone || 'Local', lang)})`}
                        </label>
                        <input
                          type="text"
                          value={shippingDetails}
                          onChange={(e) => setShippingDetails(e.target.value)}
                          placeholder={t.marketplace.deliveryDetailPlaceholder}
                          className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                        />
                        {shippingType === 'Envío Nacional' && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <select
                              value={selectedCourier}
                              onChange={(e) =>
                                setSelectedCourier(e.target.value as StoreApiIntegration['defaultCourier'])
                              }
                              className="aurora-input px-2.5 py-1.5 rounded-lg text-xs"
                            >
                              {(['MRW', 'Zoom', 'Tealca', 'Domesa'] as const).map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={isQuotingCourier}
                              onClick={handleRequestCourierQuote}
                              className="aurora-btn-secondary px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                            >
                              <Truck className="w-3.5 h-3.5 text-cyan-400" />
                              <span>{isQuotingCourier ? tr('Cotizando...', 'Quoting...', '报价中...') : tr('Cotizar Envío', 'Quote Shipping', '估算运费')}</span>
                            </button>
                            {courierQuote && (
                              <span className="text-[11px] font-mono text-emerald-300">
                                {courierQuote.courier}: ${courierQuote.totalUSD.toFixed(2)} ({courierQuote.estimatedDays})
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Promo Coupon Redemption */}
                    <div className="space-y-1.5">
                      <label className="text-[11px] text-slate-400 block">
                        {tr('Cupón promocional (Opcional)', 'Promo coupon (Optional)', '优惠码（可选）')}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={promoCodeInput}
                          onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                          placeholder="BIENVENIDA10"
                          className="aurora-input flex-1 px-3 py-2 rounded-xl text-xs font-mono uppercase"
                        />
                        {appliedCoupon ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedCoupon(null);
                              setPromoCodeInput('');
                              setPromoError(null);
                            }}
                            className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-bold cursor-pointer"
                          >
                            {tr('Quitar', 'Remove', '移除')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isValidatingPromo || promoCodeInput.trim().length < 4}
                            onClick={handleApplyPromoCoupon}
                            className="aurora-btn-secondary px-3 py-2 rounded-xl text-xs font-bold disabled:opacity-45 cursor-pointer"
                          >
                            {isValidatingPromo ? '...' : tr('Aplicar', 'Apply', '应用')}
                          </button>
                        )}
                      </div>
                      {promoError && (
                        <div className="text-[11px] text-rose-300">{promoError}</div>
                      )}
                      {appliedCoupon && (
                        <div className="text-[11px] text-emerald-300 font-mono">
                          ✓ {appliedCoupon.coupon.code}: -${promoDiscountUSD.toFixed(2)} USD
                        </div>
                      )}
                    </div>

                    {/* Totals Summary */}
                    <div className="aurora-card rounded-2xl p-3.5 space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-400">
                        <span>{t.marketplace.itemsSummaryLabel} ({cartItemCount}):</span>
                        <span className="font-mono tabular-nums">${cartSubtotalUSD.toFixed(2)} USD</span>
                      </div>
                      {promoDiscountUSD > 0 && (
                        <div className="flex justify-between text-emerald-300">
                          <span>{tr('Descuento Cupón', 'Coupon Discount', '优惠折扣')} ({appliedCoupon?.coupon.code}):</span>
                          <span className="font-mono tabular-nums">-${promoDiscountUSD.toFixed(2)} USD</span>
                        </div>
                      )}
                      <div className="flex justify-between text-slate-400">
                        <span>{t.marketplace.shippingCostLabel} ({getShippingTypeLabel(shippingType)}):</span>
                        <span className="font-mono tabular-nums">${shippingFeeUSD.toFixed(2)} USD</span>
                      </div>
                      <div className="flex justify-between text-sm font-semibold text-slate-100 pt-1.5 border-t border-white/[0.08]">
                        <span>{t.marketplace.totalInvoiceLabel}</span>
                        <span className="font-mono text-cyan-300 tabular-nums">${totalUSD.toFixed(2)} USD</span>
                      </div>
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>{t.marketplace.bcvEquivLabel} ({exchangeRate.toFixed(2)}):</span>
                        <span className="font-mono tabular-nums">
                          {totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })} Bs.
                        </span>
                      </div>
                      <div className="pt-1.5 border-t border-white/[0.07] text-[11px] text-emerald-300">
                        {t.marketplace.dualNoticeBefore} {selectedStore.storeName}.
                      </div>
                    </div>

                    {orderError && (
                      <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
                        {orderError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmittingOrder}
                      className="aurora-btn-primary w-full py-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 min-h-[46px]"
                    >
                      <FileText className="w-4 h-4" />
                      <span>
                        {isSubmittingOrder
                          ? t.marketplace.submittingBtn
                          : !user
                            ? t.marketplace.loginAndBuyBtn
                            : t.marketplace.finalizeBtn}
                      </span>
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        )}

        <QrZoomModal
          isOpen={Boolean(zoomQrData)}
          qrUrl={zoomQrData?.qrUrl}
          title={zoomQrData?.title || ''}
          subtitle={zoomQrData?.subtitle}
          accountDetails={zoomQrData?.accountDetails}
          onClose={() => setZoomQrData(null)}
        />

        <StoreQrShareModal
          isOpen={Boolean(qrShareStore)}
          store={qrShareStore}
          defaultDestination="catalog"
          onClose={() => setQrShareStore(null)}
          onVisitStore={(st, dest) => {
            const slug = normalizeStoreSubdomainSlug(st.slug || st.id) || st.id;
            setSelectedStore(st);
            if (typeof window !== 'undefined') {
              const target = dest === 'catalog' ? `/catalogo/@${slug}` : `/@${slug}`;
              if (window.location.pathname !== target) {
                window.history.pushState({}, '', target);
                window.dispatchEvent(new PopStateEvent('popstate'));
              }
            }
          }}
        />

        {/* Customer Request / Inquiry Modal */}
        {isRequestModalOpen && selectedStore && (
          <div className="fixed inset-0 z-50 bg-[#0B0F1E]/85 backdrop-blur-md flex items-center justify-center p-4">
            <div className="w-full max-w-lg aurora-glass-deep border border-cyan-400/25 rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-100 font-display">
                    {tr(
                      `Enviar Solicitud a ${selectedStore.storeName}`,
                      `Send Request to ${selectedStore.storeName}`,
                      `向 ${selectedStore.storeName} 发送请求`
                    )}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {tr(
                      'Tu solicitud llegará directo al panel del administrador de la tienda para seguimiento.',
                      'Your request goes directly to the store administrator panel for follow-up.',
                      '您的请求将直接送达商家管理后台跟进处理。'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsRequestModalOpen(false)}
                  className="aurora-btn-secondary p-2 rounded-xl text-slate-300 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setRequestFeedback(null);
                  setIsSendingRequest(true);
                  try {
                    let activeUser = user;
                    if (!activeUser || !activeUser.emailVerified) {
                      activeUser = await signInWithGoogleAccount();
                      setUser(activeUser);
                    }
                    if (!activeUser || !activeUser.emailVerified) {
                      setRequestFeedback({
                        ok: false,
                        text: tr('Inicia sesión con Google verificado para enviar tu solicitud.', 'Verified Google sign-in required.', '请先使用 Google 账号登录。'),
                      });
                      setIsSendingRequest(false);
                      return;
                    }
                    await createCustomerRequest(activeUser, selectedStore, {
                      requestType: reqType,
                      subject: reqSubject,
                      message: reqMessage,
                      customerName: customerName.trim() || activeUser.displayName || 'Cliente',
                      customerEmail: reqEmail.trim() || activeUser.email || undefined,
                      customerPhone: reqPhone.trim() || customerPhone.trim() || undefined,
                      productName: reqProductName.trim() || undefined,
                      orderRef: reqOrderRef.trim() || undefined,
                    });
                    setReqSubject('');
                    setReqMessage('');
                    setReqProductName('');
                    setReqOrderRef('');
                    setRequestFeedback({
                      ok: true,
                      text: tr(
                        'Solicitud enviada al administrador de la tienda.',
                        'Request sent to store administrator.',
                        '请求已发送给店铺管理员。'
                      ),
                    });
                  } catch (err) {
                    setRequestFeedback({
                      ok: false,
                      text: err instanceof Error ? err.message : tr('Error enviando solicitud.', 'Error sending request.', '发送请求失败。'),
                    });
                  } finally {
                    setIsSendingRequest(false);
                  }
                }}
                className="space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-300 block mb-1">
                      {tr('Tipo de Solicitud *', 'Request Type *', '请求类型 *')}
                    </label>
                    <select
                      value={reqType}
                      onChange={(e) => setReqType(e.target.value as CustomerRequestType)}
                      className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                    >
                      <option value="consulta_producto">{tr('Consulta de Producto', 'Product Inquiry', '商品咨询')}</option>
                      <option value="cotizacion">{tr('Solicitar Cotización / Mayor', 'Request Quote / Wholesale', '请求报价/批发')}</option>
                      <option value="pedido_especial">{tr('Pedido Especial / Talla', 'Special Order / Size', '定制/特殊尺码')}</option>
                      <option value="soporte_envio">{tr('Soporte de Envío / Guía', 'Shipping Support', '物流支持')}</option>
                      <option value="reclamo">{tr('Reclamo / Garantía', 'Claim / Warranty', '售后申诉')}</option>
                      <option value="otro">{tr('Otro', 'Other', '其他')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-300 block mb-1">
                      {tr('Teléfono / WhatsApp', 'Phone / WhatsApp', '联系电话')}
                    </label>
                    <input
                      type="text"
                      maxLength={30}
                      value={reqPhone}
                      onChange={(e) => setReqPhone(e.target.value)}
                      placeholder="+58 412 0000000"
                      className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-slate-300 block mb-1">
                    {tr('Asunto *', 'Subject *', '主题 *')}
                  </label>
                  <input
                    required
                    type="text"
                    maxLength={140}
                    value={reqSubject}
                    onChange={(e) => setReqSubject(e.target.value)}
                    placeholder={tr('Ej: Disponibilidad al mayor o envío a Valencia', 'Ex: Stock question or shipping to Valencia', '例如：咨询批发价格或配送时间')}
                    className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-300 block mb-1">
                      {tr('Producto (opcional)', 'Product (optional)', '相关商品（可选）')}
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={reqProductName}
                      onChange={(e) => setReqProductName(e.target.value)}
                      placeholder={tr('Nombre del producto', 'Product name', '商品名称')}
                      className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 block mb-1">
                      {tr('Correo Electrónico (respuesta)', 'Email Address (for follow-up)', '联系邮箱')}
                    </label>
                    <input
                      type="email"
                      maxLength={160}
                      value={reqEmail}
                      onChange={(e) => setReqEmail(e.target.value)}
                      placeholder={user?.email || 'tucorreo@ejemplo.com'}
                      className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-slate-300 block mb-1">
                    {tr('Detalle de tu solicitud *', 'Request details *', '详细说明 *')}
                  </label>
                  <textarea
                    required
                    rows={3}
                    maxLength={1500}
                    value={reqMessage}
                    onChange={(e) => setReqMessage(e.target.value)}
                    placeholder={tr('Describe tu consulta, pedido especial o número de orden...', 'Describe your inquiry, special request or order number...', '请详细描述您的需求、定制要求或订单号...')}
                    className="aurora-input w-full px-3 py-2 rounded-xl text-sm sm:text-xs"
                  />
                </div>

                {requestFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs ${
                      requestFeedback.ok
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                        : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                    }`}
                  >
                    {requestFeedback.text}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsRequestModalOpen(false)}
                    className="aurora-btn-secondary px-4 py-2 rounded-xl font-semibold min-h-[44px]"
                  >
                    {t.common.close}
                  </button>
                  <button
                    type="submit"
                    disabled={isSendingRequest}
                    className="aurora-btn-primary px-5 py-2 rounded-xl font-bold min-h-[44px] disabled:opacity-50"
                  >
                    {isSendingRequest
                      ? tr('Enviando...', 'Sending...', '发送中...')
                      : !user
                        ? tr('Entrar con Google y Enviar', 'Sign in & Send', 'Google 登录并发送')
                        : tr('Enviar Solicitud', 'Send Request', '提交请求')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {catalogOnly && (
          <footer className="pt-4 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              © {new Date().getFullYear()} {selectedStore.storeName} ·{' '}
              {tr('Catálogo Online de Compra', 'Online Buying Catalog', '在线选购目录')}
            </span>
            <span className="font-mono tabular-nums">
              {tr('Tasa BCV', 'BCV Rate', 'BCV 汇率')}: {exchangeRate.toFixed(2)} Bs./USD
            </span>
          </footer>
        )}
      </section>
    );
  }

  if (initialStoreSlug && !slugNotFoundTarget && (resolvingSlugTarget || !storesLoaded)) {
    const cleanTargetLabel =
      normalizeStoreSubdomainSlug(initialStoreSlug.replace(/^@+/, '')) || initialStoreSlug;
    return (
      <section className="max-w-3xl mx-auto px-4 sm:px-6 py-16 sm:py-24 w-full min-w-0">
        <div className="aurora-glass-deep rounded-2xl p-8 sm:p-10 text-center space-y-4 shadow-2xl">
          <div className="w-10 h-10 rounded-full border-2 border-cyan-400/25 border-t-cyan-400 animate-spin mx-auto" />
          <div className="space-y-1.5">
            <h1 className="text-lg sm:text-xl font-semibold text-slate-100 font-display">
              {catalogOnly
                ? tr(
                    `Abriendo catálogo de compra /@${cleanTargetLabel}`,
                    `Opening buying catalog /@${cleanTargetLabel}`,
                    `正在打开在线购物目录 /@${cleanTargetLabel}`
                  )
                : tr(
                    `Abriendo perfil oficial /@${cleanTargetLabel}`,
                    `Opening storefront /@${cleanTargetLabel}`,
                    `正在进入官方店铺主页 /@${cleanTargetLabel}`
                  )}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400">
              {tr(
                'Cargando catálogo, precios y métodos de pago QR de la tienda...',
                'Loading store catalog, prices and QR payment methods...',
                '正在加载商品目录、价格与二维码收款方式...'
              )}
            </p>
          </div>
          {!catalogOnly && (
            <button
              type="button"
              onClick={() => {
                setResolvingSlugTarget(null);
                setSlugNotFoundTarget(null);
                onActiveStoreChangeRef.current?.(null, [], true);
              }}
              className="aurora-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer min-h-[40px]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t.marketplace.backToDir}</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  // ---------------------------------------------------------------------------
  // Multi-SaaS Store Directory View
  // ---------------------------------------------------------------------------
  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8 w-full min-w-0">
      {/* Editorial Directory Hero Banner */}
      <div className="aurora-card rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-w-0 shadow-2xl">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6 min-w-0">
          <div className="space-y-3 min-w-0">
            <div className="inline-flex items-center gap-2 text-cyan-400 text-xs font-semibold">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{t.marketplace.badge}</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-semibold text-slate-100 font-display tracking-tight text-balance">
              {t.marketplace.title}
            </h1>
            <p className="text-sm sm:text-base text-slate-400 leading-relaxed max-w-2xl">
              {t.marketplace.subtitle}
            </p>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-slate-400 pt-1">
              <span className="text-cyan-300 font-semibold">
                {tr('Moda y Tallas', 'Apparel & Sizes', '服饰尺码支持')}
              </span>
              <span aria-hidden="true">·</span>
              <span>{tr('Tasa BCV Oficial', 'Live BCV Rate', 'BCV 官方汇率')}</span>
              <span aria-hidden="true">·</span>
              <span>{tr('Factura Dual PDF', 'Dual PDF Invoice', '双联 PDF 发票')}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={onNavigateMerchant}
              className="aurora-btn-primary px-5 py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 shrink-0 min-h-[44px]"
            >
              <Store className="w-4 h-4" />
              <span>{t.marketplace.registerBtn}</span>
            </button>
            {onOpenVideoGuides && (
              <button
                type="button"
                onClick={() => onOpenVideoGuides('buyers')}
                className="aurora-btn-secondary px-4 py-3 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 shrink-0 min-h-[44px]"
              >
                <Video className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>{tr('Ver Video Guías', 'Watch Video Guides', '观看视频指南')}</span>
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[200px] lg:min-h-[260px] bg-[#0B0F1E] overflow-hidden border-t lg:border-t-0 lg:border-l border-cyan-400/15">
          {!failedImageKeys['dir-hero'] ? (
            <img
              src={editorialStorefrontImg}
              alt={t.marketplace.title}
              referrerPolicy="no-referrer"
              onError={() => setFailedImageKeys((prev) => ({ ...prev, 'dir-hero': true }))}
              className="w-full h-full object-cover object-center opacity-80"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#141A33] to-[#0B0F1E]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F1E] via-[#0B0F1E]/45 to-transparent flex items-end p-5">
            <div className="w-full flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-200 font-semibold">
                {tr('Boutiques, Bodegones & Comercios', 'Boutiques, Retail & Multi-Store', '精品服饰店、百货与多商户商城')}
              </span>
              <span className="font-mono text-cyan-300 font-bold tabular-nums shrink-0">
                {stores.length} {stores.length === 1 ? t.marketplace.activeStoreSingular : t.marketplace.activeStorePlural}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Buyer 3-Step Purchase Clarity Strip (Personal Language View) */}
      <div className="aurora-card rounded-2xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs min-w-0">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-6 h-6 rounded-lg bg-cyan-400/15 border border-cyan-400/35 text-cyan-300 font-mono font-bold flex items-center justify-center shrink-0">
            1
          </span>
          <div className="min-w-0">
            <div className="font-semibold text-slate-100">
              {tr('Elige tienda, rubro o talla', 'Choose store, category or size', '1. 按品类或尺码挑选认证店铺')}
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">
              {tr(
                'Explora tiendas verificadas por categoría, ropa con selector de tallas o buscador.',
                'Browse verified stores by localized category, apparel sizing, or product search.',
                '浏览按您的语言自动分类的认证商铺，支持服装尺码筛选与关键词搜索。'
              )}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-6 h-6 rounded-lg bg-emerald-400/15 border border-emerald-400/35 text-emerald-300 font-mono font-bold flex items-center justify-center shrink-0">
            2
          </span>
          <div className="min-w-0">
            <div className="font-semibold text-slate-100">
              {tr('Precios claros USD + Bs. BCV', 'Clear USD + Live BCV Bs. Pricing', '2. 美元与 BCV 玻利瓦尔透明标价')}
            </div>
            <p className="text-[11px] text-slate-400 leading-snug tabular-nums">
              {tr(
                `Tasa del día ${exchangeRate.toFixed(2)} Bs./USD. Verás métodos de cobro y envío antes de confirmar.`,
                `Live rate ${exchangeRate.toFixed(2)} Bs./USD. See store payment accounts & delivery fees upfront.`,
                `实时参考汇率 ${exchangeRate.toFixed(2)} Bs./USD。下单前即可查看商家收款账户与配送费用。`
              )}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-6 h-6 rounded-lg bg-violet-400/15 border border-violet-400/35 text-violet-300 font-mono font-bold flex items-center justify-center shrink-0">
            3
          </span>
          <div className="min-w-0">
            <div className="font-semibold text-slate-100">
              {tr('Pedido seguro + Factura PDF', 'Order + Instant Dual PDF Receipt', '3. 一键下单生成双联发票')}
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">
              {tr(
                'Descarga tu recibo PDF al instante y coordina el despacho directo por WhatsApp en tu idioma.',
                'Download your PDF invoice instantly and confirm delivery directly on WhatsApp.',
                '下单后立即可下载 PDF 电子发票，并通过 WhatsApp 直接联系商家安排发货。'
              )}
            </p>
          </div>
        </div>
      </div>

      {/* Directory Search & Category Strip */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.marketplace.searchStoresPlaceholder}
              className="aurora-input w-full pl-10 pr-4 py-2.5 rounded-xl text-base sm:text-sm"
            />
          </div>
          <div className="text-xs text-slate-400 font-mono tabular-nums">
            {filteredStores.length}{' '}
            {filteredStores.length === 1
              ? t.marketplace.activeStoreSingular
              : t.marketplace.activeStorePlural}
          </div>
        </div>

        {storeCategories.length > 0 && (
          <div className="flex items-center gap-1.5 aurora-scroll-x max-w-full">
            <button
              type="button"
              onClick={() => setStoreCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all min-h-[38px] whitespace-nowrap shrink-0 cursor-pointer ${
                storeCategoryFilter === 'all'
                  ? 'aurora-btn-primary font-bold'
                  : 'aurora-card text-slate-200 hover:border-cyan-400/45'
              }`}
            >
              {t.common.all}
            </button>
            {storeCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setStoreCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all min-h-[38px] whitespace-nowrap shrink-0 cursor-pointer ${
                  storeCategoryFilter.toLowerCase() === cat.toLowerCase()
                    ? 'aurora-btn-primary font-semibold'
                    : 'aurora-card text-slate-200 hover:border-cyan-400/45'
                }`}
              >
                {translateCategoryLabel(cat, lang)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Direct Storefront Link Resolution Feedback */}
      {resolvingSlugTarget && (
        <div className="aurora-card border border-cyan-400/35 rounded-xl p-4 flex items-center gap-3 text-xs sm:text-sm text-slate-200">
          <div className="w-5 h-5 rounded-full border-2 border-cyan-400/25 border-t-cyan-400 animate-spin shrink-0" />
          <span>
            {tr(
              `Cargando tienda verificada /@${resolvingSlugTarget}...`,
              `Opening verified store /@${resolvingSlugTarget}...`,
              `正在打开认证店铺 /@${resolvingSlugTarget}...`
            )}
          </span>
        </div>
      )}

      {!resolvingSlugTarget && slugNotFoundTarget && (
        <div className="aurora-card border border-amber-400/35 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
          <div className="space-y-0.5 text-slate-300">
            <div className="font-semibold text-amber-300">
              {tr(
                `No pudimos abrir /@${slugNotFoundTarget}`,
                `Could not open /@${slugNotFoundTarget}`,
                `无法打开 /@${slugNotFoundTarget}`
              )}
            </div>
            <p className="text-xs text-slate-400">
              {tr(
                'El enlace no coincide con una tienda activa o aún está pendiente de activación.',
                'The link does not match an active store or is still pending activation.',
                '该链接未匹配到已启用的店铺，或该店铺仍在等待审核启用。'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSlugNotFoundTarget(null);
              onActiveStoreChangeRef.current?.(null, [], true);
            }}
            className="aurora-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
          >
            {tr('Ver directorio completo', 'View full directory', '浏览全部认证店铺')}
          </button>
        </div>
      )}

      {/* Active Stores Grid */}
      {filteredStores.length === 0 ? (
        <div className="aurora-card rounded-2xl p-10 text-center space-y-4">
          <Store className="w-12 h-12 text-cyan-400/70 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-100 font-display">
              {t.marketplace.emptyDirTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-lg mx-auto">
              {t.marketplace.emptyDirDesc}
            </p>
          </div>
          <button
            onClick={onNavigateMerchant}
            className="aurora-btn-primary px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm min-h-[44px]"
          >
            {t.marketplace.emptyDirBtn}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredStores.map((store) => {
            const isApparel =
              Boolean(store.clothingSizesEnabled) || isFashionOrApparelCategory(store.category);
            const defaultCoverImg = isApparel ? fashionBoutiqueImg : editorialStorefrontImg;
            const coverImg =
              store.bannerUrl && !failedImageKeys[`card-cover-${store.id}`]
                ? store.bannerUrl
                : defaultCoverImg;
            return (
              <div
                key={store.id}
                onClick={() => setSelectedStore(store)}
                className="cursor-pointer aurora-card hover:-translate-y-0.5 rounded-2xl overflow-hidden flex flex-col justify-between transition-all duration-200 group shadow-lg"
              >
                <div>
                  {/* Boutique Cover Strip */}
                  <div className="h-28 bg-[#0B0F1E] relative overflow-hidden">
                    {!failedImageKeys[`card-cover-${store.id}`] ? (
                      <img
                        src={coverImg}
                        alt={store.storeName}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImageKeys((prev) => ({
                            ...prev,
                            [`card-cover-${store.id}`]: true,
                          }))
                        }
                        className="w-full h-full object-cover object-center opacity-55 group-hover:scale-[1.04] transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[#141A33] to-[#0B0F1E]" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F1E] via-[#0B0F1E]/45 to-transparent" />
                    <div className="absolute top-2.5 right-3 text-[11px] font-mono text-cyan-300 font-semibold">
                      {translateCategoryLabel(store.category, lang) || tr('Comercio Verificado', 'Verified Store', '认证店铺')}
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="px-5 pb-4 -mt-7 relative space-y-3">
                    <div className="flex items-end gap-3.5">
                      <div className="w-14 h-14 rounded-xl bg-[#0B0F1E] border-2 border-[#0B0F1E] ring-1 ring-cyan-400/35 overflow-hidden shrink-0 flex items-center justify-center shadow-lg">
                        {store.logoUrl && !failedImageKeys[`card-logo-${store.id}`] ? (
                          <img
                            src={store.logoUrl}
                            alt={store.storeName}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImageKeys((prev) => ({
                                ...prev,
                                [`card-logo-${store.id}`]: true,
                              }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Store className="w-6 h-6 text-cyan-400" />
                        )}
                      </div>
                      <div className="min-w-0 pb-0.5 flex-1">
                        <h3 className="text-base font-semibold text-slate-100 group-hover:text-cyan-300 truncate font-display transition-colors">
                          {store.storeName}
                        </h3>
                        <p className="text-xs text-slate-400 truncate">
                          {t.marketplace.ownerPrefix} {store.registeredOwnerName}
                          {store.rif && (
                            <span className="font-mono text-cyan-300"> · {store.rif}</span>
                          )}
                        </p>
                      </div>
                    </div>

                    {store.description && (
                      <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                        {store.description}
                      </p>
                    )}

                    {(isApparel ||
                      store.nationalShippingEnabled ||
                      store.localDeliveryEnabled ||
                      store.pickupEnabled) && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400">
                        {isApparel && (
                          <span className="text-cyan-300 font-medium inline-flex items-center gap-1">
                            <Ruler className="w-3 h-3" />
                            {tr('Tallas', 'Sizes', '多尺码')}
                          </span>
                        )}
                        {store.nationalShippingEnabled && (
                          <span className="text-slate-300">
                            {isApparel ? '· ' : ''}{t.marketplace.nationalShipping}
                          </span>
                        )}
                        {store.localDeliveryEnabled && (
                          <span className="text-emerald-400">
                            {(isApparel || store.nationalShippingEnabled) ? '· ' : ''}{t.marketplace.localDelivery}
                          </span>
                        )}
                        {store.pickupEnabled && (
                          <span className="text-violet-300">
                            {(isApparel || store.nationalShippingEnabled || store.localDeliveryEnabled) ? '· ' : ''}{t.marketplace.localPickup}
                          </span>
                        )}
                      </div>
                    )}

                    {getSocialPlatformEntries(store.socialLinks).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {getSocialPlatformEntries(store.socialLinks)
                          .slice(0, 4)
                          .map((entry) => (
                            <a
                              key={entry.meta.key}
                              href={entry.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title={entry.displayHandle}
                              className="px-2 py-0.5 rounded-md bg-[#0B0F1E]/75 border border-cyan-400/20 hover:border-cyan-400/50 text-[10px] font-mono font-semibold text-slate-300 hover:text-cyan-300 inline-flex items-center gap-1 transition-colors"
                            >
                              <span>{entry.meta.badgeText}</span>
                            </a>
                          ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-5 py-3.5 bg-[#0B0F1E]/60 border-t border-cyan-400/15 flex items-center justify-between gap-2 text-xs font-semibold text-cyan-300 group-hover:text-cyan-200">
                  <span className="inline-flex items-center gap-1.5">
                    <span>{t.marketplace.visitCatalogBtn}</span>
                    <ShoppingCart className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setQrShareStore(store);
                    }}
                    title={tr('Abrir QR directo de esta tienda', 'Open direct QR for this store', '打开此店铺直达二维码')}
                    className="aurora-btn-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5 text-cyan-400" />
                    <span>QR</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <StoreQrShareModal
        isOpen={Boolean(qrShareStore)}
        store={qrShareStore}
        defaultDestination="catalog"
        onClose={() => setQrShareStore(null)}
        onVisitStore={(st, dest) => {
          const slug = normalizeStoreSubdomainSlug(st.slug || st.id) || st.id;
          setSelectedStore(st);
          if (typeof window !== 'undefined') {
            const target = dest === 'catalog' ? `/catalogo/@${slug}` : `/@${slug}`;
            if (window.location.pathname !== target) {
              window.history.pushState({}, '', target);
              window.dispatchEvent(new PopStateEvent('popstate'));
            }
          }
        }}
      />
    </section>
  );
};
