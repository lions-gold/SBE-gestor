import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BellRing,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Mail,
  MessageCircle,
  PackageCheck,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  Settings,
  ShoppingBag,
  Trash2,
  Truck,
  UserCheck,
  Users,
  AlertTriangle,
} from 'lucide-react';
import {
  CustomerRequest,
  CustomerRequestStatus,
  CustomerRequestType,
  PendingCheckoutUser,
  PendingNotificationCategory,
  ShippingType,
  StoreOrder,
  StorePendingNotification,
  StoreProduct,
  StoreTenant,
  StoreEmailConfig,
  VectorTicket,
} from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { normalizeVenezuelanPhone } from '../utils/venezuelaTime';
import {
  translateOrderStatusLabel,
  translatePaymentMethodLabel,
  translateSaleChannelLabel,
  translateShippingTypeLabel,
} from '../utils/platformLabelsI18n';
import {
  exportStoreSalesToCSV,
  fetchStoreOrderItems,
  updateStoreOrderLogistics,
} from '../services/saasService';
import {
  exportStoreOrderInvoicePDF,
  exportStoreSalesLedgerPDF,
} from '../utils/pdfExport';
import {
  buildOrderReminderPreset,
  deletePendingNotification,
  dispatchPendingNotificationEmail,
  markNotificationsCompletedByReference,
  markPendingNotificationCompleted,
  normalizeSafeNotificationId,
  togglePendingNotificationStatus,
  updateCustomerRequestStatus,
  updatePendingNotificationSchedule,
  updatePendingUserStatusByOwner,
  upsertPendingCheckoutUser,
  upsertPendingNotification,
} from '../services/operationsControlService';
import { updateVectorTicketStatus } from '../services/vectorService';
import { AnimatedNumber } from './AnimatedNumber';

type OperationsSubTab =
  | 'pending_orders'
  | 'completed_orders'
  | 'pending_shipments'
  | 'customer_requests'
  | 'pending_users';

interface StoreOperationsControlPanelProps {
  user: User;
  store: StoreTenant;
  exchangeRate: number;
  products: StoreProduct[];
  orders: StoreOrder[];
  customerRequests: CustomerRequest[];
  vectorTickets: VectorTicket[];
  pendingUsers: PendingCheckoutUser[];
  pendingNotifications: StorePendingNotification[];
  emailConfig: StoreEmailConfig | null;
  onOrderStatusChange: (ord: StoreOrder, nextStatus: StoreOrder['status']) => Promise<void>;
  onOpenSmtpTab: () => void;
  onOpenBillingTab: () => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

export const StoreOperationsControlPanel: React.FC<StoreOperationsControlPanelProps> = ({
  user,
  store,
  exchangeRate,
  products,
  orders,
  customerRequests,
  vectorTickets,
  pendingUsers,
  pendingNotifications,
  emailConfig,
  onOrderStatusChange,
  onOpenSmtpTab,
  onOpenBillingTab,
  onNotify,
  onError,
}) => {
  const { lang, tr } = useLanguage();
  const [subTab, setSubTab] = useState<OperationsSubTab>('pending_orders');
  const [searchQuery, setSearchQuery] = useState('');
  const [orderStageFilter, setOrderStageFilter] = useState<
    'all' | 'pending' | 'confirmed' | 'shipped'
  >('all');
  const [shippingMethodFilter, setShippingMethodFilter] = useState<
    'all' | ShippingType
  >('all');
  const [requestStatusFilter, setRequestStatusFilter] = useState<
    'open' | 'resolved' | 'all'
  >('open');

  // Inline editors per order / request
  const [logisticsDrafts, setLogisticsDrafts] = useState<
    Record<
      string,
      { carrier: string; trackingNumber: string; notes: string }
    >
  >({});
  const [requestReplyDrafts, setRequestReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isRunningDueQueue, setIsRunningDueQueue] = useState(false);

  // Manual Pending Admin Panel Task + Persistent Reminder creator
  const [newAdminTaskTitle, setNewAdminTaskTitle] = useState('');
  const [newAdminTaskEmail, setNewAdminTaskEmail] = useState(
    emailConfig?.recipientEmail || user.email || ''
  );
  const [newAdminTaskInterval, setNewAdminTaskInterval] = useState<number>(60);
  const [newAdminTaskMax, setNewAdminTaskMax] = useState<number>(12);

  const adminEmailFallback =
    emailConfig?.recipientEmail?.trim() || user.email || '';

  const emailProviderReady = Boolean(
    emailConfig &&
      ((emailConfig.provider === 'smtp' &&
        emailConfig.smtpHost?.trim() &&
        emailConfig.smtpUser?.trim() &&
        emailConfig.smtpPass?.trim()) ||
        (emailConfig.provider === 'resend' &&
          emailConfig.resendApiKey?.trim().startsWith('re_')))
  );

  // Filtered collections
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchesQuery = (...fields: Array<string | undefined | null>) => {
    if (!normalizedQuery) return true;
    return fields.some((f) => String(f || '').toLowerCase().includes(normalizedQuery));
  };

  const pendingOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          (o.status === 'pending' || o.status === 'confirmed' || o.status === 'shipped') &&
          (orderStageFilter === 'all' || o.status === orderStageFilter) &&
          matchesQuery(
            o.invoiceNumber,
            o.customerName,
            o.customerPhone,
            o.customerEmail,
            o.itemsSummary,
            o.trackingNumber
          )
      ),
    [orders, orderStageFilter, normalizedQuery]
  );

  const allPendingOrdersCount = useMemo(
    () =>
      orders.filter(
        (o) => o.status === 'pending' || o.status === 'confirmed' || o.status === 'shipped'
      ).length,
    [orders]
  );

  const completedOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'completed' &&
          matchesQuery(
            o.invoiceNumber,
            o.customerName,
            o.customerPhone,
            o.customerEmail,
            o.itemsSummary,
            o.trackingNumber
          )
      ),
    [orders, normalizedQuery]
  );

  const pendingShipments = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status !== 'completed' &&
          o.status !== 'cancelled' &&
          (shippingMethodFilter === 'all' || o.shippingType === shippingMethodFilter) &&
          matchesQuery(
            o.invoiceNumber,
            o.customerName,
            o.customerPhone,
            o.shippingDetails,
            o.shippingCarrier,
            o.trackingNumber
          )
      ),
    [orders, shippingMethodFilter, normalizedQuery]
  );

  const allPendingShipmentsCount = useMemo(
    () => orders.filter((o) => o.status !== 'completed' && o.status !== 'cancelled').length,
    [orders]
  );

  const filteredRequests = useMemo(
    () =>
      customerRequests.filter((r) => {
        if (requestStatusFilter === 'open' && (r.status === 'resolved' || r.status === 'cancelled')) {
          return false;
        }
        if (requestStatusFilter === 'resolved' && r.status !== 'resolved') {
          return false;
        }
        return matchesQuery(
          r.customerName,
          r.customerEmail,
          r.customerPhone,
          r.subject,
          r.message,
          r.productName,
          r.orderRef
        );
      }),
    [customerRequests, requestStatusFilter, normalizedQuery]
  );

  const openRequestsCount = useMemo(
    () =>
      customerRequests.filter((r) => r.status === 'pending' || r.status === 'in_progress')
        .length + vectorTickets.filter((vt) => vt.status !== 'resolved').length,
    [customerRequests, vectorTickets]
  );

  const activePendingUsers = useMemo(
    () =>
      pendingUsers.filter(
        (u) =>
          u.status === 'pending' &&
          matchesQuery(u.userName, u.userEmail, u.userPhone, u.stageLabel, u.itemsSummary)
      ),
    [pendingUsers, normalizedQuery]
  );

  const activeAlerts = useMemo(
    () => pendingNotifications.filter((n) => n.status === 'pending' || n.status === 'paused'),
    [pendingNotifications]
  );

  // Automatic administrative pending checklist detected from store state
  const autoAdminPanelItems = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      detail: string;
      category: PendingNotificationCategory;
      actionLabel?: string;
      onAction?: () => void;
    }> = [];
    if (store.status !== 'active') {
      items.push({
        id: `admin_store_activation_${store.id}`,
        title: tr('Activación de tienda pendiente', 'Store activation pending', '店铺激活待处理'),
        detail: tr(
          'Tu tienda aún no está publicada como activa en el catálogo público. Reporta o confirma tu pago de suscripción.',
          'Your store is not yet published as active. Report or confirm your subscription payment.',
          '您的店铺尚未正式上线。请提交或确认月费订阅凭证。'
        ),
        category: 'admin_panel_pending',
        actionLabel: tr('Ir a Suscripción', 'Go to Billing', '前往订阅'),
        onAction: onOpenBillingTab,
      });
    }
    const pendingPayCount = orders.filter((o) => o.status === 'pending').length;
    if (pendingPayCount > 0) {
      items.push({
        id: `admin_unconfirmed_orders_${store.id}`,
        title: tr(
          `${pendingPayCount} orden(es) esperando verificación de pago`,
          `${pendingPayCount} order(s) awaiting payment verification`,
          `${pendingPayCount} 笔订单等待核对付款`
        ),
        detail: tr(
          'Confirma pagos recibidos en el panel administrativo para descontar stock y habilitar despacho.',
          'Confirm received payments in admin panel to deduct stock and enable dispatch.',
          '请在管理面板确认收款以扣减库存并安排发货。'
        ),
        category: 'pending_order',
        actionLabel: tr('Ver Órdenes', 'View Orders', '查看订单'),
        onAction: () => setSubTab('pending_orders'),
      });
    }
    if (!emailProviderReady) {
      items.push({
        id: `admin_smtp_setup_${store.id}`,
        title: tr(
          'Configurar SMTP / Resend para envíos automáticos al correo',
          'Configure SMTP / Resend for automatic email reminders',
          '配置 SMTP / Resend 自动邮件服务'
        ),
        detail: tr(
          'Conecta tu correo Gmail/SMTP o API Resend para que los recordatorios persistentes salgan directo a los correos.',
          'Connect SMTP or Resend API so persistent email reminders deliver externally.',
          '请连接 SMTP 或 Resend API，以便自动发送持久提醒邮件。'
        ),
        category: 'admin_panel_pending',
        actionLabel: tr('Configurar Correo', 'Configure Email', '配置邮箱'),
        onAction: onOpenSmtpTab,
      });
    }
    return items;
  }, [store.id, store.status, orders, emailProviderReady, onOpenBillingTab, onOpenSmtpTab]);

  const completedRevenueUSD = useMemo(
    () => completedOrders.reduce((acc, o) => acc + (Number(o.totalUSD) || 0), 0),
    [completedOrders]
  );

  const completedProfitUSD = useMemo(
    () => completedOrders.reduce((acc, o) => acc + (Number(o.estimatedProfitUSD) || 0), 0),
    [completedOrders]
  );

  const requestTypeLabel = (rt: CustomerRequestType) => {
    switch (rt) {
      case 'consulta_producto':
        return tr('Consulta Producto', 'Product Inquiry', '商品咨询');
      case 'cotizacion':
        return tr('Cotización', 'Quote Request', '报价请求');
      case 'pedido_especial':
        return tr('Pedido Especial', 'Special Order', '定制需求');
      case 'soporte_envio':
        return tr('Soporte de Envío', 'Shipping Support', '物流支持');
      case 'reclamo':
        return tr('Reclamo / Garantía', 'Claim / Warranty', '售后申诉');
      default:
        return tr('Solicitud General', 'General Request', '一般咨询');
    }
  };

  const categoryLabel = (cat: PendingNotificationCategory) => {
    switch (cat) {
      case 'pending_order':
        return tr('Orden Pendiente', 'Pending Order', '待处理订单');
      case 'pending_shipment':
        return tr('Envío Pendiente', 'Pending Shipment', '待发货物流');
      case 'customer_request':
        return tr('Solicitud Cliente', 'Customer Request', '客户请求');
      case 'pending_checkout':
        return tr('Usuario en Compra', 'Checkout Pending', '购物车未结账');
      case 'admin_panel_pending':
        return tr('Panel Administrativo', 'Admin Panel', '管理后台待办');
      default:
        return cat;
    }
  };

  const getDraftLogistics = (ord: StoreOrder) =>
    logisticsDrafts[ord.id] || {
      carrier: ord.shippingCarrier || (ord.shippingType === 'Envío Nacional' ? store.nationalCouriers?.split(',')[0]?.trim() || 'MRW' : 'Delivery Propio'),
      trackingNumber: ord.trackingNumber || '',
      notes: ord.shippingNotes || '',
    };

  const setDraftLogistics = (
    orderId: string,
    patch: Partial<{ carrier: string; trackingNumber: string; notes: string }>,
    ord: StoreOrder
  ) => {
    const base = getDraftLogistics(ord);
    setLogisticsDrafts((prev) => ({
      ...prev,
      [orderId]: { ...base, ...patch },
    }));
  };

  const handleSaveLogisticsOrDispatch = async (
    ord: StoreOrder,
    nextStatus?: StoreOrder['status']
  ) => {
    const draft = getDraftLogistics(ord);
    setBusyId(ord.id);
    try {
      const deducted = await updateStoreOrderLogistics(
        store.id,
        ord,
        {
          status: nextStatus || ord.status,
          shippingCarrier: draft.carrier,
          trackingNumber: draft.trackingNumber,
          shippingNotes: draft.notes,
          dispatchedAt: nextStatus === 'shipped' ? new Date().toISOString() : ord.dispatchedAt,
        },
        products
      );

      if (nextStatus === 'completed' || nextStatus === 'cancelled') {
        await markNotificationsCompletedByReference(store.id, pendingNotifications, ord.id, user);
      }

      onNotify(
        nextStatus === 'shipped'
          ? tr(
              `Envío #${ord.invoiceNumber} marcado como Despachado${draft.trackingNumber ? ` (Guía: ${draft.trackingNumber})` : ''}.`,
              `Shipment #${ord.invoiceNumber} marked Shipped.`,
              `订单 #${ord.invoiceNumber} 已标记为已发货。`
            )
          : nextStatus === 'completed'
            ? tr(
                `Orden #${ord.invoiceNumber} completada. Se detuvieron los recordatorios automáticos.`,
                `Order #${ord.invoiceNumber} completed. Persistent reminders stopped.`,
                `订单 #${ord.invoiceNumber} 已完成，相关持久提醒已自动停止。`
              )
            : deducted
              ? tr('Datos de envío guardados y stock descontado.', 'Shipping info saved & stock deducted.', '物流信息已保存并扣减库存。')
              : tr(`Datos de guía guardados para #${ord.invoiceNumber}.`, `Tracking details saved for #${ord.invoiceNumber}.`, `已保存订单 #${ord.invoiceNumber} 的物流单号。`)
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error actualizando logística del pedido.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadInvoice = async (
    ord: StoreOrder,
    mode: 'cliente' | 'dueno' | 'dual'
  ) => {
    try {
      const items = await fetchStoreOrderItems(store.id, ord, store.ownerUid);
      const cartLines = items.map((it) => ({
        product: {
          id: it.productId,
          storeId: store.id,
          ownerUid: store.ownerUid,
          name: it.productName,
          description: '',
          priceUSD: it.unitPriceUSD,
          costUSD: it.unitCostUSD,
          rating: 5,
          stock: 0,
          sku: it.sku,
          unit: it.unit,
          isActive: true,
        },
        quantity: it.quantity,
        selectedSize: it.selectedSize,
      }));
      exportStoreOrderInvoicePDF(store, ord, cartLines, mode, lang);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo generar el PDF.');
    }
  };

  const handleScheduleOrderReminder = async (ord: StoreOrder) => {
    const preset = buildOrderReminderPreset(ord, store, adminEmailFallback);
    if (!preset.targetEmail) {
      onError(
        tr(
          'Esta orden no tiene email de cliente ni tienes un correo receptor configurado en SMTP / Alertas.',
          'Order has no buyer email and no admin recipient email configured.',
          '此订单缺少买家邮箱且未设置默认接收邮箱。'
        )
      );
      return;
    }
    setBusyId(`rem-${ord.id}`);
    try {
      const created = await upsertPendingNotification(store, preset);
      const sendRes = await dispatchPendingNotificationEmail(user, store, created, emailConfig);
      onNotify(
        sendRes.ok
          ? tr(
              `Recordatorio persistente activado y primer correo enviado a ${created.targetEmail}. Continuará cada ${created.intervalMinutes} min hasta completarse.`,
              `Persistent reminder activated and first email sent to ${created.targetEmail}.`,
              `持久提醒已激活并发送首封邮件至 ${created.targetEmail}。`
            )
          : tr(
              `Recordatorio programado en cola para ${created.targetEmail} (${sendRes.message})`,
              `Reminder queued for ${created.targetEmail} (${sendRes.message})`,
              `提醒已加入队列（${sendRes.message}）`
            )
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo activar el recordatorio.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateRequest = async (
    req: CustomerRequest,
    nextStatus: CustomerRequestStatus
  ) => {
    const replyText = requestReplyDrafts[req.id] ?? req.adminResponse ?? '';
    setBusyId(req.id);
    try {
      await updateCustomerRequestStatus(store.id, req.id, nextStatus, replyText);
      if (nextStatus === 'resolved' || nextStatus === 'cancelled') {
        await markNotificationsCompletedByReference(store.id, pendingNotifications, req.id, user);
      }
      onNotify(
        nextStatus === 'resolved'
          ? tr(
              `Solicitud de ${req.customerName} marcada como Resuelta. Alertas detenidas.`,
              `Request from ${req.customerName} resolved. Reminders stopped.`,
              `${req.customerName} 的请求已标记为完成，提醒已停止。`
            )
          : tr('Solicitud actualizada correctamente.', 'Request updated.', '客户请求已更新。')
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error actualizando solicitud.');
    } finally {
      setBusyId(null);
    }
  };

  const handleScheduleRequestReminder = async (req: CustomerRequest) => {
    const targetEmail = req.customerEmail?.trim() || adminEmailFallback;
    if (!targetEmail) {
      onError(tr('No hay correo disponible para enviar la alerta.', 'No email available.', '缺少收件邮箱。'));
      return;
    }
    setBusyId(`req-rem-${req.id}`);
    try {
      const created = await upsertPendingNotification(store, {
        id: normalizeSafeNotificationId('customer_request', req.id),
        targetUid: req.customerEmail ? req.customerUid : store.ownerUid,
        targetEmail,
        targetName: req.customerEmail ? req.customerName : store.registeredOwnerName,
        recipientRole: req.customerEmail ? 'buyer' : 'admin',
        category: 'customer_request',
        referenceId: req.id,
        referenceLabel: `Solicitud · ${req.subject}`,
        subject: `Seguimiento a tu solicitud "${req.subject}" · ${store.storeName}`,
        bodySummary: `Solicitud de ${req.customerName} (${requestTypeLabel(req.requestType)}): ${req.message.slice(0, 260)}`,
        intervalMinutes: 60,
        maxAttempts: 10,
      });
      const res = await dispatchPendingNotificationEmail(user, store, created, emailConfig);
      onNotify(
        res.ok
          ? tr(`Recordatorio enviado a ${created.targetEmail} y programado hasta resolverse.`, `Reminder sent to ${created.targetEmail}.`, `提醒已发送至 ${created.targetEmail}。`)
          : tr(`Recordatorio en cola (${res.message})`, `Reminder queued (${res.message})`, `提醒已排队 (${res.message})`)
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error programando recordatorio.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSchedulePendingUserReminder = async (pu: PendingCheckoutUser) => {
    const targetEmail =
      pu.userEmail && pu.userEmail !== 'sin-correo@local'
        ? pu.userEmail.trim()
        : adminEmailFallback;
    if (!targetEmail) {
      onError(tr('Usuario sin correo válido.', 'User has no valid email.', '用户邮箱无效。'));
      return;
    }
    setBusyId(`pu-rem-${pu.id}`);
    try {
      const cat: PendingNotificationCategory =
        pu.source === 'admin_panel' ? 'admin_panel_pending' : 'pending_checkout';
      const created = await upsertPendingNotification(store, {
        id: normalizeSafeNotificationId(cat, pu.id),
        targetUid: pu.userUid,
        targetEmail,
        targetName: pu.userName,
        recipientRole: pu.source === 'admin_panel' ? 'admin' : 'buyer',
        category: cat,
        referenceId: pu.id,
        referenceLabel: `${pu.userName} · ${pu.stageLabel}`,
        subject:
          pu.source === 'admin_panel'
            ? `[Pendiente Admin] ${pu.stageLabel} · ${store.storeName}`
            : `Tu compra pendiente en ${store.storeName} ($${pu.subtotalUSD.toFixed(2)} USD)`,
        bodySummary:
          pu.source === 'admin_panel'
            ? `Tarea administrativa pendiente en ${store.storeName}: ${pu.stageLabel}.`
            : `Hola ${pu.userName}, dejaste ${pu.itemsCount} artículo(s) ($${pu.subtotalUSD.toFixed(2)} USD) pendientes en tu carrito de ${store.storeName}${pu.itemsSummary ? ` (${pu.itemsSummary.slice(0, 180)})` : ''}. Completa tu pedido para confirmar disponibilidad.`,
        intervalMinutes: 30,
        maxAttempts: 12,
      });
      const res = await dispatchPendingNotificationEmail(user, store, created, emailConfig);
      onNotify(
        res.ok
          ? tr(`Notificación persistente enviada a ${created.targetEmail}.`, `Persistent alert sent to ${created.targetEmail}.`, `持久提醒已发送至 ${created.targetEmail}。`)
          : tr(`Alerta programada para ${created.targetEmail} (${res.message})`, `Alert queued (${res.message})`, `提醒已加入队列 (${res.message})`)
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error creando notificación persistente.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAdminPendingTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminTaskTitle.trim() || !newAdminTaskEmail.trim()) return;
    setBusyId('create-admin-task');
    try {
      const customId = `adm_${Date.now().toString(36)}`;
      await upsertPendingCheckoutUser(user, store, {
        customDocId: customId,
        source: 'admin_panel',
        userName: store.registeredOwnerName || user.displayName || 'Admin Tienda',
        userEmail: newAdminTaskEmail.trim(),
        stageLabel: newAdminTaskTitle.trim(),
        itemsCount: 0,
        subtotalUSD: 0,
      });
      const ntf = await upsertPendingNotification(store, {
        id: normalizeSafeNotificationId('admin_panel_pending', customId),
        targetUid: user.uid,
        targetEmail: newAdminTaskEmail.trim(),
        targetName: store.registeredOwnerName || 'Administrador',
        recipientRole: 'admin',
        category: 'admin_panel_pending',
        referenceId: customId,
        referenceLabel: `Admin · ${newAdminTaskTitle.trim()}`,
        subject: `[Pendiente Panel Admin] ${newAdminTaskTitle.trim()} · ${store.storeName}`,
        bodySummary: `Pendiente registrado en el panel administrativo de ${store.storeName}: ${newAdminTaskTitle.trim()}. Se enviarán recordatorios periódicos hasta marcarse como completado.`,
        intervalMinutes: newAdminTaskInterval,
        maxAttempts: newAdminTaskMax,
      });
      const res = await dispatchPendingNotificationEmail(user, store, ntf, emailConfig);
      setNewAdminTaskTitle('');
      onNotify(
        res.ok
          ? tr(
              `Pendiente administrativo guardado y primer aviso enviado a ${ntf.targetEmail}.`,
              `Admin task saved & first reminder emailed to ${ntf.targetEmail}.`,
              `后台待办已保存并向 ${ntf.targetEmail} 发送首封提醒。`
            )
          : tr(`Pendiente guardado en cola (${res.message})`, `Task queued (${res.message})`, `待办已保存至队列 (${res.message})`)
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error creando pendiente administrativo.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDispatchNow = async (ntf: StorePendingNotification) => {
    setBusyId(`send-${ntf.id}`);
    try {
      const res = await dispatchPendingNotificationEmail(user, store, ntf, emailConfig);
      if (res.ok) {
        onNotify(tr(`Correo enviado a ${ntf.targetEmail} (${res.deliveryChannel}).`, `Email dispatched to ${ntf.targetEmail}.`, `邮件已发送至 ${ntf.targetEmail}。`));
      } else {
        onError(res.message);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error enviando notificación.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunDueQueueNow = async () => {
    const dueList = pendingNotifications.filter(
      (n) => n.status === 'pending' && n.attemptsCount < n.maxAttempts
    );
    if (dueList.length === 0) {
      onNotify(tr('No hay notificaciones pendientes activas en cola.', 'No active pending alerts in queue.', '当前没有待发送的提醒队列。'));
      return;
    }
    setIsRunningDueQueue(true);
    let okCount = 0;
    let lastErr = '';
    try {
      for (const ntf of dueList) {
        const res = await dispatchPendingNotificationEmail(user, store, ntf, emailConfig);
        if (res.ok) okCount += 1;
        else lastErr = res.message;
      }
      if (okCount > 0) {
        onNotify(
          tr(
            `Se enviaron ${okCount} de ${dueList.length} notificaciones pendientes por correo.`,
            `Dispatched ${okCount} of ${dueList.length} pending email notifications.`,
            `已发送 ${okCount} / ${dueList.length} 封待处理提醒邮件。`
          )
        );
      } else if (lastErr) {
        onError(lastErr);
      }
    } finally {
      setIsRunningDueQueue(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Provider Readiness Strip */}
      <div className="aurora-card aurora-enter rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-semibold text-[#F1F5F9] font-display flex items-center gap-2.5">
            <ClipboardList className="w-5 h-5 text-[#22D3EE] shrink-0" />
            <span>
              {tr(
                `Centro de Control Operativo · ${store.storeName}`,
                `Operations Control Center · ${store.storeName}`,
                `店铺运营控制中心 · ${store.storeName}`
              )}
            </span>
          </h2>
          <p className="text-xs text-[#94A3B8] max-w-2xl">
            {tr(
              'Gestiona órdenes pendientes y completadas, guías de envío, solicitudes de clientes y recordatorios persistentes al correo hasta completar cada operación.',
              'Manage pending & completed orders, shipments, customer requests, and persistent email reminders until every operation completes.',
              '统一管理待处理与已完成订单、待发物流、客户请求以及直达邮箱的持久提醒队列，直至各项流程完成。'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!emailProviderReady && (
            <button
              type="button"
              onClick={onOpenSmtpTab}
              className="px-3.5 py-2 rounded-xl bg-[#FBBF24]/15 border border-[#FBBF24]/40 hover:bg-[#FBBF24]/25 text-[#FBBF24] text-xs font-semibold flex items-center gap-2 min-h-[40px] whitespace-nowrap"
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span>{tr('Configurar SMTP / Resend', 'Setup SMTP / Resend', '配置 SMTP / Resend')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleRunDueQueueNow}
            disabled={isRunningDueQueue}
            className="px-4 py-2 rounded-xl aurora-btn-primary text-xs flex items-center gap-2 min-h-[40px] whitespace-nowrap disabled:opacity-50"
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>
              {isRunningDueQueue
                ? tr('Enviando cola...', 'Dispatching...', '正在发送...')
                : tr(
                    `Ejecutar Alertas Pendientes (${activeAlerts.filter((a) => a.status === 'pending').length})`,
                    `Dispatch Pending Alerts (${activeAlerts.filter((a) => a.status === 'pending').length})`,
                    `立即发送待办提醒 (${activeAlerts.filter((a) => a.status === 'pending').length})`
                  )}
            </span>
          </button>
        </div>
      </div>

      {/* 5-Card Clickable KPI Summary Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          {
            id: 'pending_orders' as const,
            label: tr('Órdenes Pendientes', 'Pending Orders', '待处理订单'),
            value: allPendingOrdersCount,
            sub: tr('Por confirmar / despachar', 'To confirm / process', '待确认 / 待处理'),
            icon: Clock,
            accent: allPendingOrdersCount > 0 ? 'text-[#FBBF24]' : 'text-[#94A3B8]',
          },
          {
            id: 'completed_orders' as const,
            label: tr('Órdenes Completadas', 'Completed Orders', '已完成订单'),
            value: completedOrders.length,
            sub: `$${completedRevenueUSD.toFixed(2)} USD`,
            icon: CheckCircle2,
            accent: 'text-[#34D399]',
          },
          {
            id: 'pending_shipments' as const,
            label: tr('Envíos Pendientes', 'Pending Shipments', '待发货物流'),
            value: allPendingShipmentsCount,
            sub: tr('Nacional / Delivery / Retiro', 'National / Local / Pickup', '物流 / 同城 / 自提'),
            icon: Truck,
            accent: allPendingShipmentsCount > 0 ? 'text-[#22D3EE]' : 'text-[#94A3B8]',
          },
          {
            id: 'customer_requests' as const,
            label: tr('Solicitudes Clientes', 'Customer Requests', '客户待处理请求'),
            value: openRequestsCount,
            sub: tr('Consultas y reclamos', 'Inquiries & tickets', '咨询、报价与售后'),
            icon: MessageCircle,
            accent: openRequestsCount > 0 ? 'text-[#8B5CF6]' : 'text-[#94A3B8]',
          },
          {
            id: 'pending_users' as const,
            label: tr('Usuarios / Alertas Email', 'Pending Users & Alerts', '待办用户与邮件提醒'),
            value: activePendingUsers.length + activeAlerts.filter((a) => a.status === 'pending').length,
            sub: `${activeAlerts.filter((a) => a.status === 'pending').length} ${tr('alertas activas', 'active emails', '封活跃提醒')}`,
            icon: BellRing,
            accent: 'text-[#FB7185]',
          },
        ].map((card) => {
          const Icon = card.icon;
          const active = subTab === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setSubTab(card.id)}
              className={`p-4 rounded-2xl border text-left transition-all space-y-1.5 ${
                active
                  ? 'aurora-card aurora-nav-active border-[#22D3EE]/55'
                  : 'aurora-card hover:border-[#22D3EE]/35'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#94A3B8] truncate">
                  {card.label}
                </span>
                <Icon className={`w-4 h-4 shrink-0 ${card.accent}`} />
              </div>
              <div className="text-2xl font-bold font-mono text-[#F1F5F9] tabular-nums">
                <AnimatedNumber value={card.value} />
              </div>
              <div className="text-[11px] text-[#94A3B8] font-mono truncate tabular-nums">
                {card.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* Unified Search + Segment Controls */}
      <div className="aurora-card rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tr(
              'Buscar por # factura, cliente, correo, guía o solicitud...',
              'Search by invoice #, customer, email, tracking, or request...',
              '按发票号、客户姓名、邮箱、运单号或请求搜索...'
            )}
            className="w-full pl-10 pr-4 py-2.5 aurora-input rounded-xl text-xs sm:text-sm placeholder:text-slate-500"
          />
        </div>

        <div className="flex items-center gap-1.5 aurora-scroll-x max-w-full">
          {subTab === 'pending_orders' &&
            (['all', 'pending', 'confirmed', 'shipped'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setOrderStageFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] whitespace-nowrap shrink-0 cursor-pointer ${
                  orderStageFilter === st
                    ? 'aurora-btn-primary'
                    : 'aurora-btn-secondary'
                }`}
              >
                {st === 'all'
                  ? tr('Todos', 'All', '全部')
                  : translateOrderStatusLabel(st, lang)}
              </button>
            ))}

          {subTab === 'pending_shipments' &&
            (['all', 'Envío Nacional', 'Delivery Local', 'Retiro en Tienda'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setShippingMethodFilter(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] whitespace-nowrap shrink-0 cursor-pointer ${
                  shippingMethodFilter === m
                    ? 'aurora-btn-primary'
                    : 'aurora-btn-secondary'
                }`}
              >
                {m === 'all' ? tr('Todos', 'All', '全部') : translateShippingTypeLabel(m, lang)}
              </button>
            ))}

          {subTab === 'customer_requests' &&
            (['open', 'resolved', 'all'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setRequestStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] whitespace-nowrap shrink-0 cursor-pointer ${
                  requestStatusFilter === st
                    ? 'aurora-btn-primary'
                    : 'aurora-btn-secondary'
                }`}
              >
                {st === 'open'
                  ? tr('Pendientes / En Proceso', 'Open / Active', '待处理 / 处理中')
                  : st === 'resolved'
                    ? tr('Resueltas', 'Resolved', '已解决')
                    : tr('Todas', 'All', '全部')}
              </button>
            ))}

          {subTab === 'completed_orders' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => exportStoreSalesLedgerPDF(store, completedOrders, exchangeRate, lang)}
                disabled={completedOrders.length === 0}
                className="px-3 py-2 rounded-lg aurora-btn-secondary text-[#22D3EE] text-xs font-semibold flex items-center gap-1.5 min-h-[38px] disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => exportStoreSalesToCSV(store, completedOrders)}
                disabled={completedOrders.length === 0}
                className="px-3 py-2 rounded-lg bg-[#0B0F1E]/80 border border-[#34D399]/40 text-[#34D399] text-xs font-semibold flex items-center gap-1.5 min-h-[38px] disabled:opacity-40"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 1: ÓRDENES PENDIENTES */}
      {subTab === 'pending_orders' && (
        <div className="space-y-3">
          {pendingOrders.length === 0 ? (
            <div className="aurora-card rounded-2xl p-10 text-center space-y-2">
              <ShoppingBag className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-300">
                {tr('No hay órdenes pendientes con este filtro.', 'No pending orders match this filter.', '当前筛选条件下没有待处理订单。')}
              </p>
            </div>
          ) : (
            pendingOrders.map((ord) => {
              const hasActiveAlert = pendingNotifications.some(
                (n) => n.referenceId === ord.id && n.status === 'pending'
              );
              return (
                <div
                  key={ord.id}
                  className="aurora-card rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1 text-xs min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#F1F5F9] tabular-nums">
                          #{ord.invoiceNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                            ord.status === 'pending'
                              ? 'bg-[#FBBF24]/15 text-[#FBBF24]'
                              : ord.status === 'confirmed'
                                ? 'bg-[#22D3EE]/15 text-[#22D3EE]'
                                : 'bg-[#8B5CF6]/15 text-violet-300'
                          }`}
                        >
                          {translateOrderStatusLabel(ord.status, lang)}
                        </span>
                        <span className="text-[#94A3B8]">
                          · {translateSaleChannelLabel(ord.saleChannel || 'Carrito Web', lang)}
                        </span>
                        {ord.stockDeducted && (
                          <span className="text-[#34D399] font-semibold">
                            · {tr('Stock descontado', 'Stock deducted', '库存已扣减')}
                          </span>
                        )}
                        {hasActiveAlert && (
                          <span className="inline-flex items-center gap-1 text-[#FBBF24] font-semibold">
                            <BellRing className="w-3 h-3" />
                            <span>{tr('Recordatorio activo', 'Active reminder', '提醒运行中')}</span>
                          </span>
                        )}
                      </div>
                      <div className="text-slate-200">
                        <strong>{ord.customerName}</strong>
                        {ord.customerRif ? ` · ${ord.customerRif}` : ''} · {ord.customerPhone}
                        {ord.customerEmail ? ` · ${ord.customerEmail}` : ''}
                      </div>
                      <div className="text-[#94A3B8]">
                        {translateShippingTypeLabel(ord.shippingType, lang)}
                        {ord.shippingDetails ? ` (${ord.shippingDetails})` : ''} ·{' '}
                        {translatePaymentMethodLabel(ord.paymentMethod, lang)}
                      </div>
                      <div className="text-slate-300 bg-[#0B0F1E]/75 border border-cyan-400/15 rounded-lg px-3 py-2 mt-1">
                        {ord.itemsSummary}
                      </div>
                    </div>

                    <div className="flex flex-col sm:items-end justify-between gap-2 shrink-0">
                      <div className="text-left sm:text-right font-mono tabular-nums">
                        <div className="text-base font-bold text-[#22D3EE]">
                          ${ord.totalUSD.toFixed(2)} USD
                        </div>
                        <div className="text-[11px] text-[#94A3B8]">
                          {ord.totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })} Bs.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ord.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busyId === ord.id}
                            onClick={() => onOrderStatusChange(ord, 'confirmed')}
                            className="px-3 py-1.5 rounded-lg bg-[#22D3EE]/18 hover:bg-[#22D3EE]/28 border border-[#22D3EE]/40 text-[#22D3EE] text-xs font-bold min-h-[36px] whitespace-nowrap transition-colors"
                          >
                            {tr('Confirmar Pago', 'Confirm Payment', '确认付款')}
                          </button>
                        )}
                        {(ord.status === 'pending' || ord.status === 'confirmed') && (
                          <button
                            type="button"
                            disabled={busyId === ord.id}
                            onClick={() => onOrderStatusChange(ord, 'shipped')}
                            className="px-3 py-1.5 rounded-lg bg-[#8B5CF6]/20 hover:bg-[#8B5CF6]/30 border border-[#8B5CF6]/45 text-violet-200 text-xs font-bold min-h-[36px] whitespace-nowrap transition-colors"
                          >
                            {tr('Despachar', 'Dispatch', '安排发货')}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === ord.id}
                          onClick={() => onOrderStatusChange(ord, 'completed')}
                          className="px-3 py-1.5 rounded-lg bg-[#34D399]/18 hover:bg-[#34D399]/28 border border-[#34D399]/40 text-[#34D399] text-xs font-bold min-h-[36px] whitespace-nowrap transition-colors"
                        >
                          {tr('Completar', 'Complete', '标记完成')}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === ord.id}
                          onClick={() => onOrderStatusChange(ord, 'cancelled')}
                          className="px-2.5 py-1.5 rounded-lg bg-[#0B0F1E]/75 border border-[#FB7185]/35 text-[#FB7185] hover:bg-[#FB7185]/15 text-xs font-semibold min-h-[36px] whitespace-nowrap transition-colors"
                        >
                          {tr('Cancelar', 'Cancel', '取消')}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-cyan-400/15 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadInvoice(ord, 'dual')}
                        className="px-2.5 py-1.5 rounded-lg aurora-btn-secondary flex items-center gap-1.5 min-h-[34px]"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#22D3EE]" />
                        <span>{tr('PDF Dual', 'Dual PDF', '双联 PDF')}</span>
                      </button>
                      <a
                        href={`https://wa.me/${normalizeVenezuelanPhone(ord.customerPhone)}?text=${encodeURIComponent(
                          `Hola ${ord.customerName}, te contactamos de ${store.storeName} sobre tu orden pendiente #${ord.invoiceNumber} ($${ord.totalUSD.toFixed(2)} USD).`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 rounded-lg bg-[#34D399]/15 border border-[#34D399]/35 text-[#34D399] hover:bg-[#34D399]/25 flex items-center gap-1.5 min-h-[34px]"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === `rem-${ord.id}`}
                      onClick={() => handleScheduleOrderReminder(ord)}
                      className="px-3 py-1.5 rounded-lg aurora-btn-secondary text-[#22D3EE] font-semibold flex items-center gap-1.5 min-h-[34px]"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>
                        {busyId === `rem-${ord.id}`
                          ? tr('Activando...', 'Scheduling...', '正在开启...')
                          : tr('Enviar Alerta Persistente al Correo', 'Send Persistent Email Reminder', '发送持续邮件提醒')}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SECTION 2: ÓRDENES COMPLETADAS */}
      {subTab === 'completed_orders' && (
        <div className="space-y-4">
          <div className="aurora-card border-[#34D399]/25 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="text-[#94A3B8]">{tr('Órdenes Completadas', 'Completed Orders', '已完成订单数')}</div>
              <div className="text-xl font-bold font-mono text-[#F1F5F9] tabular-nums mt-0.5">
                {completedOrders.length}
              </div>
            </div>
            <div>
              <div className="text-[#94A3B8]">{tr('Ingresos Totales', 'Total Completed Revenue', '已完成总收入')}</div>
              <div className="text-xl font-bold font-mono text-[#34D399] tabular-nums mt-0.5">
                ${completedRevenueUSD.toFixed(2)} USD
              </div>
            </div>
            <div>
              <div className="text-[#94A3B8]">{tr('Ganancia Estimada Neta', 'Estimated Net Profit', '预估净利润')}</div>
              <div className="text-xl font-bold font-mono text-[#22D3EE] tabular-nums mt-0.5">
                ${completedProfitUSD.toFixed(2)} USD
              </div>
            </div>
          </div>

          {completedOrders.length === 0 ? (
            <div className="aurora-card rounded-2xl p-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-sm text-[#94A3B8]">
                {tr('Aún no hay órdenes completadas registradas.', 'No completed orders yet.', '暂无已完成订单记录。')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {completedOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="aurora-card rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#34D399] tabular-nums">
                        #{ord.invoiceNumber}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#34D399]/15 text-[#34D399] font-bold uppercase text-[10px]">
                        {translateOrderStatusLabel('completed', lang)}
                      </span>
                      <span className="text-[#F1F5F9] font-semibold">{ord.customerName}</span>
                      <span className="text-[#94A3B8]">· {ord.customerPhone}</span>
                    </div>
                    <div className="text-[#94A3B8]">
                      {translateShippingTypeLabel(ord.shippingType, lang)}
                      {ord.shippingCarrier ? ` · ${ord.shippingCarrier}` : ''}
                      {ord.trackingNumber ? ` · Guía: ${ord.trackingNumber}` : ''}
                      {' · '}
                      {translatePaymentMethodLabel(ord.paymentMethod, lang)}
                    </div>
                    <div className="text-slate-300 truncate max-w-2xl">{ord.itemsSummary}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-bold text-[#F1F5F9]">
                        ${ord.totalUSD.toFixed(2)} USD
                      </div>
                      <div className="text-[11px] text-[#94A3B8]">
                        {ord.totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })} Bs.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDownloadInvoice(ord, 'cliente')}
                      className="px-2.5 py-1.5 rounded-lg aurora-btn-secondary text-[#22D3EE] text-xs font-semibold min-h-[36px]"
                    >
                      {tr('PDF Cliente', 'Client PDF', '客户联 PDF')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadInvoice(ord, 'dueno')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0B0F1E]/75 border border-[#34D399]/35 text-[#34D399] text-xs font-semibold min-h-[36px]"
                    >
                      {tr('PDF Dueño', 'Owner PDF', '商家联 PDF')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: ENVÍOS PENDIENTES POR HACER */}
      {subTab === 'pending_shipments' && (
        <div className="space-y-3">
          {pendingShipments.length === 0 ? (
            <div className="aurora-card rounded-2xl p-10 text-center space-y-2">
              <PackageCheck className="w-8 h-8 text-[#34D399] mx-auto" />
              <p className="text-sm font-semibold text-slate-200">
                {tr('¡Todos los envíos y entregas están al día!', 'All shipments and deliveries are up to date!', '所有物流发货与自提均已处理完毕！')}
              </p>
            </div>
          ) : (
            pendingShipments.map((ord) => {
              const draft = getDraftLogistics(ord);
              return (
                <div
                  key={ord.id}
                  className="aurora-card rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                    <div className="space-y-0.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#22D3EE] tabular-nums">
                          #{ord.invoiceNumber}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#22D3EE]/15 text-[#22D3EE] font-bold text-[11px]">
                          {translateShippingTypeLabel(ord.shippingType, lang)}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#141A33] text-slate-300 text-[11px] font-semibold">
                          {translateOrderStatusLabel(ord.status, lang)}
                        </span>
                      </div>
                      <div className="text-slate-200">
                        <strong>{ord.customerName}</strong> · {ord.customerPhone}
                        {ord.shippingDetails ? ` · ${ord.shippingDetails}` : ''}
                      </div>
                    </div>
                    <div className="text-xs font-mono text-[#22D3EE] tabular-nums font-bold">
                      ${ord.totalUSD.toFixed(2)} USD
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[11px] text-[#94A3B8] block mb-1">
                        {tr('Agencia / Courier', 'Carrier / Courier', '承运物流 / 快递公司')}
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={draft.carrier}
                        onChange={(e) =>
                          setDraftLogistics(ord.id, { carrier: e.target.value }, ord)
                        }
                        placeholder="MRW / Zoom / Tealca / Delivery"
                        className="w-full px-3 py-2 aurora-input rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[#94A3B8] block mb-1">
                        {tr('Número de Guía / Tracking', 'Tracking / Waybill #', '物流追踪单号')}
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={draft.trackingNumber}
                        onChange={(e) =>
                          setDraftLogistics(ord.id, { trackingNumber: e.target.value }, ord)
                        }
                        placeholder="Ej: 0849201948"
                        className="w-full px-3 py-2 aurora-input rounded-lg text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[#94A3B8] block mb-1">
                        {tr('Notas de Despacho', 'Dispatch Notes', '发货备注')}
                      </label>
                      <input
                        type="text"
                        maxLength={300}
                        value={draft.notes}
                        onChange={(e) =>
                          setDraftLogistics(ord.id, { notes: e.target.value }, ord)
                        }
                        placeholder={tr('Agencia destino o detalle entrega', 'Destination office or delivery note', '收货网点或派送说明')}
                        className="w-full px-3 py-2 aurora-input rounded-lg text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-cyan-400/15">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === ord.id}
                        onClick={() => handleSaveLogisticsOrDispatch(ord)}
                        className="px-3 py-1.5 rounded-lg aurora-btn-secondary text-xs font-semibold min-h-[36px]"
                      >
                        {tr('Guardar Guía', 'Save Tracking', '保存单号')}
                      </button>
                      {ord.status !== 'shipped' && (
                        <button
                          type="button"
                          disabled={busyId === ord.id}
                          onClick={() => handleSaveLogisticsOrDispatch(ord, 'shipped')}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold min-h-[36px]"
                        >
                          {tr('Marcar Enviado', 'Mark Shipped', '标记为已发货')}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === ord.id}
                        onClick={() => handleSaveLogisticsOrDispatch(ord, 'completed')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold min-h-[36px]"
                      >
                        {tr('Entregado / Completar', 'Delivered / Complete', '确认签收并完成')}
                      </button>
                    </div>
                    <a
                      href={`https://wa.me/${normalizeVenezuelanPhone(ord.customerPhone)}?text=${encodeURIComponent(
                        `Hola ${ord.customerName}, tu pedido #${ord.invoiceNumber} de ${store.storeName} (${ord.shippingType}) está siendo gestionado por ${draft.carrier || 'nuestro equipo'}${draft.trackingNumber ? ` · N° de Guía: ${draft.trackingNumber}` : ''}.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/35 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 min-h-[36px]"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{tr('Enviar Guía por WhatsApp', 'Send Guide via WhatsApp', 'WhatsApp 发送物流单号')}</span>
                    </a>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SECTION 4: SOLICITUDES PENDIENTES DE CLIENTES */}
      {subTab === 'customer_requests' && (
        <div className="space-y-4">
          {filteredRequests.length === 0 ? (
            <div className="aurora-card rounded-2xl p-10 text-center space-y-2">
              <MessageCircle className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-sm text-[#94A3B8]">
                {tr(
                  'No hay solicitudes de clientes con el filtro actual. Tus compradores pueden enviarte consultas o cotizaciones directo desde tu catálogo web.',
                  'No customer requests match this filter. Buyers can submit inquiries directly from your catalog.',
                  '当前筛选下无客户请求。买家可在店铺目录页面向您提交咨询或报价单。'
                )}
              </p>
            </div>
          ) : (
            filteredRequests.map((req) => {
              const replyDraft = requestReplyDrafts[req.id] ?? req.adminResponse ?? '';
              return (
                <div
                  key={req.id}
                  className="aurora-card rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-2 text-xs">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-[#8B5CF6]/18 text-violet-300 font-bold text-[11px]">
                          {requestTypeLabel(req.requestType)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[11px] uppercase ${
                            req.status === 'resolved'
                              ? 'bg-[#34D399]/15 text-[#34D399]'
                              : req.status === 'in_progress'
                                ? 'bg-[#22D3EE]/15 text-[#22D3EE]'
                                : 'bg-[#FBBF24]/15 text-[#FBBF24]'
                          }`}
                        >
                          {req.status === 'pending'
                            ? tr('Pendiente', 'Pending', '待处理')
                            : req.status === 'in_progress'
                              ? tr('En Proceso', 'In Progress', '处理中')
                              : req.status === 'resolved'
                                ? tr('Resuelta', 'Resolved', '已解决')
                                : tr('Cancelada', 'Cancelled', '已取消')}
                        </span>
                        <span className="text-sm font-semibold text-[#F1F5F9]">{req.subject}</span>
                      </div>
                      <div className="text-slate-300">
                        <strong>{req.customerName}</strong>
                        {req.customerPhone ? ` · ${req.customerPhone}` : ''}
                        {req.customerEmail ? ` · ${req.customerEmail}` : ''}
                        {req.productName ? ` · Producto: ${req.productName}` : ''}
                        {req.orderRef ? ` · Ref: ${req.orderRef}` : ''}
                      </div>
                      <p className="text-slate-300 bg-[#0B0F1E]/75 border border-cyan-400/15 rounded-lg p-3 leading-relaxed">
                        {req.message}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={replyDraft}
                      onChange={(e) =>
                        setRequestReplyDrafts((prev) => ({
                          ...prev,
                          [req.id]: e.target.value,
                        }))
                      }
                      placeholder={tr(
                        'Escribe respuesta o resolución interna para esta solicitud...',
                        'Write admin response or resolution note...',
                        '填写客服回复或处理结果备注...'
                      )}
                      className="w-full px-3 py-2 aurora-input rounded-xl text-xs"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {req.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleUpdateRequest(req, 'in_progress')}
                            className="px-3 py-1.5 rounded-lg bg-[#22D3EE]/18 hover:bg-[#22D3EE]/28 border border-[#22D3EE]/40 text-[#22D3EE] text-xs font-bold min-h-[36px]"
                          >
                            {tr('En Proceso', 'Mark In Progress', '标记处理中')}
                          </button>
                        )}
                        {req.status !== 'resolved' && (
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleUpdateRequest(req, 'resolved')}
                            className="px-3 py-1.5 rounded-lg bg-[#34D399]/18 hover:bg-[#34D399]/28 border border-[#34D399]/40 text-[#34D399] text-xs font-bold min-h-[36px]"
                          >
                            {tr('Resolver y Cerrar', 'Resolve & Close', '解决并关闭')}
                          </button>
                        )}
                        {req.customerPhone && (
                          <a
                            href={`https://wa.me/${normalizeVenezuelanPhone(req.customerPhone)}?text=${encodeURIComponent(
                              `Hola ${req.customerName}, te respondemos de ${store.storeName} sobre "${req.subject}": ${replyDraft || 'Estamos atendiendo tu solicitud.'}`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-lg bg-[#34D399]/15 border border-[#34D399]/35 text-[#34D399] text-xs font-semibold flex items-center gap-1.5 min-h-[36px]"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                      </div>
                      {req.status !== 'resolved' && req.status !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={busyId === `req-rem-${req.id}`}
                          onClick={() => handleScheduleRequestReminder(req)}
                          className="px-3 py-1.5 rounded-lg aurora-btn-secondary text-[#22D3EE] text-xs font-semibold flex items-center gap-1.5 min-h-[36px]"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>{tr('Alerta Email Persistente', 'Persistent Email Alert', '发送持久邮件提醒')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {/* Open Store Vector Escalation Tickets */}
          {vectorTickets.filter((vt) => vt.status !== 'resolved').length > 0 && (
            <div className="aurora-card border-[#FBBF24]/30 rounded-2xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#FBBF24] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                <span>
                  {tr(
                    `Tickets Escalados Vector (${vectorTickets.filter((vt) => vt.status !== 'resolved').length})`,
                    `Vector Escalated Tickets (${vectorTickets.filter((vt) => vt.status !== 'resolved').length})`,
                    `Vector 人工升级工单 (${vectorTickets.filter((vt) => vt.status !== 'resolved').length})`
                  )}
                </span>
              </h3>
              <div className="space-y-2">
                {vectorTickets
                  .filter((vt) => vt.status !== 'resolved')
                  .map((vt) => (
                    <div
                      key={vt.id}
                      className="p-3 rounded-xl bg-[#0B0F1E]/75 border border-cyan-400/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="font-semibold text-[#F1F5F9]">
                          {vt.ticketNumber} · {vt.customerName} ({vt.level})
                        </div>
                        <div className="text-[#94A3B8]">{vt.summary}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await updateVectorTicketStatus(vt, { status: 'resolved' });
                          await markNotificationsCompletedByReference(store.id, pendingNotifications, vt.id, user);
                          onNotify(tr(`Ticket ${vt.ticketNumber} resuelto.`, `Ticket ${vt.ticketNumber} resolved.`, `工单 ${vt.ticketNumber} 已解决。`));
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#34D399]/18 hover:bg-[#34D399]/28 border border-[#34D399]/40 text-[#34D399] font-bold text-xs shrink-0 min-h-[36px]"
                      >
                        {tr('Resolver Ticket', 'Resolve Ticket', '解决工单')}
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 5: USUARIOS EN PENDIENTE + COLA PERSISTENTE AL CORREO */}
      {subTab === 'pending_users' && (
        <div className="space-y-6">
          {/* A. Pending Users in Checkout Cart or Admin Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 aurora-card rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-cyan-400/15 pb-3">
                <div>
                  <h3 className="text-sm sm:text-base font-semibold text-[#F1F5F9] font-display flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#22D3EE]" />
                    <span>
                      {tr(
                        `Usuarios en Proceso de Compra o Panel (${activePendingUsers.length})`,
                        `Pending Checkout & Admin Users (${activePendingUsers.length})`,
                        `结算中及管理后台待办用户 (${activePendingUsers.length})`
                      )}
                    </span>
                  </h3>
                  <p className="text-[11px] text-[#94A3B8] mt-0.5">
                    {tr(
                      'Compradores detectados en carrito/checkout sin completar su orden o tareas administrativas asignadas con correo.',
                      'Shoppers detected in active cart/checkout before completing or admin tasks assigned via email.',
                      '自动捕捉购物车尚未结账的用户，或指派至管理后台邮箱跟进的待办任务。'
                    )}
                  </p>
                </div>
              </div>

              {activePendingUsers.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#0B0F1E]/75 border border-cyan-400/15 text-center text-xs text-[#94A3B8]">
                  {tr(
                    'No hay usuarios con carritos pendientes sin finalizar en este momento.',
                    'No shoppers with pending unfinished carts right now.',
                    '当前暂无滞留在结账流程中的买家。'
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activePendingUsers.map((pu) => (
                    <div
                      key={pu.id}
                      className="p-3.5 rounded-xl bg-[#0B0F1E]/75 border border-cyan-400/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#F1F5F9]">{pu.userName}</span>
                          <span className="px-2 py-0.5 rounded bg-[#FBBF24]/15 text-[#FBBF24] text-[10px] font-bold uppercase">
                            {pu.source === 'admin_panel'
                              ? tr('Panel Admin', 'Admin Panel', '管理面板')
                              : tr('Compra en Carrito', 'Checkout Cart', '购物车结账中')}
                          </span>
                          <span className="text-[#94A3B8] font-mono truncate">{pu.userEmail}</span>
                        </div>
                        <div className="text-slate-300">{pu.stageLabel}</div>
                        {pu.itemsCount > 0 && (
                          <div className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
                            {pu.itemsCount} ítems · ${pu.subtotalUSD.toFixed(2)} USD
                            {pu.itemsSummary ? ` · ${pu.itemsSummary}` : ''}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === `pu-rem-${pu.id}`}
                          onClick={() => handleSchedulePendingUserReminder(pu)}
                          className="px-3 py-1.5 rounded-lg aurora-btn-secondary text-[#22D3EE] font-semibold text-xs flex items-center gap-1.5 min-h-[34px]"
                        >
                          <BellRing className="w-3.5 h-3.5" />
                          <span>{tr('Notificar al Correo', 'Email Reminder', '发送持久邮件')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updatePendingUserStatusByOwner(store.id, pu.id, 'completed');
                            await markNotificationsCompletedByReference(store.id, pendingNotifications, pu.id, user);
                            onNotify(tr(`Usuario "${pu.userName}" marcado completado.`, `User "${pu.userName}" marked completed.`, `已将“${pu.userName}”标记为完成。`));
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#34D399]/18 hover:bg-[#34D399]/28 border border-[#34D399]/40 text-[#34D399] font-bold text-xs min-h-[34px]"
                        >
                          {tr('Completar', 'Complete', '标记完成')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Auto Detected Admin Panel Tasks */}
              {autoAdminPanelItems.length > 0 && (
                <div className="pt-2 border-t border-cyan-400/15 space-y-2">
                  <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-[#22D3EE]" />
                    <span>{tr('Pendientes Detectados en tu Panel Administrativo', 'Detected Admin Panel Pending Items', '系统检测到的管理后台待办')}</span>
                  </div>
                  {autoAdminPanelItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-[#0B0F1E]/75 border border-[#22D3EE]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="font-semibold text-[#F1F5F9]">{item.title}</div>
                        <div className="text-[11px] text-[#94A3B8]">{item.detail}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.onAction && item.actionLabel && (
                          <button
                            type="button"
                            onClick={item.onAction}
                            className="px-3 py-1.5 rounded-lg aurora-btn-secondary text-[11px] font-semibold min-h-[32px]"
                          >
                            {item.actionLabel}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* B. Create Admin Panel Pending Item with Persistent Email Schedule */}
            <form
              onSubmit={handleCreateAdminPendingTask}
              className="lg:col-span-5 aurora-card rounded-2xl p-5 space-y-3.5 h-fit"
            >
              <h3 className="text-sm sm:text-base font-semibold text-[#F1F5F9] font-display flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#22D3EE]" />
                <span>
                  {tr(
                    'Programar Pendiente Administrativo Persistente',
                    'Schedule Persistent Admin Reminder',
                    '创建持久后台提醒任务'
                  )}
                </span>
              </h3>
              <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                {tr(
                  'El correo recibirá recordatorios continuos en el intervalo configurado hasta que marques este pendiente como completado.',
                  'Target email will receive persistent reminders at the configured cadence until you mark it completed.',
                  '系统将按所选间隔持续发送提醒邮件至目标邮箱，直到您将其标记为“已完成”。'
                )}
              </p>

              <div>
                <label className="text-xs text-slate-300 block mb-1">
                  {tr('Descripción del Pendiente *', 'Pending Task Title *', '待办事项标题 *')}
                </label>
                <input
                  required
                  type="text"
                  maxLength={140}
                  value={newAdminTaskTitle}
                  onChange={(e) => setNewAdminTaskTitle(e.target.value)}
                  placeholder={tr('Ej: Confirmar transferencia Zelle cliente #FAC-4821', 'Ex: Verify Zelle payment for #FAC-4821', '例如：核实客户 #FAC-4821 付款')}
                  className="w-full px-3 py-2 aurora-input rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="text-xs text-slate-300 block mb-1">
                  {tr('Correo Receptor (Admin / Staff / Usuario) *', 'Recipient Email *', '接收邮箱 *')}
                </label>
                <input
                  required
                  type="email"
                  maxLength={160}
                  value={newAdminTaskEmail}
                  onChange={(e) => setNewAdminTaskEmail(e.target.value)}
                  placeholder="administracion@tutienda.com"
                  className="w-full px-3 py-2 aurora-input rounded-xl text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs text-slate-300 block mb-1">
                    {tr('Frecuencia (min)', 'Cadence (min)', '发送频率(分钟)')}
                  </label>
                  <select
                    value={newAdminTaskInterval}
                    onChange={(e) => setNewAdminTaskInterval(Number(e.target.value))}
                    className="w-full px-3 py-2 aurora-input rounded-xl text-xs"
                  >
                    <option value={15}>{tr('Cada 15 minutos', 'Every 15 min', '每 15 分钟')}</option>
                    <option value={30}>{tr('Cada 30 minutos', 'Every 30 min', '每 30 分钟')}</option>
                    <option value={60}>{tr('Cada 1 hora', 'Every 1 hour', '每 1 小时')}</option>
                    <option value={360}>{tr('Cada 6 horas', 'Every 6 hours', '每 6 小时')}</option>
                    <option value={1440}>{tr('Cada 24 horas', 'Every 24 hours', '每 24 小时')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-300 block mb-1">
                    {tr('Máximo de envíos', 'Max attempts', '最大发送次数')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={newAdminTaskMax}
                    onChange={(e) => setNewAdminTaskMax(Math.max(1, Number(e.target.value) || 12))}
                    className="w-full px-3 py-2 aurora-input rounded-xl text-xs font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busyId === 'create-admin-task'}
                className="w-full py-2.5 rounded-xl aurora-btn-primary text-xs flex items-center justify-center gap-2 min-h-[42px]"
              >
                <BellRing className="w-4 h-4" />
                <span>
                  {busyId === 'create-admin-task'
                    ? tr('Programando...', 'Scheduling...', '正在开启...')
                    : tr('Activar Notificación Persistente', 'Activate Persistent Alert', '激活持久邮件提醒')}
                </span>
              </button>
            </form>
          </div>

          {/* C. Live Queue of Persistent Email Notifications */}
          <div className="aurora-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-400/15 pb-3">
              <div>
                <h3 className="text-sm sm:text-base font-semibold text-[#F1F5F9] font-display flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#22D3EE]" />
                  <span>
                    {tr(
                      `Cola Persistente de Correos hasta Completarse (${pendingNotifications.length})`,
                      `Persistent Email Queue Until Completed (${pendingNotifications.length})`,
                      `直达邮箱的持久提醒队列 (${pendingNotifications.length})`
                    )}
                  </span>
                </h3>
                <p className="text-[11px] text-[#94A3B8]">
                  {tr(
                    'Los avisos activos se reenvían automáticamente en cada ciclo hasta que la orden, envío, solicitud o compra sea completada.',
                    'Active alerts resend automatically on each cadence cycle until the linked order, shipment, request, or checkout finishes.',
                    '处于活跃状态的提醒将按设定间隔持续发送，直至对应的订单、发货、客户请求或购物车结账完成。'
                  )}
                </p>
              </div>
            </div>

            {pendingNotifications.length === 0 ? (
              <div className="p-8 rounded-xl bg-[#0B0F1E]/75 border border-cyan-400/15 text-center text-xs text-[#94A3B8]">
                {tr(
                  'No hay recordatorios persistentes registrados aún. Usa los botones "Enviar Alerta Persistente al Correo" en órdenes, solicitudes o usuarios pendientes.',
                  'No persistent email reminders queued yet. Use "Send Persistent Email Reminder" on orders, requests, or pending users.',
                  '暂无持久邮件提醒记录。可在订单、客户请求或待办用户中点击“发送持久邮件提醒”来开启。'
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {pendingNotifications.map((ntf) => {
                  const etaMin = Math.max(
                    0,
                    Math.round((ntf.nextAttemptAtMs - Date.now()) / 60_000)
                  );
                  return (
                    <div
                      key={ntf.id}
                      className="p-4 rounded-xl bg-[#0B0F1E]/75 border border-cyan-400/15 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              ntf.status === 'completed'
                                ? 'bg-[#34D399]/15 text-[#34D399]'
                                : ntf.status === 'paused'
                                  ? 'bg-[#141A33] text-[#94A3B8]'
                                  : 'bg-[#FBBF24]/15 text-[#FBBF24]'
                            }`}
                          >
                            {ntf.status === 'completed'
                              ? tr('Completado (Detenido)', 'Completed (Stopped)', '已完成（已停止）')
                              : ntf.status === 'paused'
                                ? tr('Pausado', 'Paused', '已暂停')
                                : tr('Activo Persistente', 'Active Persistent', '持续提醒中')}
                          </span>
                          <span className="text-[#22D3EE] font-semibold">
                            {categoryLabel(ntf.category)}
                          </span>
                          <span className="text-[#F1F5F9] font-semibold truncate">
                            {ntf.referenceLabel}
                          </span>
                        </div>
                        <div className="text-slate-300">
                          {tr('Para:', 'To:', '收件人:')} <strong>{ntf.targetEmail}</strong> ({ntf.recipientRole === 'buyer' ? tr('Comprador', 'Buyer', '买家') : tr('Admin Tienda', 'Store Admin', '管理员')})
                        </div>
                        <div className="text-[11px] text-[#94A3B8] font-mono tabular-nums flex flex-wrap gap-x-3 gap-y-1">
                          <span>
                            {tr('Envíos:', 'Sent:', '已发次数:')} {ntf.attemptsCount}/{ntf.maxAttempts}
                          </span>
                          <span>
                            {tr('Cada:', 'Interval:', '间隔:')} {ntf.intervalMinutes} min
                          </span>
                          {ntf.status === 'pending' && (
                            <span>
                              {tr('Próximo envío:', 'Next dispatch:', '下次发送:')}{' '}
                              {etaMin === 0 ? tr('Listo ahora', 'Due now', '即将发送') : `~${etaMin} min`}
                            </span>
                          )}
                          {ntf.lastDeliveryChannel && (
                            <span className="text-[#34D399]">[{ntf.lastDeliveryChannel}]</span>
                          )}
                        </div>
                        {ntf.lastError && ntf.status === 'pending' && (
                          <div className="text-[11px] text-[#FB7185]">
                            {ntf.lastError}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {ntf.status !== 'completed' && (
                          <>
                            <select
                              value={ntf.intervalMinutes}
                              onChange={(e) =>
                                updatePendingNotificationSchedule(
                                  store.id,
                                  ntf.id,
                                  Number(e.target.value),
                                  ntf.maxAttempts
                                )
                              }
                              className="px-2 py-1.5 rounded-lg aurora-input text-[11px] min-h-[34px]"
                              title={tr('Cambiar frecuencia', 'Change interval', '调整发送频率')}
                            >
                              <option value={15}>15m</option>
                              <option value={30}>30m</option>
                              <option value={60}>1h</option>
                              <option value={360}>6h</option>
                              <option value={1440}>24h</option>
                            </select>
                            <button
                              type="button"
                              disabled={busyId === `send-${ntf.id}`}
                              onClick={() => handleDispatchNow(ntf)}
                              className="px-2.5 py-1.5 rounded-lg aurora-btn-primary text-[11px] flex items-center gap-1 min-h-[34px]"
                            >
                              <Send className="w-3 h-3" />
                              <span>{tr('Enviar Ya', 'Send Now', '立即发送')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                togglePendingNotificationStatus(
                                  store.id,
                                  ntf,
                                  ntf.status === 'pending' ? 'paused' : 'pending'
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg aurora-btn-secondary text-[11px] flex items-center gap-1 min-h-[34px]"
                            >
                              {ntf.status === 'pending' ? (
                                <>
                                  <Pause className="w-3 h-3" />
                                  <span>{tr('Pausar', 'Pause', '暂停')}</span>
                                </>
                              ) : (
                                <>
                                  <Play className="w-3 h-3" />
                                  <span>{tr('Reanudar', 'Resume', '恢复')}</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => markPendingNotificationCompleted(store.id, ntf.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#34D399]/18 hover:bg-[#34D399]/28 border border-[#34D399]/40 text-[#34D399] font-bold text-[11px] min-h-[34px]"
                            >
                              {tr('Completar y Detener', 'Complete & Stop', '完成并停止')}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => deletePendingNotification(store.id, ntf.id)}
                          className="p-2 rounded-lg bg-[#FB7185]/12 border border-[#FB7185]/30 text-[#FB7185] hover:bg-[#FB7185]/22 min-h-[34px]"
                          title={tr('Eliminar de cola', 'Delete from queue', '从队列移除')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
