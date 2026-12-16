import crypto from 'crypto';
import dns from 'dns';
import { verifyUnifiedBearerToken } from './authSyncServer';
import { timingSafeStringEqual } from './cryptoVaultServer';
import { hasUnsafeResolvedDnsTarget } from './storeEmailServer';
import { isSharedHostingOrLocalHostServer } from './storefrontSeoServer';

export type SupportedCourier = 'MRW' | 'Zoom' | 'Tealca' | 'Domesa' | 'Delivery Local';

export interface VerifyCustomDomainPayload {
  storeId?: string;
  domain?: string;
  verificationToken?: string;
}

export interface VerifyCustomDomainResult {
  ok: boolean;
  status: number;
  domain: string;
  verified: boolean;
  txtVerified: boolean;
  routingVerified: boolean;
  txtRecords: string[];
  cnameTargets: string[];
  aRecords: string[];
  message: string;
}

export interface WebhookTestPayload {
  storeId?: string;
  storeName?: string;
  targetUrl?: string;
  secretPreview?: string;
  signingSecret?: string;
  event?: string;
}

export interface WebhookTestResult {
  ok: boolean;
  status: number;
  httpStatus?: number;
  deliveredAt?: string;
  signatureHeader?: string;
  message: string;
}

export interface CourierQuoteInput {
  courier?: SupportedCourier | string;
  destinationState?: string;
  destinationCity?: string;
  weightKg?: number;
  declaredValueUSD?: number;
  isExpress?: boolean;
}

export interface CourierQuoteResult {
  ok: boolean;
  status: number;
  courier: SupportedCourier;
  destination: string;
  weightKg: number;
  baseRateUSD: number;
  weightSurchargeUSD: number;
  insuranceUSD: number;
  expressSurchargeUSD: number;
  totalUSD: number;
  estimatedDays: string;
  trackingPrefix: string;
  message?: string;
}

export interface BillingWebhookConciliationResult {
  ok: boolean;
  status: number;
  conciliated: boolean;
  eventId?: string;
  storeId?: string;
  planTier?: string;
  billingCycle?: string;
  amountUSD?: number;
  processedAt?: string;
  message: string;
}

export function normalizeExternalDomain(raw: string): string {
  let clean = (raw || '').trim().toLowerCase();
  clean = clean.replace(/^https?:\/\//i, '');
  clean = clean.split('/')[0].split('?')[0].split('#')[0];
  clean = clean.split(':')[0];
  clean = clean.replace(/\.+$/, '');
  return clean;
}

export function validateExternalDomainFormat(raw: string): {
  valid: boolean;
  domain: string;
  reason?: string;
} {
  const domain = normalizeExternalDomain(raw);
  if (!domain || domain.length < 4 || domain.length > 253) {
    return { valid: false, domain, reason: 'Longitud de dominio inválida.' };
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(domain) || domain.includes(':')) {
    return { valid: false, domain, reason: 'Debes usar un nombre de dominio válido, no una IP.' };
  }
  if (
    domain === 'localhost' ||
    domain.endsWith('.local') ||
    domain.endsWith('.internal') ||
    domain.endsWith('.localhost') ||
    isSharedHostingOrLocalHostServer(domain)
  ) {
    return {
      valid: false,
      domain,
      reason: 'Dominio reservado o subdominio compartido no elegible como dominio propio.',
    };
  }
  const labelPattern = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
  if (!labelPattern.test(domain)) {
    return { valid: false, domain, reason: 'Formato de dominio inválido (ej. mitienda.com).' };
  }
  return { valid: true, domain };
}

async function queryCloudflareDoh(name: string, type: 'TXT' | 'CNAME' | 'A'): Promise<string[]> {
  try {
    const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`;
    const resp = await fetch(url, {
      headers: { Accept: 'application/dns-json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      Answer?: Array<{ data?: string }>;
    };
    if (!Array.isArray(data.Answer)) return [];
    return data.Answer.map((ans) => String(ans.data || '').replace(/^"|"$/g, '').trim()).filter(
      Boolean
    );
  } catch {
    return [];
  }
}

async function resolveDnsTxt(hostname: string): Promise<string[]> {
  try {
    if (typeof dns?.promises?.resolveTxt === 'function') {
      const chunks = await dns.promises.resolveTxt(hostname);
      const flattened = chunks.map((arr) => arr.join('')).filter(Boolean);
      if (flattened.length > 0) return flattened;
    }
  } catch {
    // Fallback to DoH
  }
  return queryCloudflareDoh(hostname, 'TXT');
}

async function resolveDnsCname(hostname: string): Promise<string[]> {
  try {
    if (typeof dns?.promises?.resolveCname === 'function') {
      const records = await dns.promises.resolveCname(hostname);
      if (Array.isArray(records) && records.length > 0) return records;
    }
  } catch {
    // Fallback to DoH
  }
  return queryCloudflareDoh(hostname, 'CNAME');
}

async function resolveDnsA(hostname: string): Promise<string[]> {
  try {
    if (typeof dns?.promises?.resolve4 === 'function') {
      const records = await dns.promises.resolve4(hostname);
      if (Array.isArray(records) && records.length > 0) return records;
    }
  } catch {
    // Fallback to DoH
  }
  return queryCloudflareDoh(hostname, 'A');
}

export async function handleVerifyCustomDomain(
  payload: VerifyCustomDomainPayload,
  authHeader?: string
): Promise<VerifyCustomDomainResult> {
  const auth = await verifyUnifiedBearerToken(authHeader);
  if (!auth.ok || !auth.uid) {
    return {
      ok: false,
      status: 401,
      domain: '',
      verified: false,
      txtVerified: false,
      routingVerified: false,
      txtRecords: [],
      cnameTargets: [],
      aRecords: [],
      message: 'Sesión verificada requerida para validar dominio personalizado.',
    };
  }

  const domainCheck = validateExternalDomainFormat(payload.domain || '');
  if (!domainCheck.valid) {
    return {
      ok: false,
      status: 400,
      domain: domainCheck.domain,
      verified: false,
      txtVerified: false,
      routingVerified: false,
      txtRecords: [],
      cnameTargets: [],
      aRecords: [],
      message: domainCheck.reason || 'Dominio inválido.',
    };
  }

  const token = (payload.verificationToken || '').trim();
  if (token.length < 8 || token.length > 120) {
    return {
      ok: false,
      status: 400,
      domain: domainCheck.domain,
      verified: false,
      txtVerified: false,
      routingVerified: false,
      txtRecords: [],
      cnameTargets: [],
      aRecords: [],
      message: 'Token de verificación TXT requerido.',
    };
  }

  const verifyHost = `_smith-verify.${domainCheck.domain}`;
  const [txtVerifyHost, txtRoot, cnameTargets, aRecords] = await Promise.all([
    resolveDnsTxt(verifyHost),
    resolveDnsTxt(domainCheck.domain),
    resolveDnsCname(domainCheck.domain),
    resolveDnsA(domainCheck.domain),
  ]);

  const txtRecords = Array.from(new Set([...txtVerifyHost, ...txtRoot]));
  const txtVerified = txtRecords.some((rec) => rec.includes(token));
  const routingVerified = cnameTargets.length > 0 || aRecords.length > 0;
  const verified = txtVerified;

  return {
    ok: true,
    status: 200,
    domain: domainCheck.domain,
    verified,
    txtVerified,
    routingVerified,
    txtRecords,
    cnameTargets,
    aRecords,
    message: verified
      ? `Dominio ${domainCheck.domain} verificado correctamente mediante registro TXT.`
      : `Aún no detectamos el registro TXT "${token}" en ${verifyHost}. Verifica tu proveedor DNS y vuelve a intentar en unos minutos.`,
  };
}

export async function assertSafeWebhookTargetUrl(rawUrl: string): Promise<{
  safe: boolean;
  parsedUrl?: URL;
  reason?: string;
}> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 300) {
    return { safe: false, reason: 'URL de webhook requerida (máx. 300 caracteres).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { safe: false, reason: 'URL de webhook con sintaxis inválida.' };
  }

  if (parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Solo se permiten webhooks seguros sobre HTTPS (https://).' };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: 'La URL no debe contener credenciales embebidas.' };
  }

  if (parsed.port && parsed.port !== '443') {
    return { safe: false, reason: 'Por seguridad solo se permite el puerto estándar 443.' };
  }

  const unsafeDns = await hasUnsafeResolvedDnsTarget(parsed.hostname);
  if (unsafeDns) {
    return {
      safe: false,
      reason: 'Destino bloqueado por protección anti-SSRF (IP privada o host interno).',
    };
  }

  return { safe: true, parsedUrl: parsed };
}

export function signWebhookPayload(
  secret: string,
  bodyString: string,
  timestampMs: number
): string {
  const signedContent = `${timestampMs}.${bodyString}`;
  const digest = crypto.createHmac('sha256', secret).update(signedContent, 'utf8').digest('hex');
  return `t=${timestampMs},v1=${digest}`;
}

export async function handleDispatchStoreWebhookTest(
  payload: WebhookTestPayload,
  authHeader?: string
): Promise<WebhookTestResult> {
  const auth = await verifyUnifiedBearerToken(authHeader);
  if (!auth.ok || !auth.uid) {
    return {
      ok: false,
      status: 401,
      message: 'Sesión verificada requerida para probar webhooks.',
    };
  }

  const safety = await assertSafeWebhookTargetUrl(payload.targetUrl || '');
  if (!safety.safe || !safety.parsedUrl) {
    return {
      ok: false,
      status: 400,
      message: safety.reason || 'URL de webhook rechazada.',
    };
  }

  const timestampMs = Date.now();
  const bodyObj = {
    event: payload.event || 'webhook.test',
    storeId: payload.storeId || 'unknown',
    storeName: payload.storeName || 'Tienda',
    pingId: crypto.randomUUID(),
    sentAt: new Date(timestampMs).toISOString(),
  };
  const bodyString = JSON.stringify(bodyObj);
  const effectiveSecret =
    (payload.signingSecret || '').trim() ||
    (payload.secretPreview || '').trim() ||
    process.env.AUTH_SECRET ||
    'smith-webhook-test-secret';
  const signatureHeader = signWebhookPayload(effectiveSecret, bodyString, timestampMs);

  try {
    const resp = await fetch(safety.parsedUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'SmithSolutions-Webhook-Dispatcher/1.0',
        'X-Smith-Event': bodyObj.event,
        'X-Smith-Timestamp': String(timestampMs),
        'X-Smith-Signature': signatureHeader,
      },
      body: bodyString,
      redirect: 'manual',
      signal: AbortSignal.timeout(6000),
    });

    const deliveredAt = new Date().toISOString();
    const ok = resp.status >= 200 && resp.status < 300;
    return {
      ok,
      status: 200,
      httpStatus: resp.status,
      deliveredAt,
      signatureHeader,
      message: ok
        ? `Webhook respondió HTTP ${resp.status} correctamente.`
        : `El servidor destino respondió HTTP ${resp.status}. Verifica tu endpoint receptor.`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      message:
        err instanceof Error
          ? `No se pudo conectar al webhook destino: ${err.message}`
          : 'Error de red al despachar webhook de prueba.',
    };
  }
}

const COURIER_TARIFFS: Record<
  SupportedCourier,
  {
    baseUSD: number;
    perKgUSD: number;
    expressUSD: number;
    insurancePct: number;
    days: string;
    prefix: string;
  }
> = {
  MRW: {
    baseUSD: 4.5,
    perKgUSD: 1.85,
    expressUSD: 2.5,
    insurancePct: 0.015,
    days: '24–72h hábiles',
    prefix: 'MRW-',
  },
  Zoom: {
    baseUSD: 5.2,
    perKgUSD: 2.1,
    expressUSD: 3.0,
    insurancePct: 0.02,
    days: '24–48h hábiles',
    prefix: 'ZM-',
  },
  Tealca: {
    baseUSD: 4.9,
    perKgUSD: 1.95,
    expressUSD: 2.8,
    insurancePct: 0.018,
    days: '24–72h hábiles',
    prefix: 'TLC-',
  },
  Domesa: {
    baseUSD: 4.75,
    perKgUSD: 1.9,
    expressUSD: 2.6,
    insurancePct: 0.016,
    days: '48–72h hábiles',
    prefix: 'DMS-',
  },
  'Delivery Local': {
    baseUSD: 3.0,
    perKgUSD: 0.5,
    expressUSD: 1.5,
    insurancePct: 0.0,
    days: 'Mismo día (1–4h)',
    prefix: 'DLV-',
  },
};

const REMOTE_STATES = new Set([
  'amazonas',
  'delta amacuro',
  'nueva esparta',
  'táchira',
  'tachira',
  'zulia',
  'bolívar',
  'bolivar',
  'apure',
]);

export function calculateCourierShippingQuote(input: CourierQuoteInput): CourierQuoteResult {
  const rawCourier = String(input.courier || 'MRW').trim();
  const courier: SupportedCourier =
    rawCourier in COURIER_TARIFFS ? (rawCourier as SupportedCourier) : 'MRW';
  const tariff = COURIER_TARIFFS[courier];

  const weightKg = Math.min(200, Math.max(0.25, Number(input.weightKg) || 1));
  const declaredValueUSD = Math.min(50000, Math.max(0, Number(input.declaredValueUSD) || 0));
  const stateLower = String(input.destinationState || '').trim().toLowerCase();
  const cityClean = String(input.destinationCity || 'Nacional').trim();
  const destination = input.destinationState
    ? `${cityClean}, ${input.destinationState}`.trim()
    : cityClean || 'Nacional';

  const remoteMultiplier = REMOTE_STATES.has(stateLower) && courier !== 'Delivery Local' ? 1.2 : 1;
  const billableExtraKg = Math.max(0, Math.ceil(weightKg) - 1);
  const baseRateUSD = Number((tariff.baseUSD * remoteMultiplier).toFixed(2));
  const weightSurchargeUSD = Number(
    (billableExtraKg * tariff.perKgUSD * remoteMultiplier).toFixed(2)
  );
  const insuranceUSD = Number((declaredValueUSD * tariff.insurancePct).toFixed(2));
  const expressSurchargeUSD = input.isExpress ? tariff.expressUSD : 0;
  const totalUSD = Number(
    (baseRateUSD + weightSurchargeUSD + insuranceUSD + expressSurchargeUSD).toFixed(2)
  );

  return {
    ok: true,
    status: 200,
    courier,
    destination,
    weightKg,
    baseRateUSD,
    weightSurchargeUSD,
    insuranceUSD,
    expressSurchargeUSD,
    totalUSD,
    estimatedDays: input.isExpress ? '24h Express' : tariff.days,
    trackingPrefix: tariff.prefix,
  };
}

export async function handleCourierQuoteRequest(
  payload: CourierQuoteInput
): Promise<CourierQuoteResult> {
  return calculateCourierShippingQuote(payload);
}

export function verifyBillingWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string
): boolean {
  if (!secret || !signatureHeader || !rawBody) return false;
  const provided = signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return timingSafeStringEqual(provided, expected);
}

export async function handleBillingWebhookConciliation(
  rawBody: string,
  signatureHeader?: string
): Promise<BillingWebhookConciliationResult> {
  const secret = (process.env.BILLING_WEBHOOK_SECRET || '').trim();
  if (secret.length < 12) {
    return {
      ok: false,
      status: 503,
      conciliated: false,
      message:
        'BILLING_WEBHOOK_SECRET no configurado en el servidor. Configúralo en las variables de entorno para activar conciliación automática.',
    };
  }

  if (!verifyBillingWebhookSignature(rawBody, signatureHeader || '', secret)) {
    return {
      ok: false,
      status: 401,
      conciliated: false,
      message: 'Firma HMAC-SHA256 de webhook de facturación inválida o ausente.',
    };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      status: 400,
      conciliated: false,
      message: 'Carga JSON de facturación malformada.',
    };
  }

  const eventId = String(parsed.eventId || '').trim();
  const storeId = String(parsed.storeId || '').trim();
  const planTier = String(parsed.planTier || 'pro').trim();
  const billingCycle = String(parsed.billingCycle || 'monthly').trim();
  const amountUSD = Number(parsed.amountUSD || 0);
  const paymentStatus = String(parsed.status || '').trim().toLowerCase();

  if (!eventId || !storeId || !Number.isFinite(amountUSD) || amountUSD <= 0) {
    return {
      ok: false,
      status: 400,
      conciliated: false,
      message: 'Faltan campos obligatorios (eventId, storeId, amountUSD).',
    };
  }

  if (!['starter', 'pro', 'enterprise'].includes(planTier)) {
    return {
      ok: false,
      status: 400,
      conciliated: false,
      message: 'planTier inválido (usa starter, pro o enterprise).',
    };
  }

  if (paymentStatus !== 'paid' && paymentStatus !== 'approved') {
    return {
      ok: true,
      status: 200,
      conciliated: false,
      eventId,
      storeId,
      planTier,
      billingCycle,
      amountUSD,
      processedAt: new Date().toISOString(),
      message: `Evento ${eventId} registrado sin activación (estado: ${paymentStatus || 'pending'}).`,
    };
  }

  return {
    ok: true,
    status: 200,
    conciliated: true,
    eventId,
    storeId,
    planTier,
    billingCycle,
    amountUSD,
    processedAt: new Date().toISOString(),
    message: `Pago conciliado (${eventId}) para tienda ${storeId} en plan ${planTier.toUpperCase()}.`,
  };
}
