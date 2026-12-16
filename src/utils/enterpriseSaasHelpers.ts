import {
  PlanTierDefinition,
  StorePlanTier,
  StoreProduct,
  StorePromoCoupon,
  StoreTeamRole,
  StoreTenant,
} from '../types';

export const PLAN_TIERS: Record<StorePlanTier, PlanTierDefinition> = {
  starter: {
    tier: 'starter',
    labelEs: 'Starter Emprendedor',
    labelEn: 'Starter Plan',
    labelZh: '入门版 Starter',
    monthlyPriceUSD: 15,
    maxProducts: 60,
    maxBranches: 1,
    maxTeamMembers: 2,
    customDomainAllowed: false,
    webhooksAllowed: false,
  },
  pro: {
    tier: 'pro',
    labelEs: 'Pro Multi-Tienda',
    labelEn: 'Pro Multi-Store',
    labelZh: '专业版 Pro',
    monthlyPriceUSD: 25,
    maxProducts: 500,
    maxBranches: 5,
    maxTeamMembers: 8,
    customDomainAllowed: true,
    webhooksAllowed: true,
  },
  enterprise: {
    tier: 'enterprise',
    labelEs: 'Enterprise Corporativo',
    labelEn: 'Enterprise Corporate',
    labelZh: '企业版 Enterprise',
    monthlyPriceUSD: 59,
    maxProducts: 5000,
    maxBranches: 50,
    maxTeamMembers: 50,
    customDomainAllowed: true,
    webhooksAllowed: true,
  },
};

export function normalizeStorePlanTier(tier?: string | null): StorePlanTier {
  if (tier === 'starter' || tier === 'pro' || tier === 'enterprise') {
    return tier;
  }
  return 'pro';
}

export function getPlanTierDefinition(
  tier?: StorePlanTier | string | null,
  customPrices?: { starterPriceUSD?: number; proPriceUSD?: number; enterprisePriceUSD?: number }
): PlanTierDefinition {
  const normalized = normalizeStorePlanTier(tier);
  const base = PLAN_TIERS[normalized];
  const priceOverride =
    normalized === 'starter'
      ? customPrices?.starterPriceUSD
      : normalized === 'pro'
        ? customPrices?.proPriceUSD
        : customPrices?.enterprisePriceUSD;

  return {
    ...base,
    monthlyPriceUSD:
      typeof priceOverride === 'number' && Number.isFinite(priceOverride) && priceOverride > 0
        ? priceOverride
        : base.monthlyPriceUSD,
  };
}

export interface RolePermissions {
  role: StoreTeamRole;
  labelEs: string;
  canManageCatalog: boolean;
  canManageOrders: boolean;
  canOperatePos: boolean;
  canManageWarehouse: boolean;
  canViewAccounting: boolean;
  canManageTeam: boolean;
  canManageBilling: boolean;
  canManageIntegrations: boolean;
  canManageBranches: boolean;
  canManagePromos: boolean;
}

const ROLE_PERMISSION_MAP: Record<StoreTeamRole, RolePermissions> = {
  owner: {
    role: 'owner',
    labelEs: 'Propietario',
    canManageCatalog: true,
    canManageOrders: true,
    canOperatePos: true,
    canManageWarehouse: true,
    canViewAccounting: true,
    canManageTeam: true,
    canManageBilling: true,
    canManageIntegrations: true,
    canManageBranches: true,
    canManagePromos: true,
  },
  manager: {
    role: 'manager',
    labelEs: 'Gerente Operativo',
    canManageCatalog: true,
    canManageOrders: true,
    canOperatePos: true,
    canManageWarehouse: true,
    canViewAccounting: true,
    canManageTeam: false,
    canManageBilling: false,
    canManageIntegrations: true,
    canManageBranches: true,
    canManagePromos: true,
  },
  cashier: {
    role: 'cashier',
    labelEs: 'Cajero / Ventas POS',
    canManageCatalog: false,
    canManageOrders: true,
    canOperatePos: true,
    canManageWarehouse: false,
    canViewAccounting: false,
    canManageTeam: false,
    canManageBilling: false,
    canManageIntegrations: false,
    canManageBranches: false,
    canManagePromos: false,
  },
  warehouse: {
    role: 'warehouse',
    labelEs: 'Almacén e Inventario',
    canManageCatalog: true,
    canManageOrders: false,
    canOperatePos: false,
    canManageWarehouse: true,
    canViewAccounting: false,
    canManageTeam: false,
    canManageBilling: false,
    canManageIntegrations: false,
    canManageBranches: true,
    canManagePromos: false,
  },
  accountant: {
    role: 'accountant',
    labelEs: 'Contador / Auditor',
    canManageCatalog: false,
    canManageOrders: false,
    canOperatePos: false,
    canManageWarehouse: false,
    canViewAccounting: true,
    canManageTeam: false,
    canManageBilling: true,
    canManageIntegrations: false,
    canManageBranches: false,
    canManagePromos: false,
  },
};

export function getRolePermissions(role?: StoreTeamRole | null): RolePermissions {
  if (role && role in ROLE_PERMISSION_MAP) {
    return ROLE_PERMISSION_MAP[role];
  }
  return ROLE_PERMISSION_MAP.owner;
}

export interface SubscriptionExpiryEvaluation {
  hasExpiration: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  daysRemaining: number | null;
  expiresAtIso: string | null;
}

export function evaluateStoreSubscriptionExpiry(
  store: Pick<StoreTenant, 'subscriptionExpiresAt' | 'status'>,
  nowMs: number = Date.now()
): SubscriptionExpiryEvaluation {
  const raw = (store.subscriptionExpiresAt || '').trim();
  if (!raw) {
    return {
      hasExpiration: false,
      isExpired: store.status === 'suspended',
      isExpiringSoon: false,
      daysRemaining: null,
      expiresAtIso: null,
    };
  }

  const parsedMs = Date.parse(raw);
  if (!Number.isFinite(parsedMs)) {
    return {
      hasExpiration: false,
      isExpired: store.status === 'suspended',
      isExpiringSoon: false,
      daysRemaining: null,
      expiresAtIso: null,
    };
  }

  const diffMs = parsedMs - nowMs;
  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  const isExpired = diffMs <= 0 || store.status === 'suspended';
  const isExpiringSoon = !isExpired && daysRemaining <= 5;

  return {
    hasExpiration: true,
    isExpired,
    isExpiringSoon,
    daysRemaining,
    expiresAtIso: new Date(parsedMs).toISOString(),
  };
}

export function checkStorePlanQuota(
  store: Pick<StoreTenant, 'planTier'>,
  counts: { products: number; branches: number; teamMembers: number }
): {
  plan: PlanTierDefinition;
  canAddProduct: boolean;
  canAddBranch: boolean;
  canAddTeamMember: boolean;
} {
  const plan = getPlanTierDefinition(store.planTier);
  return {
    plan,
    canAddProduct: counts.products < plan.maxProducts,
    canAddBranch: counts.branches < plan.maxBranches,
    canAddTeamMember: counts.teamMembers < plan.maxTeamMembers,
  };
}

export function getEffectiveStoreProductPrice(
  product: Pick<
    StoreProduct,
    'priceUSD' | 'flashOfferPriceUSD' | 'flashOfferEndsAt' | 'wholesaleMinQty' | 'wholesalePriceUSD'
  >,
  quantity: number = 1,
  nowMs: number = Date.now()
): {
  unitPriceUSD: number;
  originalPriceUSD: number;
  pricingMode: 'regular' | 'flash_offer' | 'wholesale';
  savingsPct: number;
} {
  const regular = Math.max(0, Number(product.priceUSD) || 0);
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));

  let flashActive = false;
  let flashPrice = regular;
  if (
    typeof product.flashOfferPriceUSD === 'number' &&
    Number.isFinite(product.flashOfferPriceUSD) &&
    product.flashOfferPriceUSD > 0 &&
    product.flashOfferPriceUSD < regular
  ) {
    if (!product.flashOfferEndsAt) {
      flashActive = true;
      flashPrice = product.flashOfferPriceUSD;
    } else {
      const endsMs = Date.parse(product.flashOfferEndsAt);
      if (Number.isFinite(endsMs) && endsMs > nowMs) {
        flashActive = true;
        flashPrice = product.flashOfferPriceUSD;
      }
    }
  }

  let wholesaleActive = false;
  let wholesalePrice = regular;
  if (
    typeof product.wholesaleMinQty === 'number' &&
    product.wholesaleMinQty >= 2 &&
    qty >= product.wholesaleMinQty &&
    typeof product.wholesalePriceUSD === 'number' &&
    product.wholesalePriceUSD > 0 &&
    product.wholesalePriceUSD < regular
  ) {
    wholesaleActive = true;
    wholesalePrice = product.wholesalePriceUSD;
  }

  if (flashActive && (!wholesaleActive || flashPrice <= wholesalePrice)) {
    const savingsPct = regular > 0 ? Math.round(((regular - flashPrice) / regular) * 100) : 0;
    return {
      unitPriceUSD: Number(flashPrice.toFixed(2)),
      originalPriceUSD: Number(regular.toFixed(2)),
      pricingMode: 'flash_offer',
      savingsPct,
    };
  }

  if (wholesaleActive) {
    const savingsPct = regular > 0 ? Math.round(((regular - wholesalePrice) / regular) * 100) : 0;
    return {
      unitPriceUSD: Number(wholesalePrice.toFixed(2)),
      originalPriceUSD: Number(regular.toFixed(2)),
      pricingMode: 'wholesale',
      savingsPct,
    };
  }

  return {
    unitPriceUSD: Number(regular.toFixed(2)),
    originalPriceUSD: Number(regular.toFixed(2)),
    pricingMode: 'regular',
    savingsPct: 0,
  };
}

export function calculatePromoCouponDiscount(
  coupon: StorePromoCoupon,
  subtotalUSD: number,
  nowMs: number = Date.now()
): { valid: boolean; discountUSD: number; reason?: string } {
  const cleanSubtotal = Math.max(0, Number(subtotalUSD) || 0);
  if (!coupon.isActive) {
    return { valid: false, discountUSD: 0, reason: 'Este cupón está desactivado.' };
  }
  if (coupon.usedCount >= coupon.maxUses) {
    return { valid: false, discountUSD: 0, reason: 'Este cupón alcanzó el límite máximo de usos.' };
  }
  if (coupon.expiresAt) {
    const expMs = Date.parse(coupon.expiresAt);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      return { valid: false, discountUSD: 0, reason: 'Este cupón ya expiró.' };
    }
  }
  if (cleanSubtotal < coupon.minOrderUSD) {
    return {
      valid: false,
      discountUSD: 0,
      reason: `Requiere una compra mínima de $${coupon.minOrderUSD.toFixed(2)} USD.`,
    };
  }

  let discountUSD = 0;
  if (coupon.discountType === 'percent') {
    const pct = Math.min(95, Math.max(1, Number(coupon.discountValue) || 0));
    discountUSD = Number(((cleanSubtotal * pct) / 100).toFixed(2));
  } else {
    discountUSD = Math.min(cleanSubtotal, Math.max(0, Number(coupon.discountValue) || 0));
    discountUSD = Number(discountUSD.toFixed(2));
  }

  return {
    valid: discountUSD > 0,
    discountUSD,
  };
}

export function makeTeamMembershipDocId(storeId: string, email: string): string {
  const normEmail = email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
  return `${storeId}__${normEmail}`;
}
