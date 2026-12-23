import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Building2,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  KeyRound,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Star,
  Tag,
  Trash2,
  Truck,
  Users,
  Webhook,
  ArrowRightLeft,
} from 'lucide-react';
import {
  BranchStockTransfer,
  BranchTransferStatus,
  StoreApiIntegration,
  StoreBranch,
  StoreOrder,
  StoreProduct,
  StoreProductReview,
  StorePromoCoupon,
  StoreTeamMember,
  StoreTeamRole,
  StoreTenant,
  StoreWebhookEndpoint,
  StoreWebhookEvent,
} from '../types';
import {
  checkStorePlanQuota,
  createBranchStockTransfer,
  deleteStoreBranch,
  deleteStorePromoCoupon,
  deleteStoreWebhook,
  exportFullStoreBackupJson,
  fetchStoreApiIntegration,
  generateStoreApiKeyClientHash,
  getRolePermissions,
  inviteStoreTeamMember,
  requestCourierShippingQuote,
  revokeStoreTeamMember,
  saveStoreApiIntegration,
  saveStoreBranch,
  saveStorePromoCoupon,
  saveStoreWebhook,
  subscribeBranchTransfers,
  subscribeStoreBranches,
  subscribeStoreProductReviews,
  subscribeStorePromoCoupons,
  subscribeStoreTeamMembers,
  subscribeStoreWebhooks,
  testStoreWebhookEndpoint,
  updateBranchTransferStatus,
  updateStoreTeamMemberRole,
  verifyStoreCustomDomain,
} from '../services/enterpriseSaasService';
import { useLanguage } from '../i18n/LanguageContext';

export type EnterpriseHubMode = 'team' | 'branches' | 'promos' | 'integrations';

interface StoreEnterpriseHubProps {
  mode: EnterpriseHubMode;
  user: User;
  store: StoreTenant;
  activeRole: StoreTeamRole;
  products: StoreProduct[];
  orders: StoreOrder[];
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

const ROLE_OPTIONS: Array<{ value: StoreTeamRole; label: string; summary: string }> = [
  { value: 'manager', label: 'Gerente Operativo', summary: 'Catálogo, pedidos, POS, almacén, sucursales y promos.' },
  { value: 'cashier', label: 'Cajero / POS', summary: 'Punto de venta, cobros y despacho de pedidos.' },
  { value: 'warehouse', label: 'Almacén / Stock', summary: 'Inventario, costos, catálogo y traslados.' },
  { value: 'accountant', label: 'Contador / Auditor', summary: 'Cierres, reportes fiscales, pedidos y facturación.' },
];

const COURIER_LIST: StoreApiIntegration['defaultCourier'][] = [
  'MRW',
  'Zoom',
  'Tealca',
  'Domesa',
  'Delivery Local',
];

const WEBHOOK_EVENTS: Array<{ id: StoreWebhookEvent; label: string }> = [
  { id: 'order.created', label: 'Pedido Creado' },
  { id: 'order.updated', label: 'Pedido Actualizado' },
  { id: 'stock.low', label: 'Stock Bajo' },
  { id: 'closing.completed', label: 'Cierre de Caja' },
];

export const StoreEnterpriseHub: React.FC<StoreEnterpriseHubProps> = ({
  mode,
  user,
  store,
  activeRole,
  products,
  orders,
  onNotify,
  onError,
}) => {
  const { tr } = useLanguage();
  const perms = getRolePermissions(activeRole);
  const isOwner = user.uid === store.ownerUid || activeRole === 'owner';

  const [teamMembers, setTeamMembers] = useState<StoreTeamMember[]>([]);
  const [branches, setBranches] = useState<StoreBranch[]>([]);
  const [transfers, setTransfers] = useState<BranchStockTransfer[]>([]);
  const [promoCoupons, setPromoCoupons] = useState<StorePromoCoupon[]>([]);
  const [reviews, setReviews] = useState<StoreProductReview[]>([]);
  const [webhooks, setWebhooks] = useState<StoreWebhookEndpoint[]>([]);
  const [apiIntegration, setApiIntegration] = useState<StoreApiIntegration | null>(null);
  const [busy, setBusy] = useState(false);

  // Team invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<StoreTeamRole>('cashier');

  // Branch form
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('SUC-01');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchPhone, setBranchPhone] = useState('');
  const [branchManager, setBranchManager] = useState('');
  const [branchIsMain, setBranchIsMain] = useState(false);

  // Transfer form
  const [trFromBranchId, setTrFromBranchId] = useState('');
  const [trToBranchId, setTrToBranchId] = useState('');
  const [trProductId, setTrProductId] = useState('');
  const [trQty, setTrQty] = useState('1');
  const [trNotes, setTrNotes] = useState('');

  // Promo coupon form
  const [couponCode, setCouponCode] = useState('');
  const [couponTitle, setCouponTitle] = useState('');
  const [couponType, setCouponType] = useState<'percent' | 'fixed_usd'>('percent');
  const [couponValue, setCouponValue] = useState('10');
  const [couponMinOrder, setCouponMinOrder] = useState('0');
  const [couponMaxUses, setCouponMaxUses] = useState('100');
  const [couponExpiresAt, setCouponExpiresAt] = useState('');

  // Custom domain, webhook, API key, courier calculator
  const [domainInput, setDomainInput] = useState(store.customDomain || '');
  const [domainResult, setDomainResult] = useState<{
    verified: boolean;
    token: string;
    message: string;
  } | null>(null);

  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('https://');
  const [whEvents, setWhEvents] = useState<StoreWebhookEvent[]>(['order.created']);

  const [revealedApiKey, setRevealedApiKey] = useState<string | null>(null);
  const [waCloudEnabled, setWaCloudEnabled] = useState(false);
  const [waPhoneId, setWaPhoneId] = useState('');
  const [defaultCourier, setDefaultCourier] = useState<StoreApiIntegration['defaultCourier']>('MRW');

  const [quoteCourier, setQuoteCourier] = useState<StoreApiIntegration['defaultCourier']>('MRW');
  const [quoteState, setQuoteState] = useState('Miranda');
  const [quoteCity, setQuoteCity] = useState('Caracas');
  const [quoteWeight, setQuoteWeight] = useState('1');
  const [quoteValue, setQuoteValue] = useState('50');
  const [quoteExpress, setQuoteExpress] = useState(false);
  const [quoteResult, setQuoteResult] = useState<{
    totalUSD: number;
    estimatedDays: string;
    trackingPrefix: string;
  } | null>(null);

  useEffect(() => {
    setDomainInput(store.customDomain || '');
  }, [store.id, store.customDomain]);

  useEffect(() => {
    const uTeam = subscribeStoreTeamMembers(store.id, store.ownerUid, setTeamMembers);
    const uBranches = subscribeStoreBranches(store.id, setBranches, true);
    const uTransfers = subscribeBranchTransfers(store.id, store.ownerUid, setTransfers);
    const uCoupons = subscribeStorePromoCoupons(store.id, setPromoCoupons, false);
    const uReviews = subscribeStoreProductReviews(store.id, setReviews);
    const uWebhooks = subscribeStoreWebhooks(store.id, store.ownerUid, setWebhooks);

    fetchStoreApiIntegration(store.id)
      .then((cfg) => {
        setApiIntegration(cfg);
        if (cfg) {
          setWaCloudEnabled(Boolean(cfg.whatsappBusinessEnabled));
          setWaPhoneId(cfg.whatsappPhoneNumberId || '');
          setDefaultCourier(cfg.defaultCourier || 'MRW');
          setQuoteCourier(cfg.defaultCourier || 'MRW');
        }
      })
      .catch(() => {});

    return () => {
      uTeam();
      uBranches();
      uTransfers();
      uCoupons();
      uReviews();
      uWebhooks();
    };
  }, [store.id, store.ownerUid]);

  const activeTeamCount = teamMembers.filter((m) => m.status !== 'revoked').length;
  const quota = checkStorePlanQuota(store, {
    products: products.length,
    branches: branches.length,
    teamMembers: activeTeamCount,
  });

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canManageTeam && !isOwner) {
      onError('Solo el propietario de la tienda puede invitar o cambiar miembros.');
      return;
    }
    if (!quota.canAddTeamMember) {
      onError(
        `Tu plan ${quota.plan.labelEs} permite máximo ${quota.plan.maxTeamMembers} colaboradores activos.`
      );
      return;
    }
    setBusy(true);
    try {
      await inviteStoreTeamMember(user, store, {
        email: inviteEmail,
        displayName: inviteName,
        role: inviteRole,
      });
      setInviteEmail('');
      setInviteName('');
      onNotify('Colaborador invitado. Recibirá acceso automático al iniciar sesión con su correo Google.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error invitando colaborador.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canManageBranches && !isOwner) {
      onError('Tu rol no tiene permisos para crear sucursales.');
      return;
    }
    if (!quota.canAddBranch) {
      onError(`Tu plan ${quota.plan.labelEs} admite hasta ${quota.plan.maxBranches} sucursales.`);
      return;
    }
    setBusy(true);
    try {
      await saveStoreBranch(store, {
        name: branchName,
        code: branchCode,
        address: branchAddress,
        phone: branchPhone,
        managerName: branchManager,
        isMain: branchIsMain || branches.length === 0,
        isActive: true,
      });
      setBranchName('');
      setBranchCode(`SUC-0${branches.length + 2}`);
      setBranchAddress('');
      setBranchPhone('');
      setBranchManager('');
      setBranchIsMain(false);
      onNotify('Sucursal registrada correctamente.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando sucursal.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const fromBr = branches.find((b) => b.id === trFromBranchId);
    const toBr = branches.find((b) => b.id === trToBranchId);
    const prod = products.find((p) => p.id === trProductId);
    if (!fromBr || !toBr || !prod) {
      onError('Selecciona sucursal origen, sucursal destino y producto.');
      return;
    }
    setBusy(true);
    try {
      await createBranchStockTransfer(user, store, {
        fromBranch: fromBr,
        toBranch: toBr,
        product: prod,
        quantity: Number(trQty) || 1,
        notes: trNotes,
      });
      setTrQty('1');
      setTrNotes('');
      onNotify('Traslado de inventario creado entre sucursales.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error creando traslado.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canManagePromos && !isOwner) {
      onError('No tienes permiso para gestionar cupones promocionales.');
      return;
    }
    setBusy(true);
    try {
      await saveStorePromoCoupon(store, {
        code: couponCode,
        title: couponTitle,
        discountType: couponType,
        discountValue: Number(couponValue) || 10,
        minOrderUSD: Number(couponMinOrder) || 0,
        maxUses: Number(couponMaxUses) || 50,
        expiresAt: couponExpiresAt ? new Date(`${couponExpiresAt}T23:59:59`).toISOString() : undefined,
        isActive: true,
      });
      setCouponCode('');
      setCouponTitle('');
      onNotify('Cupón de descuento publicado para tus compradores.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando cupón.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quota.plan.customDomainAllowed) {
      onError('El dominio propio requiere Plan Pro o Enterprise.');
      return;
    }
    setBusy(true);
    try {
      const res = await verifyStoreCustomDomain(user, store, domainInput);
      setDomainResult({
        verified: res.verified,
        token: res.verificationToken,
        message: res.message,
      });
      if (res.verified) {
        onNotify(res.message);
      } else {
        onError(res.message);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error verificando dominio personalizado.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quota.plan.webhooksAllowed) {
      onError('Los webhooks salientes requieren Plan Pro o Enterprise.');
      return;
    }
    setBusy(true);
    try {
      await saveStoreWebhook(store, {
        name: whName,
        targetUrl: whUrl,
        events: whEvents,
        isActive: true,
      });
      setWhName('');
      setWhUrl('https://');
      onNotify('Webhook HTTPS registrado con firma HMAC-SHA256.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando webhook.');
    } finally {
      setBusy(false);
    }
  };

  const handleTestWebhook = async (wh: StoreWebhookEndpoint) => {
    setBusy(true);
    try {
      const res = await testStoreWebhookEndpoint(user, store, wh);
      if (res.ok) onNotify(res.message);
      else onError(res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error probando webhook.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateApiKey = async () => {
    setBusy(true);
    try {
      const generated = await generateStoreApiKeyClientHash();
      const saved = await saveStoreApiIntegration(store, {
        publicKeyPrefix: generated.publicKeyPrefix,
        apiKeyHash: generated.apiKeyHash,
        whatsappBusinessEnabled: waCloudEnabled,
        whatsappPhoneNumberId: waPhoneId,
        defaultCourier,
      });
      setApiIntegration(saved);
      setRevealedApiKey(generated.plaintextKey);
      onNotify('Nueva API Key generada y cifrada con hash SHA-256. Cópiala ahora.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error generando API Key.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveIntegrationConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = await saveStoreApiIntegration(store, {
        publicKeyPrefix: apiIntegration?.publicKeyPrefix,
        apiKeyHash: apiIntegration?.apiKeyHash,
        whatsappBusinessEnabled: waCloudEnabled,
        whatsappPhoneNumberId: waPhoneId,
        defaultCourier,
      });
      setApiIntegration(saved);
      onNotify('Configuración de WhatsApp Business y Courier por defecto guardada.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando integraciones.');
    } finally {
      setBusy(false);
    }
  };

  const handleCalculateQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const q = await requestCourierShippingQuote({
        courier: quoteCourier,
        destinationState: quoteState,
        destinationCity: quoteCity,
        weightKg: Number(quoteWeight) || 1,
        declaredValueUSD: Number(quoteValue) || 0,
        isExpress: quoteExpress,
      });
      setQuoteResult({
        totalUSD: q.totalUSD,
        estimatedDays: q.estimatedDays,
        trackingPrefix: q.trackingPrefix,
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error calculando tarifa.');
    } finally {
      setBusy(false);
    }
  };

  const handleFullBackupDownload = async () => {
    setBusy(true);
    try {
      const checksum = await exportFullStoreBackupJson(store, {
        products,
        orders,
        branches,
        transfers,
        coupons: promoCoupons,
        team: teamMembers,
        webhooks,
      });
      onNotify(`Respaldo integral descargado (SHA-256: ${checksum.slice(0, 12)}...).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error exportando respaldo.');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'team') {
    return (
      <div className="space-y-6">
        <div className="aurora-card rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100 font-display flex items-center gap-2">
              <Users className="w-5 h-5 text-cyan-400" />
              <span>{tr('Equipo y Control de Acceso (RBAC)', 'Team & Role Access Control (RBAC)', '团队与角色权限控制')}</span>
            </h2>
            <p className="text-xs text-slate-400">
              {tr(
                'Invita cajeros, almacenistas, gerentes o contadores con correo Google verificado y revoca accesos al instante.',
                'Invite cashiers, warehouse staff, managers, or accountants with verified Google email and revoke anytime.',
                '通过已验证的 Google 邮箱邀请员工，并可随时撤销权限。'
              )}
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs shrink-0 tabular-nums">
            <div className="aurora-glass-deep px-3.5 py-2 rounded-xl border border-cyan-400/20">
              <span className="text-slate-400 block text-[10px]">Plan {quota.plan.labelEs}</span>
              <span className="font-mono font-bold text-cyan-300">
                {activeTeamCount} / {quota.plan.maxTeamMembers} {tr('miembros', 'members', '成员')}
              </span>
            </div>
            <div className="aurora-glass-deep px-3.5 py-2 rounded-xl border border-cyan-400/20">
              <span className="text-slate-400 block text-[10px]">{tr('Tu rol activo', 'Your role', '当前角色')}</span>
              <span className="font-bold text-emerald-300">{perms.labelEs}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleInviteMember} className="lg:col-span-5 aurora-card rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Plus className="w-4 h-4 text-cyan-400" />
              <span>{tr('Invitar Colaborador', 'Invite Collaborator', '邀请协作者')}</span>
            </h3>
            <div>
              <label className="text-xs text-slate-300 block mb-1">Nombre completo *</label>
              <input
                type="text"
                required
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Ej: Carlos Mendoza"
                className="aurora-input w-full px-3 py-2.5 rounded-xl text-xs"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300 block mb-1">Correo Google verificado *</label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="colaborador@gmail.com"
                className="aurora-input w-full px-3 py-2.5 rounded-xl text-xs"
              />
            </div>
            <div>
              <label className="text-xs text-slate-300 block mb-1">Rol asignado *</label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as StoreTeamRole)}
                className="aurora-input w-full px-3 py-2.5 rounded-xl text-xs"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label} — {r.summary}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={busy || (!perms.canManageTeam && !isOwner)}
              className="aurora-btn-primary w-full py-2.5 rounded-xl text-xs font-bold whitespace-nowrap disabled:opacity-50"
            >
              Enviar Invitación de Equipo
            </button>
          </form>

          <div className="lg:col-span-7 aurora-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Colaboradores de {store.storeName} ({teamMembers.length})
            </h3>
            {teamMembers.length === 0 ? (
              <div className="aurora-glass-deep rounded-xl p-6 text-center text-xs text-slate-400">
                Aún no has invitado colaboradores. Puedes operar solo o delegar caja, almacén y contabilidad.
              </div>
            ) : (
              <div className="space-y-2.5">
                {teamMembers.map((m) => (
                  <div
                    key={m.id}
                    className="aurora-glass-deep rounded-xl p-3.5 border border-cyan-400/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-100 truncate">{m.displayName}</div>
                      <div className="text-[11px] text-slate-400 font-mono truncate">
                        {m.email} · {m.status === 'active' ? 'Activo' : m.status === 'invited' ? 'Invitado' : 'Revocado'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        disabled={busy || (!perms.canManageTeam && !isOwner) || m.status === 'revoked'}
                        value={m.role}
                        onChange={(e) =>
                          updateStoreTeamMemberRole(store, m, e.target.value as StoreTeamRole).then(
                            () => onNotify(`Rol de ${m.displayName} actualizado.`),
                            (err) => onError(err instanceof Error ? err.message : 'Error actualizando rol.')
                          )
                        }
                        className="aurora-input px-2.5 py-1.5 rounded-lg text-xs"
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                      {m.status !== 'revoked' && (isOwner || perms.canManageTeam) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            revokeStoreTeamMember(store, m).then(
                              () => onNotify(`Acceso revocado para ${m.displayName}.`),
                              (err) => onError(err instanceof Error ? err.message : 'Error revocando acceso.')
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/30 text-rose-300 text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          Revocar
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'branches') {
    return (
      <div className="space-y-6">
        <div className="aurora-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100 font-display flex items-center gap-2">
              <Building2 className="w-5 h-5 text-cyan-400" />
              <span>Sucursales Físicas y Traslados de Inventario</span>
            </h2>
            <p className="text-xs text-slate-400">
              Administra sedes físicas, asigna catálogo por sucursal y registra movimientos internos entre sedes.
            </p>
          </div>
          <div className="aurora-glass-deep px-3.5 py-2 rounded-xl border border-cyan-400/20 text-xs font-mono text-cyan-300 tabular-nums shrink-0">
            {branches.length} / {quota.plan.maxBranches} sucursales
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateBranch} className="lg:col-span-5 aurora-card rounded-2xl p-5 space-y-3.5">
            <h3 className="text-sm font-semibold text-slate-100">Nueva Sucursal</h3>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label className="text-xs text-slate-300 block mb-1">Nombre *</label>
                <input
                  type="text"
                  required
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="Ej: Sede Chacao"
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="text-xs text-slate-300 block mb-1">Código *</label>
                <input
                  type="text"
                  required
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value)}
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs font-mono"
                />
              </div>
            </div>
            <div>
              <label className="text-xs text-slate-300 block mb-1">Dirección Física *</label>
              <input
                type="text"
                required
                value={branchAddress}
                onChange={(e) => setBranchAddress(e.target.value)}
                placeholder="Av. Francisco de Miranda, Nivel PB..."
                className="aurora-input w-full px-3 py-2 rounded-xl text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs text-slate-300 block mb-1">Teléfono</label>
                <input
                  type="text"
                  value={branchPhone}
                  onChange={(e) => setBranchPhone(e.target.value)}
                  placeholder="+58 412..."
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="text-xs text-slate-300 block mb-1">Encargado</label>
                <input
                  type="text"
                  value={branchManager}
                  onChange={(e) => setBranchManager(e.target.value)}
                  placeholder="Nombre gerente"
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={branchIsMain}
                onChange={(e) => setBranchIsMain(e.target.checked)}
              />
              <span>Marcar como sucursal principal</span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="aurora-btn-primary w-full py-2.5 rounded-xl text-xs font-bold whitespace-nowrap"
            >
              Guardar Sucursal
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <div className="aurora-card rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">Sucursales Registradas ({branches.length})</h3>
              {branches.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Aún no has creado sucursales. Crea al menos 2 para habilitar traslados de stock.
                </p>
              ) : (
                <div className="space-y-2">
                  {branches.map((br) => (
                    <div
                      key={br.id}
                      className="aurora-glass-deep rounded-xl p-3 flex items-center justify-between gap-3 border border-cyan-400/15"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-100 truncate">
                          {br.name} · <span className="font-mono text-cyan-300">{br.code}</span>
                          {br.isMain && <span className="text-emerald-300"> · Sede Principal</span>}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {br.address}
                          {br.managerName ? ` · Encargado: ${br.managerName}` : ''}
                        </div>
                      </div>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() =>
                            deleteStoreBranch(store.id, br.id).then(
                              () => onNotify('Sucursal eliminada.'),
                              (err) => onError(err instanceof Error ? err.message : 'Error eliminando sucursal.')
                            )
                          }
                          className="p-2 rounded-lg bg-rose-950/60 border border-rose-500/30 text-rose-300 shrink-0"
                          title="Eliminar sucursal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="aurora-card rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-cyan-400" />
                <span>Nuevo Traslado de Inventario</span>
              </h3>
              <form onSubmit={handleCreateTransfer} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={trFromBranchId}
                  onChange={(e) => setTrFromBranchId(e.target.value)}
                  className="aurora-input px-3 py-2 rounded-xl text-xs"
                >
                  <option value="">Sucursal origen...</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
                <select
                  value={trToBranchId}
                  onChange={(e) => setTrToBranchId(e.target.value)}
                  className="aurora-input px-3 py-2 rounded-xl text-xs"
                >
                  <option value="">Sucursal destino...</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
                <select
                  value={trProductId}
                  onChange={(e) => setTrProductId(e.target.value)}
                  className="aurora-input px-3 py-2 rounded-xl text-xs"
                >
                  <option value="">Producto a trasladar...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Stock: {p.stock})
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="1"
                    value={trQty}
                    onChange={(e) => setTrQty(e.target.value)}
                    placeholder="Cant."
                    className="aurora-input w-24 px-3 py-2 rounded-xl text-xs font-mono tabular-nums"
                  />
                  <input
                    type="text"
                    value={trNotes}
                    onChange={(e) => setTrNotes(e.target.value)}
                    placeholder="Notas de guía..."
                    className="aurora-input flex-1 px-3 py-2 rounded-xl text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || branches.length < 2 || products.length === 0}
                  className="sm:col-span-2 aurora-btn-primary py-2.5 rounded-xl text-xs font-bold disabled:opacity-50"
                >
                  Emitir Guía de Traslado
                </button>
              </form>

              {transfers.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-cyan-400/15">
                  {transfers.map((trf) => (
                    <div
                      key={trf.id}
                      className="aurora-glass-deep rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-100">
                          {trf.productName} · <span className="font-mono text-cyan-300">{trf.quantity} und</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {trf.fromBranchName} → {trf.toBranchName} · Estado: {trf.status}
                        </div>
                      </div>
                      <select
                        value={trf.status}
                        onChange={(e) =>
                          updateBranchTransferStatus(
                            store.id,
                            trf,
                            e.target.value as BranchTransferStatus
                          ).then(
                            () => onNotify('Estado del traslado actualizado.'),
                            (err) => onError(err instanceof Error ? err.message : 'Error actualizando traslado.')
                          )
                        }
                        className="aurora-input px-2.5 py-1.5 rounded-lg text-xs"
                      >
                        <option value="pending">Pendiente</option>
                        <option value="in_transit">En Tránsito</option>
                        <option value="completed">Completado</option>
                        <option value="cancelled">Cancelado</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'promos') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveCoupon} className="lg:col-span-5 aurora-card rounded-2xl p-5 space-y-3.5">
            <h2 className="text-base font-semibold text-slate-100 font-display flex items-center gap-2">
              <Tag className="w-5 h-5 text-cyan-400" />
              <span>Cupones Promocionales para Compradores</span>
            </h2>
            <p className="text-xs text-slate-400">
              Crea códigos aplicables directamente en el checkout del carrito de tu tienda pública.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs text-slate-300 block mb-1">Código *</label>
                <input
                  type="text"
                  required
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="PROMO15"
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs font-mono uppercase"
                />
              </div>
              <div>
                <label className="text-xs text-slate-300 block mb-1">Título *</label>
                <input
                  type="text"
                  required
                  value={couponTitle}
                  onChange={(e) => setCouponTitle(e.target.value)}
                  placeholder="Descuento Bienvenida"
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="text-xs text-slate-300 block mb-1">Tipo</label>
                <select
                  value={couponType}
                  onChange={(e) => setCouponType(e.target.value as 'percent' | 'fixed_usd')}
                  className="aurora-input w-full px-2.5 py-2 rounded-xl text-xs"
                >
                  <option value="percent">% Porcentaje</option>
                  <option value="fixed_usd">$ Fijo USD</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-300 block mb-1">Valor</label>
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  value={couponValue}
                  onChange={(e) => setCouponValue(e.target.value)}
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="text-xs text-slate-300 block mb-1">Mín. USD</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={couponMinOrder}
                  onChange={(e) => setCouponMinOrder(e.target.value)}
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs font-mono tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs text-slate-300 block mb-1">Límite de usos</label>
                <input
                  type="number"
                  min="1"
                  value={couponMaxUses}
                  onChange={(e) => setCouponMaxUses(e.target.value)}
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="text-xs text-slate-300 block mb-1">Expira (Opcional)</label>
                <input
                  type="date"
                  value={couponExpiresAt}
                  onChange={(e) => setCouponExpiresAt(e.target.value)}
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="aurora-btn-primary w-full py-2.5 rounded-xl text-xs font-bold whitespace-nowrap"
            >
              Publicar Cupón de Descuento
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <div className="aurora-card rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">Cupones Activos ({promoCoupons.length})</h3>
              {promoCoupons.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No hay cupones promocionales creados todavía.
                </p>
              ) : (
                <div className="space-y-2">
                  {promoCoupons.map((c) => (
                    <div
                      key={c.id}
                      className="aurora-glass-deep rounded-xl p-3 flex items-center justify-between gap-3 border border-cyan-400/15"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-100 font-mono">
                          {c.code} ·{' '}
                          <span className="text-cyan-300">
                            {c.discountType === 'percent' ? `${c.discountValue}% OFF` : `$${c.discountValue} USD OFF`}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {c.title} · Usos: {c.usedCount}/{c.maxUses} · Compra mín: ${c.minOrderUSD}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          deleteStorePromoCoupon(store.id, c.id).then(
                            () => onNotify('Cupón eliminado.'),
                            (err) => onError(err instanceof Error ? err.message : 'Error eliminando cupón.')
                          )
                        }
                        className="p-2 rounded-lg bg-rose-950/60 border border-rose-500/30 text-rose-300 shrink-0"
                        title="Eliminar cupón"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="aurora-card rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-400" />
                <span>Reseñas Recientes de Compradores ({reviews.length})</span>
              </h3>
              {reviews.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Aún no hay reseñas enviadas por clientes en tu catálogo público.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 aurora-scroll-y">
                  {reviews.map((rev) => (
                    <div key={rev.id} className="aurora-glass-deep rounded-xl p-3 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-100">{rev.productName}</span>
                        <span className="font-mono text-amber-300">★ {rev.rating}/5</span>
                      </div>
                      <p className="text-slate-300">{rev.comment}</p>
                      <div className="text-[10px] text-slate-500">Por {rev.reviewerName}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // mode === 'integrations'
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Custom Domain Verification */}
        <form onSubmit={handleVerifyDomain} className="lg:col-span-6 aurora-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100 font-display flex items-center gap-2">
              <Globe className="w-5 h-5 text-cyan-400" />
              <span>Dominio Propio (mitienda.com)</span>
            </h2>
            {store.customDomainVerified && (
              <span className="text-xs font-mono text-emerald-300 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Verificado
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Conecta tu propio dominio con verificación DNS en tiempo real y enrutamiento automático multi-tenant.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="tienda.midominio.com"
              className="aurora-input flex-1 px-3 py-2.5 rounded-xl text-xs font-mono"
            />
            <button
              type="submit"
              disabled={busy || !domainInput.trim()}
              className="aurora-btn-primary px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Verificar DNS</span>
            </button>
          </div>
          {(domainResult || store.customDomainVerificationToken) && (
            <div className="aurora-glass-deep rounded-xl p-3.5 space-y-2 text-[11px]">
              <div className="font-semibold text-slate-200">Registro DNS TXT requerido en tu proveedor:</div>
              <div className="font-mono text-cyan-300 break-all">
                Host: _smith-verify.{domainInput || store.customDomain || 'tudominio.com'}
              </div>
              <div className="font-mono text-emerald-300 break-all">
                Valor: {domainResult?.token || store.customDomainVerificationToken}
              </div>
              {domainResult?.message && <div className="text-slate-300">{domainResult.message}</div>}
            </div>
          )}
        </form>

        {/* Full Backup Export */}
        <div className="lg:col-span-6 aurora-card rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-slate-100 font-display flex items-center gap-2">
              <Download className="w-5 h-5 text-cyan-400" />
              <span>Respaldo Integral y Auditoría SHA-256</span>
            </h2>
            <p className="text-xs text-slate-400">
              Exporta en un solo archivo JSON verificado todo tu catálogo ({products.length}), pedidos ({orders.length}), sucursales ({branches.length}), cupones ({promoCoupons.length}) y equipo ({teamMembers.length}).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleFullBackupDownload}
              className="aurora-btn-primary px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>Descargar Respaldo Completo (.json)</span>
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Signed Webhooks */}
        <div className="lg:col-span-6 aurora-card rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Webhook className="w-4 h-4 text-cyan-400" />
            <span>Webhooks Salientes Firmados (HMAC-SHA256)</span>
          </h3>
          <form onSubmit={handleCreateWebhook} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                placeholder="Nombre (ej. ERP Contable)"
                className="aurora-input px-3 py-2 rounded-xl text-xs"
              />
              <input
                type="url"
                required
                value={whUrl}
                onChange={(e) => setWhUrl(e.target.value)}
                placeholder="https://api.tuerp.com/webhook"
                className="aurora-input px-3 py-2 rounded-xl text-xs font-mono"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {WEBHOOK_EVENTS.map((ev) => {
                const checked = whEvents.includes(ev.id);
                return (
                  <label
                    key={ev.id}
                    className="aurora-glass-deep px-2.5 py-1.5 rounded-lg text-[11px] text-slate-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setWhEvents((prev) =>
                          checked ? prev.filter((x) => x !== ev.id) : [...prev, ev.id]
                        )
                      }
                    />
                    <span>{ev.label}</span>
                  </label>
                );
              })}
            </div>
            <button
              type="submit"
              disabled={busy}
              className="aurora-btn-primary w-full py-2.5 rounded-xl text-xs font-bold"
            >
              Registrar Webhook HTTPS
            </button>
          </form>

          {webhooks.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-cyan-400/15">
              {webhooks.map((wh) => (
                <div
                  key={wh.id}
                  className="aurora-glass-deep rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-100 truncate">{wh.name}</div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {wh.targetUrl} · {wh.lastDeliveryStatus || 'Sin probar'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTestWebhook(wh)}
                      className="aurora-btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                    >
                      <Send className="w-3 h-3 text-cyan-400" />
                      <span>Ping</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteStoreWebhook(store.id, wh.id)}
                      className="p-1.5 rounded-lg bg-rose-950/60 border border-rose-500/30 text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* API Keys, WhatsApp Cloud & Courier Calculator */}
        <div className="lg:col-span-6 space-y-6">
          <form onSubmit={handleSaveIntegrationConfig} className="aurora-card rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-cyan-400" />
              <span>API Key Privada, WhatsApp API y Courier Base</span>
            </h3>

            <div className="aurora-glass-deep rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-200 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Llave de API ({apiIntegration?.publicKeyPrefix || 'Sin generar'})</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Solo almacenamos el hash SHA-256 irrevocable en la base de datos.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGenerateApiKey}
                  className="aurora-btn-secondary px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0"
                >
                  Rotar / Generar Key
                </button>
              </div>
              {revealedApiKey && (
                <div className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/30 flex items-center justify-between gap-2">
                  <code className="text-[11px] text-emerald-200 break-all">{revealedApiKey}</code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(revealedApiKey);
                      onNotify('API Key copiada al portapapeles.');
                    }}
                    className="p-1.5 rounded bg-emerald-900/60 text-emerald-200 shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-300 block mb-1">Courier por defecto</label>
                <select
                  value={defaultCourier}
                  onChange={(e) =>
                    setDefaultCourier(e.target.value as StoreApiIntegration['defaultCourier'])
                  }
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs"
                >
                  {COURIER_LIST.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-300 block mb-1 flex items-center gap-1">
                  <MessageSquare className="w-3 h-3 text-emerald-400" />
                  <span>WhatsApp Phone Number ID</span>
                </label>
                <input
                  type="text"
                  value={waPhoneId}
                  onChange={(e) => setWaPhoneId(e.target.value)}
                  placeholder="Ej: 109482348234"
                  className="aurora-input w-full px-3 py-2 rounded-xl text-xs font-mono"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={waCloudEnabled}
                onChange={(e) => setWaCloudEnabled(e.target.checked)}
              />
              <span>Habilitar alertas automáticas por WhatsApp Business Cloud API</span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="aurora-btn-primary w-full py-2.5 rounded-xl text-xs font-bold"
            >
              Guardar Credenciales e Integraciones
            </button>
          </form>

          {/* Live Courier Calculator */}
          <form onSubmit={handleCalculateQuote} className="aurora-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Truck className="w-4 h-4 text-cyan-400" />
              <span>Cotizador de Tarifas Courier (MRW / Zoom / Tealca / Domesa)</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <select
                value={quoteCourier}
                onChange={(e) =>
                  setQuoteCourier(e.target.value as StoreApiIntegration['defaultCourier'])
                }
                className="aurora-input px-2.5 py-2 rounded-xl text-xs"
              >
                {COURIER_LIST.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={quoteState}
                onChange={(e) => setQuoteState(e.target.value)}
                placeholder="Estado"
                className="aurora-input px-2.5 py-2 rounded-xl text-xs"
              />
              <input
                type="text"
                value={quoteCity}
                onChange={(e) => setQuoteCity(e.target.value)}
                placeholder="Ciudad"
                className="aurora-input px-2.5 py-2 rounded-xl text-xs"
              />
              <input
                type="number"
                step="0.25"
                min="0.25"
                value={quoteWeight}
                onChange={(e) => setQuoteWeight(e.target.value)}
                placeholder="Peso kg"
                className="aurora-input px-2.5 py-2 rounded-xl text-xs font-mono tabular-nums"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  value={quoteValue}
                  onChange={(e) => setQuoteValue(e.target.value)}
                  placeholder="Valor USD"
                  className="aurora-input w-28 px-2.5 py-1.5 rounded-lg text-xs font-mono tabular-nums"
                />
                <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={quoteExpress}
                    onChange={(e) => setQuoteExpress(e.target.checked)}
                  />
                  <span>Express 24h</span>
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="aurora-btn-secondary px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap"
              >
                Calcular Envío
              </button>
            </div>
            {quoteResult && (
              <div className="aurora-glass-deep rounded-xl p-3 flex items-center justify-between text-xs tabular-nums">
                <span className="text-slate-300">
                  Entrega estimada: {quoteResult.estimatedDays} · Guía {quoteResult.trackingPrefix}XXXX
                </span>
                <span className="font-mono font-bold text-cyan-300">
                  ${quoteResult.totalUSD.toFixed(2)} USD
                </span>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
