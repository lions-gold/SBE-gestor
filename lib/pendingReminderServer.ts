import nodemailer from 'nodemailer';
import { verifyUnifiedBearerToken } from './authSyncServer';
import { hasUnsafeResolvedDnsTarget, type StoreEmailProviderConfigInput } from './storeEmailServer';

const SUPER_ADMIN_EMAIL = 'empresaalhadiqainvest@gmail.com';

export type PendingNotificationCategoryServer =
  | 'pending_order'
  | 'pending_shipment'
  | 'customer_request'
  | 'pending_checkout'
  | 'admin_panel_pending';

export interface PendingReminderSendPayload {
  storeId: string;
  storeName: string;
  storeOwnerUid?: string;
  notificationId: string;
  category: PendingNotificationCategoryServer;
  recipientRole: 'buyer' | 'admin';
  targetEmail: string;
  targetName: string;
  referenceId: string;
  referenceLabel: string;
  subject: string;
  bodySummary: string;
  attemptsCount?: number;
  maxAttempts?: number;
  intervalMinutes?: number;
  config?: StoreEmailProviderConfigInput | null;
}

export interface PendingReminderSendResponse {
  ok: boolean;
  status?: number;
  deliveryChannel?: 'smtp' | 'resend' | 'server_smtp' | 'server_resend';
  messageId?: string;
  latencyMs?: number;
  sentAtIso?: string;
  stage?: 'unauthorized' | 'syntax' | 'config_missing' | 'network' | 'auth' | 'api_key' | 'sender';
  message: string;
  error?: string;
}

export interface PendingReminderJobInput {
  notificationId: string;
  category: PendingNotificationCategoryServer;
  recipientRole: 'buyer' | 'admin';
  targetEmail: string;
  targetName: string;
  referenceId: string;
  referenceLabel: string;
  subject: string;
  bodySummary: string;
  status: 'pending' | 'paused' | 'completed';
  intervalMinutes: number;
  attemptsCount: number;
  maxAttempts: number;
  nextAttemptAtMs: number;
}

export interface PendingReminderSyncPayload {
  storeId: string;
  storeName: string;
  storeOwnerUid: string;
  config?: StoreEmailProviderConfigInput | null;
  jobs: PendingReminderJobInput[];
}

export interface PendingReminderCompletePayload {
  storeId: string;
  storeOwnerUid: string;
  notificationIds: string[];
}

interface InternalReminderJob extends PendingReminderJobInput {
  key: string;
  storeId: string;
  storeName: string;
  storeOwnerUid: string;
  ownerEmail?: string;
  lastError?: string;
  lastSentAtIso?: string;
  lastDeliveryChannel?: 'smtp' | 'resend' | 'server_smtp' | 'server_resend';
  inFlight?: boolean;
}

// Strict in-memory only storage (never written to disk so SMTP/Resend secrets stay off disk)
const storeConfigsInMemory = new Map<string, StoreEmailProviderConfigInput>();
const activeJobsInMemory = new Map<string, InternalReminderJob>();
let schedulerStarted = false;

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHeaderLine(value: string, maxLen = 180): string {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function isValidEmail(email?: string): email is string {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function isBlockedInternalSmtpHost(host: string): boolean {
  const lower = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !lower ||
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.startsWith('127.') ||
    lower.startsWith('10.') ||
    lower.startsWith('169.254.') ||
    lower.startsWith('192.168.') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const m172 = /^172\.(\d{1,3})\./.exec(lower);
  if (m172) {
    const secondOctet = Number(m172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) {
      return true;
    }
  }
  return false;
}

function getCategoryLabel(cat: PendingNotificationCategoryServer): string {
  switch (cat) {
    case 'pending_order':
      return 'Orden Pendiente';
    case 'pending_shipment':
      return 'Envío Pendiente por Despachar';
    case 'customer_request':
      return 'Solicitud Pendiente de Cliente';
    case 'pending_checkout':
      return 'Compra / Carrito en Pendiente';
    case 'admin_panel_pending':
      return 'Pendiente Administrativo de Tienda';
    default:
      return 'Seguimiento Operativo';
  }
}

function buildReminderEmailBodies(payload: {
  storeName: string;
  category: PendingNotificationCategoryServer;
  recipientRole: 'buyer' | 'admin';
  targetName: string;
  referenceLabel: string;
  subject: string;
  bodySummary: string;
  attemptNumber: number;
  maxAttempts: number;
  intervalMinutes: number;
}) {
  const cleanStore = sanitizeHeaderLine(payload.storeName || 'Tienda', 100);
  const categoryLabel = getCategoryLabel(payload.category);
  const cleanRef = sanitizeHeaderLine(payload.referenceLabel || '', 140);
  const cleanTargetName = sanitizeHeaderLine(payload.targetName || 'Usuario', 100);
  const cleanSummary = String(payload.bodySummary || '').trim().slice(0, 1500);
  const subject = sanitizeHeaderLine(
    payload.subject || `[Recordatorio #${payload.attemptNumber}] ${categoryLabel} · ${cleanStore}`,
    180
  );
  const nowStr = new Date().toLocaleString('es-VE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const actionNote =
    payload.recipientRole === 'buyer'
      ? `Este aviso se enviará de forma periódica (cada ${payload.intervalMinutes} min) hasta que completes o cierres tu operación en ${cleanStore}.`
      : `Este recordatorio operativo permanecerá activo (cada ${payload.intervalMinutes} min) hasta que marques este pendiente como completado o resuelto en tu panel administrativo.`;

  const text = [
    `Recordatorio Persistente #${payload.attemptNumber}/${payload.maxAttempts}`,
    `Tienda: ${cleanStore}`,
    `Categoría: ${categoryLabel}`,
    `Referencia: ${cleanRef}`,
    `Destinatario: ${cleanTargetName}`,
    `Fecha: ${nowStr}`,
    '',
    cleanSummary,
    '',
    actionNote,
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;background:#09090b;color:#f4f4f5;padding:24px;">
      <div style="max-width:600px;margin:0 auto;background:#111114;border:1px solid #27272a;border-radius:16px;padding:24px;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #27272a;padding-bottom:12px;margin-bottom:16px;">
          <div>
            <div style="color:#f59e0b;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;">
              ${escapeHtml(categoryLabel)}
            </div>
            <h2 style="margin:4px 0 0;color:#ffffff;font-size:18px;">${escapeHtml(cleanStore)}</h2>
          </div>
          <span style="background:#27272a;color:#fbbf24;font-size:11px;font-weight:700;padding:4px 10px;border-radius:8px;">
            Aviso #${payload.attemptNumber}/${payload.maxAttempts}
          </span>
        </div>

        <p style="color:#e4e4e7;font-size:14px;margin:0 0 10px;">
          Hola <strong>${escapeHtml(cleanTargetName)}</strong>,
        </p>

        <div style="background:#09090b;border:1px solid #27272a;border-radius:12px;padding:14px;margin-bottom:16px;">
          <div style="color:#a1a1aa;font-size:11px;margin-bottom:4px;">Referencia</div>
          <div style="color:#ffffff;font-size:13px;font-weight:700;margin-bottom:10px;">${escapeHtml(cleanRef)}</div>
          <div style="color:#d4d4d8;font-size:13px;line-height:1.55;white-space:pre-line;">${escapeHtml(cleanSummary)}</div>
        </div>

        <p style="color:#a1a1aa;font-size:12px;line-height:1.5;margin:0 0 8px;">
          ${escapeHtml(actionNote)}
        </p>
        <div style="color:#71717a;font-size:11px;border-top:1px solid #27272a;padding-top:10px;">
          Generado el ${escapeHtml(nowStr)} · Control Operativo de Tienda
        </div>
      </div>
    </div>
  `;

  return { subject, text, html };
}

async function sendWithStoreOrEnvConfig(params: {
  storeName: string;
  toEmail: string;
  subject: string;
  text: string;
  html: string;
  replyToEmail?: string;
  config?: StoreEmailProviderConfigInput | null;
}): Promise<PendingReminderSendResponse> {
  const { storeName, toEmail, subject, text, html, replyToEmail, config } = params;
  const startedAt = Date.now();
  const sentAtIso = new Date().toISOString();

  // 1. Store-level Custom SMTP
  if (config && config.provider === 'smtp') {
    const host = sanitizeHeaderLine(config.smtpHost || '', 160);
    const port = Number(config.smtpPort || 587);
    const secure = typeof config.smtpSecure === 'boolean' ? config.smtpSecure : port === 465;
    const user = sanitizeHeaderLine(config.smtpUser || '', 160);
    const pass = String(config.smtpPass || '');

    if (
      host &&
      /^[a-zA-Z0-9.-]+$/.test(host) &&
      host.includes('.') &&
      !isBlockedInternalSmtpHost(host) &&
      !(await hasUnsafeResolvedDnsTarget(host)) &&
      user &&
      pass &&
      !Number.isNaN(port) &&
      port >= 1 &&
      port <= 65535
    ) {
      const fromName = sanitizeHeaderLine(config.fromName || storeName || 'Tienda', 80);
      const fromAddress = isValidEmail(config.fromEmail)
        ? config.fromEmail.trim()
        : isValidEmail(user)
          ? user
          : toEmail;
      try {
        const transporter = nodemailer.createTransport({
          host,
          port,
          secure,
          auth: { user, pass },
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 15000,
        });
        const info = await transporter.sendMail({
          from: `"${fromName}" <${fromAddress}>`,
          to: toEmail,
          replyTo: replyToEmail || fromAddress,
          subject,
          text,
          html,
        });
        transporter.close?.();
        const latencyMs = Math.max(1, Date.now() - startedAt);
        return {
          ok: true,
          deliveryChannel: 'smtp',
          messageId: info.messageId,
          latencyMs,
          sentAtIso,
          message: `Recordatorio enviado por SMTP (${host}) a ${toEmail}.`,
        };
      } catch (err) {
        return {
          ok: false,
          status: 502,
          deliveryChannel: 'smtp',
          latencyMs: Math.max(1, Date.now() - startedAt),
          sentAtIso,
          stage: 'network',
          message: err instanceof Error ? err.message : 'Fallo al enviar por SMTP de la tienda.',
          error: err instanceof Error ? err.message : 'SMTP_ERROR',
        };
      }
    }
  }

  // 2. Store-level Resend API
  if (config && config.provider === 'resend') {
    const resendKey = String(config.resendApiKey || '').trim();
    if (resendKey.startsWith('re_') && resendKey.length >= 10) {
      const fromName = sanitizeHeaderLine(config.fromName || storeName || 'Tienda', 80);
      const fromEmail = isValidEmail(config.fromEmail)
        ? config.fromEmail.trim()
        : 'onboarding@resend.dev';
      try {
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: `${fromName} <${fromEmail}>`,
            to: [toEmail],
            reply_to: replyToEmail || toEmail,
            subject,
            text,
            html,
          }),
        });
        const latencyMs = Math.max(1, Date.now() - startedAt);
        const bodyText = await resp.text();
        let parsed: { id?: string; message?: string } = {};
        try {
          parsed = JSON.parse(bodyText);
        } catch {
          parsed = { message: bodyText };
        }
        if (resp.ok) {
          return {
            ok: true,
            deliveryChannel: 'resend',
            messageId: parsed.id,
            latencyMs,
            sentAtIso,
            message: `Recordatorio enviado vía Resend a ${toEmail}.`,
          };
        }
        return {
          ok: false,
          status: 502,
          deliveryChannel: 'resend',
          latencyMs,
          sentAtIso,
          stage: 'api_key',
          message: parsed.message || `Error Resend (${resp.status})`,
          error: parsed.message || `HTTP_${resp.status}`,
        };
      } catch (err) {
        return {
          ok: false,
          status: 502,
          deliveryChannel: 'resend',
          latencyMs: Math.max(1, Date.now() - startedAt),
          sentAtIso,
          stage: 'network',
          message: err instanceof Error ? err.message : 'Error de red llamando Resend API.',
          error: err instanceof Error ? err.message : 'RESEND_NETWORK_ERROR',
        };
      }
    }
  }

  // 3. Platform Environment SMTP Fallback (server-side secrets only)
  const envHost = sanitizeHeaderLine(process.env.SMTP_HOST || '', 160);
  const envPort = Number(process.env.SMTP_PORT || 587);
  const envUser = sanitizeHeaderLine(process.env.SMTP_USER || '', 160);
  const envPass = String(process.env.SMTP_PASS || '');
  const envFrom = process.env.SMTP_FROM || envUser || SUPER_ADMIN_EMAIL;

  if (envHost && envUser && envPass && !isBlockedInternalSmtpHost(envHost)) {
    try {
      const transporter = nodemailer.createTransport({
        host: envHost,
        port: envPort,
        secure: envPort === 465,
        auth: { user: envUser, pass: envPass },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
      const info = await transporter.sendMail({
        from: `"${sanitizeHeaderLine(storeName, 80)}" <${envFrom}>`,
        to: toEmail,
        replyTo: replyToEmail || envFrom,
        subject,
        text,
        html,
      });
      transporter.close?.();
      return {
        ok: true,
        deliveryChannel: 'server_smtp',
        messageId: info.messageId,
        latencyMs: Math.max(1, Date.now() - startedAt),
        sentAtIso,
        message: `Recordatorio enviado por correo SMTP del servidor a ${toEmail}.`,
      };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        deliveryChannel: 'server_smtp',
        latencyMs: Math.max(1, Date.now() - startedAt),
        sentAtIso,
        stage: 'network',
        message: err instanceof Error ? err.message : 'Error enviando por SMTP del servidor.',
        error: err instanceof Error ? err.message : 'SERVER_SMTP_ERROR',
      };
    }
  }

  // 4. Platform Environment Resend API Fallback
  const envResendKey = String(process.env.RESEND_API_KEY || '').trim();
  if (envResendKey.startsWith('re_') && envResendKey.length >= 10) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${envResendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.SMTP_FROM || `${sanitizeHeaderLine(storeName, 80)} <onboarding@resend.dev>`,
          to: [toEmail],
          reply_to: replyToEmail || SUPER_ADMIN_EMAIL,
          subject,
          text,
          html,
        }),
      });
      const bodyText = await resp.text();
      let parsed: { id?: string; message?: string } = {};
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        parsed = { message: bodyText };
      }
      if (resp.ok) {
        return {
          ok: true,
          deliveryChannel: 'server_resend',
          messageId: parsed.id,
          latencyMs: Math.max(1, Date.now() - startedAt),
          sentAtIso,
          message: `Recordatorio enviado por correo del servidor a ${toEmail}.`,
        };
      }
    } catch {
      // fall through to config_missing
    }
  }

  return {
    ok: false,
    status: 400,
    stage: 'config_missing',
    sentAtIso,
    message:
      'Configura tu proveedor SMTP o Resend API en la pestaña "SMTP / Alertas" para habilitar el envío automático a correos externos.',
    error: 'EMAIL_PROVIDER_NOT_CONFIGURED',
  };
}

function isAuthorizedStoreOperator(
  verified: { ok: boolean; email?: string; uid?: string },
  storeOwnerUid?: string
): boolean {
  if (!verified.ok) return false;
  if (verified.email && verified.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  if (!storeOwnerUid) return Boolean(verified.uid);
  return verified.uid === storeOwnerUid;
}

export async function handlePendingNotificationSend(
  payload: PendingReminderSendPayload,
  authHeader?: string
): Promise<PendingReminderSendResponse> {
  const verified = await verifyUnifiedBearerToken(authHeader);
  if (!isAuthorizedStoreOperator(verified, payload?.storeOwnerUid)) {
    return {
      ok: false,
      status: 403,
      stage: 'unauthorized',
      message: 'No autorizado. Solo el administrador verificado de la tienda puede enviar recordatorios.',
      error: 'UNAUTHORIZED',
    };
  }

  const targetEmail = isValidEmail(payload?.targetEmail) ? payload.targetEmail.trim() : '';
  if (!targetEmail) {
    return {
      ok: false,
      status: 400,
      stage: 'syntax',
      message: 'El destinatario no posee un correo electrónico válido.',
      error: 'INVALID_RECIPIENT_EMAIL',
    };
  }

  const storeId = sanitizeHeaderLine(payload.storeId || '', 128);
  if (payload.config && storeId) {
    storeConfigsInMemory.set(storeId, payload.config);
  }
  const activeConfig = payload.config || (storeId ? storeConfigsInMemory.get(storeId) : undefined) || null;

  const attemptNumber = Math.max(1, Number(payload.attemptsCount || 0) + 1);
  const maxAttempts = Math.max(1, Number(payload.maxAttempts || 12));
  const intervalMinutes = Math.max(1, Number(payload.intervalMinutes || 60));

  const { subject, text, html } = buildReminderEmailBodies({
    storeName: payload.storeName,
    category: payload.category,
    recipientRole: payload.recipientRole || 'admin',
    targetName: payload.targetName || targetEmail,
    referenceLabel: payload.referenceLabel || payload.referenceId,
    subject: payload.subject,
    bodySummary: payload.bodySummary,
    attemptNumber,
    maxAttempts,
    intervalMinutes,
  });

  return sendWithStoreOrEnvConfig({
    storeName: payload.storeName,
    toEmail: targetEmail,
    subject,
    text,
    html,
    replyToEmail: verified.email,
    config: activeConfig,
  });
}

export async function handlePendingNotificationSync(
  payload: PendingReminderSyncPayload,
  authHeader?: string
): Promise<{ ok: boolean; status?: number; registeredCount: number; message: string }> {
  const verified = await verifyUnifiedBearerToken(authHeader);
  if (!isAuthorizedStoreOperator(verified, payload?.storeOwnerUid)) {
    return {
      ok: false,
      status: 403,
      registeredCount: 0,
      message: 'Sesión no autorizada para sincronizar cola de recordatorios.',
    };
  }

  const storeId = sanitizeHeaderLine(payload?.storeId || '', 128);
  if (!storeId) {
    return { ok: false, status: 400, registeredCount: 0, message: 'storeId requerido.' };
  }

  if (payload.config) {
    storeConfigsInMemory.set(storeId, payload.config);
  }

  const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
  const incomingIds = new Set<string>();

  for (const job of jobs) {
    const cleanId = sanitizeHeaderLine(job?.notificationId || '', 128);
    if (!cleanId) continue;
    const key = `${storeId}::${cleanId}`;
    incomingIds.add(key);

    if (job.status !== 'pending' || job.attemptsCount >= job.maxAttempts || !isValidEmail(job.targetEmail)) {
      activeJobsInMemory.delete(key);
      continue;
    }

    const existing = activeJobsInMemory.get(key);
    activeJobsInMemory.set(key, {
      ...job,
      notificationId: cleanId,
      key,
      storeId,
      storeName: sanitizeHeaderLine(payload.storeName || 'Tienda', 100),
      storeOwnerUid: sanitizeHeaderLine(payload.storeOwnerUid || '', 128),
      ownerEmail: verified.email,
      // Preserve server monotonic progress if ahead of stale client snapshot
      attemptsCount: existing
        ? Math.max(existing.attemptsCount, job.attemptsCount)
        : job.attemptsCount,
      nextAttemptAtMs: existing
        ? Math.max(existing.nextAttemptAtMs, job.nextAttemptAtMs)
        : job.nextAttemptAtMs,
      lastError: existing?.lastError,
      lastSentAtIso: existing?.lastSentAtIso,
      lastDeliveryChannel: existing?.lastDeliveryChannel,
      inFlight: existing?.inFlight || false,
    });
  }

  // Purge removed or completed jobs for this store
  for (const [key, job] of activeJobsInMemory.entries()) {
    if (job.storeId === storeId && !incomingIds.has(key)) {
      activeJobsInMemory.delete(key);
    }
  }

  const activeForStore = Array.from(activeJobsInMemory.values()).filter((j) => j.storeId === storeId);
  return {
    ok: true,
    registeredCount: activeForStore.length,
    message: `Cola de recordatorios sincronizada (${activeForStore.length} activos).`,
  };
}

export async function handlePendingNotificationComplete(
  payload: PendingReminderCompletePayload,
  authHeader?: string
): Promise<{ ok: boolean; status?: number; cancelledCount: number }> {
  const verified = await verifyUnifiedBearerToken(authHeader);
  if (!isAuthorizedStoreOperator(verified, payload?.storeOwnerUid)) {
    return { ok: false, status: 403, cancelledCount: 0 };
  }

  const storeId = sanitizeHeaderLine(payload?.storeId || '', 128);
  const ids = Array.isArray(payload?.notificationIds) ? payload.notificationIds : [];
  let cancelledCount = 0;

  for (const rawId of ids) {
    const key = `${storeId}::${sanitizeHeaderLine(rawId, 128)}`;
    if (activeJobsInMemory.delete(key)) {
      cancelledCount += 1;
    }
  }

  return { ok: true, cancelledCount };
}

export function ensurePendingReminderSchedulerStarted(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const timer = setInterval(async () => {
    const now = Date.now();
    for (const [key, job] of activeJobsInMemory.entries()) {
      if (job.status !== 'pending' || job.inFlight) continue;
      if (job.attemptsCount >= job.maxAttempts) {
        activeJobsInMemory.delete(key);
        continue;
      }
      if (now < job.nextAttemptAtMs) continue;

      const config = storeConfigsInMemory.get(job.storeId) || null;
      job.inFlight = true;
      try {
        const attemptNumber = job.attemptsCount + 1;
        const { subject, text, html } = buildReminderEmailBodies({
          storeName: job.storeName,
          category: job.category,
          recipientRole: job.recipientRole,
          targetName: job.targetName,
          referenceLabel: job.referenceLabel,
          subject: job.subject,
          bodySummary: job.bodySummary,
          attemptNumber,
          maxAttempts: job.maxAttempts,
          intervalMinutes: job.intervalMinutes,
        });
        const res = await sendWithStoreOrEnvConfig({
          storeName: job.storeName,
          toEmail: job.targetEmail,
          subject,
          text,
          html,
          replyToEmail: job.ownerEmail,
          config,
        });
        job.attemptsCount = attemptNumber;
        job.nextAttemptAtMs = Date.now() + Math.max(1, job.intervalMinutes) * 60_000;
        job.lastSentAtIso = res.sentAtIso || new Date().toISOString();
        if (res.ok) {
          job.lastDeliveryChannel = res.deliveryChannel;
          job.lastError = undefined;
        } else {
          job.lastError = res.message;
        }
        if (job.attemptsCount >= job.maxAttempts) {
          activeJobsInMemory.delete(key);
        }
      } catch (err) {
        job.lastError = err instanceof Error ? err.message : 'INTERNAL_SCHEDULER_ERROR';
        job.nextAttemptAtMs = Date.now() + Math.max(1, job.intervalMinutes) * 60_000;
      } finally {
        job.inFlight = false;
      }
    }
  }, 45_000);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}
