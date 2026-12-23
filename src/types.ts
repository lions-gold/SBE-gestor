export interface Product {
  id: string;
  name: string;
  category: string;
  sku: string;
  stock: number;
  minStock: number;
  costUSD: number;
  priceUSD: number;
  unit: string;
  barcode: string;
  image?: string;
  imageUrls?: string[];
  videoUrl?: string;
  videoUrls?: string[];
  description?: string;
  rating?: number;
  turnoverRate?: 'Alta' | 'Media' | 'Baja';
  batchNumber?: string;
  supplier?: string;
  location?:
    | 'Depósito Principal'
    | 'Exhibición Tienda'
    | 'Cava Refrigerada'
    | 'Cava Principal'
    | 'Barra Central'
    | 'Estantería Premium'
    | 'Depósito Seco';
  expirationDate?: string;
  storefrontProductId?: string;
  availableSizes?: string[];
  sizeGuide?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedSize?: string;
}

export type PaymentMethod =
  | 'Pago Móvil'
  | 'Efectivo USD'
  | 'Efectivo Bs'
  | 'Punto de Venta'
  | 'Zelle'
  | 'Fiado (Crédito)'
  | (string & {});

export interface Sale {
  id: string;
  receiptNumber: string;
  date: string;
  customerName: string;
  customerRIF?: string;
  items: CartItem[];
  subtotalUSD: number;
  subtotalBs: number;
  paymentMethod: PaymentMethod;
  exchangeRate: number;
  status: 'Completada' | 'Pendiente (Fiado)';
  // SENIAT Fiscal & IGTF fields
  baseAmountUSD?: number;
  ivaUSD?: number;
  igtfRate?: number; // 0.03 for foreign currency payments (Efectivo USD, Zelle)
  igtfAmountUSD?: number;
  totalWithIgtfUSD?: number;
  totalWithIgtfBs?: number;
  fiscalInvoiceNumber?: string;
  fiscalControlNumber?: string;
  fiscalZReportNumber?: string;
  fiscalDeviceSerial?: string;
  cashierName?: string;
}

export type FiscalPrinterBrand = 'The Factory HKA' | 'BMC / Bematech' | 'Elepunto / Epson' | 'Aclas';

export interface FiscalPrinterConfig {
  brand: FiscalPrinterBrand;
  model: string;
  serialNumber: string; // e.g. HKA0084920
  connectionType: 'USB / Serial COM' | 'TCP/IP Red' | 'Spooler Fiscal HKA';
  port: string; // e.g. COM1 or 192.168.1.150:8080
  baudRate: number;
  autoPrintInvoice: boolean;
  currentZReport: number;
  currentInvoiceNum: number;
  headerCompany: string;
  headerRIF: string;
  headerAddress: string;
}

export interface PurchaseInvoice {
  id: string;
  operationNumber: number;
  date: string;
  invoiceNumber: string;
  controlNumber: string;
  supplierName: string;
  supplierRIF: string;
  exemptAmountUSD: number;
  baseAmountUSD: number;
  ivaRate: number; // 0.16
  ivaAmountUSD: number;
  totalAmountUSD: number;
  retentionRate: number; // 0.75, 1.00, or 0
  retentionAmountUSD: number;
  category: 'Licores' | 'Cervezas' | 'Insumos / Hielo' | 'Servicios' | 'Otro';
  notes?: string;
}

export interface CashClosingRecord {
  id: string;
  closingNumber: string;
  date: string;
  timestamp: string;
  cashierName: string;
  exchangeRate: number;
  zReportNumber: string;
  byPaymentMethod: Record<
    string,
    {
      count: number;
      totalUSD: number;
      totalBs: number;
      igtfUSD: number;
    }
  >;
  totalSalesUSD: number;
  totalSalesBs: number;
  totalBaseUSD: number;
  totalIVAUSD: number;
  totalIGTFUSD: number;
  totalIGTFBs: number;
  declaredCashUSD: number;
  declaredCashBs: number;
  expectedCashUSD: number;
  expectedCashBs: number;
  differenceUSD: number;
  differenceBs: number;
  totalTransactions: number;
  status: 'Cuadrada' | 'Con Diferencia';
  notes?: string;
}

export interface Debtor {
  id: string;
  name: string;
  phone: string;
  balanceUSD: number;
  lastPurchaseDate: string;
  notes: string;
  history: {
    date: string;
    description: string;
    amountUSD: number;
    type: 'cargo' | 'abono';
  }[];
}

export interface CashMovement {
  id: string;
  type: 'ingreso' | 'gasto';
  category: 'Venta' | 'Inventario' | 'Servicios' | 'Caja Chica' | 'Nómina' | 'Otro';
  description: string;
  amountUSD: number;
  date: string;
}

export type EmailProviderType = 'resend' | 'smtp';

export interface EmailAlertConfig {
  recipientEmail: string;
  secondaryEmail?: string;
  isEnabled: boolean;
  frequency: 'immediate' | 'daily';
  notifyOnPOS: boolean;
  notifyOnManualAdjustment: boolean;
}

export interface StoreEmailConfig {
  storeId: string;
  ownerUid: string;
  provider: EmailProviderType;
  isEnabled: boolean;
  recipientEmail: string;
  secondaryEmail?: string;
  fromName?: string;
  fromEmail?: string;
  resendApiKey?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpPass?: string;
  alertOnCriticalStock: boolean;
  notifyOnPOS: boolean;
  notifyOnManualAdjustment: boolean;
  alertFrequency: 'immediate' | 'daily';
  sendSalesReports: boolean;
  salesReportFrequency: 'per_sale' | 'daily_closing' | 'manual';
  lastTestStatus?: string;
  lastTestAt?: string;
  updatedAt?: unknown;
}

export interface StockAlertEmailLog {
  id: string;
  timestamp: string;
  recipientEmail: string;
  subject: string;
  triggerEvent: string;
  kind?: 'stock_alert' | 'sales_report' | 'test';
  deliveryChannel?: 'smtp' | 'resend' | 'offline_queue' | 'simulated';
  errorDetail?: string;
  products: {
    id: string;
    name: string;
    sku: string;
    currentStock: number;
    minStock: number;
    unit: string;
    costUSD: number;
  }[];
  status:
    | 'Simulado y Enviado'
    | 'Enviado (SMTP)'
    | 'Enviado (Resend)'
    | 'Error de Envío'
    | 'En Cola Offline';
}

export type InventoryAuditType = 
  | 'Merma por Rotura' 
  | 'Vencimiento' 
  | 'Desvío / Pérdida' 
  | 'Degustación / Cortesía' 
  | 'Ajuste Físico';

export interface InventoryAuditLog {
  id: string;
  date: string;
  productId: string;
  productName: string;
  sku: string;
  type: InventoryAuditType;
  quantity: number;
  unitCostUSD: number;
  totalLossUSD: number;
  totalLossBs: number;
  auditorName: string;
  location: string;
  notes: string;
}

export interface TraceabilityStep {
  stage: 'Recepción Proveedor' | 'Ingreso a Cava' | 'Traslado a Barra' | 'Venta al Consumidor' | 'Auditoría / Merma';
  timestamp: string;
  description: string;
  referenceDoc?: string;
  performedBy: string;
}

export interface ProductBatchTrace {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  batchNumber: string;
  supplierName: string; // e.g. "Cervecería Polar C.A.", "Ron Santa Teresa C.A.", "DUSA"
  supplierRIF: string; // e.g. "J-00041312-4"
  purchaseInvoiceNumber: string; // e.g. "FC-0049102"
  purchaseControlNumber: string;
  entryDate: string;
  expirationDate?: string;
  initialQuantity: number;
  currentQuantity: number;
  storageLocation: string;
  status: 'En Almacén' | 'En Barra' | 'Agotado' | 'En Cuarentena';
  steps: TraceabilityStep[];
}

// -----------------------------------------------------------------------------
// Multi-SaaS E-Commerce & Subscription Types
// -----------------------------------------------------------------------------

export type StoreStatus = 'pending' | 'active' | 'suspended';

export type PlatformPaymentCurrency = 'USD' | 'Bs' | 'USDT' | 'EUR' | 'Otro';

export interface PlatformPaymentMethod {
  id: string;
  name: string;
  currency: PlatformPaymentCurrency;
  accountHolder: string;
  accountDetails: string;
  instructions?: string;
  qrImageUrl?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreSubscriptionPaymentMethod {
  id: string;
  storeId: string;
  storeName: string;
  ownerUid: string;
  name: string;
  currency: PlatformPaymentCurrency;
  accountHolder: string;
  accountDetails: string;
  instructions?: string;
  qrImageUrl?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SalesPaymentMethod {
  id: string;
  name: string;
  currency: PlatformPaymentCurrency;
  appliesIgtf: boolean;
  description?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StorePaymentMethod {
  id: string;
  storeId: string;
  ownerUid: string;
  name: string;
  currency: PlatformPaymentCurrency;
  accountHolder: string;
  accountDetails: string;
  instructions?: string;
  qrImageUrl?: string;
  appliesIgtf: boolean;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SubscriptionPaymentMethod =
  | 'Transferencia Bancaria'
  | 'Pago Móvil'
  | 'Binance Pay'
  | 'Bybit'
  | 'Cupón Referido'
  | (string & {});

export interface PlatformBillingSettings {
  monthlyPriceUSD: number;
  bankTransfers: string;
  pagoMovil: string;
  binancePay: string;
  bybitPay: string;
  binanceQrUrl?: string;
  bybitQrUrl?: string;
  supportWhatsapp: string;
  warehousePosEnabled?: boolean;
  referralRewardUSD?: number;
  starterPriceUSD?: number;
  proPriceUSD?: number;
  enterprisePriceUSD?: number;
  updatedAt?: unknown;
}

export interface StoreSocialLinks {
  instagram?: string;
  tiktok?: string;
  facebook?: string;
  x?: string;
  youtube?: string;
  telegram?: string;
  website?: string;
}

export type StorePlanTier = 'starter' | 'pro' | 'enterprise';

export interface StoreTenant {
  id: string;
  slug: string;
  ownerUid: string;
  storeName: string;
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
  status: StoreStatus;
  subscriptionPriceUSD: number;
  planTier?: StorePlanTier;
  billingCycle?: 'monthly' | 'annual';
  subscriptionExpiresAt?: string;
  autoRenewEnabled?: boolean;
  customDomain?: string;
  customDomainVerified?: boolean;
  customDomainVerificationToken?: string;
  customDomainCheckedAt?: string;
  nationalShippingEnabled: boolean;
  nationalCouriers?: string;
  localDeliveryEnabled: boolean;
  localDeliveryFeeUSD?: number;
  localDeliveryZone?: string;
  pickupEnabled: boolean;
  warehousePosEnabled?: boolean;
  clothingSizesEnabled?: boolean;
  defaultClothingSizes?: string[];
  referralCode?: string;
  referredByCode?: string;
  referredByStoreId?: string;
  referredByStoreName?: string;
  referralRewardGranted?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StorePrivateAccount {
  storeId: string;
  ownerUid: string;
  ownerEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreOwnerClaim {
  id: string;
  storeId: string;
  storeName: string;
  ownerName: string;
  ownerEmail: string;
  pendingOwnerUid: string;
  claimedByUid?: string;
  status: 'pending_claim' | 'claimed';
  createdByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubscriptionPayment {
  id: string;
  storeId: string;
  storeName: string;
  ownerUid: string;
  ownerEmail: string;
  ownerWhatsapp?: string;
  amountUSD: number;
  paymentMethod: SubscriptionPaymentMethod;
  referenceNumber: string;
  payerInfo?: string;
  notes?: string;
  proofImageUrl?: string;
  couponId?: string;
  couponCode?: string;
  discountUSD?: number;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReferralCodeLookup {
  code: string;
  storeId: string;
  storeName: string;
  ownerUid: string;
  createdAt?: unknown;
}

export interface StoreReferral {
  id: string;
  referrerStoreId: string;
  referrerStoreName: string;
  referrerOwnerUid: string;
  referrerCode: string;
  referredStoreId: string;
  referredStoreName: string;
  referredOwnerUid: string;
  status: 'registered' | 'rewarded';
  rewardCouponId?: string;
  rewardCouponCode?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReferralCoupon {
  id: string;
  code: string;
  storeId: string;
  storeName: string;
  ownerUid: string;
  discountUSD: number;
  sourceReferralId?: string;
  referredStoreName?: string;
  status: 'available' | 'applied' | 'redeemed';
  appliedPaymentId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type EmailDeliveryChannel = 'smtp' | 'resend' | 'cloud_inbox_mailto';

export interface AdminEmailDispatch {
  id: string;
  mode: 'individual' | 'collective';
  subject: string;
  body: string;
  recipientCount: number;
  recipientEmailsSummary: string;
  targetStoreNames?: string;
  sentByEmail: string;
  deliveryChannel: EmailDeliveryChannel;
  createdAt?: unknown;
}

export interface StoreInboxMessage {
  id: string;
  storeId: string;
  storeOwnerUid: string;
  subject: string;
  body: string;
  senderEmail: string;
  category: 'admin_email' | 'referral_reward' | 'system';
  isRead: boolean;
  createdAt?: unknown;
}

export interface StoreProduct {
  id: string;
  storeId: string;
  ownerUid: string;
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
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ShippingType = 'Envío Nacional' | 'Delivery Local' | 'Retiro en Tienda';

export interface StoreCartItem {
  product: StoreProduct;
  quantity: number;
  selectedSize?: string;
}

export interface StoreOrderItem {
  id: string;
  orderId: string;
  storeId: string;
  storeOwnerUid: string;
  customerUid: string;
  productId: string;
  productName: string;
  sku?: string;
  unit?: string;
  selectedSize?: string;
  quantity: number;
  unitPriceUSD: number;
  unitCostUSD?: number;
  subtotalUSD: number;
}

export interface StoreOrder {
  id: string;
  storeId: string;
  storeOwnerUid: string;
  customerUid: string;
  invoiceNumber: string;
  customerName: string;
  customerRif?: string;
  customerPhone: string;
  customerEmail?: string;
  shippingType: ShippingType;
  shippingDetails?: string;
  shippingCarrier?: string;
  trackingNumber?: string;
  shippingNotes?: string;
  dispatchedAt?: string;
  shippingFeeUSD: number;
  paymentMethod: string;
  promoCouponCode?: string;
  promoDiscountUSD?: number;
  subtotalUSD: number;
  totalUSD: number;
  totalBs: number;
  exchangeRate: number;
  itemsSummary: string;
  itemsCount?: number;
  estimatedCostUSD?: number;
  estimatedProfitUSD?: number;
  stockDeducted?: boolean;
  saleChannel?: 'Carrito Web' | 'Venta Directa Tienda';
  status: 'pending' | 'confirmed' | 'shipped' | 'completed' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

// -----------------------------------------------------------------------------
// Store Operations Control, Customer Requests, Pending Users & Persistent Email
// -----------------------------------------------------------------------------

export type CustomerRequestType =
  | 'consulta_producto'
  | 'cotizacion'
  | 'pedido_especial'
  | 'soporte_envio'
  | 'reclamo'
  | 'otro';

export type CustomerRequestStatus = 'pending' | 'in_progress' | 'resolved' | 'cancelled';

export interface CustomerRequest {
  id: string;
  storeId: string;
  storeName: string;
  storeOwnerUid: string;
  customerUid: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  requestType: CustomerRequestType;
  subject: string;
  message: string;
  productName?: string;
  orderRef?: string;
  status: CustomerRequestStatus;
  adminResponse?: string;
  respondedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PendingUserSource = 'checkout_cart' | 'admin_panel';
export type PendingUserStatus = 'pending' | 'completed' | 'cancelled';

export interface PendingCheckoutUser {
  id: string;
  storeId: string;
  storeName: string;
  storeOwnerUid: string;
  userUid: string;
  userName: string;
  userEmail: string;
  userPhone?: string;
  source: PendingUserSource;
  status: PendingUserStatus;
  stageLabel: string;
  itemsCount: number;
  subtotalUSD: number;
  itemsSummary?: string;
  lastActivityAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PendingNotificationCategory =
  | 'pending_order'
  | 'pending_shipment'
  | 'customer_request'
  | 'pending_checkout'
  | 'admin_panel_pending';

export type PendingNotificationStatus = 'pending' | 'paused' | 'completed';

export interface StorePendingNotification {
  id: string;
  storeId: string;
  storeName: string;
  storeOwnerUid: string;
  targetUid?: string;
  targetEmail: string;
  targetName: string;
  recipientRole: 'buyer' | 'admin';
  category: PendingNotificationCategory;
  referenceId: string;
  referenceLabel: string;
  subject: string;
  bodySummary: string;
  status: PendingNotificationStatus;
  intervalMinutes: number;
  attemptsCount: number;
  maxAttempts: number;
  nextAttemptAtMs: number;
  lastAttemptAt?: string;
  lastDeliveryChannel?: 'smtp' | 'resend' | 'server_smtp' | 'server_resend' | 'cloud_inbox_fallback';
  lastError?: string;
  completedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// -----------------------------------------------------------------------------
// Vector — Multi-SaaS Commercial Assistant & Governance Protocol Types
// -----------------------------------------------------------------------------

export type VectorLanguage = 'es' | 'en' | 'zh';

export type VectorInfluenceLever =
  | 'reciprocidad'
  | 'escasez_real'
  | 'urgencia_real'
  | 'prueba_social'
  | 'anclaje'
  | 'aversion_perdida'
  | 'personalizacion'
  | 'compromiso_pequeno';

export type VectorEscalationLevel = 'N0' | 'N1' | 'N2' | 'N3' | 'N4';
export type VectorPriority = 'media' | 'alta' | 'critica';
export type VectorRiskType = 'ninguno' | 'reembolso' | 'legal' | 'fraude' | 'reputacional';
export type VectorConsentStatus = 'si' | 'no' | 'solo_importante' | 'no_preguntado';

export interface VectorBrandConfig {
  storeId: string;
  brandName: string;
  idiomaPrincipal: VectorLanguage;
  tratamientoEs: 'usted' | 'tu';
  tratamientoZh: '您' | '你';
  emojiMax: 0 | 1;
  politicaEnvios: string;
  politicaDevoluciones: string;
  slaHumano: string;
  horarioAtencion: string;
  zonaHoraria: string;
  slaCriticaMin: number;
  slaAltaMin: number;
  slaMediaMin: number;
  nivel1Cola: string;
  nivel2Cobros: string;
  nivel2Logistica: string;
  nivel3Supervisor: string;
  nivel4Admin: string;
  autoEscalarPorVencimiento: boolean;
  maxIntentosBot: number;
  canalOfertas: 'email' | 'whatsapp' | 'ambos';
  frecuenciaMaximaSemanal: number;
  palancasActivas: VectorInfluenceLever[];
  updatedAt?: unknown;
}

export interface VectorTriggerDefinition {
  id: number;
  code: string;
  labelEs: string;
  labelEn: string;
  labelZh: string;
  level: VectorEscalationLevel;
  reEscalateTo?: VectorEscalationLevel;
  priority: VectorPriority;
  firstContactLabel: string;
  slaMinutes: number;
  reportMotivo:
    | 'reclamo'
    | 'cobro'
    | 'logistica'
    | 'fraude'
    | 'legal'
    | 'pide_humano'
    | 'admin'
    | 'molestia';
  requiresAdminReport: boolean;
}

export interface VectorTicket {
  id: string;
  ticketNumber: string;
  storeId: string;
  storeName: string;
  storeOwnerUid: string;
  requesterUid: string;
  customerName: string;
  customerContact: string;
  channel: 'web_chat' | 'whatsapp' | 'instagram' | 'email';
  language: VectorLanguage;
  triggerId: number;
  triggerMotivo: string;
  level: VectorEscalationLevel;
  priority: VectorPriority;
  slaMinutes: number;
  summary: string;
  botAttempts: number;
  lastProposal: string;
  orderRef: string;
  evidence: string;
  requiredHumanAction: string;
  clientCommitment: string;
  offerConsent: VectorConsentStatus;
  risk: VectorRiskType;
  threadId: string;
  status: 'open' | 'in_progress' | 'escalated' | 'resolved';
  handoffPacket: string;
  adminReport?: string;
  reEscalatedCount: number;
  contextLeakReported?: boolean;
  csatScore?: number;
  dueAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VectorConsentRecord {
  id: string;
  userUid: string;
  userEmail?: string;
  storeId: string;
  storeName: string;
  storeOwnerUid: string;
  scope: 'buyer_offers' | 'merchant_campaigns';
  status: 'si' | 'no' | 'solo_importante';
  channel: 'web_chat' | 'whatsapp' | 'email' | 'portal';
  hardBounced?: boolean;
  recentComplaint?: boolean;
  updatedAt?: unknown;
}

export interface VectorCampaignVariant {
  lang: VectorLanguage;
  variantLabel: 'A' | 'B';
  subject: string;
  body: string;
}

export interface VectorCampaign {
  id: string;
  title: string;
  segment: 'all' | 'active' | 'pending' | 'low_activity';
  objective: string;
  realOffer: string;
  validUntil: string;
  primaryLanguage: VectorLanguage;
  variants: VectorCampaignVariant[];
  approvedByAdmin: boolean;
  approvedAtIso?: string;
  status: 'draft' | 'approved' | 'sent';
  sentCount: number;
  excludedCount: number;
  openCount: number;
  clickCount: number;
  attributedSalesCount: number;
  optOutCount: number;
  bounceCount: number;
  createdByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VectorConversationStat {
  id: string;
  storeId: string;
  storeOwnerUid: string;
  userUid: string;
  language: VectorLanguage;
  turnsCount: number;
  botAttemptsOnIssue: number;
  containedByBot: boolean;
  escalated: boolean;
  escalationAccurate?: boolean;
  triggerId?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type UserPlatformRole = 'buyer' | 'seller';

export type VectorSuggestedActionType =
  | 'navigate_merchant'
  | 'navigate_marketplace'
  | 'prompt_google_auth'
  | 'download_guide';

export interface VectorSuggestedAction {
  type: VectorSuggestedActionType;
  label: string;
}

export interface VectorChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  language: VectorLanguage;
  leversUsed?: VectorInfluenceLever[];
  leverEvidence?: string[];
  recommendedProductIds?: string[];
  suggestedActions?: VectorSuggestedAction[];
  escalationTicketNumber?: string;
  adminReportText?: string;
  handoffPacketText?: string;
  blockedSecurityNotice?: boolean;
}

export type GuideVideoAudience = 'all' | 'buyers' | 'sellers' | 'warehouse';
export type GuideVideoLanguage = 'es' | 'en' | 'zh' | 'all';

export interface PlatformGuideVideo {
  id: string;
  title: string;
  description?: string;
  youtubeUrl: string;
  youtubeId: string;
  audience: GuideVideoAudience;
  language: GuideVideoLanguage;
  sortOrder: number;
  isActive: boolean;
  createdByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// -----------------------------------------------------------------------------
// Enterprise Multi-SaaS Extensions: Team RBAC, Branches, Promos, Reviews, Webhooks
// -----------------------------------------------------------------------------

export type StoreTeamRole = 'owner' | 'manager' | 'cashier' | 'warehouse' | 'accountant';
export type StoreTeamStatus = 'invited' | 'active' | 'revoked';

export interface StoreTeamMember {
  id: string; // matches uid or pending invite key under /stores/{storeId}/members/{memberUid}
  storeId: string;
  storeOwnerUid: string;
  uid: string;
  email: string;
  displayName: string;
  role: StoreTeamRole;
  status: StoreTeamStatus;
  invitedByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TeamMembershipLookup {
  id: string; // `${storeId}_${normalizedEmailOrUid}`
  storeId: string;
  storeName: string;
  storeOwnerUid: string;
  memberUid: string;
  memberEmail: string;
  displayName: string;
  role: StoreTeamRole;
  status: StoreTeamStatus;
  invitedByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreBranch {
  id: string;
  storeId: string;
  ownerUid: string;
  name: string;
  code: string;
  address: string;
  phone?: string;
  managerName?: string;
  isMain: boolean;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type BranchTransferStatus = 'pending' | 'in_transit' | 'completed' | 'cancelled';

export interface BranchStockTransfer {
  id: string;
  storeId: string;
  ownerUid: string;
  fromBranchId: string;
  fromBranchName: string;
  toBranchId: string;
  toBranchName: string;
  productId: string;
  productName: string;
  sku?: string;
  quantity: number;
  notes?: string;
  status: BranchTransferStatus;
  createdByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StorePromoCoupon {
  id: string;
  storeId: string;
  ownerUid: string;
  code: string;
  title: string;
  discountType: 'percent' | 'fixed_usd';
  discountValue: number;
  minOrderUSD: number;
  maxUses: number;
  usedCount: number;
  expiresAt?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreProductReview {
  id: string;
  storeId: string;
  productId: string;
  productName: string;
  reviewerUid: string;
  reviewerName: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserWishlistItem {
  id: string; // `${userUid}_${storeId}_${productId}`
  userUid: string;
  storeId: string;
  storeName: string;
  productId: string;
  productName: string;
  priceUSD: number;
  imageUrl?: string;
  createdAt?: unknown;
}

export type StoreWebhookEvent =
  | 'order.created'
  | 'order.updated'
  | 'stock.low'
  | 'closing.completed';

export interface StoreWebhookEndpoint {
  id: string;
  storeId: string;
  ownerUid: string;
  name: string;
  targetUrl: string;
  events: StoreWebhookEvent[];
  secretPrefix: string;
  isActive: boolean;
  lastDeliveryStatus?: string;
  lastDeliveredAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreApiIntegration {
  storeId: string;
  ownerUid: string;
  publicKeyPrefix?: string;
  apiKeyHash?: string;
  whatsappBusinessEnabled: boolean;
  whatsappPhoneNumberId?: string;
  defaultCourier: 'MRW' | 'Zoom' | 'Tealca' | 'Domesa' | 'Delivery Local';
  updatedAt?: unknown;
}

export interface PlanTierDefinition {
  tier: StorePlanTier;
  labelEs: string;
  labelEn: string;
  labelZh: string;
  monthlyPriceUSD: number;
  maxProducts: number;
  maxBranches: number;
  maxTeamMembers: number;
  customDomainAllowed: boolean;
  webhooksAllowed: boolean;
}



