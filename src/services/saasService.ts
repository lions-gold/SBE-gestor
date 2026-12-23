import {
  collection,
  doc,
  DocumentReference,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  deleteDoc,
  deleteField,
  where,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  SUPER_ADMIN_EMAIL,
} from '../firebase';
import {
  detectAuthEnvironment,
  GoogleAuthFriendlyError,
  resolveGoogleRedirectOnMount,
  signInWithGoogleRedirectDirect,
  signInWithGoogleResilient,
  signOutGoogleResilient,
} from './authService';
import {
  getCaracasDateString,
  normalizeVenezuelanPhone,
  VENEZUELA_LOCALE,
  VENEZUELA_TIMEZONE,
} from '../utils/venezuelaTime';
import { saveBlobResilient } from '../utils/pdfExport';
import { extractYouTubeVideoId } from '../utils/youtube';
import {
  isValidStoreSubdomainSlug,
  normalizeStoreSubdomainSlug,
  sanitizeSocialLinksMap,
} from '../utils/socialLinks';
import {
  AdminEmailDispatch,
  CashClosingRecord,
  CashMovement,
  Debtor,
  EmailDeliveryChannel,
  GuideVideoAudience,
  GuideVideoLanguage,
  InventoryAuditLog,
  PlatformBillingSettings,
  PlatformGuideVideo,
  PlatformPaymentCurrency,
  PlatformPaymentMethod,
  Product,
  ProductBatchTrace,
  PurchaseInvoice,
  ReferralCodeLookup,
  ReferralCoupon,
  Sale,
  SalesPaymentMethod,
  StoreCartItem,
  StoreInboxMessage,
  StoreOrder,
  StoreOrderItem,
  StoreOwnerClaim,
  StorePaymentMethod,
  StorePlanTier,
  StoreProduct,
  StoreReferral,
  StoreSocialLinks,
  StoreStatus,
  StoreSubscriptionPaymentMethod,
  StoreTenant,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
} from '../types';
import { getEffectiveStoreProductPrice } from '../utils/enterpriseSaasHelpers';

export {
  detectAuthEnvironment,
  GoogleAuthFriendlyError,
  resolveGoogleRedirectOnMount,
  signInWithGoogleRedirectDirect,
};

export const DEFAULT_BILLING_SETTINGS: PlatformBillingSettings = {
  monthlyPriceUSD: 25,
  starterPriceUSD: 15,
  proPriceUSD: 25,
  enterprisePriceUSD: 59,
  bankTransfers:
    'Por configurar por el Administrador (empresaalhadiqainvest@gmail.com). Solicita los datos bancarios actualizados por WhatsApp o espera la carga oficial.',
  pagoMovil: 'Por configurar por el Administrador en el Panel Admin.',
  binancePay: 'Por configurar (Binance Pay ID / Correo USDT TRC20).',
  bybitPay: 'Por configurar (Bybit UID / Correo interno sin comisión).',
  supportWhatsapp: '+584220273766',
  warehousePosEnabled: false,
  referralRewardUSD: 25,
};

export function isSuperAdminUser(user: User | null | undefined): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
  );
}

export function signInWithGoogleAccount(): Promise<User> {
  return signInWithGoogleResilient();
}

export function signOutAccount(): Promise<void> {
  return signOutGoogleResilient();
}

export function slugifyStoreName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base.length >= 2 ? base : `tienda-${Date.now().toString().slice(-6)}`;
}

export function makeSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function coerceFirestoreTimestamp(value: unknown): Timestamp | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value;
  if (typeof value === 'object' && value !== null) {
    const rec = value as {
      seconds?: unknown;
      nanoseconds?: unknown;
      _seconds?: unknown;
      _nanoseconds?: unknown;
    };
    const sec =
      typeof rec.seconds === 'number'
        ? rec.seconds
        : typeof rec._seconds === 'number'
          ? rec._seconds
          : null;
    const ns =
      typeof rec.nanoseconds === 'number'
        ? rec.nanoseconds
        : typeof rec._nanoseconds === 'number'
          ? rec._nanoseconds
          : 0;
    if (sec !== null && Number.isFinite(sec)) {
      return new Timestamp(
        Math.floor(sec),
        Math.max(0, Math.floor(Number.isFinite(ns) ? ns : 0))
      );
    }
  }
  return null;
}

async function resolvePreservedCreatedAt(
  ref: DocumentReference,
  candidate?: unknown
): Promise<Timestamp | ReturnType<typeof serverTimestamp>> {
  const coerced = coerceFirestoreTimestamp(candidate);
  if (coerced) return coerced;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = coerceFirestoreTimestamp(
        (snap.data() as { createdAt?: unknown })?.createdAt
      );
      if (existing) return existing;
    }
  } catch {
    // Ignore read error when offline; fallback handles create or queued sync
  }
  return serverTimestamp();
}

/**
 * Compresses an uploaded image file to JPEG DataURL (default <= ~145KB, or custom maxBytes) so it safely fits Firestore limits
 */
export function compressImageFileToDataURL(
  file: File,
  maxDimension = 420,
  quality = 0.72,
  maxBytes = 145000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo no es una imagen válida.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas no disponible para compresión de imagen.'));
          return;
        }
        // Fill white background so transparent PNG logos/QRs never turn black
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        const targetCap = Math.max(25000, Math.min(145000, maxBytes));
        if (dataUrl.length > targetCap) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.56);
        }
        if (dataUrl.length > targetCap) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.42);
        }
        if (dataUrl.length > targetCap) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.30);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const MAX_PRODUCT_IMAGES = 8;
export const MAX_PRODUCT_IMAGES_TOTAL_BYTES = 650000;

function splitImageListInput(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('data:image/')) {
      return trimmed.includes('|') || trimmed.includes('\n')
        ? trimmed.split(/[|\n]+/).map((s) => s.trim()).filter(Boolean)
        : [trimmed];
    }
    return trimmed.split(/[|\n]+/).map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

export function normalizeProductImagesPayload(
  primaryUrl?: unknown,
  galleryUrls?: unknown
): string[] {
  const candidates: string[] = [];
  const galleryList = splitImageListInput(galleryUrls);
  const primary = typeof primaryUrl === 'string' ? primaryUrl.trim() : '';

  if (galleryList.length > 0) {
    candidates.push(...galleryList);
    if (primary && !galleryList.includes(primary)) {
      candidates.unshift(primary);
    }
  } else if (primary) {
    candidates.push(primary);
  }

  const seen = new Set<string>();
  const out: string[] = [];
  let totalBytes = 0;

  for (const raw of candidates) {
    const clean = raw.trim();
    if (!clean || clean.length > 150000) continue;
    if (seen.has(clean)) continue;
    if (totalBytes + clean.length > MAX_PRODUCT_IMAGES_TOTAL_BYTES) continue;
    seen.add(clean);
    out.push(clean);
    totalBytes += clean.length;
    if (out.length >= MAX_PRODUCT_IMAGES) break;
  }

  return out;
}

export function getProductImages(
  product?: { imageUrl?: string; image?: string; imageUrls?: string[] } | null
): string[] {
  if (!product) return [];
  return normalizeProductImagesPayload(product.imageUrl || product.image, product.imageUrls);
}

export const MAX_PRODUCT_VIDEOS = 4;

export function normalizeProductVideosPayload(
  primaryUrl?: unknown,
  galleryUrls?: unknown
): string[] {
  const candidates: string[] = [];
  const galleryList = splitImageListInput(galleryUrls);
  const primary = typeof primaryUrl === 'string' ? primaryUrl.trim() : '';

  if (galleryList.length > 0) {
    candidates.push(...galleryList);
    if (primary && !galleryList.includes(primary)) {
      candidates.unshift(primary);
    }
  } else if (primary) {
    candidates.push(primary);
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of candidates) {
    let clean = raw.trim();
    if (!clean || clean.length > 500) continue;
    if (
      !/^https?:\/\//i.test(clean) &&
      !/^\/api\/media\/[a-zA-Z0-9_-]{8,96}\.(mp4|webm|mov|m4v)$/i.test(clean)
    ) {
      if (/^(www\.|m\.|music\.|player\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com)\//i.test(clean)) {
        clean = `https://${clean}`;
      } else {
        continue;
      }
    }
    if (clean.length > 500) continue;
    if (seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= MAX_PRODUCT_VIDEOS) break;
  }
  return out;
}

export function getProductVideos(
  product?: { videoUrl?: string; videoUrls?: string[] } | null
): string[] {
  if (!product) return [];
  return normalizeProductVideosPayload(product.videoUrl, product.videoUrls);
}

// -----------------------------------------------------------------------------
// Super Admin & Billing Settings
// -----------------------------------------------------------------------------

export async function ensureSuperAdminRecord(user: User): Promise<void> {
  if (!isSuperAdminUser(user)) return;
  const path = `admins/${user.uid}`;
  try {
    const ref = doc(db, 'admins', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: user.email || SUPER_ADMIN_EMAIL,
        role: 'superadmin',
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getPlatformBillingSettings(): Promise<PlatformBillingSettings> {
  try {
    const ref = doc(db, 'platformSettings', 'billing');
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return DEFAULT_BILLING_SETTINGS;
    }
    const data = snap.data() as Partial<PlatformBillingSettings>;
    return {
      monthlyPriceUSD: typeof data.monthlyPriceUSD === 'number' ? data.monthlyPriceUSD : 25,
      bankTransfers: data.bankTransfers || DEFAULT_BILLING_SETTINGS.bankTransfers,
      pagoMovil: data.pagoMovil || DEFAULT_BILLING_SETTINGS.pagoMovil,
      binancePay: data.binancePay || DEFAULT_BILLING_SETTINGS.binancePay,
      bybitPay: data.bybitPay || DEFAULT_BILLING_SETTINGS.bybitPay,
      binanceQrUrl: data.binanceQrUrl || undefined,
      bybitQrUrl: data.bybitQrUrl || undefined,
      supportWhatsapp: data.supportWhatsapp || DEFAULT_BILLING_SETTINGS.supportWhatsapp,
      warehousePosEnabled: Boolean(data.warehousePosEnabled),
      referralRewardUSD: typeof data.referralRewardUSD === 'number' ? data.referralRewardUSD : 25,
      starterPriceUSD: typeof data.starterPriceUSD === 'number' ? data.starterPriceUSD : 15,
      proPriceUSD: typeof data.proPriceUSD === 'number' ? data.proPriceUSD : 25,
      enterprisePriceUSD: typeof data.enterprisePriceUSD === 'number' ? data.enterprisePriceUSD : 59,
      updatedAt: data.updatedAt,
    };
  } catch (error) {
    console.warn('No se pudo leer platformSettings/billing, usando configuración base.', error);
    return DEFAULT_BILLING_SETTINGS;
  }
}

export function subscribePlatformBillingSettings(
  onData: (settings: PlatformBillingSettings) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'platformSettings', 'billing'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_BILLING_SETTINGS);
        return;
      }
      const data = snap.data() as Partial<PlatformBillingSettings>;
      onData({
        monthlyPriceUSD: typeof data.monthlyPriceUSD === 'number' ? data.monthlyPriceUSD : 25,
        bankTransfers: data.bankTransfers || DEFAULT_BILLING_SETTINGS.bankTransfers,
        pagoMovil: data.pagoMovil || DEFAULT_BILLING_SETTINGS.pagoMovil,
        binancePay: data.binancePay || DEFAULT_BILLING_SETTINGS.binancePay,
        bybitPay: data.bybitPay || DEFAULT_BILLING_SETTINGS.bybitPay,
        binanceQrUrl: data.binanceQrUrl || undefined,
        bybitQrUrl: data.bybitQrUrl || undefined,
        supportWhatsapp: data.supportWhatsapp || DEFAULT_BILLING_SETTINGS.supportWhatsapp,
        warehousePosEnabled: Boolean(data.warehousePosEnabled),
        referralRewardUSD: typeof data.referralRewardUSD === 'number' ? data.referralRewardUSD : 25,
        starterPriceUSD: typeof data.starterPriceUSD === 'number' ? data.starterPriceUSD : 15,
        proPriceUSD: typeof data.proPriceUSD === 'number' ? data.proPriceUSD : 25,
        enterprisePriceUSD: typeof data.enterprisePriceUSD === 'number' ? data.enterprisePriceUSD : 59,
        updatedAt: data.updatedAt,
      });
    },
    () => {
      onData(DEFAULT_BILLING_SETTINGS);
    }
  );
}

export async function savePlatformBillingSettings(
  settings: PlatformBillingSettings
): Promise<void> {
  const path = 'platformSettings/billing';
  try {
    const ref = doc(db, 'platformSettings', 'billing');
    const payload: Record<string, unknown> = {
      monthlyPriceUSD: Number(settings.monthlyPriceUSD) || 25,
      starterPriceUSD:
        typeof settings.starterPriceUSD === 'number' && settings.starterPriceUSD >= 1
          ? Number(settings.starterPriceUSD)
          : 15,
      proPriceUSD:
        typeof settings.proPriceUSD === 'number' && settings.proPriceUSD >= 1
          ? Number(settings.proPriceUSD)
          : 25,
      enterprisePriceUSD:
        typeof settings.enterprisePriceUSD === 'number' && settings.enterprisePriceUSD >= 1
          ? Number(settings.enterprisePriceUSD)
          : 59,
      bankTransfers: (settings.bankTransfers || '').trim().slice(0, 1000),
      pagoMovil: (settings.pagoMovil || '').trim().slice(0, 500),
      binancePay: (settings.binancePay || '').trim().slice(0, 300),
      bybitPay: (settings.bybitPay || '').trim().slice(0, 300),
      supportWhatsapp: (settings.supportWhatsapp || '').trim().slice(0, 40) || '+584220273766',
      warehousePosEnabled: Boolean(settings.warehousePosEnabled),
      referralRewardUSD:
        typeof settings.referralRewardUSD === 'number' && !Number.isNaN(settings.referralRewardUSD)
          ? Math.max(0, Math.min(1000, Number(settings.referralRewardUSD)))
          : 25,
      updatedAt: serverTimestamp(),
    };
    if (settings.binanceQrUrl && settings.binanceQrUrl.trim()) {
      payload.binanceQrUrl = settings.binanceQrUrl.trim().slice(0, 150000);
    }
    if (settings.bybitQrUrl && settings.bybitQrUrl.trim()) {
      payload.bybitQrUrl = settings.bybitQrUrl.trim().slice(0, 150000);
    }
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminSetGlobalWarehousePos(
  enabled: boolean,
  currentSettings?: PlatformBillingSettings
): Promise<void> {
  const base = currentSettings || (await getPlatformBillingSettings());
  await savePlatformBillingSettings({
    ...base,
    warehousePosEnabled: enabled,
  });
}

// -----------------------------------------------------------------------------
// Admin Manual Platform Payment Methods in 'platform_billing'
// (Binance, Zelle, Transferencia, Pago Móvil, Zinli, Bybit, etc.)
// -----------------------------------------------------------------------------

export const PLATFORM_BILLING_COLLECTION = 'platform_billing';
const LEGACY_PLATFORM_METHODS_COLLECTION = 'platformPaymentMethods';

export interface PlatformPaymentMethodInput {
  id?: string;
  name: string;
  currency: PlatformPaymentCurrency;
  accountHolder: string;
  accountDetails: string;
  instructions?: string;
  qrImageUrl?: string;
  isActive: boolean;
}

function mergePlatformMethodMaps(
  primaryMap: Map<string, PlatformPaymentMethod>,
  legacyMap: Map<string, PlatformPaymentMethod>
): PlatformPaymentMethod[] {
  const merged = new Map<string, PlatformPaymentMethod>(legacyMap);
  primaryMap.forEach((value, key) => {
    merged.set(key, value);
  });
  const list = Array.from(merged.values());
  list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return list;
}

export function subscribeAllPlatformPaymentMethodsForAdmin(
  onData: (methods: PlatformPaymentMethod[]) => void
): Unsubscribe {
  const primaryMap = new Map<string, PlatformPaymentMethod>();
  const legacyMap = new Map<string, PlatformPaymentMethod>();

  const emit = () => {
    onData(mergePlatformMethodMaps(primaryMap, legacyMap));
  };

  const unsubPrimary = onSnapshot(
    collection(db, PLATFORM_BILLING_COLLECTION),
    (snap) => {
      primaryMap.clear();
      snap.docs.forEach((d) => {
        const data = d.data() as PlatformPaymentMethod;
        primaryMap.set(d.id, data);
      });
      emit();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, PLATFORM_BILLING_COLLECTION);
    }
  );

  const unsubLegacy = onSnapshot(
    collection(db, LEGACY_PLATFORM_METHODS_COLLECTION),
    (snap) => {
      legacyMap.clear();
      snap.docs.forEach((d) => {
        const data = d.data() as PlatformPaymentMethod;
        legacyMap.set(d.id, data);
      });
      emit();
    },
    (error) => {
      console.warn(`Error leyendo colección heredada ${LEGACY_PLATFORM_METHODS_COLLECTION}:`, error);
    }
  );

  return () => {
    unsubPrimary();
    unsubLegacy();
  };
}

export function subscribeActivePlatformPaymentMethods(
  onData: (methods: PlatformPaymentMethod[]) => void
): Unsubscribe {
  const primaryMap = new Map<string, PlatformPaymentMethod>();
  const legacyMap = new Map<string, PlatformPaymentMethod>();

  const emit = () => {
    onData(mergePlatformMethodMaps(primaryMap, legacyMap));
  };

  const primaryQuery = query(
    collection(db, PLATFORM_BILLING_COLLECTION),
    where('isActive', '==', true)
  );
  const legacyQuery = query(
    collection(db, LEGACY_PLATFORM_METHODS_COLLECTION),
    where('isActive', '==', true)
  );

  const unsubPrimary = onSnapshot(
    primaryQuery,
    (snap) => {
      primaryMap.clear();
      snap.docs.forEach((d) => {
        const data = d.data() as PlatformPaymentMethod;
        primaryMap.set(d.id, data);
      });
      emit();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, PLATFORM_BILLING_COLLECTION);
    }
  );

  const unsubLegacy = onSnapshot(
    legacyQuery,
    (snap) => {
      legacyMap.clear();
      snap.docs.forEach((d) => {
        const data = d.data() as PlatformPaymentMethod;
        legacyMap.set(d.id, data);
      });
      emit();
    },
    (error) => {
      console.warn(`Error leyendo métodos activos heredados:`, error);
    }
  );

  return () => {
    unsubPrimary();
    unsubLegacy();
  };
}

export async function savePlatformPaymentMethod(
  input: PlatformPaymentMethodInput,
  existingMethod?: PlatformPaymentMethod
): Promise<PlatformPaymentMethod> {
  const methodId = existingMethod?.id || input.id || makeSafeDocId('pm');
  const path = `${PLATFORM_BILLING_COLLECTION}/${methodId}`;
  const cleanName = input.name.trim().slice(0, 80);
  const cleanHolder = input.accountHolder.trim().slice(0, 120);
  const cleanDetails = input.accountDetails.trim().slice(0, 300);
  if (cleanName.length < 2 || cleanDetails.length < 2) {
    throw new Error('Debes indicar el nombre del método y los datos de cobro.');
  }

  try {
    const targetRef = doc(db, PLATFORM_BILLING_COLLECTION, methodId);
    const existingPrimarySnap = await getDoc(targetRef);
    const preservedCreatedAt = existingPrimarySnap.exists()
      ? (existingPrimarySnap.data() as Partial<PlatformPaymentMethod>).createdAt
      : undefined;

    const payload: Record<string, unknown> = {
      id: methodId,
      name: cleanName,
      currency: input.currency || 'USD',
      accountHolder: cleanHolder,
      accountDetails: cleanDetails,
      isActive: Boolean(input.isActive),
      createdAt: preservedCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.instructions && input.instructions.trim()) {
      payload.instructions = input.instructions.trim().slice(0, 400);
    }
    if (input.qrImageUrl && input.qrImageUrl.trim()) {
      payload.qrImageUrl = input.qrImageUrl.trim().slice(0, 150000);
    }

    await setDoc(targetRef, payload);

    // Clean up legacy duplicate if migrated from platformPaymentMethods
    deleteDoc(doc(db, LEGACY_PLATFORM_METHODS_COLLECTION, methodId)).catch(() => {});

    return {
      ...payload,
      createdAt: existingMethod?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as PlatformPaymentMethod;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function togglePlatformPaymentMethodActive(
  method: PlatformPaymentMethod,
  isActive: boolean
): Promise<void> {
  const path = `${PLATFORM_BILLING_COLLECTION}/${method.id}`;
  try {
    const targetRef = doc(db, PLATFORM_BILLING_COLLECTION, method.id);
    const snap = await getDoc(targetRef);
    if (snap.exists()) {
      await updateDoc(targetRef, {
        isActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      const payload: Record<string, unknown> = {
        id: method.id,
        name: method.name.trim().slice(0, 80),
        currency: method.currency || 'USD',
        accountHolder: (method.accountHolder || '').trim().slice(0, 120),
        accountDetails: method.accountDetails.trim().slice(0, 300),
        isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (method.instructions && method.instructions.trim()) {
        payload.instructions = method.instructions.trim().slice(0, 400);
      }
      if (method.qrImageUrl && method.qrImageUrl.trim()) {
        payload.qrImageUrl = method.qrImageUrl.trim().slice(0, 150000);
      }
      await setDoc(targetRef, payload);
      deleteDoc(doc(db, LEGACY_PLATFORM_METHODS_COLLECTION, method.id)).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePlatformPaymentMethod(methodId: string): Promise<void> {
  const path = `${PLATFORM_BILLING_COLLECTION}/${methodId}`;
  try {
    await deleteDoc(doc(db, PLATFORM_BILLING_COLLECTION, methodId));
    await deleteDoc(doc(db, LEGACY_PLATFORM_METHODS_COLLECTION, methodId)).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Admin-Managed Per-Store Subscription Collection Payment Methods
// (/stores/{storeId}/subscription_payment_methods/{methodId})
// -----------------------------------------------------------------------------

export const STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION = 'subscription_payment_methods';

export interface StoreSubscriptionPaymentMethodInput {
  id?: string;
  name: string;
  currency: PlatformPaymentCurrency;
  accountHolder: string;
  accountDetails: string;
  instructions?: string;
  qrImageUrl?: string;
  isActive: boolean;
}

export function subscribeStoreSubscriptionMethodsForAdmin(
  storeId: string,
  onData: (methods: StoreSubscriptionPaymentMethod[]) => void
): Unsubscribe {
  const path = `stores/${storeId}/${STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION}`;
  return onSnapshot(
    collection(db, 'stores', storeId, STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreSubscriptionPaymentMethod);
      list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function fetchAllStoresSubscriptionMethodsForAdmin(
  stores: StoreTenant[]
): Promise<Record<string, StoreSubscriptionPaymentMethod[]>> {
  const result: Record<string, StoreSubscriptionPaymentMethod[]> = {};
  await Promise.all(
    stores.map(async (store) => {
      try {
        const snap = await getDocs(
          collection(db, 'stores', store.id, STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION)
        );
        const list = snap.docs.map((d) => d.data() as StoreSubscriptionPaymentMethod);
        list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
        result[store.id] = list;
      } catch (err) {
        console.warn(`No se pudieron cargar métodos de suscripción de ${store.storeName}:`, err);
        result[store.id] = [];
      }
    })
  );
  return result;
}

export function subscribeStoreSubscriptionMethodsForOwner(
  storeId: string,
  ownerUid: string,
  onData: (methods: StoreSubscriptionPaymentMethod[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION),
    where('ownerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreSubscriptionPaymentMethod);
      list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      onData(list);
    },
    (error) => {
      console.warn(
        `Error leyendo métodos de suscripción asignados a tienda ${storeId}:`,
        error
      );
    }
  );
}

export async function saveStoreSubscriptionPaymentMethod(
  store: StoreTenant,
  input: StoreSubscriptionPaymentMethodInput,
  existingMethod?: StoreSubscriptionPaymentMethod
): Promise<StoreSubscriptionPaymentMethod> {
  const methodId = existingMethod?.id || input.id || makeSafeDocId('subpm');
  const path = `stores/${store.id}/${STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION}/${methodId}`;
  const cleanName = input.name.trim().slice(0, 80);
  const cleanHolder = input.accountHolder.trim().slice(0, 120);
  const cleanDetails = input.accountDetails.trim().slice(0, 300);

  if (cleanName.length < 2 || cleanDetails.length < 2) {
    throw new Error(
      'Debes indicar el nombre del método y los datos de cobro para cobrar la suscripción de esta tienda.'
    );
  }

  try {
    const storeSnap = await getDoc(doc(db, 'stores', store.id));
    const latestOwnerUid = storeSnap.exists()
      ? ((storeSnap.data() as Partial<StoreTenant>).ownerUid || store.ownerUid)
      : store.ownerUid;
    const latestStoreName = storeSnap.exists()
      ? ((storeSnap.data() as Partial<StoreTenant>).storeName || store.storeName)
      : store.storeName;

    const targetRef = doc(
      db,
      'stores',
      store.id,
      STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION,
      methodId
    );
    const existingSnap = await getDoc(targetRef);
    const preservedCreatedAt = existingSnap.exists()
      ? (existingSnap.data() as Partial<StoreSubscriptionPaymentMethod>).createdAt
      : undefined;

    const cleanStoreName = latestStoreName.trim().slice(0, 100);
    const payload: Record<string, unknown> = {
      id: methodId,
      storeId: store.id,
      storeName: cleanStoreName.length >= 2 ? cleanStoreName : 'Tienda',
      ownerUid: latestOwnerUid,
      name: cleanName,
      currency: input.currency || 'USD',
      accountHolder: cleanHolder,
      accountDetails: cleanDetails,
      isActive: Boolean(input.isActive),
      createdAt: preservedCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.instructions && input.instructions.trim()) {
      payload.instructions = input.instructions.trim().slice(0, 400);
    }
    if (input.qrImageUrl && input.qrImageUrl.trim()) {
      payload.qrImageUrl = input.qrImageUrl.trim().slice(0, 150000);
    }

    await setDoc(targetRef, payload);

    return {
      ...payload,
      createdAt: existingMethod?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as StoreSubscriptionPaymentMethod;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleStoreSubscriptionPaymentMethodActive(
  store: StoreTenant,
  method: StoreSubscriptionPaymentMethod,
  isActive: boolean
): Promise<void> {
  const path = `stores/${store.id}/${STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION}/${method.id}`;
  try {
    const storeSnap = await getDoc(doc(db, 'stores', store.id));
    const latestOwnerUid = storeSnap.exists()
      ? ((storeSnap.data() as Partial<StoreTenant>).ownerUid || store.ownerUid)
      : store.ownerUid;
    const targetRef = doc(
      db,
      'stores',
      store.id,
      STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION,
      method.id
    );
    await updateDoc(targetRef, {
      ownerUid: latestOwnerUid,
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStoreSubscriptionPaymentMethod(
  storeId: string,
  methodId: string
): Promise<void> {
  const path = `stores/${storeId}/${STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION}/${methodId}`;
  try {
    await deleteDoc(
      doc(db, 'stores', storeId, STORE_SUBSCRIPTION_METHODS_SUBCOLLECTION, methodId)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Admin Custom Sales Payment Methods Catalog (/salesPaymentMethods)
// (Used by Store Owners when registering sales in POS & Merchant Portal)
// -----------------------------------------------------------------------------

export interface SalesPaymentMethodInput {
  id?: string;
  name: string;
  currency: PlatformPaymentCurrency;
  appliesIgtf: boolean;
  description?: string;
  isActive: boolean;
}

export function subscribeAllSalesPaymentMethodsForAdmin(
  onData: (methods: SalesPaymentMethod[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'salesPaymentMethods'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SalesPaymentMethod);
      list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'salesPaymentMethods');
    }
  );
}

export function subscribeActiveSalesPaymentMethods(
  onData: (methods: SalesPaymentMethod[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'salesPaymentMethods'),
    where('isActive', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SalesPaymentMethod);
      list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      onData(list);
    },
    (error) => {
      console.warn('Error suscribiendo salesPaymentMethods:', error);
    }
  );
}

export async function saveSalesPaymentMethod(
  input: SalesPaymentMethodInput,
  existingMethod?: SalesPaymentMethod
): Promise<SalesPaymentMethod> {
  const methodId = existingMethod?.id || input.id || makeSafeDocId('spm');
  const path = `salesPaymentMethods/${methodId}`;
  const cleanName = input.name.trim().slice(0, 80);
  if (cleanName.length < 2) {
    throw new Error('Debes indicar el nombre del método de pago para ventas (mínimo 2 caracteres).');
  }

  try {
    const targetRef = doc(db, 'salesPaymentMethods', methodId);
    const preservedCreatedAt = await resolvePreservedCreatedAt(
      targetRef,
      existingMethod?.createdAt
    );

    const payload: Record<string, unknown> = {
      id: methodId,
      name: cleanName,
      currency: input.currency || 'USD',
      appliesIgtf: Boolean(input.appliesIgtf),
      isActive: Boolean(input.isActive),
      createdAt: preservedCreatedAt,
      updatedAt: serverTimestamp(),
    };
    if (input.description && input.description.trim()) {
      payload.description = input.description.trim().slice(0, 240);
    }

    await setDoc(targetRef, payload);
    return {
      ...payload,
      createdAt: existingMethod?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as SalesPaymentMethod;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleSalesPaymentMethodActive(
  method: SalesPaymentMethod,
  isActive: boolean
): Promise<void> {
  const path = `salesPaymentMethods/${method.id}`;
  try {
    await updateDoc(doc(db, 'salesPaymentMethods', method.id), {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSalesPaymentMethod(methodId: string): Promise<void> {
  const path = `salesPaymentMethods/${methodId}`;
  try {
    await deleteDoc(doc(db, 'salesPaymentMethods', methodId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Per-Store Owner-Configured Payment / Collection Methods
// (/stores/{storeId}/store_payment_methods/{methodId})
// -----------------------------------------------------------------------------

export const STORE_PAYMENT_METHODS_SUBCOLLECTION = 'store_payment_methods';
const LEGACY_STORE_PAYMENT_METHODS_SUBCOLLECTION = 'paymentMethods';

export interface StorePaymentMethodInput {
  id?: string;
  name: string;
  currency: PlatformPaymentCurrency;
  accountHolder: string;
  accountDetails: string;
  instructions?: string;
  qrImageUrl?: string;
  appliesIgtf: boolean;
  isActive: boolean;
}

function mergeStorePaymentMethodMaps(
  primaryMap: Map<string, StorePaymentMethod>,
  legacyMap: Map<string, StorePaymentMethod>
): StorePaymentMethod[] {
  const merged = new Map<string, StorePaymentMethod>(legacyMap);
  primaryMap.forEach((value, key) => {
    merged.set(key, value);
  });
  const list = Array.from(merged.values());
  list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return list;
}

export function subscribeAllStorePaymentMethodsForOwner(
  storeId: string,
  ownerUid: string,
  onData: (methods: StorePaymentMethod[]) => void
): Unsubscribe {
  const primaryMap = new Map<string, StorePaymentMethod>();
  const legacyMap = new Map<string, StorePaymentMethod>();

  const emit = () => {
    onData(mergeStorePaymentMethodMaps(primaryMap, legacyMap));
  };

  const primaryQuery = query(
    collection(db, 'stores', storeId, STORE_PAYMENT_METHODS_SUBCOLLECTION),
    where('ownerUid', '==', ownerUid)
  );
  const legacyQuery = query(
    collection(db, 'stores', storeId, LEGACY_STORE_PAYMENT_METHODS_SUBCOLLECTION),
    where('ownerUid', '==', ownerUid)
  );

  const unsubPrimary = onSnapshot(
    primaryQuery,
    (snap) => {
      primaryMap.clear();
      snap.docs.forEach((d) => {
        primaryMap.set(d.id, d.data() as StorePaymentMethod);
      });
      emit();
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `stores/${storeId}/${STORE_PAYMENT_METHODS_SUBCOLLECTION}`
      );
    }
  );

  const unsubLegacy = onSnapshot(
    legacyQuery,
    (snap) => {
      legacyMap.clear();
      snap.docs.forEach((d) => {
        legacyMap.set(d.id, d.data() as StorePaymentMethod);
      });
      emit();
    },
    (error) => {
      console.warn(`Error suscribiendo métodos heredados para tienda ${storeId}:`, error);
    }
  );

  return () => {
    unsubPrimary();
    unsubLegacy();
  };
}

export function subscribePublicStorePaymentMethods(
  storeId: string,
  onData: (methods: StorePaymentMethod[]) => void
): Unsubscribe {
  const primaryMap = new Map<string, StorePaymentMethod>();
  const legacyMap = new Map<string, StorePaymentMethod>();

  const emit = () => {
    onData(mergeStorePaymentMethodMaps(primaryMap, legacyMap));
  };

  const primaryQuery = query(
    collection(db, 'stores', storeId, STORE_PAYMENT_METHODS_SUBCOLLECTION),
    where('isActive', '==', true)
  );
  const legacyQuery = query(
    collection(db, 'stores', storeId, LEGACY_STORE_PAYMENT_METHODS_SUBCOLLECTION),
    where('isActive', '==', true)
  );

  const unsubPrimary = onSnapshot(
    primaryQuery,
    (snap) => {
      primaryMap.clear();
      snap.docs.forEach((d) => {
        primaryMap.set(d.id, d.data() as StorePaymentMethod);
      });
      emit();
    },
    (error) => {
      console.warn(`Error leyendo store_payment_methods públicos de tienda ${storeId}:`, error);
    }
  );

  const unsubLegacy = onSnapshot(
    legacyQuery,
    (snap) => {
      legacyMap.clear();
      snap.docs.forEach((d) => {
        legacyMap.set(d.id, d.data() as StorePaymentMethod);
      });
      emit();
    },
    (error) => {
      console.warn(`Error leyendo paymentMethods heredados de tienda ${storeId}:`, error);
    }
  );

  return () => {
    unsubPrimary();
    unsubLegacy();
  };
}

export async function saveStorePaymentMethod(
  storeId: string,
  ownerUid: string,
  input: StorePaymentMethodInput,
  existingMethod?: StorePaymentMethod
): Promise<StorePaymentMethod> {
  const methodId = existingMethod?.id || input.id || makeSafeDocId('stpm');
  const path = `stores/${storeId}/${STORE_PAYMENT_METHODS_SUBCOLLECTION}/${methodId}`;
  const cleanName = input.name.trim().slice(0, 80);
  const cleanHolder = input.accountHolder.trim().slice(0, 120);
  const cleanDetails = input.accountDetails.trim().slice(0, 300);

  if (cleanName.length < 2 || cleanDetails.length < 2) {
    throw new Error('Debes indicar el nombre del método de cobro y tus datos de cuenta / wallet.');
  }

  try {
    const targetRef = doc(db, 'stores', storeId, STORE_PAYMENT_METHODS_SUBCOLLECTION, methodId);
    const existingPrimarySnap = await getDoc(targetRef);
    const preservedCreatedAt = existingPrimarySnap.exists()
      ? (existingPrimarySnap.data() as Partial<StorePaymentMethod>).createdAt
      : undefined;

    const payload: Record<string, unknown> = {
      id: methodId,
      storeId,
      ownerUid: existingMethod?.ownerUid || ownerUid,
      name: cleanName,
      currency: input.currency || 'USD',
      accountHolder: cleanHolder,
      accountDetails: cleanDetails,
      appliesIgtf: Boolean(input.appliesIgtf),
      isActive: Boolean(input.isActive),
      createdAt: preservedCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.instructions && input.instructions.trim()) {
      payload.instructions = input.instructions.trim().slice(0, 400);
    }
    if (input.qrImageUrl && input.qrImageUrl.trim()) {
      payload.qrImageUrl = input.qrImageUrl.trim().slice(0, 150000);
    }

    await setDoc(targetRef, payload);
    deleteDoc(
      doc(db, 'stores', storeId, LEGACY_STORE_PAYMENT_METHODS_SUBCOLLECTION, methodId)
    ).catch(() => {});

    return {
      ...payload,
      createdAt: existingMethod?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as StorePaymentMethod;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleStorePaymentMethodActive(
  storeId: string,
  method: StorePaymentMethod,
  isActive: boolean
): Promise<void> {
  const path = `stores/${storeId}/${STORE_PAYMENT_METHODS_SUBCOLLECTION}/${method.id}`;
  try {
    const targetRef = doc(db, 'stores', storeId, STORE_PAYMENT_METHODS_SUBCOLLECTION, method.id);
    const snap = await getDoc(targetRef);
    if (snap.exists()) {
      await updateDoc(targetRef, {
        isActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      const payload: Record<string, unknown> = {
        id: method.id,
        storeId,
        ownerUid: method.ownerUid,
        name: method.name.trim().slice(0, 80),
        currency: method.currency || 'USD',
        accountHolder: (method.accountHolder || '').trim().slice(0, 120),
        accountDetails: method.accountDetails.trim().slice(0, 300),
        appliesIgtf: Boolean(method.appliesIgtf),
        isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (method.instructions && method.instructions.trim()) {
        payload.instructions = method.instructions.trim().slice(0, 400);
      }
      if (method.qrImageUrl && method.qrImageUrl.trim()) {
        payload.qrImageUrl = method.qrImageUrl.trim().slice(0, 150000);
      }
      await setDoc(targetRef, payload);
      deleteDoc(
        doc(db, 'stores', storeId, LEGACY_STORE_PAYMENT_METHODS_SUBCOLLECTION, method.id)
      ).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStorePaymentMethod(storeId: string, methodId: string): Promise<void> {
  const path = `stores/${storeId}/${STORE_PAYMENT_METHODS_SUBCOLLECTION}/${methodId}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId, STORE_PAYMENT_METHODS_SUBCOLLECTION, methodId));
    await deleteDoc(
      doc(db, 'stores', storeId, LEGACY_STORE_PAYMENT_METHODS_SUBCOLLECTION, methodId)
    ).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Store Tenant Registration, Updates & Subscriptions
// -----------------------------------------------------------------------------

export interface StoreRegistrationInput {
  storeName: string;
  slug?: string;
  registeredOwnerName: string;
  rif?: string;
  logoUrl?: string;
  bannerUrl?: string;
  businessWhatsapp: string;
  category?: string;
  description?: string;
  physicalAddress?: string;
  businessHours?: string;
  socialLinks?: StoreSocialLinks;
  nationalShippingEnabled: boolean;
  nationalCouriers?: string;
  localDeliveryEnabled: boolean;
  localDeliveryFeeUSD?: number;
  localDeliveryZone?: string;
  pickupEnabled: boolean;
  clothingSizesEnabled?: boolean;
  defaultClothingSizes?: string[];
  referredByCode?: string;
}

export async function isStoreSlugAvailable(
  rawSlug: string,
  excludeStoreId?: string
): Promise<boolean> {
  const cleanSlug = normalizeStoreSubdomainSlug(rawSlug);
  const check = isValidStoreSubdomainSlug(cleanSlug);
  if (!check.valid) return false;
  try {
    const q = query(
      collection(db, 'stores'),
      where('slug', '==', cleanSlug),
      where('status', '==', 'active')
    );
    const snap = await getDocs(q);
    return snap.docs.every((d) => d.id === excludeStoreId);
  } catch {
    return true;
  }
}

export function normalizeReferralCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '')
    .slice(0, 32);
}

export function generateStoreReferralCode(storeName: string, storeId: string): string {
  const cleanPrefix = slugifyStoreName(storeName)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'TIENDA';
  const suffix = storeId
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(-4);
  const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  return `SM-${cleanPrefix}-${suffix}${rand}`.slice(0, 32);
}

export async function resolveReferralCode(code: string): Promise<ReferralCodeLookup | null> {
  const normalized = normalizeReferralCode(code);
  if (normalized.length < 4) return null;
  try {
    const snap = await getDoc(doc(db, 'referralCodes', normalized));
    if (!snap.exists()) return null;
    return snap.data() as ReferralCodeLookup;
  } catch {
    return null;
  }
}

export async function ensureStoreReferralCode(store: StoreTenant): Promise<string> {
  if (store.referralCode && store.referralCode.length >= 4) {
    return store.referralCode;
  }
  const code = generateStoreReferralCode(store.storeName, store.id);
  const path = `stores/${store.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', store.id), {
      referralCode: code,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'referralCodes', code), {
      code,
      storeId: store.id,
      storeName: store.storeName.trim().slice(0, 100),
      ownerUid: store.ownerUid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function buildCleanStoreOptionalFields(input: Partial<StoreRegistrationInput>): Record<string, unknown> {
  const optional: Record<string, unknown> = {};
  if (input.rif && input.rif.trim()) optional.rif = input.rif.trim().slice(0, 30);
  if (input.logoUrl && input.logoUrl.trim()) optional.logoUrl = input.logoUrl.trim().slice(0, 150000);
  if (input.bannerUrl && input.bannerUrl.trim()) optional.bannerUrl = input.bannerUrl.trim().slice(0, 150000);
  if (input.category && input.category.trim()) optional.category = input.category.trim().slice(0, 60);
  if (input.description && input.description.trim())
    optional.description = input.description.trim().slice(0, 500);
  if (input.physicalAddress && input.physicalAddress.trim())
    optional.physicalAddress = input.physicalAddress.trim().slice(0, 220);
  if (input.businessHours && input.businessHours.trim())
    optional.businessHours = input.businessHours.trim().slice(0, 120);
  const cleanSocial = sanitizeSocialLinksMap(input.socialLinks);
  if (cleanSocial) {
    optional.socialLinks = cleanSocial;
  }
  if (input.nationalCouriers && input.nationalCouriers.trim())
    optional.nationalCouriers = input.nationalCouriers.trim().slice(0, 200);
  if (typeof input.localDeliveryFeeUSD === 'number' && !Number.isNaN(input.localDeliveryFeeUSD)) {
    optional.localDeliveryFeeUSD = Math.max(0, Math.min(500, Number(input.localDeliveryFeeUSD)));
  }
  if (input.localDeliveryZone && input.localDeliveryZone.trim())
    optional.localDeliveryZone = input.localDeliveryZone.trim().slice(0, 150);
  if (typeof input.clothingSizesEnabled === 'boolean') {
    optional.clothingSizesEnabled = input.clothingSizesEnabled;
  }
  if (Array.isArray(input.defaultClothingSizes)) {
    const cleanSizes = Array.from(
      new Set(
        input.defaultClothingSizes
          .map((s) => String(s || '').trim().slice(0, 24))
          .filter(Boolean)
      )
    ).slice(0, 40);
    if (cleanSizes.length > 0) {
      optional.defaultClothingSizes = cleanSizes;
    }
  }
  return optional;
}

export async function registerStoreTenant(
  user: User,
  input: StoreRegistrationInput
): Promise<StoreTenant> {
  const storeId = makeSafeDocId('store');
  let slug = `${slugifyStoreName(input.storeName)}-${storeId.slice(-4)}`;
  if (input.slug && input.slug.trim()) {
    const customSlug = normalizeStoreSubdomainSlug(input.slug);
    const validity = isValidStoreSubdomainSlug(customSlug);
    if (!validity.valid) {
      throw new Error(
        validity.reason === 'reserved'
          ? `El identificador "/@${customSlug}" está reservado por la plataforma. Elige otro.`
          : 'El enlace de perfil debe tener entre 2 y 60 caracteres (solo letras minúsculas, números y guiones).'
      );
    }
    const available = await isStoreSlugAvailable(customSlug);
    if (!available) {
      throw new Error(`El enlace "${customSlug}" ya está ocupado por otra tienda activa.`);
    }
    slug = customSlug;
  }
  const myReferralCode = generateStoreReferralCode(input.storeName, storeId);
  const path = `stores/${storeId}`;

  let matchedReferrer: ReferralCodeLookup | null = null;
  if (input.referredByCode && input.referredByCode.trim()) {
    const cleanRef = normalizeReferralCode(input.referredByCode);
    if (cleanRef.length >= 4) {
      matchedReferrer = await resolveReferralCode(cleanRef);
      if (!matchedReferrer) {
        throw new Error(`El código de referido "${cleanRef}" no existe o no es válido.`);
      }
      if (matchedReferrer.ownerUid === user.uid) {
        throw new Error('No puedes usar tu propio código de referido en tu misma cuenta.');
      }
    }
  }

  const payload: Record<string, unknown> = {
    id: storeId,
    slug,
    ownerUid: user.uid,
    storeName: input.storeName.trim().slice(0, 100),
    registeredOwnerName: input.registeredOwnerName.trim().slice(0, 100),
    businessWhatsapp: input.businessWhatsapp.trim().slice(0, 25),
    status: 'pending' as StoreStatus,
    subscriptionPriceUSD: 25,
    nationalShippingEnabled: Boolean(input.nationalShippingEnabled),
    localDeliveryEnabled: Boolean(input.localDeliveryEnabled),
    pickupEnabled: Boolean(input.pickupEnabled),
    referralCode: myReferralCode,
    ...buildCleanStoreOptionalFields(input),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (matchedReferrer) {
    payload.referredByCode = matchedReferrer.code;
    payload.referredByStoreId = matchedReferrer.storeId;
    payload.referredByStoreName = matchedReferrer.storeName;
    payload.referralRewardGranted = false;
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', storeId), payload);
    batch.set(doc(db, 'referralCodes', myReferralCode), {
      code: myReferralCode,
      storeId,
      storeName: input.storeName.trim().slice(0, 100),
      ownerUid: user.uid,
      createdAt: serverTimestamp(),
    });

    if (matchedReferrer) {
      const referralId = makeSafeDocId('ref');
      batch.set(doc(db, 'referrals', referralId), {
        id: referralId,
        referrerStoreId: matchedReferrer.storeId,
        referrerStoreName: matchedReferrer.storeName.trim().slice(0, 100),
        referrerOwnerUid: matchedReferrer.ownerUid,
        referrerCode: matchedReferrer.code,
        referredStoreId: storeId,
        referredStoreName: input.storeName.trim().slice(0, 100),
        referredOwnerUid: user.uid,
        status: 'registered',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    await setDoc(doc(db, 'stores', storeId, 'private', 'account'), {
      storeId,
      ownerUid: user.uid,
      ownerEmail: user.email || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as StoreTenant;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStoreTenantByOwner(
  store: StoreTenant,
  updates: Partial<StoreRegistrationInput>
): Promise<void> {
  const path = `stores/${store.id}`;
  const cleanName = (updates.storeName ?? store.storeName).trim().slice(0, 100);
  const cleanOwner = (updates.registeredOwnerName ?? store.registeredOwnerName).trim().slice(0, 100);
  const cleanWhatsapp = (updates.businessWhatsapp ?? store.businessWhatsapp).trim().slice(0, 25);

  if (cleanName.length < 2) {
    throw new Error('El nombre de la tienda debe tener al menos 2 caracteres.');
  }
  if (cleanOwner.length < 2) {
    throw new Error('El nombre del titular debe tener al menos 2 caracteres.');
  }
  if (cleanWhatsapp.length < 7) {
    throw new Error('Ingresa un número de WhatsApp comercial válido (mínimo 7 dígitos).');
  }

  let nextSlug = store.slug;
  if (updates.slug !== undefined) {
    const normalized = normalizeStoreSubdomainSlug(updates.slug);
    if (normalized && normalized !== store.slug) {
      const validity = isValidStoreSubdomainSlug(normalized);
      if (!validity.valid) {
        throw new Error(
          validity.reason === 'reserved'
            ? `El identificador "/@${normalized}" está reservado por la plataforma. Elige otro.`
            : 'El enlace de perfil debe tener entre 2 y 60 caracteres (solo letras minúsculas, números y guiones).'
        );
      }
      const available = await isStoreSlugAvailable(normalized, store.id);
      if (!available) {
        throw new Error(`El enlace "${normalized}" ya está ocupado por otra tienda activa.`);
      }
      nextSlug = normalized;
    }
  }

  const optionalMerged: StoreRegistrationInput = {
    storeName: cleanName,
    registeredOwnerName: cleanOwner,
    rif: updates.rif !== undefined ? updates.rif : store.rif,
    logoUrl: updates.logoUrl !== undefined ? updates.logoUrl : store.logoUrl,
    bannerUrl: updates.bannerUrl !== undefined ? updates.bannerUrl : store.bannerUrl,
    businessWhatsapp: cleanWhatsapp,
    category: updates.category !== undefined ? updates.category : store.category,
    description: updates.description !== undefined ? updates.description : store.description,
    physicalAddress:
      updates.physicalAddress !== undefined ? updates.physicalAddress : store.physicalAddress,
    businessHours:
      updates.businessHours !== undefined ? updates.businessHours : store.businessHours,
    socialLinks: updates.socialLinks !== undefined ? updates.socialLinks : store.socialLinks,
    nationalShippingEnabled:
      updates.nationalShippingEnabled ?? store.nationalShippingEnabled,
    nationalCouriers:
      updates.nationalCouriers !== undefined ? updates.nationalCouriers : store.nationalCouriers,
    localDeliveryEnabled: updates.localDeliveryEnabled ?? store.localDeliveryEnabled,
    localDeliveryFeeUSD:
      updates.localDeliveryFeeUSD !== undefined
        ? updates.localDeliveryFeeUSD
        : store.localDeliveryFeeUSD,
    localDeliveryZone:
      updates.localDeliveryZone !== undefined ? updates.localDeliveryZone : store.localDeliveryZone,
    pickupEnabled: updates.pickupEnabled ?? store.pickupEnabled,
    clothingSizesEnabled:
      updates.clothingSizesEnabled !== undefined
        ? updates.clothingSizesEnabled
        : store.clothingSizesEnabled,
    defaultClothingSizes:
      updates.defaultClothingSizes !== undefined
        ? updates.defaultClothingSizes
        : store.defaultClothingSizes,
  };

  try {
    const storeRef = doc(db, 'stores', store.id);
    const preservedCreatedAt = await resolvePreservedCreatedAt(storeRef, store.createdAt);

    const nextPayload: Record<string, unknown> = {
      id: store.id,
      slug: nextSlug,
      ownerUid: store.ownerUid,
      storeName: optionalMerged.storeName,
      registeredOwnerName: optionalMerged.registeredOwnerName,
      businessWhatsapp: optionalMerged.businessWhatsapp,
      status: store.status,
      subscriptionPriceUSD: store.subscriptionPriceUSD || 25,
      planTier: store.planTier || 'pro',
      ...(store.billingCycle ? { billingCycle: store.billingCycle } : {}),
      ...(store.subscriptionExpiresAt ? { subscriptionExpiresAt: store.subscriptionExpiresAt } : {}),
      ...(store.autoRenewEnabled !== undefined ? { autoRenewEnabled: store.autoRenewEnabled } : {}),
      ...(store.customDomain ? { customDomain: store.customDomain } : {}),
      ...(store.customDomainVerified !== undefined ? { customDomainVerified: store.customDomainVerified } : {}),
      ...(store.customDomainVerificationToken ? { customDomainVerificationToken: store.customDomainVerificationToken } : {}),
      ...(store.customDomainCheckedAt ? { customDomainCheckedAt: store.customDomainCheckedAt } : {}),
      nationalShippingEnabled: optionalMerged.nationalShippingEnabled,
      localDeliveryEnabled: optionalMerged.localDeliveryEnabled,
      pickupEnabled: optionalMerged.pickupEnabled,
      ...(store.warehousePosEnabled !== undefined
        ? { warehousePosEnabled: store.warehousePosEnabled }
        : {}),
      ...(store.referralCode ? { referralCode: store.referralCode } : {}),
      ...(store.referredByCode ? { referredByCode: store.referredByCode } : {}),
      ...(store.referredByStoreId ? { referredByStoreId: store.referredByStoreId } : {}),
      ...(store.referredByStoreName ? { referredByStoreName: store.referredByStoreName } : {}),
      ...(store.referralRewardGranted !== undefined
        ? { referralRewardGranted: store.referralRewardGranted }
        : {}),
      ...buildCleanStoreOptionalFields(optionalMerged),
      createdAt: preservedCreatedAt,
      updatedAt: serverTimestamp(),
    };

    await setDoc(storeRef, nextPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminSetStoreStatus(
  store: StoreTenant,
  status: StoreStatus
): Promise<void> {
  const path = `stores/${store.id}`;
  try {
    await updateDoc(doc(db, 'stores', store.id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminSetStoreWarehousePos(
  store: StoreTenant,
  enabled: boolean
): Promise<void> {
  const path = `stores/${store.id}`;
  try {
    await updateDoc(doc(db, 'stores', store.id), {
      warehousePosEnabled: enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateStorePlan(
  store: StoreTenant,
  updates: {
    planTier: StorePlanTier;
    subscriptionPriceUSD?: number;
    billingCycle?: 'monthly' | 'annual';
    subscriptionExpiresAt?: string;
    autoRenewEnabled?: boolean;
  }
): Promise<void> {
  const path = `stores/${store.id}`;
  try {
    const defaultPrice = updates.planTier === 'starter' ? 15 : updates.planTier === 'enterprise' ? 59 : 25;
    const payload: Record<string, unknown> = {
      planTier: updates.planTier,
      subscriptionPriceUSD:
        typeof updates.subscriptionPriceUSD === 'number' && updates.subscriptionPriceUSD > 0
          ? updates.subscriptionPriceUSD
          : defaultPrice,
      billingCycle: updates.billingCycle || store.billingCycle || 'monthly',
      autoRenewEnabled: updates.autoRenewEnabled ?? store.autoRenewEnabled ?? false,
      updatedAt: serverTimestamp(),
    };
    if (updates.subscriptionExpiresAt && updates.subscriptionExpiresAt.trim()) {
      payload.subscriptionExpiresAt = updates.subscriptionExpiresAt.trim().slice(0, 40);
    }
    await updateDoc(doc(db, 'stores', store.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Admin Manual Store Owner & Store Registration + Email Claim Linking
// -----------------------------------------------------------------------------

export interface AdminManualStoreOwnerInput {
  registeredOwnerName: string;
  ownerEmail: string;
  businessWhatsapp: string;
  storeName: string;
  rif?: string;
  category?: string;
  description?: string;
  status: StoreStatus;
  warehousePosEnabled: boolean;
  clothingSizesEnabled?: boolean;
  defaultClothingSizes?: string[];
  nationalShippingEnabled: boolean;
  localDeliveryEnabled: boolean;
  pickupEnabled: boolean;
}

export function subscribeAllStoreOwnerClaimsForAdmin(
  onData: (claims: StoreOwnerClaim[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'storeOwnerClaims'),
    (snap) => {
      onData(snap.docs.map((d) => d.data() as StoreOwnerClaim));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'storeOwnerClaims');
    }
  );
}

export async function adminCreateStoreWithOwner(
  adminUser: User,
  input: AdminManualStoreOwnerInput
): Promise<{ store: StoreTenant; claim: StoreOwnerClaim }> {
  const cleanOwnerName = input.registeredOwnerName.trim().slice(0, 100);
  const cleanOwnerEmail = input.ownerEmail.trim().toLowerCase().slice(0, 160);
  const cleanStoreName = input.storeName.trim().slice(0, 100);
  const cleanWhatsapp = input.businessWhatsapp.trim().slice(0, 25);

  if (cleanOwnerName.length < 2) {
    throw new Error('Ingresa el nombre completo de la persona dueña de la tienda.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOwnerEmail)) {
    throw new Error('Ingresa un correo electrónico válido para el dueño de la tienda.');
  }
  if (cleanStoreName.length < 2) {
    throw new Error('Ingresa el nombre de la tienda.');
  }
  if (cleanWhatsapp.length < 7) {
    throw new Error('Ingresa un número de WhatsApp válido (mínimo 7 dígitos).');
  }

  const storeId = makeSafeDocId('store');
  const pendingOwnerUid = makeSafeDocId('pendingowner');
  const slug = `${slugifyStoreName(cleanStoreName)}-${storeId.slice(-4)}`;
  const myReferralCode = generateStoreReferralCode(cleanStoreName, storeId);
  const path = `stores/${storeId}`;

  const storePayload: Record<string, unknown> = {
    id: storeId,
    slug,
    ownerUid: pendingOwnerUid,
    storeName: cleanStoreName,
    registeredOwnerName: cleanOwnerName,
    businessWhatsapp: cleanWhatsapp,
    status: input.status || 'active',
    subscriptionPriceUSD: 25,
    nationalShippingEnabled: Boolean(input.nationalShippingEnabled),
    localDeliveryEnabled: Boolean(input.localDeliveryEnabled),
    pickupEnabled: Boolean(input.pickupEnabled),
    warehousePosEnabled: Boolean(input.warehousePosEnabled),
    referralCode: myReferralCode,
    ...buildCleanStoreOptionalFields({
      rif: input.rif,
      category: input.category,
      description: input.description,
      clothingSizesEnabled: input.clothingSizesEnabled,
      defaultClothingSizes: input.defaultClothingSizes,
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const claimPayload: Record<string, unknown> = {
    id: storeId,
    storeId,
    storeName: cleanStoreName,
    ownerName: cleanOwnerName,
    ownerEmail: cleanOwnerEmail,
    pendingOwnerUid,
    status: 'pending_claim',
    createdByEmail: (adminUser.email || SUPER_ADMIN_EMAIL).toLowerCase(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', storeId), storePayload);
    batch.set(doc(db, 'stores', storeId, 'private', 'account'), {
      storeId,
      ownerUid: pendingOwnerUid,
      ownerEmail: cleanOwnerEmail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'storeOwnerClaims', storeId), claimPayload);
    batch.set(doc(db, 'referralCodes', myReferralCode), {
      code: myReferralCode,
      storeId,
      storeName: cleanStoreName,
      ownerUid: pendingOwnerUid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      store: {
        ...storePayload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as StoreTenant,
      claim: {
        ...claimPayload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as StoreOwnerClaim,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function adminUpdateStoreAndOwner(
  store: StoreTenant,
  updates: {
    registeredOwnerName: string;
    ownerEmail: string;
    businessWhatsapp: string;
    storeName: string;
    slug?: string;
    rif?: string;
    category?: string;
    description?: string;
    physicalAddress?: string;
    businessHours?: string;
    logoUrl?: string;
    bannerUrl?: string;
    socialLinks?: StoreSocialLinks;
    status?: StoreStatus;
    warehousePosEnabled?: boolean;
    nationalShippingEnabled?: boolean;
    nationalCouriers?: string;
    localDeliveryEnabled?: boolean;
    localDeliveryFeeUSD?: number;
    localDeliveryZone?: string;
    pickupEnabled?: boolean;
  },
  existingClaim?: StoreOwnerClaim | null
): Promise<void> {
  const cleanOwnerName = updates.registeredOwnerName.trim().slice(0, 100);
  const cleanOwnerEmail = updates.ownerEmail.trim().toLowerCase().slice(0, 160);
  const cleanStoreName = updates.storeName.trim().slice(0, 100);
  const cleanWhatsapp = updates.businessWhatsapp.trim().slice(0, 25);

  if (cleanOwnerName.length < 2 || cleanStoreName.length < 2 || cleanWhatsapp.length < 7) {
    throw new Error('Completa nombre de tienda, titular y WhatsApp válidos.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOwnerEmail)) {
    throw new Error('Ingresa un correo electrónico válido para el dueño.');
  }

  let nextSlug = store.slug;
  if (updates.slug !== undefined) {
    const normalized = normalizeStoreSubdomainSlug(updates.slug);
    if (normalized && normalized !== store.slug) {
      const validity = isValidStoreSubdomainSlug(normalized);
      if (!validity.valid) {
        throw new Error(
          validity.reason === 'reserved'
            ? `El identificador "/@${normalized}" está reservado por la plataforma. Elige otro.`
            : 'El enlace de perfil debe tener entre 2 y 60 caracteres (solo letras minúsculas, números y guiones).'
        );
      }
      const available = await isStoreSlugAvailable(normalized, store.id);
      if (!available) {
        throw new Error(`El enlace "${normalized}" ya está ocupado por otra tienda activa.`);
      }
      nextSlug = normalized;
    }
  }

  const optionalMerged: StoreRegistrationInput = {
    storeName: cleanStoreName,
    registeredOwnerName: cleanOwnerName,
    rif: updates.rif !== undefined ? updates.rif : store.rif,
    logoUrl: updates.logoUrl !== undefined ? updates.logoUrl : store.logoUrl,
    bannerUrl: updates.bannerUrl !== undefined ? updates.bannerUrl : store.bannerUrl,
    businessWhatsapp: cleanWhatsapp,
    category: updates.category !== undefined ? updates.category : store.category,
    description: updates.description !== undefined ? updates.description : store.description,
    physicalAddress:
      updates.physicalAddress !== undefined ? updates.physicalAddress : store.physicalAddress,
    businessHours:
      updates.businessHours !== undefined ? updates.businessHours : store.businessHours,
    socialLinks: updates.socialLinks !== undefined ? updates.socialLinks : store.socialLinks,
    nationalShippingEnabled:
      updates.nationalShippingEnabled ?? store.nationalShippingEnabled,
    nationalCouriers:
      updates.nationalCouriers !== undefined ? updates.nationalCouriers : store.nationalCouriers,
    localDeliveryEnabled: updates.localDeliveryEnabled ?? store.localDeliveryEnabled,
    localDeliveryFeeUSD:
      updates.localDeliveryFeeUSD !== undefined
        ? updates.localDeliveryFeeUSD
        : store.localDeliveryFeeUSD,
    localDeliveryZone:
      updates.localDeliveryZone !== undefined ? updates.localDeliveryZone : store.localDeliveryZone,
    pickupEnabled: updates.pickupEnabled ?? store.pickupEnabled,
    clothingSizesEnabled: store.clothingSizesEnabled,
    defaultClothingSizes: store.defaultClothingSizes,
  };

  const path = `stores/${store.id}`;
  try {
    const storeRef = doc(db, 'stores', store.id);
    const preservedCreatedAt = await resolvePreservedCreatedAt(storeRef, store.createdAt);

    const nextStorePayload: Record<string, unknown> = {
      id: store.id,
      slug: nextSlug,
      ownerUid: store.ownerUid,
      storeName: cleanStoreName,
      registeredOwnerName: cleanOwnerName,
      businessWhatsapp: cleanWhatsapp,
      status: updates.status ?? store.status,
      subscriptionPriceUSD: store.subscriptionPriceUSD || 25,
      planTier: store.planTier || 'pro',
      ...(store.billingCycle ? { billingCycle: store.billingCycle } : {}),
      ...(store.subscriptionExpiresAt ? { subscriptionExpiresAt: store.subscriptionExpiresAt } : {}),
      ...(store.autoRenewEnabled !== undefined ? { autoRenewEnabled: store.autoRenewEnabled } : {}),
      ...(store.customDomain ? { customDomain: store.customDomain } : {}),
      ...(store.customDomainVerified !== undefined ? { customDomainVerified: store.customDomainVerified } : {}),
      ...(store.customDomainVerificationToken ? { customDomainVerificationToken: store.customDomainVerificationToken } : {}),
      ...(store.customDomainCheckedAt ? { customDomainCheckedAt: store.customDomainCheckedAt } : {}),
      nationalShippingEnabled: optionalMerged.nationalShippingEnabled,
      localDeliveryEnabled: optionalMerged.localDeliveryEnabled,
      pickupEnabled: optionalMerged.pickupEnabled,
      ...(updates.warehousePosEnabled !== undefined
        ? { warehousePosEnabled: updates.warehousePosEnabled }
        : store.warehousePosEnabled !== undefined
          ? { warehousePosEnabled: store.warehousePosEnabled }
          : {}),
      ...(store.referralCode ? { referralCode: store.referralCode } : {}),
      ...(store.referredByCode ? { referredByCode: store.referredByCode } : {}),
      ...(store.referredByStoreId ? { referredByStoreId: store.referredByStoreId } : {}),
      ...(store.referredByStoreName ? { referredByStoreName: store.referredByStoreName } : {}),
      ...(store.referralRewardGranted !== undefined
        ? { referralRewardGranted: store.referralRewardGranted }
        : {}),
      ...buildCleanStoreOptionalFields(optionalMerged),
      createdAt: preservedCreatedAt,
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(storeRef, nextStorePayload);

    const accountRef = doc(db, 'stores', store.id, 'private', 'account');
    const accountSnap = await getDoc(accountRef);
    if (accountSnap.exists()) {
      batch.update(accountRef, {
        ownerEmail: cleanOwnerEmail,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(accountRef, {
        storeId: store.id,
        ownerUid: store.ownerUid,
        ownerEmail: cleanOwnerEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (existingClaim) {
      batch.update(doc(db, 'storeOwnerClaims', existingClaim.id), {
        storeName: cleanStoreName,
        ownerName: cleanOwnerName,
        ownerEmail: cleanOwnerEmail,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function claimPendingAdminStoresForUser(user: User): Promise<StoreTenant[]> {
  if (!user.emailVerified || !user.email) return [];
  const normalizedEmail = user.email.trim().toLowerCase();
  const path = 'storeOwnerClaims';
  try {
    const q = query(
      collection(db, 'storeOwnerClaims'),
      where('ownerEmail', '==', normalizedEmail)
    );
    const snap = await getDocs(q);
    if (snap.empty) return [];

    const claimedStores: StoreTenant[] = [];
    for (const claimDoc of snap.docs) {
      const claim = claimDoc.data() as StoreOwnerClaim;
      if (claim.status !== 'pending_claim') continue;

      const storeSnap = await getDoc(doc(db, 'stores', claim.storeId));
      if (!storeSnap.exists()) continue;
      const storeData = storeSnap.data() as StoreTenant;
      if (storeData.ownerUid !== claim.pendingOwnerUid) continue;

      const batch = writeBatch(db);
      batch.update(doc(db, 'stores', claim.storeId), {
        ownerUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'stores', claim.storeId, 'private', 'account'), {
        ownerUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'storeOwnerClaims', claim.id), {
        status: 'claimed',
        claimedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      claimedStores.push({ ...storeData, ownerUid: user.uid });
    }
    return claimedStores;
  } catch (error) {
    console.warn(`No se pudo verificar asignaciones de tienda (${path}):`, error);
    return [];
  }
}

export async function submitSubscriptionPayment(
  user: User,
  store: StoreTenant,
  data: {
    amountUSD: number;
    paymentMethod: SubscriptionPaymentMethod;
    referenceNumber: string;
    payerInfo?: string;
    notes?: string;
    proofImageUrl?: string;
    ownerWhatsapp?: string;
    coupon?: ReferralCoupon | null;
  }
): Promise<SubscriptionPayment> {
  const paymentId = makeSafeDocId('pay');
  const path = `subscriptionPayments/${paymentId}`;
  const basePrice = Math.max(1, Number(data.amountUSD) || 25);
  const coupon = data.coupon || null;
  const netAmountUSD = coupon
    ? Math.max(0, Number((basePrice - coupon.discountUSD).toFixed(2)))
    : basePrice;

  const cleanRef = (data.referenceNumber || coupon?.code || `CUPON-${Date.now()}`)
    .trim()
    .slice(0, 80);
  const cleanMethod: SubscriptionPaymentMethod =
    netAmountUSD === 0 && coupon ? 'Cupón Referido' : data.paymentMethod;

  const payload: Record<string, unknown> = {
    id: paymentId,
    storeId: store.id,
    storeName: store.storeName,
    ownerUid: user.uid,
    ownerEmail: user.email || '',
    amountUSD: netAmountUSD,
    paymentMethod: cleanMethod,
    referenceNumber: cleanRef,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (data.ownerWhatsapp && data.ownerWhatsapp.trim()) {
    payload.ownerWhatsapp = data.ownerWhatsapp.trim().slice(0, 30);
  } else if (store.businessWhatsapp && store.businessWhatsapp.trim()) {
    payload.ownerWhatsapp = store.businessWhatsapp.trim().slice(0, 30);
  }
  if (data.payerInfo && data.payerInfo.trim()) {
    payload.payerInfo = data.payerInfo.trim().slice(0, 120);
  }
  if (data.notes && data.notes.trim()) {
    payload.notes = data.notes.trim().slice(0, 400);
  }
  if (data.proofImageUrl && data.proofImageUrl.trim()) {
    payload.proofImageUrl = data.proofImageUrl.trim().slice(0, 150000);
  }
  if (coupon) {
    payload.couponId = coupon.id;
    payload.couponCode = coupon.code;
    payload.discountUSD = coupon.discountUSD;
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'subscriptionPayments', paymentId), payload);
    if (coupon) {
      batch.update(doc(db, 'coupons', coupon.id), {
        status: 'applied',
        appliedPaymentId: paymentId,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as SubscriptionPayment;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface PaymentVoucherDispatchResult {
  emailSent: boolean;
  deliveryChannel: 'smtp' | 'resend' | 'client_mailto';
  message: string;
  whatsappHref: string;
  mailtoHref: string;
}

export function buildPaymentVoucherLinks(params: {
  payment: SubscriptionPayment;
  store: StoreTenant;
  exchangeRate?: number;
  supportWhatsapp?: string;
}): { whatsappHref: string; mailtoHref: string; voucherText: string } {
  const { payment, store, exchangeRate, supportWhatsapp } = params;
  const cleanWa =
    normalizeVenezuelanPhone(supportWhatsapp || DEFAULT_BILLING_SETTINGS.supportWhatsapp) ||
    '584220273766';
  const amountBs =
    exchangeRate && exchangeRate > 0
      ? (payment.amountUSD * exchangeRate).toLocaleString('es-VE', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : null;

  const lines = [
    '*COMPROBANTE DE PAGO DE SUSCRIPCIÓN*',
    'Plataforma: Smith Solutions E-Commerce',
    '-----------------------------------',
    `Tienda: ${payment.storeName} (ID: ${payment.storeId})`,
    `Propietario: ${store.registeredOwnerName}`,
    `Correo cuenta: ${payment.ownerEmail}`,
    payment.ownerWhatsapp || store.businessWhatsapp
      ? `WhatsApp tienda: ${payment.ownerWhatsapp || store.businessWhatsapp}`
      : '',
    `Comprobante ID: ${payment.id}`,
    `Método de pago: ${payment.paymentMethod}`,
    `Referencia / TxID: ${payment.referenceNumber}`,
    `Monto reportado: $${Number(payment.amountUSD).toFixed(2)} USD${amountBs ? ` (≈ ${amountBs} Bs.)` : ''}`,
    payment.couponCode
      ? `Cupón aplicado: ${payment.couponCode} (-$${Number(payment.discountUSD || 0).toFixed(2)} USD)`
      : '',
    payment.payerInfo ? `Datos pagador: ${payment.payerInfo}` : '',
    payment.notes ? `Notas: ${payment.notes}` : '',
    payment.proofImageUrl ? 'Captura adjunta: Sí (adjunta imagen en este chat si es necesario)' : '',
    '-----------------------------------',
    `Fecha: ${new Date().toLocaleString(VENEZUELA_LOCALE, { timeZone: VENEZUELA_TIMEZONE })}`,
    'Solicito verificación y activación de cuenta.',
  ].filter(Boolean);

  const voucherText = lines.join('\n');
  const subject = `[COMPROBANTE PAGO] ${payment.storeName} · $${Number(payment.amountUSD).toFixed(2)} USD · Ref: ${payment.referenceNumber}`;
  const whatsappHref = `https://wa.me/${cleanWa}?text=${encodeURIComponent(voucherText)}`;
  const mailtoHref = `mailto:${SUPER_ADMIN_EMAIL}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(voucherText.replace(/\*/g, ''))}`;

  return { whatsappHref, mailtoHref, voucherText };
}

export async function dispatchSubscriptionPaymentProof(params: {
  user: User;
  store: StoreTenant;
  payment: SubscriptionPayment;
  exchangeRate?: number;
  supportWhatsapp?: string;
}): Promise<PaymentVoucherDispatchResult> {
  const { user, store, payment, exchangeRate, supportWhatsapp } = params;
  const fallback = buildPaymentVoucherLinks({
    payment,
    store,
    exchangeRate,
    supportWhatsapp,
  });

  try {
    const idToken = await user.getIdToken();
    const resp = await fetch('/api/payments/notify-proof', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        paymentId: payment.id,
        storeId: store.id,
        storeName: store.storeName,
        ownerName: store.registeredOwnerName,
        ownerEmail: payment.ownerEmail || user.email || '',
        ownerWhatsapp: payment.ownerWhatsapp || store.businessWhatsapp,
        paymentMethod: payment.paymentMethod,
        referenceNumber: payment.referenceNumber,
        amountUSD: payment.amountUSD,
        exchangeRate,
        payerInfo: payment.payerInfo,
        notes: payment.notes,
        couponCode: payment.couponCode,
        discountUSD: payment.discountUSD,
        proofImageUrl: payment.proofImageUrl,
        supportWhatsapp: supportWhatsapp || DEFAULT_BILLING_SETTINGS.supportWhatsapp,
      }),
    });

    if (resp.ok) {
      const rawText = await resp.text();
      let json: Partial<PaymentVoucherDispatchResult> = {};
      try {
        if (rawText) json = JSON.parse(rawText);
      } catch {
        json = {};
      }
      if (json && typeof json === 'object') {
        return {
          emailSent: Boolean(json.emailSent),
          deliveryChannel: json.deliveryChannel || 'client_mailto',
          message: json.message || 'Comprobante procesado.',
          whatsappHref: json.whatsappHref || fallback.whatsappHref,
          mailtoHref: json.mailtoHref || fallback.mailtoHref,
        };
      }
    }
  } catch {
    // Offline or static GitHub Pages host: return client-side mailto + WhatsApp links
  }

  return {
    emailSent: false,
    deliveryChannel: 'client_mailto',
    message:
      'Comprobante registrado en la nube. Envía la confirmación directa por WhatsApp y Correo con los botones de abajo.',
    whatsappHref: fallback.whatsappHref,
    mailtoHref: fallback.mailtoHref,
  };
}

export async function adminResolveSubscriptionPayment(
  payment: SubscriptionPayment,
  nextStatus: 'approved' | 'rejected',
  activateStoreToo: boolean,
  adminNote?: string
): Promise<{ couponIssuedCode?: string; referrerStoreName?: string }> {
  const path = `subscriptionPayments/${payment.id}`;
  let couponIssuedCode: string | undefined;
  let referrerStoreName: string | undefined;

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (adminNote !== undefined) {
      updatePayload.notes = adminNote.trim().slice(0, 400);
    }
    batch.update(doc(db, 'subscriptionPayments', payment.id), updatePayload);

    if (payment.couponId) {
      if (nextStatus === 'approved') {
        batch.update(doc(db, 'coupons', payment.couponId), {
          status: 'redeemed',
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(doc(db, 'coupons', payment.couponId), {
          status: 'available',
          appliedPaymentId: deleteField(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const storeUpdates: Record<string, unknown> = {};
    if (nextStatus === 'approved') {
      if (activateStoreToo) {
        storeUpdates.status = 'active';
      }

      // Check if this store was referred and hasn't unlocked the referrer's coupon yet
      const storeSnap = await getDoc(doc(db, 'stores', payment.storeId));
      if (storeSnap.exists()) {
        const storeData = storeSnap.data() as StoreTenant;
        if (storeData.referredByStoreId && !storeData.referralRewardGranted) {
          const refQuery = query(
            collection(db, 'referrals'),
            where('referredStoreId', '==', storeData.id)
          );
          const refSnap = await getDocs(refQuery);
          const matchingRef = refSnap.docs[0]?.data() as StoreReferral | undefined;

          if (matchingRef && matchingRef.status === 'registered') {
            const billing = await getPlatformBillingSettings();
            const rewardUSD =
              typeof billing.referralRewardUSD === 'number' && billing.referralRewardUSD > 0
                ? billing.referralRewardUSD
                : 25;

            const couponId = makeSafeDocId('coup');
            const randPart = Math.random()
              .toString(36)
              .toUpperCase()
              .replace(/[^A-Z0-9]/g, '')
              .slice(0, 6);
            const couponCode = `RENOVA-${Date.now().toString(36).toUpperCase().slice(-4)}-${randPart}`;

            batch.set(doc(db, 'coupons', couponId), {
              id: couponId,
              code: couponCode,
              storeId: matchingRef.referrerStoreId,
              storeName: matchingRef.referrerStoreName,
              ownerUid: matchingRef.referrerOwnerUid,
              discountUSD: rewardUSD,
              sourceReferralId: matchingRef.id,
              referredStoreName: storeData.storeName,
              status: 'available',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            batch.update(doc(db, 'referrals', matchingRef.id), {
              status: 'rewarded',
              rewardCouponId: couponId,
              rewardCouponCode: couponCode,
              updatedAt: serverTimestamp(),
            });

            storeUpdates.referralRewardGranted = true;

            // Notify referrer store's inbox automatically
            const inboxMsgId = makeSafeDocId('msg');
            batch.set(doc(db, 'stores', matchingRef.referrerStoreId, 'inbox', inboxMsgId), {
              id: inboxMsgId,
              storeId: matchingRef.referrerStoreId,
              storeOwnerUid: matchingRef.referrerOwnerUid,
              subject: `¡Ganaste un Cupón de Renovación ($${rewardUSD} USD)! Código: ${couponCode}`,
              body: `Tu tienda referida "${storeData.storeName}" pagó su suscripción y fue aprobada por el Administrador. Ya tienes disponible tu cupón de renovación ${couponCode} por $${rewardUSD} USD para renovar tu servicio en la pestaña "Suscripción $25/mes".`,
              senderEmail: SUPER_ADMIN_EMAIL,
              category: 'referral_reward',
              isRead: false,
              createdAt: serverTimestamp(),
            });

            couponIssuedCode = couponCode;
            referrerStoreName = matchingRef.referrerStoreName;
          }
        }
      }

      if (Object.keys(storeUpdates).length > 0) {
        storeUpdates.updatedAt = serverTimestamp();
        batch.update(doc(db, 'stores', payment.storeId), storeUpdates);
      }
    }

    await batch.commit();
    return { couponIssuedCode, referrerStoreName };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Real-Time Store & Payment Subscriptions
// -----------------------------------------------------------------------------

export function subscribeActiveStores(
  onData: (stores: StoreTenant[]) => void
): Unsubscribe {
  const q = query(collection(db, 'stores'), where('status', '==', 'active'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreTenant);
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'stores');
    }
  );
}

export function subscribeOwnerStores(
  ownerUid: string,
  onData: (stores: StoreTenant[]) => void
): Unsubscribe {
  const q = query(collection(db, 'stores'), where('ownerUid', '==', ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreTenant);
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'stores');
    }
  );
}

export function subscribeOwnerPayments(
  ownerUid: string,
  onData: (payments: SubscriptionPayment[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'subscriptionPayments'),
    where('ownerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SubscriptionPayment);
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'subscriptionPayments');
    }
  );
}

export function subscribeAllStoresForAdmin(
  onData: (stores: StoreTenant[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'stores'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreTenant);
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'stores');
    }
  );
}

export function subscribeAllPaymentsForAdmin(
  onData: (payments: SubscriptionPayment[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'subscriptionPayments'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SubscriptionPayment);
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'subscriptionPayments');
    }
  );
}

// -----------------------------------------------------------------------------
// Per-Store Products CRUD + Export / Import Database
// -----------------------------------------------------------------------------

export interface StoreProductInput {
  id?: string;
  name: string;
  description: string;
  priceUSD: number;
  costUSD?: number;
  flashOfferPriceUSD?: number;
  flashOfferEndsAt?: string;
  wholesaleMinQty?: number;
  wholesalePriceUSD?: number;
  branchId?: string;
  branchName?: string;
  rating: number;
  reviewCount?: number;
  imageUrl?: string;
  imageUrls?: string[];
  videoUrl?: string;
  videoUrls?: string[];
  category?: string;
  sku?: string;
  stock: number;
  minStock?: number;
  unit?: string;
  availableSizes?: string[];
  sizeGuide?: string;
  isActive?: boolean;
}

function normalizeSizesPayload(sizes?: unknown): string[] {
  const arr = Array.isArray(sizes)
    ? sizes
    : typeof sizes === 'string'
      ? sizes.split(/[,;|/\n]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of arr) {
    const clean = String(raw || '').trim().slice(0, 24);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 40) break;
  }
  return out;
}

function buildProductFirestoreDoc(
  storeId: string,
  ownerUid: string,
  productId: string,
  input: StoreProductInput,
  existingCreatedAt?: unknown
): Record<string, unknown> {
  const clampedRating = Math.max(1, Math.min(5, Number(input.rating) || 5));
  const payload: Record<string, unknown> = {
    id: productId,
    storeId,
    ownerUid,
    name: (input.name || 'Producto').trim().slice(0, 120),
    description: (input.description || 'Producto disponible en catálogo').trim().slice(0, 1000),
    priceUSD: Math.max(0, Number(input.priceUSD) || 0),
    rating: Number(clampedRating.toFixed(1)),
    stock: Math.max(0, Number(input.stock) || 0),
    isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
    createdAt: existingCreatedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (typeof input.costUSD === 'number' && !Number.isNaN(input.costUSD) && input.costUSD >= 0) {
    payload.costUSD = Number(input.costUSD);
  }
  if (
    typeof input.flashOfferPriceUSD === 'number' &&
    !Number.isNaN(input.flashOfferPriceUSD) &&
    input.flashOfferPriceUSD > 0
  ) {
    payload.flashOfferPriceUSD = Number(input.flashOfferPriceUSD);
  }
  if (input.flashOfferEndsAt && input.flashOfferEndsAt.trim()) {
    payload.flashOfferEndsAt = input.flashOfferEndsAt.trim().slice(0, 40);
  }
  if (
    typeof input.wholesaleMinQty === 'number' &&
    !Number.isNaN(input.wholesaleMinQty) &&
    input.wholesaleMinQty >= 2
  ) {
    payload.wholesaleMinQty = Math.floor(input.wholesaleMinQty);
  }
  if (
    typeof input.wholesalePriceUSD === 'number' &&
    !Number.isNaN(input.wholesalePriceUSD) &&
    input.wholesalePriceUSD > 0
  ) {
    payload.wholesalePriceUSD = Number(input.wholesalePriceUSD);
  }
  if (input.branchId && input.branchId.trim()) {
    payload.branchId = input.branchId.trim().slice(0, 128);
  }
  if (input.branchName && input.branchName.trim()) {
    payload.branchName = input.branchName.trim().slice(0, 100);
  }
  if (typeof input.reviewCount === 'number' && input.reviewCount >= 0) {
    payload.reviewCount = Math.floor(input.reviewCount);
  }
  const cleanImages = normalizeProductImagesPayload(input.imageUrl, input.imageUrls);
  if (cleanImages.length > 0) {
    payload.imageUrl = cleanImages[0];
    payload.imageUrls = cleanImages;
  }
  const cleanVideos = normalizeProductVideosPayload(input.videoUrl, input.videoUrls);
  if (cleanVideos.length > 0) {
    payload.videoUrl = cleanVideos[0];
    payload.videoUrls = cleanVideos;
  }
  if (input.category && input.category.trim()) {
    payload.category = input.category.trim().slice(0, 60);
  }
  if (input.sku && input.sku.trim()) {
    payload.sku = input.sku.trim().slice(0, 60);
  }
  if (typeof input.minStock === 'number' && input.minStock >= 0) {
    payload.minStock = Number(input.minStock);
  }
  if (input.unit && input.unit.trim()) {
    payload.unit = input.unit.trim().slice(0, 30);
  }
  const cleanSizes = normalizeSizesPayload(input.availableSizes);
  if (cleanSizes.length > 0) {
    payload.availableSizes = cleanSizes;
  }
  if (input.sizeGuide && input.sizeGuide.trim()) {
    payload.sizeGuide = input.sizeGuide.trim().slice(0, 300);
  }
  return payload;
}

export function subscribePublicStoreProducts(
  storeId: string,
  onData: (products: StoreProduct[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'products'),
    where('isActive', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as StoreProduct));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `stores/${storeId}/products`);
    }
  );
}

export function subscribeOwnerStoreProducts(
  storeId: string,
  ownerUid: string,
  onData: (products: StoreProduct[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'products'),
    where('ownerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as StoreProduct));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `stores/${storeId}/products`);
    }
  );
}

export async function saveStoreProduct(
  storeId: string,
  ownerUid: string,
  input: StoreProductInput,
  existingProduct?: StoreProduct
): Promise<void> {
  const productId = existingProduct?.id || input.id || makeSafeDocId('prod');
  const path = `stores/${storeId}/products/${productId}`;
  try {
    const productRef = doc(db, 'stores', storeId, 'products', productId);
    const preservedCreatedAt = await resolvePreservedCreatedAt(
      productRef,
      existingProduct?.createdAt
    );
    const docPayload = buildProductFirestoreDoc(
      storeId,
      ownerUid,
      productId,
      input,
      preservedCreatedAt
    );
    await setDoc(productRef, docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStoreProduct(storeId: string, productId: string): Promise<void> {
  const path = `stores/${storeId}/products/${productId}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function importStoreProductsBatch(
  storeId: string,
  ownerUid: string,
  items: StoreProductInput[]
): Promise<number> {
  const path = `stores/${storeId}/products`;
  const cleanItems = items.filter((item) => item.name && item.name.trim().length > 0);
  if (cleanItems.length === 0) return 0;

  try {
    let imported = 0;
    // Chunk into batches of 400 to respect Firestore 500-op batch limit
    for (let i = 0; i < cleanItems.length; i += 400) {
      const chunk = cleanItems.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const productId = makeSafeDocId('imp');
        const ref = doc(db, 'stores', storeId, 'products', productId);
        batch.set(ref, buildProductFirestoreDoc(storeId, ownerUid, productId, item));
        imported += 1;
      }
      await batch.commit();
    }
    return imported;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface PortableProductRecord {
  nombre: string;
  descripcion: string;
  precioUSD: number;
  calificacionEstrellas: number;
  foto: string;
  fotos?: string[];
  categoria?: string;
  sku?: string;
  stock: number;
  costoUSD?: number;
  unidad?: string;
  tallas?: string[];
  guiaTallas?: string;
}

export function exportProductsToJSON(store: StoreTenant, products: StoreProduct[]): void {
  const records: PortableProductRecord[] = products.map((p) => {
    const imgs = getProductImages(p);
    return {
      nombre: p.name,
      descripcion: p.description,
      precioUSD: p.priceUSD,
      calificacionEstrellas: p.rating,
      foto: imgs[0] || '',
      fotos: imgs,
      categoria: p.category || 'General',
      sku: p.sku || '',
      stock: p.stock,
      costoUSD: p.costUSD ?? 0,
      unidad: p.unit || 'und',
      tallas: p.availableSizes || [],
      guiaTallas: p.sizeGuide || '',
    };
  });
  const blob = new Blob([JSON.stringify({ tienda: store.storeName, exportado: new Date().toISOString(), productos: records }, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bd_${store.slug}_productos.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeCsvCell(val: string | number | undefined): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportProductsToCSV(store: StoreTenant, products: StoreProduct[]): void {
  const headers = [
    'nombre',
    'descripcion',
    'precioUSD',
    'calificacionEstrellas',
    'foto',
    'fotos',
    'categoria',
    'sku',
    'stock',
    'costoUSD',
    'unidad',
    'tallas',
    'guiaTallas',
  ];
  const rows = products.map((p) => {
    const imgs = getProductImages(p);
    return [
      escapeCsvCell(p.name),
      escapeCsvCell(p.description),
      escapeCsvCell(p.priceUSD),
      escapeCsvCell(p.rating),
      escapeCsvCell(imgs[0] || ''),
      escapeCsvCell(imgs.join(' | ')),
      escapeCsvCell(p.category || 'General'),
      escapeCsvCell(p.sku || ''),
      escapeCsvCell(p.stock),
      escapeCsvCell(p.costUSD ?? 0),
      escapeCsvCell(p.unit || 'und'),
      escapeCsvCell((p.availableSizes || []).join(' | ')),
      escapeCsvCell(p.sizeGuide || ''),
    ].join(',');
  });
  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bd_${store.slug}_productos.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current);
      current = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(current);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.length > 0 || row.length > 0) {
    row.push(current);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

export function parseImportedDatabaseFile(
  rawText: string,
  fileName: string
): StoreProductInput[] {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  if (fileName.toLowerCase().endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const list: Record<string, unknown>[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.productos)
        ? parsed.productos
        : Array.isArray(parsed.products)
          ? parsed.products
          : [];
    return list
      .map((item) => {
        const imgs = normalizeProductImagesPayload(
          item.foto || item.imageUrl || item.imagen || item.image || '',
          item.fotos ?? item.imageUrls ?? item.images
        );
        return {
          name: String(item.nombre || item.name || item.producto || '').trim(),
          description: String(item.descripcion || item.description || 'Producto importado').trim(),
          priceUSD: Number(item.precioUSD ?? item.precio ?? item.priceUSD ?? item.price ?? 0) || 0,
          costUSD:
            item.costoUSD !== undefined || item.costUSD !== undefined
              ? Number(item.costoUSD ?? item.costUSD) || 0
              : undefined,
          rating: Math.max(
            1,
            Math.min(5, Number(item.calificacionEstrellas ?? item.calificacion ?? item.rating ?? item.estrellas ?? 5) || 5)
          ),
          imageUrl: imgs[0] || '',
          imageUrls: imgs.length > 0 ? imgs : undefined,
          category: String(item.categoria || item.category || 'General').trim(),
          sku: String(item.sku || '').trim(),
          stock: Number(item.stock ?? item.cantidad ?? 10) || 0,
          unit: String(item.unidad || item.unit || 'und').trim(),
          availableSizes: normalizeSizesPayload(item.tallas ?? item.availableSizes ?? item.sizes),
          sizeGuide: String(item.guiaTallas || item.sizeGuide || '').trim() || undefined,
          isActive: true,
        };
      })
      .filter((p) => p.name.length > 0);
  }

  // CSV Parser
  const matrix = parseCsvLines(trimmed);
  if (matrix.length < 2) return [];
  const headerRow = matrix[0].map((h) => h.trim().toLowerCase());
  const idx = (candidates: string[]) =>
    headerRow.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const iName = idx(['nombre', 'name', 'producto', 'title']);
  const iDesc = idx(['descripcion', 'description', 'detalle']);
  const iPrice = idx(['preciousd', 'precio', 'priceusd', 'price']);
  const iRating = idx(['calificacionestrellas', 'calificacion', 'rating', 'estrellas']);
  const iPhotos = idx(['fotos', 'imageurls', 'images', 'galeria']);
  const iPhoto = idx(['foto', 'imageurl', 'imagen', 'image', 'url']);
  const iCat = idx(['categoria', 'category']);
  const iSku = idx(['sku', 'codigo']);
  const iStock = idx(['stock', 'cantidad', 'existencia']);
  const iCost = idx(['costousd', 'costo', 'costusd']);
  const iUnit = idx(['unidad', 'unit']);
  const iSizes = idx(['tallas', 'talla', 'availablesizes', 'sizes', 'size']);
  const iSizeGuide = idx(['guiatallas', 'sizeguide', 'guia']);

  return matrix
    .slice(1)
    .map((cols) => {
      const get = (colIndex: number) => (colIndex >= 0 && colIndex < cols.length ? cols[colIndex].trim() : '');
      const name = get(iName >= 0 ? iName : 0);
      const imgs = normalizeProductImagesPayload(
        get(iPhoto >= 0 ? iPhoto : 4),
        iPhotos >= 0 ? get(iPhotos) : undefined
      );
      return {
        name,
        description: get(iDesc >= 0 ? iDesc : 1) || 'Producto importado',
        priceUSD: Number(get(iPrice >= 0 ? iPrice : 2).replace(',', '.')) || 0,
        rating: Math.max(1, Math.min(5, Number(get(iRating >= 0 ? iRating : 3).replace(',', '.')) || 5)),
        imageUrl: imgs[0] || '',
        imageUrls: imgs.length > 0 ? imgs : undefined,
        category: get(iCat) || 'General',
        sku: get(iSku) || '',
        stock: Number(get(iStock)) || 10,
        costUSD: iCost >= 0 ? Number(get(iCost).replace(',', '.')) || 0 : undefined,
        unit: get(iUnit) || 'und',
        availableSizes: normalizeSizesPayload(get(iSizes)),
        sizeGuide: get(iSizeGuide) || undefined,
        isActive: true,
      };
    })
    .filter((p) => p.name.length > 0);
}

// -----------------------------------------------------------------------------
// Per-Store Orders & Sales Ledger
// -----------------------------------------------------------------------------

export async function createStoreOrderInCloud(
  user: User,
  store: StoreTenant,
  orderInput: Omit<StoreOrder, 'id' | 'storeId' | 'storeOwnerUid' | 'customerUid' | 'status' | 'createdAt' | 'updatedAt'>,
  cartItems: StoreCartItem[] = [],
  options?: {
    initialStatus?: 'pending' | 'confirmed' | 'completed';
    deductStockImmediately?: boolean;
  }
): Promise<StoreOrder> {
  const orderId = makeSafeDocId('ord');
  const path = `stores/${store.id}/orders/${orderId}`;
  const isOwnerCreated = user.uid === store.ownerUid;
  const requestedStatus =
    isOwnerCreated && options?.initialStatus ? options.initialStatus : 'pending';
  const deductNow = Boolean(
    isOwnerCreated && options?.deductStockImmediately && cartItems.length > 0
  );

  const itemsCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const estimatedCostUSD = Number(
    cartItems
      .reduce((acc, item) => acc + (item.product.costUSD || 0) * item.quantity, 0)
      .toFixed(2)
  );
  const estimatedProfitUSD = Number(
    (Math.max(0, Number(orderInput.subtotalUSD) || 0) - estimatedCostUSD).toFixed(2)
  );

  const payload: Record<string, unknown> = {
    id: orderId,
    storeId: store.id,
    storeOwnerUid: store.ownerUid,
    customerUid: user.uid,
    invoiceNumber: orderInput.invoiceNumber.trim().slice(0, 40),
    customerName: orderInput.customerName.trim().slice(0, 100),
    customerPhone: orderInput.customerPhone.trim().slice(0, 25),
    shippingType: orderInput.shippingType,
    shippingFeeUSD: Math.max(0, Number(orderInput.shippingFeeUSD) || 0),
    paymentMethod: orderInput.paymentMethod.trim().slice(0, 60),
    subtotalUSD: Math.max(0, Number(orderInput.subtotalUSD) || 0),
    totalUSD: Math.max(0, Number(orderInput.totalUSD) || 0),
    totalBs: Math.max(0, Number(orderInput.totalBs) || 0),
    exchangeRate: Math.max(0.01, Number(orderInput.exchangeRate) || 1),
    itemsSummary: orderInput.itemsSummary.trim().slice(0, 2000),
    saleChannel: orderInput.saleChannel || (isOwnerCreated ? 'Venta Directa Tienda' : 'Carrito Web'),
    stockDeducted: deductNow,
    status: requestedStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (itemsCount > 0) {
    payload.itemsCount = itemsCount;
    payload.estimatedCostUSD = estimatedCostUSD;
    payload.estimatedProfitUSD = estimatedProfitUSD;
  }

  if (orderInput.customerRif && orderInput.customerRif.trim()) {
    payload.customerRif = orderInput.customerRif.trim().slice(0, 30);
  }
  if (orderInput.customerEmail && orderInput.customerEmail.trim()) {
    payload.customerEmail = orderInput.customerEmail.trim().slice(0, 160);
  }
  if (orderInput.shippingDetails && orderInput.shippingDetails.trim()) {
    payload.shippingDetails = orderInput.shippingDetails.trim().slice(0, 300);
  }
  if (orderInput.promoCouponCode && orderInput.promoCouponCode.trim()) {
    payload.promoCouponCode = orderInput.promoCouponCode.trim().toUpperCase().slice(0, 40);
  }
  if (
    typeof orderInput.promoDiscountUSD === 'number' &&
    !Number.isNaN(orderInput.promoDiscountUSD) &&
    orderInput.promoDiscountUSD > 0
  ) {
    payload.promoDiscountUSD = Number(orderInput.promoDiscountUSD.toFixed(2));
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', store.id, 'orders', orderId), payload);

    const stockDeductionsByProduct = new Map<string, { baseStock: number; qty: number }>();

    cartItems.forEach((item, idx) => {
      const itemId = makeSafeDocId(`item${idx}`);
      const itemQty = Math.max(1, Math.floor(item.quantity));
      const effectivePrice = getEffectiveStoreProductPrice(item.product, itemQty).unitPriceUSD;
      const itemPayload: Record<string, unknown> = {
        id: itemId,
        orderId,
        storeId: store.id,
        storeOwnerUid: store.ownerUid,
        customerUid: user.uid,
        productId: item.product.id,
        productName: (item.product.name || 'Producto').trim().slice(0, 140),
        quantity: itemQty,
        unitPriceUSD: effectivePrice,
        subtotalUSD: Number((effectivePrice * itemQty).toFixed(2)),
      };
      if (item.product.sku && item.product.sku.trim()) {
        itemPayload.sku = item.product.sku.trim().slice(0, 60);
      }
      if (item.product.unit && item.product.unit.trim()) {
        itemPayload.unit = item.product.unit.trim().slice(0, 30);
      }
      if (item.selectedSize && item.selectedSize.trim()) {
        itemPayload.selectedSize = item.selectedSize.trim().slice(0, 40);
      }
      if (typeof item.product.costUSD === 'number' && !Number.isNaN(item.product.costUSD)) {
        itemPayload.unitCostUSD = Math.max(0, Number(item.product.costUSD));
      }

      batch.set(doc(db, 'stores', store.id, 'orders', orderId, 'items', itemId), itemPayload);

      if (deductNow) {
        const existing = stockDeductionsByProduct.get(item.product.id);
        stockDeductionsByProduct.set(item.product.id, {
          baseStock: existing ? existing.baseStock : (Number(item.product.stock) || 0),
          qty: (existing ? existing.qty : 0) + itemQty,
        });
      }
    });

    if (deductNow) {
      stockDeductionsByProduct.forEach(({ baseStock, qty }, prodId) => {
        const nextStock = Math.max(0, baseStock - qty);
        batch.update(doc(db, 'stores', store.id, 'products', prodId), {
          stock: nextStock,
          updatedAt: serverTimestamp(),
        });
      });
    }

    await batch.commit();
    return {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as StoreOrder;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeOwnerStoreOrders(
  storeId: string,
  ownerUid: string,
  onData: (orders: StoreOrder[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'orders'),
    where('storeOwnerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreOrder);
      list.sort((a, b) => b.invoiceNumber.localeCompare(a.invoiceNumber));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `stores/${storeId}/orders`);
    }
  );
}

export async function fetchStoreOrderItems(
  storeId: string,
  order: StoreOrder,
  requesterUid: string
): Promise<StoreOrderItem[]> {
  try {
    const field = requesterUid === order.storeOwnerUid ? 'storeOwnerUid' : 'customerUid';
    const q = query(collection(db, 'stores', storeId, 'orders', order.id, 'items'), where(field, '==', requesterUid));
    const snap = await getDocs(q);
    if (!snap.empty) {
      return snap.docs.map((d) => d.data() as StoreOrderItem);
    }
  } catch (err) {
    console.warn('Cargando detalle desde resumen de orden:', err);
  }

  // Graceful fallback for legacy orders without items subcollection
  return parseOrderItemsFallback(order);
}

export function parseOrderItemsFallback(order: StoreOrder): StoreOrderItem[] {
  const parts = order.itemsSummary
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);

  return parts.map((segment, idx) => {
    const match = segment.match(/^(\d+)x\s+(.+?)\s*\(\$([0-9.]+)\)$/i);
    if (match) {
      const quantity = Math.max(1, Number(match[1]) || 1);
      const rawName = match[2].trim();
      const sizeMatch = rawName.match(/\s*\[Talla:\s*([^\]]+)\]\s*$/i);
      const selectedSize = sizeMatch ? sizeMatch[1].trim() : undefined;
      const productName = sizeMatch ? rawName.replace(sizeMatch[0], '').trim() : rawName;
      const lineTotal = Math.max(0, Number(match[3]) || 0);
      return {
        id: `legacy-${idx}`,
        orderId: order.id,
        storeId: order.storeId,
        storeOwnerUid: order.storeOwnerUid,
        customerUid: order.customerUid,
        productId: `legacy-${idx}`,
        productName,
        ...(selectedSize ? { selectedSize } : {}),
        unit: 'und',
        quantity,
        unitPriceUSD: Number((lineTotal / quantity).toFixed(2)),
        subtotalUSD: lineTotal,
      };
    }
    return {
      id: `legacy-${idx}`,
      orderId: order.id,
      storeId: order.storeId,
      storeOwnerUid: order.storeOwnerUid,
      customerUid: order.customerUid,
      productId: `legacy-${idx}`,
      productName: segment,
      unit: 'und',
      quantity: 1,
      unitPriceUSD: order.subtotalUSD,
      subtotalUSD: order.subtotalUSD,
    };
  });
}

export async function updateStoreOrderStatus(
  storeId: string,
  order: StoreOrder,
  status: StoreOrder['status'],
  ownerProducts: StoreProduct[] = []
): Promise<boolean> {
  const path = `stores/${storeId}/orders/${order.id}`;
  const shouldDeductStock =
    !order.stockDeducted &&
    (status === 'confirmed' || status === 'shipped' || status === 'completed');

  try {
    const batch = writeBatch(db);
    let didDeduct = Boolean(order.stockDeducted);

    if (shouldDeductStock) {
      const items = await fetchStoreOrderItems(storeId, order, order.storeOwnerUid);
      const qtyByProduct = new Map<string, number>();
      items.forEach((item) => {
        qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + Math.max(1, item.quantity));
      });
      qtyByProduct.forEach((totalQty, prodId) => {
        const matchedProd = ownerProducts.find((p) => p.id === prodId);
        if (matchedProd) {
          const nextStock = Math.max(0, (Number(matchedProd.stock) || 0) - totalQty);
          batch.update(doc(db, 'stores', storeId, 'products', matchedProd.id), {
            stock: nextStock,
            updatedAt: serverTimestamp(),
          });
        }
      });
      didDeduct = true;
    }

    batch.update(doc(db, 'stores', storeId, 'orders', order.id), {
      status,
      stockDeducted: didDeduct,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return didDeduct && !order.stockDeducted;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateStoreOrderLogistics(
  storeId: string,
  order: StoreOrder,
  logistics: {
    status?: StoreOrder['status'];
    shippingCarrier?: string;
    trackingNumber?: string;
    shippingNotes?: string;
    dispatchedAt?: string;
  },
  ownerProducts: StoreProduct[] = []
): Promise<boolean> {
  const path = `stores/${storeId}/orders/${order.id}`;
  const nextStatus = logistics.status || order.status;
  const shouldDeductStock =
    !order.stockDeducted &&
    (nextStatus === 'confirmed' || nextStatus === 'shipped' || nextStatus === 'completed');

  try {
    const batch = writeBatch(db);
    let didDeduct = Boolean(order.stockDeducted);

    if (shouldDeductStock) {
      const items = await fetchStoreOrderItems(storeId, order, order.storeOwnerUid);
      const qtyByProduct = new Map<string, number>();
      items.forEach((item) => {
        qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + Math.max(1, item.quantity));
      });
      qtyByProduct.forEach((totalQty, prodId) => {
        const matchedProd = ownerProducts.find((p) => p.id === prodId);
        if (matchedProd) {
          const nextStock = Math.max(0, (Number(matchedProd.stock) || 0) - totalQty);
          batch.update(doc(db, 'stores', storeId, 'products', matchedProd.id), {
            stock: nextStock,
            updatedAt: serverTimestamp(),
          });
        }
      });
      didDeduct = true;
    }

    const orderUpdates: Record<string, unknown> = {
      status: nextStatus,
      stockDeducted: didDeduct,
      updatedAt: serverTimestamp(),
    };
    if (typeof logistics.shippingCarrier === 'string') {
      orderUpdates.shippingCarrier = logistics.shippingCarrier.trim().slice(0, 60);
    }
    if (typeof logistics.trackingNumber === 'string') {
      orderUpdates.trackingNumber = logistics.trackingNumber.trim().slice(0, 80);
    }
    if (typeof logistics.shippingNotes === 'string') {
      orderUpdates.shippingNotes = logistics.shippingNotes.trim().slice(0, 300);
    }
    if (typeof logistics.dispatchedAt === 'string') {
      orderUpdates.dispatchedAt = logistics.dispatchedAt.trim().slice(0, 40);
    } else if (nextStatus === 'shipped' && !order.dispatchedAt) {
      orderUpdates.dispatchedAt = new Date().toISOString();
    }

    batch.update(doc(db, 'stores', storeId, 'orders', order.id), orderUpdates);
    await batch.commit();
    return didDeduct && !order.stockDeducted;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function exportStoreSalesToCSV(store: StoreTenant, orders: StoreOrder[]): void {
  const headers = [
    'factura',
    'canal',
    'estado',
    'cliente',
    'ci_rif',
    'telefono',
    'entrega',
    'metodo_pago',
    'productos',
    'subtotal_usd',
    'envio_usd',
    'total_usd',
    'total_bs',
    'costo_estimado_usd',
    'ganancia_estimada_usd',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const rows = orders.map((o) =>
    [
      esc(o.invoiceNumber),
      esc(o.saleChannel || 'Carrito Web'),
      esc(o.status),
      esc(o.customerName),
      esc(o.customerRif || ''),
      esc(o.customerPhone),
      esc(o.shippingType),
      esc(o.paymentMethod),
      esc(o.itemsSummary),
      esc(o.subtotalUSD.toFixed(2)),
      esc(o.shippingFeeUSD.toFixed(2)),
      esc(o.totalUSD.toFixed(2)),
      esc(o.totalBs.toFixed(2)),
      esc((o.estimatedCostUSD ?? 0).toFixed(2)),
      esc((o.estimatedProfitUSD ?? o.subtotalUSD).toFixed(2)),
    ].join(',')
  );

  const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  saveBlobResilient(
    blob,
    `ventas_${store.slug}_${getCaracasDateString()}.csv`,
    'text/csv;charset=utf-8'
  );
}

export async function fetchStoreByIdOrSlug(slugOrId: string): Promise<StoreTenant | null> {
  const rawClean = (slugOrId || '').trim();
  if (!rawClean) return null;

  if (/^[a-zA-Z0-9_-]{1,128}$/.test(rawClean)) {
    try {
      const direct = await getDoc(doc(db, 'stores', rawClean));
      if (direct.exists()) return direct.data() as StoreTenant;
    } catch {
      // Fall through to public slug query if direct ID lookup is denied or not an ID
    }
  }

  const normalizedSlug = normalizeStoreSubdomainSlug(rawClean.replace(/^@+/, ''));
  if (!normalizedSlug) return null;

  try {
    const q = query(
      collection(db, 'stores'),
      where('slug', '==', normalizedSlug),
      where('status', '==', 'active')
    );
    const snap = await getDocs(q);
    if (!snap.empty) return snap.docs[0].data() as StoreTenant;

    // If owner is signed in, allow previewing their store by slug even while pending activation
    const currentUid = auth.currentUser?.uid;
    if (currentUid) {
      const ownerQ = query(
        collection(db, 'stores'),
        where('slug', '==', normalizedSlug),
        where('ownerUid', '==', currentUid)
      );
      const ownerSnap = await getDocs(ownerQ);
      if (!ownerSnap.empty) return ownerSnap.docs[0].data() as StoreTenant;
    }
  } catch (error) {
    console.warn('Error resolviendo tienda por slug:', error);
  }

  // Fallback to server-side cached active store resolution endpoint
  if (typeof window !== 'undefined') {
    try {
      const resp = await fetch(
        `/api/stores/resolve?slug=${encodeURIComponent(normalizedSlug)}`,
        { signal: AbortSignal.timeout(3000) }
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          found?: boolean;
          store?: StoreTenant | null;
        };
        if (json.found && json.store) {
          return json.store;
        }
      }
    } catch {
      // ignore network fallback error
    }
  }

  return null;
}

// -----------------------------------------------------------------------------
// Referrals, Coupons, Admin Email Broadcasts & Store Owner Inbox
// -----------------------------------------------------------------------------

export function subscribeOwnerReferrals(
  ownerUid: string,
  onData: (referrals: StoreReferral[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'referrals'),
    where('referrerOwnerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as StoreReferral));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'referrals');
    }
  );
}

export function subscribeOwnerCoupons(
  ownerUid: string,
  onData: (coupons: ReferralCoupon[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'coupons'),
    where('ownerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ReferralCoupon));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'coupons');
    }
  );
}

export function subscribeAllReferralsForAdmin(
  onData: (referrals: StoreReferral[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'referrals'),
    (snap) => {
      onData(snap.docs.map((d) => d.data() as StoreReferral));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'referrals');
    }
  );
}

export function subscribeAllCouponsForAdmin(
  onData: (coupons: ReferralCoupon[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'coupons'),
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ReferralCoupon));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'coupons');
    }
  );
}

export function subscribeStoreInbox(
  storeId: string,
  ownerUid: string,
  onData: (messages: StoreInboxMessage[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'inbox'),
    where('storeOwnerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreInboxMessage);
      list.sort((a, b) => (b.id > a.id ? 1 : -1));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `stores/${storeId}/inbox`);
    }
  );
}

export async function markStoreInboxMessageRead(
  storeId: string,
  messageId: string
): Promise<void> {
  const path = `stores/${storeId}/inbox/${messageId}`;
  try {
    await updateDoc(doc(db, 'stores', storeId, 'inbox', messageId), {
      isRead: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeAdminEmails(
  onData: (emails: AdminEmailDispatch[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'adminEmails'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as AdminEmailDispatch);
      list.sort((a, b) => (b.id > a.id ? 1 : -1));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'adminEmails');
    }
  );
}

export async function fetchStoreOwnerEmailsForAdmin(
  stores: StoreTenant[],
  payments: SubscriptionPayment[]
): Promise<Record<string, string>> {
  const emailMap: Record<string, string> = {};

  payments.forEach((p) => {
    if (p.ownerEmail && p.storeId && !emailMap[p.storeId]) {
      emailMap[p.storeId] = p.ownerEmail;
    }
  });

  await Promise.allSettled(
    stores.map(async (store) => {
      if (emailMap[store.id]) return;
      try {
        const snap = await getDoc(doc(db, 'stores', store.id, 'private', 'account'));
        if (snap.exists()) {
          const data = snap.data() as { ownerEmail?: string };
          if (data.ownerEmail) {
            emailMap[store.id] = data.ownerEmail;
          }
        }
      } catch {
        // Fallback already checked from payments
      }
    })
  );

  return emailMap;
}

export async function sendAdminEmailsToOwners(params: {
  adminUser: User;
  mode: 'individual' | 'collective';
  targets: Array<{ store: StoreTenant; email?: string }>;
  subject: string;
  body: string;
}): Promise<{
  deliveryChannel: EmailDeliveryChannel;
  sentCount: number;
  message: string;
  emailsList: string[];
}> {
  const { adminUser, mode, targets, subject, body } = params;
  const cleanSubject = subject.trim().slice(0, 180);
  const cleanBody = body.trim().slice(0, 5000);
  if (!cleanSubject || !cleanBody || targets.length === 0) {
    throw new Error('Debes seleccionar al menos una tienda, asunto y mensaje.');
  }

  const validEmailEntries = targets
    .filter((t) => Boolean(t.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.email.trim())))
    .map((t) => ({
      email: t.email!.trim(),
      storeName: t.store.storeName,
      ownerName: t.store.registeredOwnerName,
    }));

  let deliveryChannel: EmailDeliveryChannel = 'cloud_inbox_mailto';
  let serverMessage = 'Entregado a la Bandeja Oficial de cada tienda.';

  try {
    const idToken = await adminUser.getIdToken();
    const resp = await fetch('/api/admin/send-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        mode,
        subject: cleanSubject,
        body: cleanBody,
        recipients: validEmailEntries,
      }),
    });
    if (resp.ok) {
      const rawText = await resp.text();
      let json: {
        deliveryChannel?: EmailDeliveryChannel;
        message?: string;
      } = {};
      try {
        if (rawText) json = JSON.parse(rawText);
      } catch {
        json = {};
      }
      if (json.deliveryChannel) deliveryChannel = json.deliveryChannel;
      if (json.message) serverMessage = json.message;
    }
  } catch (err) {
    console.warn('Error llamando API de correo, guardando en Bandeja Cloud:', err);
  }

  const dispatchId = makeSafeDocId('mail');
  const uniqueEmails = Array.from(new Set(validEmailEntries.map((r) => r.email)));
  const emailsSummary =
    uniqueEmails.length > 0
      ? uniqueEmails.join(', ').slice(0, 2000)
      : 'Bandeja Interna de Tienda (sin correo externo)';
  const storeNamesSummary = targets
    .map((t) => t.store.storeName)
    .join(', ')
    .slice(0, 1000);

  try {
    // 1. Log global Admin email dispatch
    await setDoc(doc(db, 'adminEmails', dispatchId), {
      id: dispatchId,
      mode,
      subject: cleanSubject,
      body: cleanBody,
      recipientCount: targets.length,
      recipientEmailsSummary: emailsSummary,
      targetStoreNames: storeNamesSummary,
      sentByEmail: adminUser.email || SUPER_ADMIN_EMAIL,
      deliveryChannel,
      createdAt: serverTimestamp(),
    });

    // 2. Deliver directly to every targeted store's official inbox in chunks of 400
    for (let i = 0; i < targets.length; i += 400) {
      const chunk = targets.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const msgId = makeSafeDocId('msg');
        batch.set(doc(db, 'stores', item.store.id, 'inbox', msgId), {
          id: msgId,
          storeId: item.store.id,
          storeOwnerUid: item.store.ownerUid,
          subject: cleanSubject,
          body: cleanBody,
          senderEmail: adminUser.email || SUPER_ADMIN_EMAIL,
          category: 'admin_email',
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return {
      deliveryChannel,
      sentCount: targets.length,
      message: serverMessage,
      emailsList: uniqueEmails,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'adminEmails');
  }
}

// -----------------------------------------------------------------------------
// Per-Store Isolated Warehouse & POS Cloud Persistence + Storefront Sync
// -----------------------------------------------------------------------------

export type WarehouseLedgerKey =
  | 'debtors'
  | 'movements'
  | 'sales'
  | 'audits'
  | 'traces'
  | 'purchases'
  | 'closings';

export interface StoreWarehouseLedgersState {
  debtors: Debtor[];
  movements: CashMovement[];
  sales: Sale[];
  audits: InventoryAuditLog[];
  traces: ProductBatchTrace[];
  purchases: PurchaseInvoice[];
  closings: CashClosingRecord[];
}

function buildWarehouseProductDoc(
  storeId: string,
  ownerUid: string,
  product: Product,
  existingCreatedAt?: unknown
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: product.id,
    storeId,
    ownerUid,
    name: (product.name || 'Producto').trim().slice(0, 140),
    category: (product.category || 'General').trim().slice(0, 60),
    sku: (product.sku || `SKU-${Date.now().toString().slice(-4)}`).trim().slice(0, 60),
    stock: Math.max(0, Number(product.stock) || 0),
    minStock: Math.max(0, Number(product.minStock) || 0),
    costUSD: Math.max(0, Number(product.costUSD) || 0),
    priceUSD: Math.max(0, Number(product.priceUSD) || 0),
    unit: (product.unit || 'Unidad').trim().slice(0, 30),
    barcode: (product.barcode || '').trim().slice(0, 80),
    createdAt: existingCreatedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const cleanImages = normalizeProductImagesPayload(product.image, product.imageUrls);
  if (cleanImages.length > 0) {
    payload.image = cleanImages[0];
    payload.imageUrls = cleanImages;
  }
  const cleanVideos = normalizeProductVideosPayload(product.videoUrl, product.videoUrls);
  if (cleanVideos.length > 0) {
    payload.videoUrl = cleanVideos[0];
    payload.videoUrls = cleanVideos;
  }
  if (product.description && product.description.trim()) {
    payload.description = product.description.trim().slice(0, 1000);
  }
  if (typeof product.rating === 'number' && !Number.isNaN(product.rating)) {
    payload.rating = Math.max(1, Math.min(5, Number(product.rating.toFixed(1))));
  }
  if (product.turnoverRate) {
    payload.turnoverRate = product.turnoverRate;
  }
  if (product.batchNumber && product.batchNumber.trim()) {
    payload.batchNumber = product.batchNumber.trim().slice(0, 60);
  }
  if (product.supplier && product.supplier.trim()) {
    payload.supplier = product.supplier.trim().slice(0, 120);
  }
  if (product.location && product.location.trim()) {
    payload.location = product.location.trim().slice(0, 60);
  }
  if (product.expirationDate && product.expirationDate.trim()) {
    payload.expirationDate = product.expirationDate.trim().slice(0, 30);
  }
  if (product.storefrontProductId && product.storefrontProductId.trim()) {
    payload.storefrontProductId = product.storefrontProductId.trim().slice(0, 128);
  }
  const cleanSizes = normalizeSizesPayload(product.availableSizes);
  if (cleanSizes.length > 0) {
    payload.availableSizes = cleanSizes;
  }
  if (product.sizeGuide && product.sizeGuide.trim()) {
    payload.sizeGuide = product.sizeGuide.trim().slice(0, 300);
  }

  return payload;
}

export function subscribeStoreWarehouseProducts(
  storeId: string,
  ownerUid: string,
  onData: (products: Product[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'warehouseProducts'),
    where('ownerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as Product);
      onData(list);
    },
    (error) => {
      console.warn(`Error leyendo warehouseProducts para ${storeId}:`, error);
    }
  );
}

export async function saveWarehouseProductInCloud(
  storeId: string,
  ownerUid: string,
  product: Product,
  existingCreatedAt?: unknown
): Promise<void> {
  const path = `stores/${storeId}/warehouseProducts/${product.id}`;
  try {
    const whRef = doc(db, 'stores', storeId, 'warehouseProducts', product.id);
    const preservedCreatedAt = await resolvePreservedCreatedAt(
      whRef,
      existingCreatedAt ?? product.createdAt
    );
    await setDoc(
      whRef,
      buildWarehouseProductDoc(storeId, ownerUid, product, preservedCreatedAt)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function importWarehouseProductsBatchInCloud(
  storeId: string,
  ownerUid: string,
  products: Product[]
): Promise<void> {
  if (products.length === 0) return;
  const path = `stores/${storeId}/warehouseProducts`;
  try {
    const existingCreatedMap = new Map<string, Timestamp>();
    const needsLookup = products.some((p) => !coerceFirestoreTimestamp(p.createdAt));
    if (needsLookup) {
      const existingSnap = await getDocs(
        query(collection(db, 'stores', storeId, 'warehouseProducts'), where('ownerUid', '==', ownerUid))
      );
      existingSnap.docs.forEach((d) => {
        const ts = coerceFirestoreTimestamp((d.data() as { createdAt?: unknown })?.createdAt);
        if (ts) existingCreatedMap.set(d.id, ts);
      });
    }

    for (let i = 0; i < products.length; i += 400) {
      const chunk = products.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const prod of chunk) {
        const preservedCreatedAt =
          coerceFirestoreTimestamp(prod.createdAt) ?? existingCreatedMap.get(prod.id);
        batch.set(
          doc(db, 'stores', storeId, 'warehouseProducts', prod.id),
          buildWarehouseProductDoc(storeId, ownerUid, prod, preservedCreatedAt)
        );
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateWarehouseAndLinkedStorefrontStock(
  storeId: string,
  product: Product,
  nextStock: number
): Promise<void> {
  const safeStock = Math.max(0, Number(nextStock) || 0);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', storeId, 'warehouseProducts', product.id), {
      stock: safeStock,
      updatedAt: serverTimestamp(),
    });
    if (product.storefrontProductId) {
      batch.update(doc(db, 'stores', storeId, 'products', product.storefrontProductId), {
        stock: safeStock,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    console.warn(`Error actualizando stock en nube (${storeId}/${product.id}):`, error);
  }
}

export function subscribeStoreWarehouseLedgers(
  storeId: string,
  ownerUid: string,
  onData: (ledgers: Partial<StoreWarehouseLedgersState>) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'warehouseLedgers'),
    where('ownerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const parsed: Partial<StoreWarehouseLedgersState> = {};
      snap.docs.forEach((docSnap) => {
        const data = docSnap.data() as { id?: WarehouseLedgerKey; entriesJson?: string };
        if (data.id && typeof data.entriesJson === 'string') {
          try {
            const arr = JSON.parse(data.entriesJson);
            if (Array.isArray(arr)) {
              parsed[data.id] = arr;
            }
          } catch {
            // ignore corrupted JSON
          }
        }
      });
      onData(parsed);
    },
    (error) => {
      console.warn(`Error leyendo warehouseLedgers para ${storeId}:`, error);
    }
  );
}

export async function saveStoreWarehouseLedgerInCloud(
  storeId: string,
  ownerUid: string,
  ledgerKey: WarehouseLedgerKey,
  entries: unknown[]
): Promise<void> {
  const path = `stores/${storeId}/warehouseLedgers/${ledgerKey}`;
  try {
    let serialized = JSON.stringify(entries);
    // Respect Firestore doc limits cleanly (cap oldest history if ledger grows very large)
    if (serialized.length > 740000) {
      serialized = JSON.stringify(entries.slice(0, Math.max(20, Math.floor(entries.length * 0.7))));
    }
    await setDoc(doc(db, 'stores', storeId, 'warehouseLedgers', ledgerKey), {
      id: ledgerKey,
      storeId,
      ownerUid,
      entriesJson: serialized.slice(0, 750000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn(`Error guardando ledger ${path} en nube:`, error);
  }
}

export async function syncWarehouseProductToStorefront(
  store: StoreTenant,
  ownerUid: string,
  product: Product,
  existingStorefrontProduct?: StoreProduct
): Promise<string> {
  const storefrontId =
    product.storefrontProductId || existingStorefrontProduct?.id || makeSafeDocId('prod');
  const path = `stores/${store.id}/products/${storefrontId}`;

  try {
    const sfRef = doc(db, 'stores', store.id, 'products', storefrontId);
    const whRef = doc(db, 'stores', store.id, 'warehouseProducts', product.id);
    const [preservedSfCreatedAt, preservedWhCreatedAt] = await Promise.all([
      resolvePreservedCreatedAt(sfRef, existingStorefrontProduct?.createdAt),
      resolvePreservedCreatedAt(whRef, product.createdAt),
    ]);

    const sfDoc = buildProductFirestoreDoc(
      store.id,
      ownerUid,
      storefrontId,
      {
        id: storefrontId,
        name: product.name,
        description:
          product.description?.trim() ||
          `${product.name} · Disponible en ${store.storeName} (${product.unit || 'und'})`,
        priceUSD: product.priceUSD,
        costUSD: product.costUSD,
        rating: product.rating ?? 5,
        imageUrl: getProductImages(product)[0],
        imageUrls: getProductImages(product),
        videoUrl: getProductVideos(product)[0],
        videoUrls: getProductVideos(product),
        category: product.category || 'General',
        sku: product.sku,
        stock: product.stock,
        minStock: product.minStock,
        unit: product.unit || 'und',
        availableSizes: product.availableSizes,
        sizeGuide: product.sizeGuide,
        isActive: true,
      },
      preservedSfCreatedAt
    );

    const batch = writeBatch(db);
    batch.set(sfRef, sfDoc);
    batch.set(
      whRef,
      buildWarehouseProductDoc(
        store.id,
        ownerUid,
        {
          ...product,
          storefrontProductId: storefrontId,
        },
        preservedWhCreatedAt
      )
    );
    await batch.commit();
    return storefrontId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncAllWarehouseProductsToStorefront(
  store: StoreTenant,
  ownerUid: string,
  warehouseProducts: Product[],
  existingStoreProducts: StoreProduct[]
): Promise<{ syncedCount: number; updatedWarehouseProducts: Product[] }> {
  if (warehouseProducts.length === 0) {
    return { syncedCount: 0, updatedWarehouseProducts: warehouseProducts };
  }

  const path = `stores/${store.id}/products`;
  try {
    const whCreatedMap = new Map<string, Timestamp>();
    const sfCreatedMap = new Map<string, Timestamp>();

    const needsWhLookup = warehouseProducts.some((p) => !coerceFirestoreTimestamp(p.createdAt));
    const needsSfLookup = warehouseProducts.some((p) => {
      const matched =
        existingStoreProducts.find((sp) => sp.id === p.storefrontProductId) ||
        (!p.storefrontProductId && p.sku
          ? existingStoreProducts.find(
              (sp) => sp.sku && sp.sku.trim().toLowerCase() === p.sku.trim().toLowerCase()
            )
          : undefined);
      return !matched || !coerceFirestoreTimestamp(matched.createdAt);
    });

    const [whSnap, sfSnap] = await Promise.all([
      needsWhLookup
        ? getDocs(
            query(
              collection(db, 'stores', store.id, 'warehouseProducts'),
              where('ownerUid', '==', ownerUid)
            )
          )
        : Promise.resolve(null),
      needsSfLookup
        ? getDocs(
            query(
              collection(db, 'stores', store.id, 'products'),
              where('ownerUid', '==', ownerUid)
            )
          )
        : Promise.resolve(null),
    ]);

    whSnap?.docs.forEach((d) => {
      const ts = coerceFirestoreTimestamp((d.data() as { createdAt?: unknown })?.createdAt);
      if (ts) whCreatedMap.set(d.id, ts);
    });
    sfSnap?.docs.forEach((d) => {
      const ts = coerceFirestoreTimestamp((d.data() as { createdAt?: unknown })?.createdAt);
      if (ts) sfCreatedMap.set(d.id, ts);
    });

    const updatedWarehouseProducts: Product[] = [];
    const pairs: Array<{
      wh: Product;
      whCreatedAt?: Timestamp;
      sfId: string;
      sfDoc: Record<string, unknown>;
    }> = [];

    for (const prod of warehouseProducts) {
      const matchedBySku =
        !prod.storefrontProductId && prod.sku
          ? existingStoreProducts.find(
              (sp) => sp.sku && sp.sku.trim().toLowerCase() === prod.sku.trim().toLowerCase()
            )
          : undefined;
      const matchedExisting =
        existingStoreProducts.find((sp) => sp.id === prod.storefrontProductId) || matchedBySku;

      const sfId = prod.storefrontProductId || matchedExisting?.id || makeSafeDocId('prod');
      const updatedWh: Product = { ...prod, storefrontProductId: sfId };
      updatedWarehouseProducts.push(updatedWh);

      const preservedSfCreatedAt =
        coerceFirestoreTimestamp(matchedExisting?.createdAt) ?? sfCreatedMap.get(sfId);
      const preservedWhCreatedAt =
        coerceFirestoreTimestamp(prod.createdAt) ?? whCreatedMap.get(prod.id);

      const sfDoc = buildProductFirestoreDoc(
        store.id,
        ownerUid,
        sfId,
        {
          id: sfId,
          name: prod.name,
          description:
            prod.description?.trim() ||
            `${prod.name} · Disponible en ${store.storeName} (${prod.unit || 'und'})`,
          priceUSD: prod.priceUSD,
          costUSD: prod.costUSD,
          rating: prod.rating ?? 5,
          imageUrl: getProductImages(prod)[0],
          imageUrls: getProductImages(prod),
          videoUrl: getProductVideos(prod)[0],
          videoUrls: getProductVideos(prod),
          category: prod.category || 'General',
          sku: prod.sku,
          stock: prod.stock,
          minStock: prod.minStock,
          unit: prod.unit || 'und',
          availableSizes: prod.availableSizes,
          sizeGuide: prod.sizeGuide,
          isActive: true,
        },
        preservedSfCreatedAt
      );

      pairs.push({ wh: updatedWh, whCreatedAt: preservedWhCreatedAt, sfId, sfDoc });
    }

    // 200 pairs = 400 writes per Firestore batch (< 500 limit)
    for (let i = 0; i < pairs.length; i += 200) {
      const chunk = pairs.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const pair of chunk) {
        batch.set(doc(db, 'stores', store.id, 'products', pair.sfId), pair.sfDoc);
        batch.set(
          doc(db, 'stores', store.id, 'warehouseProducts', pair.wh.id),
          buildWarehouseProductDoc(store.id, ownerUid, pair.wh, pair.whCreatedAt)
        );
      }
      await batch.commit();
    }
    return {
      syncedCount: pairs.length,
      updatedWarehouseProducts,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =============================================================================
// Platform YouTube Tutorial Videos (Admin Managed, Public User Guide Playback)
// =============================================================================

const PLATFORM_VIDEOS_CACHE_KEY = 'smith_platform_guide_videos_v1';

export function loadCachedPlatformGuideVideos(): PlatformGuideVideo[] {
  try {
    const raw = localStorage.getItem(PLATFORM_VIDEOS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PlatformGuideVideo[]) : [];
  } catch {
    return [];
  }
}

function saveCachedPlatformGuideVideos(videos: PlatformGuideVideo[]): void {
  try {
    localStorage.setItem(PLATFORM_VIDEOS_CACHE_KEY, JSON.stringify(videos));
  } catch {
    // ignore quota errors
  }
}

function sortPlatformGuideVideos(list: PlatformGuideVideo[]): PlatformGuideVideo[] {
  return [...list].sort((a, b) => {
    const orderDiff = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    if (orderDiff !== 0) return orderDiff;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

export function subscribeActivePlatformGuideVideos(
  onData: (videos: PlatformGuideVideo[]) => void
): Unsubscribe {
  const cached = loadCachedPlatformGuideVideos();
  if (cached.length > 0) {
    onData(sortPlatformGuideVideos(cached));
  }

  const q = query(
    collection(db, 'platformGuideVideos'),
    where('isActive', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = sortPlatformGuideVideos(
        snap.docs.map((d) => d.data() as PlatformGuideVideo)
      );
      saveCachedPlatformGuideVideos(list);
      onData(list);
    },
    (error) => {
      console.warn('Error cargando videos guía activos:', error.message);
    }
  );
}

export function subscribeAllPlatformGuideVideosForAdmin(
  onData: (videos: PlatformGuideVideo[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'platformGuideVideos'),
    (snap) => {
      const list = sortPlatformGuideVideos(
        snap.docs.map((d) => d.data() as PlatformGuideVideo)
      );
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'platformGuideVideos');
    }
  );
}

export async function savePlatformGuideVideo(
  adminUser: User,
  input: {
    id?: string;
    title: string;
    description?: string;
    youtubeUrl: string;
    audience: GuideVideoAudience;
    language: GuideVideoLanguage;
    sortOrder?: number;
    isActive: boolean;
    existingCreatedAt?: unknown;
  }
): Promise<PlatformGuideVideo> {
  const youtubeId = extractYouTubeVideoId(input.youtubeUrl);
  if (!youtubeId) {
    throw new Error(
      'Enlace o ID de YouTube no válido. Usa una URL de youtube.com/watch?v=..., youtu.be/..., Shorts o un ID de 11 caracteres.'
    );
  }

  const cleanTitle = input.title.trim().slice(0, 120);
  if (cleanTitle.length < 2) {
    throw new Error('El título del video debe tener al menos 2 caracteres.');
  }

  const docId = input.id && /^[a-zA-Z0-9_-]+$/.test(input.id)
    ? input.id
    : makeSafeDocId('vid');
  const path = `platformGuideVideos/${docId}`;
  const cleanUrl = input.youtubeUrl.trim().slice(0, 300);
  const cleanDesc = (input.description || '').trim().slice(0, 400);
  const cleanOrder = Math.max(0, Math.min(9999, Math.round(Number(input.sortOrder) || 0)));
  const createdByEmail = (adminUser.email || SUPER_ADMIN_EMAIL).trim().slice(0, 160);

  try {
    const videoRef = doc(db, 'platformGuideVideos', docId);
    const preservedCreatedAt = await resolvePreservedCreatedAt(videoRef, input.existingCreatedAt);

    const payload: Record<string, unknown> = {
      id: docId,
      title: cleanTitle,
      youtubeUrl: cleanUrl.length >= 8 ? cleanUrl : `https://www.youtube.com/watch?v=${youtubeId}`,
      youtubeId,
      audience: input.audience,
      language: input.language,
      sortOrder: cleanOrder,
      isActive: Boolean(input.isActive),
      createdByEmail,
      createdAt: preservedCreatedAt,
      updatedAt: serverTimestamp(),
    };

    if (cleanDesc) {
      payload.description = cleanDesc;
    }

    await setDoc(videoRef, payload);
    return {
      ...(payload as unknown as PlatformGuideVideo),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function togglePlatformGuideVideoActive(
  video: PlatformGuideVideo
): Promise<void> {
  const path = `platformGuideVideos/${video.id}`;
  try {
    await updateDoc(doc(db, 'platformGuideVideos', video.id), {
      isActive: !video.isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePlatformGuideVideo(videoId: string): Promise<void> {
  const path = `platformGuideVideos/${videoId}`;
  try {
    await deleteDoc(doc(db, 'platformGuideVideos', videoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

