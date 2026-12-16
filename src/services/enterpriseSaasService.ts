import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { saveBlobResilient } from '../utils/pdfExport';
import { makeSafeDocId } from './saasService';
import {
  BranchStockTransfer,
  BranchTransferStatus,
  StoreApiIntegration,
  StoreBranch,
  StoreProduct,
  StoreProductReview,
  StorePromoCoupon,
  StoreTeamMember,
  StoreTeamRole,
  StoreTeamStatus,
  StoreTenant,
  StoreWebhookEndpoint,
  StoreWebhookEvent,
  TeamMembershipLookup,
  UserWishlistItem,
} from '../types';
import {
  calculatePromoCouponDiscount,
  checkStorePlanQuota,
  evaluateStoreSubscriptionExpiry,
  getEffectiveStoreProductPrice,
  getPlanTierDefinition,
  getRolePermissions,
  makeTeamMembershipDocId,
  normalizeStorePlanTier,
  PLAN_TIERS,
} from '../utils/enterpriseSaasHelpers';

export {
  calculatePromoCouponDiscount,
  checkStorePlanQuota,
  evaluateStoreSubscriptionExpiry,
  getEffectiveStoreProductPrice,
  getPlanTierDefinition,
  getRolePermissions,
  makeTeamMembershipDocId,
  normalizeStorePlanTier,
  PLAN_TIERS,
};

// -----------------------------------------------------------------------------
// 1. Multi-User Store Team & RBAC
// -----------------------------------------------------------------------------

export function subscribeStoreTeamMembers(
  storeId: string,
  ownerUid: string,
  onData: (members: StoreTeamMember[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'teamMemberships'),
    where('storeId', '==', storeId),
    where('storeOwnerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data() as TeamMembershipLookup;
        return {
          id: data.id,
          storeId: data.storeId,
          storeOwnerUid: data.storeOwnerUid,
          uid: data.memberUid,
          email: data.memberEmail,
          displayName: data.displayName,
          role: data.role,
          status: data.status,
          invitedByEmail: data.invitedByEmail,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        } satisfies StoreTeamMember;
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `teamMemberships/${storeId}`);
    }
  );
}

export function subscribeMyTeamMemberships(
  user: User | null | undefined,
  onData: (memberships: TeamMembershipLookup[]) => void
): Unsubscribe {
  if (!user?.emailVerified || !user.email) {
    onData([]);
    return () => {};
  }
  const cleanEmail = user.email.trim().toLowerCase();
  const q = query(collection(db, 'teamMemberships'), where('memberEmail', '==', cleanEmail));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TeamMembershipLookup)
        .filter((m) => m.status !== 'revoked');
      onData(list);
    },
    (error) => {
      console.warn('Error leyendo membresías de equipo:', error);
    }
  );
}

export async function inviteStoreTeamMember(
  actor: User,
  store: StoreTenant,
  input: { email: string; displayName: string; role: StoreTeamRole }
): Promise<TeamMembershipLookup> {
  const cleanEmail = input.email.trim().toLowerCase().slice(0, 160);
  const cleanName = input.displayName.trim().slice(0, 100);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Ingresa un correo Google válido para el colaborador.');
  }
  if (cleanName.length < 2) {
    throw new Error('Ingresa el nombre del colaborador (mínimo 2 caracteres).');
  }
  if (actor.email && cleanEmail === actor.email.toLowerCase()) {
    throw new Error('Ya eres el titular de esta tienda.');
  }

  const membershipId = makeTeamMembershipDocId(store.id, cleanEmail);
  const path = `teamMemberships/${membershipId}`;
  const placeholderUid = `pending_${Date.now().toString(36)}`;

  try {
    const ref = doc(db, 'teamMemberships', membershipId);
    const snap = await getDoc(ref);
    const existing = snap.exists() ? (snap.data() as TeamMembershipLookup) : null;

    const payload: Record<string, unknown> = {
      id: membershipId,
      storeId: store.id,
      storeName: store.storeName.trim().slice(0, 100),
      storeOwnerUid: store.ownerUid,
      memberUid: existing?.memberUid && !existing.memberUid.startsWith('pending_') ? existing.memberUid : placeholderUid,
      memberEmail: cleanEmail,
      displayName: cleanName,
      role: input.role,
      status: existing?.memberUid && !existing.memberUid.startsWith('pending_') ? 'active' : 'invited',
      invitedByEmail: (actor.email || '').toLowerCase(),
      createdAt: existing?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(ref, payload);
    if (existing?.memberUid && !existing.memberUid.startsWith('pending_')) {
      batch.set(doc(db, 'stores', store.id, 'members', existing.memberUid), {
        id: existing.memberUid,
        storeId: store.id,
        storeOwnerUid: store.ownerUid,
        uid: existing.memberUid,
        email: cleanEmail,
        displayName: cleanName,
        role: input.role,
        status: 'active',
        invitedByEmail: (actor.email || '').toLowerCase(),
        createdAt: existing.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    return {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as TeamMembershipLookup;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function claimPendingTeamMemberships(user: User): Promise<TeamMembershipLookup[]> {
  if (!user.emailVerified || !user.email) return [];
  const cleanEmail = user.email.trim().toLowerCase();
  try {
    const q = query(collection(db, 'teamMemberships'), where('memberEmail', '==', cleanEmail));
    const snap = await getDocs(q);
    if (snap.empty) return [];

    const activeList: TeamMembershipLookup[] = [];
    for (const d of snap.docs) {
      const m = d.data() as TeamMembershipLookup;
      if (m.status === 'revoked') continue;

      const memberDocRef = doc(db, 'stores', m.storeId, 'members', user.uid);
      const memberSnap = await getDoc(memberDocRef);

      if (m.status === 'invited' || !memberSnap.exists()) {
        const batch = writeBatch(db);
        if (m.status === 'invited') {
          batch.update(doc(db, 'teamMemberships', m.id), {
            memberUid: user.uid,
            status: 'active',
            displayName: (user.displayName || m.displayName || cleanEmail.split('@')[0]).slice(0, 100),
            updatedAt: serverTimestamp(),
          });
        }
        if (!memberSnap.exists()) {
          batch.set(memberDocRef, {
            id: user.uid,
            storeId: m.storeId,
            storeOwnerUid: m.storeOwnerUid,
            uid: user.uid,
            email: cleanEmail,
            displayName: (user.displayName || m.displayName || cleanEmail.split('@')[0]).slice(0, 100),
            role: m.role,
            status: 'active',
            invitedByEmail: m.invitedByEmail,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      activeList.push({ ...m, memberUid: user.uid, status: 'active' });
    }
    return activeList;
  } catch (err) {
    console.warn('Error reclamando invitaciones de equipo:', err);
    return [];
  }
}

export async function updateStoreTeamMemberRole(
  store: StoreTenant,
  member: StoreTeamMember,
  nextRole: StoreTeamRole,
  nextStatus: StoreTeamStatus = member.status
): Promise<void> {
  const path = `teamMemberships/${member.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'teamMemberships', member.id), {
      role: nextRole,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    if (member.uid && !member.uid.startsWith('pending_')) {
      const memberRef = doc(db, 'stores', store.id, 'members', member.uid);
      const snap = await getDoc(memberRef);
      if (snap.exists()) {
        batch.update(memberRef, {
          role: nextRole,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function revokeStoreTeamMember(
  store: StoreTenant,
  member: StoreTeamMember
): Promise<void> {
  const path = `teamMemberships/${member.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'teamMemberships', member.id), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
    if (member.uid && !member.uid.startsWith('pending_')) {
      const memberRef = doc(db, 'stores', store.id, 'members', member.uid);
      const snap = await getDoc(memberRef);
      if (snap.exists()) {
        batch.update(memberRef, {
          status: 'revoked',
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchAccessibleTeamStores(
  memberships: TeamMembershipLookup[]
): Promise<Array<{ store: StoreTenant; role: StoreTeamRole }>> {
  const active = memberships.filter((m) => m.status === 'active');
  if (active.length === 0) return [];
  const results: Array<{ store: StoreTenant; role: StoreTeamRole }> = [];
  for (const m of active) {
    try {
      const snap = await getDoc(doc(db, 'stores', m.storeId));
      if (snap.exists()) {
        results.push({ store: snap.data() as StoreTenant, role: m.role });
      }
    } catch {
      // ignore inaccessible store
    }
  }
  return results;
}

// -----------------------------------------------------------------------------
// 2. Physical Branches & Inter-Branch Stock Transfers
// -----------------------------------------------------------------------------

export function subscribeStoreBranches(
  storeId: string,
  onData: (branches: StoreBranch[]) => void,
  ownerOnly: boolean = true
): Unsubscribe {
  const colRef = collection(db, 'stores', storeId, 'branches');
  const q = ownerOnly ? colRef : query(colRef, where('isActive', '==', true));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreBranch);
      list.sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.name.localeCompare(b.name, 'es'));
      onData(list);
    },
    (error) => {
      console.warn(`Error leyendo sucursales de ${storeId}:`, error);
    }
  );
}

export async function saveStoreBranch(
  store: StoreTenant,
  input: {
    id?: string;
    name: string;
    code: string;
    address: string;
    phone?: string;
    managerName?: string;
    isMain: boolean;
    isActive: boolean;
  },
  existingBranch?: StoreBranch
): Promise<StoreBranch> {
  const branchId = existingBranch?.id || input.id || makeSafeDocId('br');
  const path = `stores/${store.id}/branches/${branchId}`;
  const cleanName = input.name.trim().slice(0, 100);
  const cleanCode = input.code.trim().toUpperCase().slice(0, 24) || 'SUC-01';
  const cleanAddress = input.address.trim().slice(0, 220);

  if (cleanName.length < 2 || cleanAddress.length < 2) {
    throw new Error('Completa nombre y dirección válidos para la sucursal.');
  }

  try {
    const ref = doc(db, 'stores', store.id, 'branches', branchId);
    const snap = await getDoc(ref);
    const createdAtVal = snap.exists() ? (snap.data() as StoreBranch).createdAt : serverTimestamp();
    const payload: Record<string, unknown> = {
      id: branchId,
      storeId: store.id,
      ownerUid: store.ownerUid,
      name: cleanName,
      code: cleanCode,
      address: cleanAddress,
      isMain: Boolean(input.isMain),
      isActive: Boolean(input.isActive),
      createdAt: createdAtVal || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.phone?.trim()) payload.phone = input.phone.trim().slice(0, 30);
    if (input.managerName?.trim()) payload.managerName = input.managerName.trim().slice(0, 100);

    await setDoc(ref, payload);
    return {
      ...payload,
      createdAt: existingBranch?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as StoreBranch;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStoreBranch(storeId: string, branchId: string): Promise<void> {
  const path = `stores/${storeId}/branches/${branchId}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'branches', branchId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeBranchTransfers(
  storeId: string,
  ownerUid: string,
  onData: (transfers: BranchStockTransfer[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'branchTransfers'),
    where('ownerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as BranchStockTransfer);
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `stores/${storeId}/branchTransfers`);
    }
  );
}

export async function createBranchStockTransfer(
  actor: User,
  store: StoreTenant,
  input: {
    fromBranch: StoreBranch;
    toBranch: StoreBranch;
    product: StoreProduct;
    quantity: number;
    notes?: string;
  }
): Promise<BranchStockTransfer> {
  if (input.fromBranch.id === input.toBranch.id) {
    throw new Error('Selecciona sucursales de origen y destino diferentes.');
  }
  const qty = Math.max(1, Math.floor(Number(input.quantity) || 0));
  if (qty <= 0) {
    throw new Error('La cantidad a transferir debe ser mayor a cero.');
  }

  const transferId = makeSafeDocId('trf');
  const path = `stores/${store.id}/branchTransfers/${transferId}`;
  const payload: Record<string, unknown> = {
    id: transferId,
    storeId: store.id,
    ownerUid: store.ownerUid,
    fromBranchId: input.fromBranch.id,
    fromBranchName: input.fromBranch.name.slice(0, 100),
    toBranchId: input.toBranch.id,
    toBranchName: input.toBranch.name.slice(0, 100),
    productId: input.product.id,
    productName: input.product.name.slice(0, 140),
    quantity: qty,
    status: 'pending' as BranchTransferStatus,
    createdByEmail: (actor.email || 'staff@store').toLowerCase(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.product.sku?.trim()) payload.sku = input.product.sku.trim().slice(0, 60);
  if (input.notes?.trim()) payload.notes = input.notes.trim().slice(0, 400);

  try {
    await setDoc(doc(db, 'stores', store.id, 'branchTransfers', transferId), payload);
    return {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as BranchStockTransfer;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBranchTransferStatus(
  storeId: string,
  transfer: BranchStockTransfer,
  status: BranchTransferStatus
): Promise<void> {
  const path = `stores/${storeId}/branchTransfers/${transfer.id}`;
  try {
    await updateDoc(doc(db, 'stores', storeId, 'branchTransfers', transfer.id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// 3. Buyer Promo Coupons, Product Reviews & Wishlists
// -----------------------------------------------------------------------------

export function subscribeStorePromoCoupons(
  storeId: string,
  onData: (coupons: StorePromoCoupon[]) => void,
  publicOnly: boolean = false
): Unsubscribe {
  const colRef = collection(db, 'stores', storeId, 'promoCoupons');
  const q = publicOnly ? query(colRef, where('isActive', '==', true)) : colRef;
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StorePromoCoupon);
      list.sort((a, b) => a.code.localeCompare(b.code));
      onData(list);
    },
    (error) => {
      console.warn(`Error leyendo cupones de ${storeId}:`, error);
    }
  );
}

export async function saveStorePromoCoupon(
  store: StoreTenant,
  input: {
    id?: string;
    code: string;
    title: string;
    discountType: 'percent' | 'fixed_usd';
    discountValue: number;
    minOrderUSD: number;
    maxUses: number;
    expiresAt?: string;
    isActive: boolean;
  },
  existing?: StorePromoCoupon
): Promise<StorePromoCoupon> {
  const cleanCode = input.code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '')
    .slice(0, 32);
  if (cleanCode.length < 4) {
    throw new Error('El código del cupón debe tener al menos 4 caracteres alfanuméricos.');
  }
  const cleanTitle = input.title.trim().slice(0, 100);
  if (cleanTitle.length < 2) {
    throw new Error('Ingresa un título descriptivo para el cupón.');
  }
  const val = Math.max(0.5, Number(input.discountValue) || 0);
  if (input.discountType === 'percent' && val > 95) {
    throw new Error('El descuento porcentual máximo permitido es 95%.');
  }

  const couponId = existing?.id || input.id || cleanCode;
  const path = `stores/${store.id}/promoCoupons/${couponId}`;

  try {
    const ref = doc(db, 'stores', store.id, 'promoCoupons', couponId);
    const snap = await getDoc(ref);
    const prev = snap.exists() ? (snap.data() as StorePromoCoupon) : null;

    const payload: Record<string, unknown> = {
      id: couponId,
      storeId: store.id,
      ownerUid: store.ownerUid,
      code: cleanCode,
      title: cleanTitle,
      discountType: input.discountType,
      discountValue: Number(val.toFixed(2)),
      minOrderUSD: Math.max(0, Number(input.minOrderUSD) || 0),
      maxUses: Math.max(1, Math.floor(Number(input.maxUses) || 50)),
      usedCount: prev ? prev.usedCount : 0,
      isActive: Boolean(input.isActive),
      createdAt: prev?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.expiresAt?.trim()) {
      payload.expiresAt = input.expiresAt.trim().slice(0, 40);
    }

    await setDoc(ref, payload);
    return {
      ...payload,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as StorePromoCoupon;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStorePromoCoupon(storeId: string, couponId: string): Promise<void> {
  const path = `stores/${storeId}/promoCoupons/${couponId}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'promoCoupons', couponId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function validateStorePromoCouponCode(
  storeId: string,
  code: string,
  subtotalUSD: number
): Promise<{ valid: boolean; coupon?: StorePromoCoupon; discountUSD: number; reason?: string }> {
  const cleanCode = code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '');
  if (cleanCode.length < 4) {
    return { valid: false, discountUSD: 0, reason: 'Código inválido.' };
  }

  try {
    const q = query(
      collection(db, 'stores', storeId, 'promoCoupons'),
      where('code', '==', cleanCode),
      where('isActive', '==', true)
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      return { valid: false, discountUSD: 0, reason: 'Cupón no encontrado o inactivo.' };
    }
    const coupon = snap.docs[0].data() as StorePromoCoupon;
    const calc = calculatePromoCouponDiscount(coupon, subtotalUSD);
    if (!calc.valid) {
      return { valid: false, coupon, discountUSD: 0, reason: calc.reason };
    }
    return { valid: true, coupon, discountUSD: calc.discountUSD };
  } catch {
    return { valid: false, discountUSD: 0, reason: 'No se pudo verificar el cupón.' };
  }
}

export async function incrementPromoCouponUsage(
  storeId: string,
  coupon: StorePromoCoupon
): Promise<void> {
  const path = `stores/${storeId}/promoCoupons/${coupon.id}`;
  try {
    await updateDoc(doc(db, 'stores', storeId, 'promoCoupons', coupon.id), {
      usedCount: coupon.usedCount + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn(`No se pudo incrementar uso de cupón (${path}):`, error);
  }
}

export function subscribeStoreProductReviews(
  storeId: string,
  onData: (reviews: StoreProductReview[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'stores', storeId, 'reviews'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreProductReview);
      onData(list);
    },
    (error) => {
      console.warn(`Error leyendo reseñas de ${storeId}:`, error);
    }
  );
}

export async function submitStoreProductReview(
  user: User,
  store: StoreTenant,
  product: StoreProduct,
  input: { rating: number; comment: string }
): Promise<StoreProductReview> {
  const reviewId = `${product.id}_${user.uid}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  const path = `stores/${store.id}/reviews/${reviewId}`;
  const cleanComment = input.comment.trim().slice(0, 800);
  if (cleanComment.length < 2) {
    throw new Error('Escribe un breve comentario para tu reseña.');
  }
  const rating = Math.max(1, Math.min(5, Math.round(Number(input.rating) || 5)));

  try {
    const ref = doc(db, 'stores', store.id, 'reviews', reviewId);
    const snap = await getDoc(ref);
    const existing = snap.exists() ? (snap.data() as StoreProductReview) : null;

    if (existing) {
      await updateDoc(ref, {
        rating,
        comment: cleanComment,
        updatedAt: serverTimestamp(),
      });
      return { ...existing, rating, comment: cleanComment, updatedAt: new Date().toISOString() };
    }

    const payload: Record<string, unknown> = {
      id: reviewId,
      storeId: store.id,
      productId: product.id,
      productName: product.name.slice(0, 140),
      reviewerUid: user.uid,
      reviewerName: (user.displayName || user.email?.split('@')[0] || 'Comprador').slice(0, 100),
      rating,
      comment: cleanComment,
      verifiedPurchase: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    return {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as StoreProductReview;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserWishlist(
  userUid: string | undefined,
  onData: (items: UserWishlistItem[]) => void
): Unsubscribe {
  if (!userUid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'userWishlists'), where('userUid', '==', userUid));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as UserWishlistItem));
    },
    (error) => {
      console.warn('Error leyendo lista de deseos:', error);
    }
  );
}

export async function toggleUserWishlistItem(
  user: User,
  store: StoreTenant,
  product: StoreProduct,
  currentlySaved: boolean
): Promise<boolean> {
  const itemId = `${user.uid}_${store.id}_${product.id}`
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 120);
  const path = `userWishlists/${itemId}`;
  try {
    const ref = doc(db, 'userWishlists', itemId);
    if (currentlySaved) {
      await deleteDoc(ref);
      return false;
    }
    const payload: Record<string, unknown> = {
      id: itemId,
      userUid: user.uid,
      storeId: store.id,
      storeName: store.storeName.slice(0, 100),
      productId: product.id,
      productName: product.name.slice(0, 140),
      priceUSD: Math.max(0, Number(product.priceUSD) || 0),
      createdAt: serverTimestamp(),
    };
    if (product.imageUrl?.trim()) {
      payload.imageUrl = product.imageUrl.trim().slice(0, 150000);
    }
    await setDoc(ref, payload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// -----------------------------------------------------------------------------
// 4. Custom Domains, Webhooks, API Keys, Courier Quotes & Full Store Backup
// -----------------------------------------------------------------------------

export async function verifyStoreCustomDomain(
  user: User,
  store: StoreTenant,
  rawDomain: string
): Promise<{
  verified: boolean;
  domain: string;
  verificationToken: string;
  txtVerified: boolean;
  routingVerified: boolean;
  message: string;
}> {
  const cleanDomain = rawDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/\.+$/, '');

  const token =
    store.customDomainVerificationToken ||
    `smith-verify=${store.id.slice(-8)}-${Math.random().toString(36).slice(2, 8)}`;

  const idToken = await user.getIdToken();
  const resp = await fetch('/api/stores/verify-domain', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      storeId: store.id,
      domain: cleanDomain,
      verificationToken: token,
    }),
  });

  const data = (await resp.json()) as {
    ok?: boolean;
    verified?: boolean;
    txtVerified?: boolean;
    routingVerified?: boolean;
    domain?: string;
    message?: string;
  };

  if (!resp.ok) {
    throw new Error(data.message || 'No se pudo validar el dominio personalizado.');
  }

  const finalDomain = data.domain || cleanDomain;
  const checkedAt = new Date().toISOString();
  const verified = Boolean(data.verified);

  await updateDoc(doc(db, 'stores', store.id), {
    customDomain: finalDomain,
    customDomainVerified: verified,
    customDomainVerificationToken: token,
    customDomainCheckedAt: checkedAt,
    updatedAt: serverTimestamp(),
  });

  return {
    verified,
    domain: finalDomain,
    verificationToken: token,
    txtVerified: Boolean(data.txtVerified),
    routingVerified: Boolean(data.routingVerified),
    message: data.message || (verified ? 'Dominio verificado.' : 'Pendiente verificación DNS.'),
  };
}

export function subscribeStoreWebhooks(
  storeId: string,
  ownerUid: string,
  onData: (webhooks: StoreWebhookEndpoint[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'webhooks'),
    where('ownerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as StoreWebhookEndpoint));
    },
    (error) => {
      console.warn(`Error leyendo webhooks de ${storeId}:`, error);
    }
  );
}

export async function saveStoreWebhook(
  store: StoreTenant,
  input: {
    id?: string;
    name: string;
    targetUrl: string;
    events: StoreWebhookEvent[];
    isActive: boolean;
  },
  existing?: StoreWebhookEndpoint
): Promise<StoreWebhookEndpoint> {
  const urlTrimmed = input.targetUrl.trim().slice(0, 300);
  if (!urlTrimmed.startsWith('https://')) {
    throw new Error('La URL del webhook debe comenzar con https://');
  }
  const webhookId = existing?.id || input.id || makeSafeDocId('wh');
  const path = `stores/${store.id}/webhooks/${webhookId}`;
  const secretPrefix = existing?.secretPrefix || `whsec_${Math.random().toString(36).slice(2, 10)}`;

  try {
    const ref = doc(db, 'stores', store.id, 'webhooks', webhookId);
    const snap = await getDoc(ref);
    const prev = snap.exists() ? (snap.data() as StoreWebhookEndpoint) : null;
    const payload: Record<string, unknown> = {
      id: webhookId,
      storeId: store.id,
      ownerUid: store.ownerUid,
      name: input.name.trim().slice(0, 100) || 'Webhook ERP',
      targetUrl: urlTrimmed,
      events: input.events.length > 0 ? input.events : ['order.created'],
      secretPrefix,
      isActive: Boolean(input.isActive),
      createdAt: prev?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return {
      ...payload,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as StoreWebhookEndpoint;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStoreWebhook(storeId: string, webhookId: string): Promise<void> {
  const path = `stores/${storeId}/webhooks/${webhookId}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'webhooks', webhookId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function testStoreWebhookEndpoint(
  user: User,
  store: StoreTenant,
  webhook: StoreWebhookEndpoint
): Promise<{ ok: boolean; message: string; httpStatus?: number }> {
  const idToken = await user.getIdToken();
  const resp = await fetch('/api/stores/webhooks/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      storeId: store.id,
      storeName: store.storeName,
      targetUrl: webhook.targetUrl,
      secretPreview: webhook.secretPrefix,
      event: webhook.events[0] || 'webhook.test',
    }),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    httpStatus?: number;
    deliveredAt?: string;
    message?: string;
  };

  await updateDoc(doc(db, 'stores', store.id, 'webhooks', webhook.id), {
    lastDeliveryStatus: data.ok ? `HTTP ${data.httpStatus || 200} OK` : data.message?.slice(0, 100) || 'Error',
    lastDeliveredAt: data.deliveredAt || new Date().toISOString(),
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  return {
    ok: Boolean(data.ok),
    httpStatus: data.httpStatus,
    message: data.message || 'Prueba completada.',
  };
}

export async function fetchStoreApiIntegration(
  storeId: string
): Promise<StoreApiIntegration | null> {
  try {
    const snap = await getDoc(doc(db, 'stores', storeId, 'private', 'apiCredentials'));
    return snap.exists() ? (snap.data() as StoreApiIntegration) : null;
  } catch {
    return null;
  }
}

export async function generateStoreApiKeyClientHash(): Promise<{
  plaintextKey: string;
  publicKeyPrefix: string;
  apiKeyHash: string;
}> {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const plaintextKey = `sm_live_${token}`;
  const publicKeyPrefix = plaintextKey.slice(0, 16);

  const encoded = new TextEncoder().encode(plaintextKey);
  const digestBuf = await crypto.subtle.digest('SHA-256', encoded);
  const apiKeyHash = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0')).join('');

  return { plaintextKey, publicKeyPrefix, apiKeyHash };
}

export async function saveStoreApiIntegration(
  store: StoreTenant,
  input: {
    publicKeyPrefix?: string;
    apiKeyHash?: string;
    whatsappBusinessEnabled: boolean;
    whatsappPhoneNumberId?: string;
    defaultCourier: StoreApiIntegration['defaultCourier'];
  }
): Promise<StoreApiIntegration> {
  const path = `stores/${store.id}/private/apiCredentials`;
  try {
    const payload: Record<string, unknown> = {
      storeId: store.id,
      ownerUid: store.ownerUid,
      whatsappBusinessEnabled: Boolean(input.whatsappBusinessEnabled),
      defaultCourier: input.defaultCourier || 'MRW',
      updatedAt: serverTimestamp(),
    };
    if (input.publicKeyPrefix?.trim()) payload.publicKeyPrefix = input.publicKeyPrefix.trim().slice(0, 32);
    if (input.apiKeyHash?.trim()) payload.apiKeyHash = input.apiKeyHash.trim().slice(0, 128);
    if (input.whatsappPhoneNumberId?.trim()) {
      payload.whatsappPhoneNumberId = input.whatsappPhoneNumberId.trim().slice(0, 64);
    }
    await setDoc(doc(db, 'stores', store.id, 'private', 'apiCredentials'), payload);
    return { ...payload, updatedAt: new Date().toISOString() } as StoreApiIntegration;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function requestCourierShippingQuote(input: {
  courier: StoreApiIntegration['defaultCourier'];
  destinationState?: string;
  destinationCity?: string;
  weightKg: number;
  declaredValueUSD: number;
  isExpress?: boolean;
}): Promise<{
  courier: string;
  destination: string;
  weightKg: number;
  totalUSD: number;
  estimatedDays: string;
  trackingPrefix: string;
}> {
  try {
    const resp = await fetch('/api/stores/courier-quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (resp.ok) {
      const json = (await resp.json()) as {
        ok?: boolean;
        courier?: string;
        destination?: string;
        weightKg?: number;
        totalUSD?: number;
        estimatedDays?: string;
        trackingPrefix?: string;
      };
      if (json.ok && typeof json.totalUSD === 'number') {
        return {
          courier: json.courier || input.courier,
          destination: json.destination || input.destinationCity || 'Nacional',
          weightKg: json.weightKg || input.weightKg,
          totalUSD: json.totalUSD,
          estimatedDays: json.estimatedDays || '24-72h',
          trackingPrefix: json.trackingPrefix || 'ENV-',
        };
      }
    }
  } catch {
    // Offline/static fallback formula matching server
  }

  const baseRates: Record<string, number> = {
    MRW: 4.5,
    Zoom: 5.2,
    Tealca: 4.9,
    Domesa: 4.75,
    'Delivery Local': 3.0,
  };
  const base = baseRates[input.courier] ?? 4.5;
  const extraKg = Math.max(0, Math.ceil(input.weightKg) - 1) * 1.9;
  const totalUSD = Number((base + extraKg + (input.isExpress ? 2.5 : 0)).toFixed(2));
  return {
    courier: input.courier,
    destination: input.destinationCity || 'Nacional',
    weightKg: input.weightKg,
    totalUSD,
    estimatedDays: input.courier === 'Delivery Local' ? 'Mismo día' : '24-72h hábiles',
    trackingPrefix: 'ENV-',
  };
}

export async function exportFullStoreBackupJson(
  store: StoreTenant,
  data: {
    products: StoreProduct[];
    orders: unknown[];
    branches: StoreBranch[];
    transfers: BranchStockTransfer[];
    coupons: StorePromoCoupon[];
    team: StoreTeamMember[];
    webhooks: StoreWebhookEndpoint[];
  }
): Promise<string> {
  const backupBody = {
    schemaVersion: '2026-enterprise-backup-v1',
    exportedAt: new Date().toISOString(),
    store: {
      id: store.id,
      slug: store.slug,
      storeName: store.storeName,
      planTier: store.planTier || 'pro',
      customDomain: store.customDomain || null,
      subscriptionExpiresAt: store.subscriptionExpiresAt || null,
    },
    counts: {
      products: data.products.length,
      orders: data.orders.length,
      branches: data.branches.length,
      transfers: data.transfers.length,
      coupons: data.coupons.length,
      team: data.team.length,
      webhooks: data.webhooks.length,
    },
    data,
  };

  const jsonContent = JSON.stringify(backupBody, null, 2);
  const digestBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jsonContent));
  const checksumSha256 = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0')).join('');

  const envelope = JSON.stringify({ checksumSha256, ...backupBody }, null, 2);
  const blob = new Blob([envelope], { type: 'application/json;charset=utf-8' });
  const fileName = `respaldo_${store.slug}_${new Date().toISOString().slice(0, 10)}.json`;
  saveBlobResilient(blob, fileName, 'application/json;charset=utf-8');
  return checksumSha256;
}
