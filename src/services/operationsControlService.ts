import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CustomerRequest,
  CustomerRequestStatus,
  CustomerRequestType,
  PendingCheckoutUser,
  PendingNotificationCategory,
  StoreEmailConfig,
  StoreOrder,
  StorePendingNotification,
  StoreTenant,
} from '../types';
import { appendStoreEmailLog } from './emailDeliveryService';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function normalizeSafeNotificationId(category: string, refId: string): string {
  const cleanCat = category.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
  const cleanRef = refId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 72);
  return `ntf_${cleanCat}_${cleanRef}`.slice(0, 120);
}

// -----------------------------------------------------------------------------
// 1. Customer Requests (Solicitudes Pendientes de Clientes)
// -----------------------------------------------------------------------------

export interface CreateCustomerRequestInput {
  requestType: CustomerRequestType;
  subject: string;
  message: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  productName?: string;
  orderRef?: string;
}

export async function createCustomerRequest(
  user: User,
  store: StoreTenant,
  input: CreateCustomerRequestInput
): Promise<CustomerRequest> {
  const requestId = makeSafeId('req');
  const path = `stores/${store.id}/customerRequests/${requestId}`;
  const cleanName = (input.customerName || user.displayName || 'Cliente').trim().slice(0, 100);
  const cleanEmail = (input.customerEmail || user.email || '').trim().slice(0, 160);
  const cleanPhone = (input.customerPhone || '').trim().slice(0, 30);
  const cleanSubject = input.subject.trim().slice(0, 140);
  const cleanMessage = input.message.trim().slice(0, 1500);

  if (cleanSubject.length < 2 || cleanMessage.length < 3) {
    throw new Error('Ingresa un asunto y detalle válido para tu solicitud.');
  }

  const payload: Record<string, unknown> = {
    id: requestId,
    storeId: store.id,
    storeName: (store.storeName || 'Tienda').trim().slice(0, 100),
    storeOwnerUid: store.ownerUid,
    customerUid: user.uid,
    customerName: cleanName.length >= 2 ? cleanName : 'Cliente Verificado',
    requestType: input.requestType,
    subject: cleanSubject,
    message: cleanMessage,
    status: 'pending' as CustomerRequestStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (cleanEmail) payload.customerEmail = cleanEmail;
  if (cleanPhone) payload.customerPhone = cleanPhone;
  if (input.productName && input.productName.trim()) {
    payload.productName = input.productName.trim().slice(0, 140);
  }
  if (input.orderRef && input.orderRef.trim()) {
    payload.orderRef = input.orderRef.trim().slice(0, 60);
  }

  try {
    await setDoc(doc(db, 'stores', store.id, 'customerRequests', requestId), payload);
    return {
      ...(payload as unknown as CustomerRequest),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeStoreCustomerRequests(
  storeId: string,
  ownerUid: string,
  onData: (list: CustomerRequest[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'customerRequests'),
    where('storeOwnerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as CustomerRequest);
      list.sort((a, b) => (b.id > a.id ? 1 : -1));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `stores/${storeId}/customerRequests`);
    }
  );
}

export async function updateCustomerRequestStatus(
  storeId: string,
  requestId: string,
  status: CustomerRequestStatus,
  adminResponse?: string
): Promise<void> {
  const path = `stores/${storeId}/customerRequests/${requestId}`;
  const updatePayload: Record<string, unknown> = {
    status,
    updatedAt: serverTimestamp(),
  };
  if (typeof adminResponse === 'string' && adminResponse.trim()) {
    updatePayload.adminResponse = adminResponse.trim().slice(0, 1000);
    updatePayload.respondedAt = new Date().toISOString();
  }
  try {
    await updateDoc(doc(db, 'stores', storeId, 'customerRequests', requestId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// 2. Pending Checkout Users & Admin Panel Tasks
// -----------------------------------------------------------------------------

export async function upsertPendingCheckoutUser(
  user: User,
  store: StoreTenant,
  data: {
    userName?: string;
    userEmail?: string;
    userPhone?: string;
    stageLabel: string;
    itemsCount: number;
    subtotalUSD: number;
    itemsSummary?: string;
    source?: 'checkout_cart' | 'admin_panel';
    customDocId?: string;
  }
): Promise<string> {
  const pendingId = data.customDocId
    ? data.customDocId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120)
    : `chk_${user.uid}`.slice(0, 120);
  const path = `stores/${store.id}/pendingUsers/${pendingId}`;
  const payload: Record<string, unknown> = {
    id: pendingId,
    storeId: store.id,
    storeName: (store.storeName || 'Tienda').trim().slice(0, 100),
    storeOwnerUid: store.ownerUid,
    userUid: user.uid,
    userName: (data.userName || user.displayName || 'Cliente').trim().slice(0, 100) || 'Cliente',
    userEmail: (data.userEmail || user.email || 'sin-correo@local').trim().slice(0, 160),
    source: data.source || 'checkout_cart',
    status: 'pending',
    stageLabel: data.stageLabel.trim().slice(0, 140),
    itemsCount: Math.max(0, Math.round(data.itemsCount || 0)),
    subtotalUSD: Math.max(0, Number(data.subtotalUSD) || 0),
    lastActivityAtMs: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (data.userPhone && data.userPhone.trim()) {
    payload.userPhone = data.userPhone.trim().slice(0, 30);
  }
  if (data.itemsSummary && data.itemsSummary.trim()) {
    payload.itemsSummary = data.itemsSummary.trim().slice(0, 1000);
  }

  try {
    const ref = doc(db, 'stores', store.id, 'pendingUsers', pendingId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, payload);
    } else {
      const existingData = snap.data() as { userUid?: string; storeOwnerUid?: string };
      if (existingData.userUid === user.uid) {
        const buyerUpdates: Record<string, unknown> = {
          userName: payload.userName,
          userEmail: payload.userEmail,
          status: 'pending',
          stageLabel: payload.stageLabel,
          itemsCount: payload.itemsCount,
          subtotalUSD: payload.subtotalUSD,
          lastActivityAtMs: payload.lastActivityAtMs,
          updatedAt: serverTimestamp(),
        };
        if (payload.userPhone) buyerUpdates.userPhone = payload.userPhone;
        if (payload.itemsSummary) buyerUpdates.itemsSummary = payload.itemsSummary;
        await updateDoc(ref, buyerUpdates);
      } else {
        await updateDoc(ref, {
          status: 'pending',
          stageLabel: payload.stageLabel,
          lastActivityAtMs: payload.lastActivityAtMs,
          updatedAt: serverTimestamp(),
        });
      }
    }
    return pendingId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markPendingCheckoutUserCompleted(
  storeId: string,
  userUid: string,
  customDocId?: string
): Promise<void> {
  const pendingId = customDocId
    ? customDocId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120)
    : `chk_${userUid}`.slice(0, 120);
  try {
    await updateDoc(doc(db, 'stores', storeId, 'pendingUsers', pendingId), {
      status: 'completed',
      stageLabel: 'Completado',
      lastActivityAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Document might not exist if user bought directly without opening drawer first
  }
}

export async function updatePendingUserStatusByOwner(
  storeId: string,
  pendingId: string,
  status: 'pending' | 'completed' | 'cancelled',
  stageLabel?: string
): Promise<void> {
  const path = `stores/${storeId}/pendingUsers/${pendingId}`;
  try {
    await updateDoc(doc(db, 'stores', storeId, 'pendingUsers', pendingId), {
      status,
      stageLabel: stageLabel
        ? stageLabel.trim().slice(0, 140)
        : status === 'completed'
          ? 'Completado por administrador'
          : status === 'cancelled'
            ? 'Cancelado'
            : 'Pendiente',
      lastActivityAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeStorePendingUsers(
  storeId: string,
  ownerUid: string,
  onData: (list: PendingCheckoutUser[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'pendingUsers'),
    where('storeOwnerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as PendingCheckoutUser);
      list.sort((a, b) => (b.lastActivityAtMs || 0) - (a.lastActivityAtMs || 0));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `stores/${storeId}/pendingUsers`);
    }
  );
}

// -----------------------------------------------------------------------------
// 3. Persistent Pending Email Notifications Queue
// -----------------------------------------------------------------------------

export interface UpsertPendingNotificationInput {
  id?: string;
  targetUid?: string;
  targetEmail: string;
  targetName: string;
  recipientRole: 'buyer' | 'admin';
  category: PendingNotificationCategory;
  referenceId: string;
  referenceLabel: string;
  subject: string;
  bodySummary: string;
  intervalMinutes?: number;
  maxAttempts?: number;
}

export async function upsertPendingNotification(
  store: StoreTenant,
  input: UpsertPendingNotificationInput
): Promise<StorePendingNotification> {
  const notificationId =
    input.id || normalizeSafeNotificationId(input.category, input.referenceId);
  const path = `stores/${store.id}/pendingNotifications/${notificationId}`;
  const cleanEmail = input.targetEmail.trim().slice(0, 160);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Ingresa un correo electrónico válido para el recordatorio persistente.');
  }

  const intervalMinutes = Math.max(1, Math.min(10080, Number(input.intervalMinutes) || 60));
  const maxAttempts = Math.max(1, Math.min(500, Number(input.maxAttempts) || 12));

  const payload: Record<string, unknown> = {
    id: notificationId,
    storeId: store.id,
    storeName: (store.storeName || 'Tienda').trim().slice(0, 100),
    storeOwnerUid: store.ownerUid,
    targetEmail: cleanEmail,
    targetName: (input.targetName || cleanEmail).trim().slice(0, 100),
    recipientRole: input.recipientRole,
    category: input.category,
    referenceId: input.referenceId.trim().slice(0, 128),
    referenceLabel: input.referenceLabel.trim().slice(0, 140),
    subject: input.subject.trim().slice(0, 180),
    bodySummary: input.bodySummary.trim().slice(0, 1500),
    status: 'pending',
    intervalMinutes,
    attemptsCount: 0,
    maxAttempts,
    nextAttemptAtMs: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.targetUid) {
    payload.targetUid = input.targetUid.trim().slice(0, 128);
  }

  try {
    const ref = doc(db, 'stores', store.id, 'pendingNotifications', notificationId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        targetEmail: cleanEmail,
        targetName: payload.targetName,
        subject: payload.subject,
        bodySummary: payload.bodySummary,
        status: 'pending',
        intervalMinutes,
        maxAttempts,
        nextAttemptAtMs: payload.nextAttemptAtMs,
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ...(payload as unknown as StorePendingNotification),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeStorePendingNotifications(
  storeId: string,
  ownerUid: string,
  onData: (list: StorePendingNotification[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'stores', storeId, 'pendingNotifications'),
    where('storeOwnerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StorePendingNotification);
      list.sort((a, b) => (a.nextAttemptAtMs || 0) - (b.nextAttemptAtMs || 0));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `stores/${storeId}/pendingNotifications`);
    }
  );
}

export async function markPendingNotificationCompleted(
  storeId: string,
  notificationId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'stores', storeId, 'pendingNotifications', notificationId), {
      status: 'completed',
      completedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if already completed or deleted
  }
}

export async function markNotificationsCompletedByReference(
  storeId: string,
  notifications: StorePendingNotification[],
  referenceId: string,
  user?: User | null
): Promise<string[]> {
  const matching = notifications.filter(
    (n) => n.referenceId === referenceId && n.status !== 'completed'
  );
  const completedIds: string[] = [];
  for (const n of matching) {
    await markPendingNotificationCompleted(storeId, n.id);
    completedIds.push(n.id);
  }
  if (completedIds.length > 0 && user) {
    notifyServerNotificationsCompleted(user, storeId, completedIds).catch(() => {});
  }
  return completedIds;
}

export async function togglePendingNotificationStatus(
  storeId: string,
  notification: StorePendingNotification,
  nextStatus: 'pending' | 'paused' | 'completed'
): Promise<void> {
  const path = `stores/${storeId}/pendingNotifications/${notification.id}`;
  const updates: Record<string, unknown> = {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  };
  if (nextStatus === 'completed') {
    updates.completedAt = new Date().toISOString();
  } else if (nextStatus === 'pending') {
    updates.nextAttemptAtMs = Date.now();
  }
  try {
    await updateDoc(doc(db, 'stores', storeId, 'pendingNotifications', notification.id), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePendingNotificationSchedule(
  storeId: string,
  notificationId: string,
  intervalMinutes: number,
  maxAttempts: number
): Promise<void> {
  const path = `stores/${storeId}/pendingNotifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'stores', storeId, 'pendingNotifications', notificationId), {
      intervalMinutes: Math.max(1, Math.min(10080, Math.round(intervalMinutes))),
      maxAttempts: Math.max(1, Math.min(500, Math.round(maxAttempts))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePendingNotification(
  storeId: string,
  notificationId: string
): Promise<void> {
  const path = `stores/${storeId}/pendingNotifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'pendingNotifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// 4. Server Email Dispatch + Background Interval Sync
// -----------------------------------------------------------------------------

export async function dispatchPendingNotificationEmail(
  user: User,
  store: StoreTenant,
  notification: StorePendingNotification,
  emailConfig: StoreEmailConfig | null
): Promise<{
  ok: boolean;
  deliveryChannel?: string;
  message: string;
  stage?: string;
}> {
  const idToken = await user.getIdToken();
  const response = await fetch('/api/stores/pending-notifications/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      storeId: store.id,
      storeName: store.storeName,
      storeOwnerUid: store.ownerUid,
      notificationId: notification.id,
      category: notification.category,
      recipientRole: notification.recipientRole,
      targetEmail: notification.targetEmail,
      targetName: notification.targetName,
      referenceId: notification.referenceId,
      referenceLabel: notification.referenceLabel,
      subject: notification.subject,
      bodySummary: notification.bodySummary,
      attemptsCount: notification.attemptsCount,
      maxAttempts: notification.maxAttempts,
      intervalMinutes: notification.intervalMinutes,
      config: emailConfig || null,
    }),
  });

  const data = (await response.json()) as {
    ok: boolean;
    deliveryChannel?: 'smtp' | 'resend' | 'server_smtp' | 'server_resend';
    message?: string;
    stage?: string;
  };

  const nowIso = new Date().toISOString();
  const nextAttempts = (notification.attemptsCount || 0) + 1;
  const intervalMs = Math.max(1, notification.intervalMinutes || 60) * 60_000;
  const reachedMax = nextAttempts >= (notification.maxAttempts || 12);

  const updates: Record<string, unknown> = {
    attemptsCount: nextAttempts,
    lastAttemptAt: nowIso,
    nextAttemptAtMs: Date.now() + intervalMs,
    updatedAt: serverTimestamp(),
  };

  if (data.ok) {
    updates.lastDeliveryChannel = data.deliveryChannel || 'smtp';
    updates.lastError = '';
    if (reachedMax) {
      updates.status = 'completed';
      updates.completedAt = nowIso;
    }
  } else {
    updates.lastError = (data.message || 'Error al enviar correo').slice(0, 380);
  }

  try {
    await updateDoc(doc(db, 'stores', store.id, 'pendingNotifications', notification.id), updates);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `stores/${store.id}/pendingNotifications/${notification.id}`
    );
  }

  const isResend =
    data.deliveryChannel === 'resend' || data.deliveryChannel === 'server_resend';
  appendStoreEmailLog(store.id, {
    id: `rem_${Date.now()}`,
    timestamp: new Date().toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    recipientEmail: notification.targetEmail,
    subject: notification.subject,
    triggerEvent: `[${notification.referenceLabel}] ${data.message || 'Procesado'}`,
    kind: 'sales_report',
    deliveryChannel: isResend ? 'resend' : 'smtp',
    errorDetail: data.ok ? undefined : data.message,
    products: [],
    status: data.ok
      ? isResend
        ? 'Enviado (Resend)'
        : 'Enviado (SMTP)'
      : 'Error de Envío',
  });

  return {
    ok: Boolean(data.ok),
    deliveryChannel: data.deliveryChannel,
    message: data.message || (data.ok ? 'Correo enviado.' : 'Error enviando correo.'),
    stage: data.stage,
  };
}

export async function syncServerPendingReminders(
  user: User,
  store: StoreTenant,
  notifications: StorePendingNotification[],
  emailConfig: StoreEmailConfig | null
): Promise<void> {
  const idToken = await user.getIdToken();
  const activeJobs = notifications
    .filter((n) => n.status === 'pending' && n.attemptsCount < n.maxAttempts)
    .map((n) => ({
      notificationId: n.id,
      category: n.category,
      recipientRole: n.recipientRole,
      targetEmail: n.targetEmail,
      targetName: n.targetName,
      referenceId: n.referenceId,
      referenceLabel: n.referenceLabel,
      subject: n.subject,
      bodySummary: n.bodySummary,
      status: n.status,
      intervalMinutes: n.intervalMinutes,
      attemptsCount: n.attemptsCount,
      maxAttempts: n.maxAttempts,
      nextAttemptAtMs: n.nextAttemptAtMs,
    }));

  await fetch('/api/stores/pending-notifications/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      storeId: store.id,
      storeName: store.storeName,
      storeOwnerUid: store.ownerUid,
      config: emailConfig || null,
      jobs: activeJobs,
    }),
  });
}

export async function notifyServerNotificationsCompleted(
  user: User,
  storeId: string,
  notificationIds: string[]
): Promise<void> {
  if (notificationIds.length === 0) return;
  const idToken = await user.getIdToken();
  await fetch('/api/stores/pending-notifications/complete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      storeId,
      storeOwnerUid: user.uid,
      notificationIds,
    }),
  });
}

// Helper to create meaningful reminder copy for orders
export function buildOrderReminderPreset(order: StoreOrder, store: StoreTenant, adminEmail: string) {
  const hasCustomerEmail = Boolean(order.customerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.customerEmail));
  const recipientRole: 'buyer' | 'admin' = hasCustomerEmail ? 'buyer' : 'admin';
  const targetEmail = hasCustomerEmail ? order.customerEmail!.trim() : adminEmail;
  const targetName = hasCustomerEmail ? order.customerName : store.registeredOwnerName;
  const category: PendingNotificationCategory =
    order.status === 'pending' ? 'pending_order' : 'pending_shipment';
  const subject =
    order.status === 'pending'
      ? `Pedido pendiente #${order.invoiceNumber} · ${store.storeName}`
      : `Envío pendiente #${order.invoiceNumber} (${order.shippingType}) · ${store.storeName}`;
  const bodySummary =
    order.status === 'pending'
      ? `Pedido #${order.invoiceNumber} de ${order.customerName} por $${order.totalUSD.toFixed(2)} USD (${order.paymentMethod}) continúa pendiente de confirmación/pago.`
      : `Pedido #${order.invoiceNumber} (${order.shippingType}) para ${order.customerName}${order.trackingNumber ? ` · Guía: ${order.trackingNumber}` : ''} sigue pendiente por completar entrega.`;

  return {
    id: normalizeSafeNotificationId(category, order.id),
    targetUid: hasCustomerEmail ? order.customerUid : store.ownerUid,
    targetEmail,
    targetName,
    recipientRole,
    category,
    referenceId: order.id,
    referenceLabel: `Orden #${order.invoiceNumber} · ${order.customerName}`,
    subject,
    bodySummary,
    intervalMinutes: 60,
    maxAttempts: 12,
  };
}
