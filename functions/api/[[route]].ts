import type { IncomingMessage, ServerResponse } from 'http';
import { buildProductionReadinessReport } from '../../lib/healthServer';
import { getCachedOrLiveBCVData } from '../../lib/bcvServer';
import {
  AdminEmailDispatchPayload,
  handleAdminEmailDispatch,
} from '../../lib/adminEmailServer';
import {
  handleVectorCampaignDraft,
  handleVectorChat,
  handleVectorTTS,
  VectorCampaignDraftPayload,
  VectorChatPayload,
  VectorTTSPayload,
} from '../../lib/vectorServer';
import {
  handlePaymentProofNotification,
  PaymentProofNotifyPayload,
} from '../../lib/paymentNotifyServer';
import {
  handleStoreEmailDispatch,
  handleVerifySmtpConnection,
  StoreEmailDispatchPayload,
  VerifySmtpPayload,
} from '../../lib/storeEmailServer';
import {
  handlePendingNotificationComplete,
  handlePendingNotificationSend,
  handlePendingNotificationSync,
  PendingReminderCompletePayload,
  PendingReminderSendPayload,
  PendingReminderSyncPayload,
} from '../../lib/pendingReminderServer';
import { AuthBackupSyncPayload, handleAuthBackupSync } from '../../lib/authSyncServer';
import {
  handleOpenSourceGoogleCallback,
  handleOpenSourceGoogleStart,
  handleOpenSourceLogout,
  handleOpenSourceSession,
} from '../../lib/openSourceAuthServer';
import {
  inspectEdgeRequestSecurity,
  issueAntiBotChallenge,
  verifyAntiBotChallenge,
} from '../../lib/securityShieldServer';
import {
  extractStoreSlugFromRequest,
  resolveActiveStoreServer,
  resolveStoreByCustomDomainServer,
} from '../../lib/storefrontSeoServer';
import {
  CourierQuoteInput,
  handleBillingWebhookConciliation,
  handleCourierQuoteRequest,
  handleDispatchStoreWebhookTest,
  handleVerifyCustomDomain,
  VerifyCustomDomainPayload,
  WebhookTestPayload,
} from '../../lib/saasPlatformExtensionsServer';
import {
  CloudflarePagesContext,
  syncCloudflareEnvToProcess,
  withCloudflareSecurityHeaders,
} from '../_cfTypes';

const MAX_EDGE_JSON_BYTES = 1024 * 1024; // 1 MB

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    ...(extraHeaders || {}),
  });
  return withCloudflareSecurityHeaders(
    new Response(JSON.stringify(data), { status, headers }),
    true
  );
}

async function readJsonBody<T>(request: Request): Promise<T> {
  try {
    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > MAX_EDGE_JSON_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    const text = await request.text();
    if (text.length > MAX_EDGE_JSON_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    if (!text) return {} as T;
    return JSON.parse(text) as T;
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      throw err;
    }
    return {} as T;
  }
}

async function runNodeCompatibleAuthHandler(
  request: Request,
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void> | void
): Promise<Response> {
  const url = new URL(request.url);
  const rawHeaders: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    rawHeaders[key.toLowerCase()] = value;
  });
  if (!rawHeaders['x-forwarded-host'] && url.host) {
    rawHeaders['x-forwarded-host'] = url.host;
  }
  if (!rawHeaders['x-forwarded-proto']) {
    rawHeaders['x-forwarded-proto'] = url.protocol.replace(':', '');
  }

  let statusCode = 200;
  const responseHeaders = new Headers();
  let bodyChunks: string[] = [];

  const mockReq = {
    method: request.method,
    url: `${url.pathname}${url.search}`,
    headers: rawHeaders,
  } as unknown as IncomingMessage;

  const mockRes = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      const lower = name.toLowerCase();
      if (Array.isArray(value)) {
        if (lower === 'set-cookie') {
          for (const item of value) {
            responseHeaders.append('Set-Cookie', String(item));
          }
        } else {
          responseHeaders.set(name, value.map(String).join(', '));
        }
      } else {
        if (lower === 'set-cookie') {
          responseHeaders.append('Set-Cookie', String(value));
        } else {
          responseHeaders.set(name, String(value));
        }
      }
      return mockRes;
    },
    writeHead(code: number, headersObj?: Record<string, string | string[]>) {
      statusCode = code;
      if (headersObj) {
        for (const [k, v] of Object.entries(headersObj)) {
          mockRes.setHeader(k, v);
        }
      }
      return mockRes;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined && chunk !== null) {
        bodyChunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      }
      return mockRes;
    },
  } as unknown as ServerResponse;

  await handler(mockReq, mockRes);

  const locationHeader = responseHeaders.get('Location');
  if (locationHeader && statusCode >= 300 && statusCode < 400) {
    return withCloudflareSecurityHeaders(
      new Response(null, { status: statusCode, headers: responseHeaders })
    );
  }

  return withCloudflareSecurityHeaders(
    new Response(bodyChunks.join(''), { status: statusCode, headers: responseHeaders })
  );
}

export async function onRequest(context: CloudflarePagesContext): Promise<Response> {
  syncCloudflareEnvToProcess(context.env);

  const { request } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();
  const authHeader = request.headers.get('authorization') || undefined;
  const clientIp = (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    'unknown'
  )
    .split(',')[0]
    .trim();

  const edgeCheck = inspectEdgeRequestSecurity({
    path,
    rawUrl: `${url.pathname}${url.search}`,
    method,
    ip: clientIp,
    userAgent: request.headers.get('user-agent') || '',
    origin: request.headers.get('origin') || undefined,
    referer: request.headers.get('referer') || undefined,
    hasBearerAuth: Boolean(authHeader && authHeader.startsWith('Bearer ')),
  });

  if (!edgeCheck.allowed) {
    const extra: Record<string, string> = {};
    if (edgeCheck.retryAfterSeconds) {
      extra['Retry-After'] = String(edgeCheck.retryAfterSeconds);
    }
    return jsonResponse(
      { ok: false, error: edgeCheck.error || 'Solicitud bloqueada por seguridad.' },
      edgeCheck.status || 429,
      extra
    );
  }

  try {
    // 1. Health & Readiness Diagnostics
    if (path === '/api/health') {
      if (method !== 'GET') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      return jsonResponse(buildProductionReadinessReport('cloudflare-pages'), 200, {
        'Cache-Control': 'no-store',
      });
    }

    // 2. Real-time BCV & Binance P2P (+100 Bs Express)
    if (path === '/api/bcv') {
      if (method !== 'GET') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const forceRefresh =
        url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true';
      const latest = await getCachedOrLiveBCVData(forceRefresh);
      return jsonResponse(latest, 200, {
        'Cache-Control': forceRefresh ? 'no-store' : 'public, max-age=60, s-maxage=300',
      });
    }

    // 3. Super Admin Email Dispatch
    if (path === '/api/admin/send-email') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<AdminEmailDispatchPayload>(request);
      const result = await handleAdminEmailDispatch(body, authHeader);
      const { statusCode, ...rest } = result;
      return jsonResponse(rest, statusCode);
    }

    // 4. Vector AI Commercial Assistant
    if (path === '/api/vector/chat') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<VectorChatPayload>(request);
      return jsonResponse(await handleVectorChat(body, authHeader));
    }

    if (path === '/api/vector/campaign-draft') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<VectorCampaignDraftPayload>(request);
      const result = await handleVectorCampaignDraft(body, authHeader);
      const status = result && 'status' in result && result.status === 403 ? 403 : 200;
      return jsonResponse(result, status);
    }

    if (path === '/api/vector/tts') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<VectorTTSPayload>(request);
      return jsonResponse(await handleVectorTTS(body));
    }

    // 5. Subscription Payment Proof Dispatch
    if (path === '/api/payments/notify-proof') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<PaymentProofNotifyPayload>(request);
      const result = await handlePaymentProofNotification(body, authHeader);
      return jsonResponse(result, result.status === 403 ? 403 : 200);
    }

    // 6. Per-Store Email & SMTP Verification
    if (path === '/api/stores/send-email') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<StoreEmailDispatchPayload>(request);
      const result = await handleStoreEmailDispatch(body, authHeader);
      return jsonResponse(result, result.status && result.status >= 400 ? result.status : 200);
    }

    if (path === '/api/stores/verify-smtp') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<VerifySmtpPayload>(request);
      const result = await handleVerifySmtpConnection(body, authHeader);
      return jsonResponse(result, result.status && result.status >= 400 ? result.status : 200);
    }

    // 6B. Custom Domain DNS Verification, Webhooks Test, Courier Quotes & Billing Webhook
    if (path === '/api/stores/verify-domain') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<VerifyCustomDomainPayload>(request);
      const result = await handleVerifyCustomDomain(body, authHeader);
      return jsonResponse(result, result.status);
    }

    if (path === '/api/stores/webhooks/test') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<WebhookTestPayload>(request);
      const result = await handleDispatchStoreWebhookTest(body, authHeader);
      return jsonResponse(result, result.status);
    }

    if (path === '/api/stores/courier-quote') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<CourierQuoteInput>(request);
      const result = await handleCourierQuoteRequest(body);
      return jsonResponse(result, result.status);
    }

    if (path === '/api/billing/webhook') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const rawText = await request.text();
      if (rawText.length > MAX_EDGE_JSON_BYTES) {
        return jsonResponse({ ok: false, error: 'Payload demasiado grande.' }, 413);
      }
      const sig =
        request.headers.get('x-smith-billing-signature') ||
        request.headers.get('x-webhook-signature') ||
        '';
      const result = await handleBillingWebhookConciliation(rawText, sig);
      return jsonResponse(result, result.status);
    }

    // 7. Storefront Slug & Custom Domain Resolution
    if (path === '/api/stores/resolve') {
      if (method !== 'GET') return jsonResponse({ ok: false, found: false, error: 'Method Not Allowed' }, 405);
      const rawSlug = url.searchParams.get('slug') || '';
      const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host;
      const proto = (request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '')).split(',')[0].trim();
      const baseOrigin = `${proto}://${host}`;
      const queryObj: Record<string, unknown> = {};
      url.searchParams.forEach((v, k) => {
        queryObj[k] = v;
      });
      const customDomainStore = !rawSlug.trim() ? await resolveStoreByCustomDomainServer(host) : null;
      const candidateSlug =
        rawSlug.trim() ||
        customDomainStore?.slug ||
        extractStoreSlugFromRequest(url.pathname, queryObj, host) ||
        '';

      if (!candidateSlug) {
        return jsonResponse({ ok: false, found: false, error: 'Slug de tienda requerido.' }, 400);
      }
      const store = customDomainStore || (await resolveActiveStoreServer(candidateSlug));
      return jsonResponse(
        {
          ok: true,
          found: Boolean(store),
          tlsCertified: proto === 'https',
          canonicalUrl: store ? `${baseOrigin}/@${store.slug}` : `${baseOrigin}/@${candidateSlug}`,
          catalogUrl: store
            ? `${baseOrigin}/catalogo/@${store.slug}`
            : `${baseOrigin}/catalogo/@${candidateSlug}`,
          store,
        },
        200,
        { 'Cache-Control': 'public, max-age=30, s-maxage=30' }
      );
    }

    // 8. Persistent Pending Notifications
    if (path === '/api/stores/pending-notifications/send') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<PendingReminderSendPayload>(request);
      const result = await handlePendingNotificationSend(body, authHeader);
      const status = result.status && result.status >= 400 && result.status !== 400 ? result.status : 200;
      return jsonResponse(result, status);
    }

    if (path === '/api/stores/pending-notifications/sync') {
      if (method !== 'POST') return jsonResponse({ ok: false, registeredCount: 0, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<PendingReminderSyncPayload>(request);
      const result = await handlePendingNotificationSync(body, authHeader);
      return jsonResponse(result, result.status && result.status >= 400 ? result.status : 200);
    }

    if (path === '/api/stores/pending-notifications/complete') {
      if (method !== 'POST') return jsonResponse({ ok: false, cancelledCount: 0, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<PendingReminderCompletePayload>(request);
      const result = await handlePendingNotificationComplete(body, authHeader);
      return jsonResponse(result, result.status && result.status >= 400 ? result.status : 200);
    }

    // 9. Supabase Auth Backup & Open-Source Google OAuth PKCE
    if (path === '/api/auth/sync-backup') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<AuthBackupSyncPayload>(request);
      const result = await handleAuthBackupSync(authHeader, body);
      return jsonResponse(result.body, result.statusCode);
    }

    if (path === '/api/auth/google') {
      if (method !== 'GET') return jsonResponse({ ok: false, message: 'Method Not Allowed' }, 405);
      return await runNodeCompatibleAuthHandler(request, handleOpenSourceGoogleStart);
    }

    if (path === '/api/auth/callback/google') {
      if (method !== 'GET') return jsonResponse({ ok: false, message: 'Method Not Allowed' }, 405);
      return await runNodeCompatibleAuthHandler(request, handleOpenSourceGoogleCallback);
    }

    if (path === '/api/auth/session') {
      if (method !== 'GET') return jsonResponse({ ok: false, authenticated: false }, 405);
      return await runNodeCompatibleAuthHandler(request, handleOpenSourceSession);
    }

    if (path === '/api/auth/logout') {
      if (method !== 'POST') return jsonResponse({ ok: false, message: 'Method Not Allowed' }, 405);
      return await runNodeCompatibleAuthHandler(request, handleOpenSourceLogout);
    }

    // 10. Anti-Bot HMAC Endpoints
    if (path === '/api/security/bot-challenge') {
      if (method !== 'GET') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      return jsonResponse({ ok: true, ...issueAntiBotChallenge() }, 200, {
        'Cache-Control': 'no-store',
      });
    }

    if (path === '/api/security/verify-human') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
      const body = await readJsonBody<{ token?: string; answer?: string | number }>(request);
      const verification = verifyAntiBotChallenge(body.token || '', body.answer ?? '');
      if (!verification.valid) {
        return jsonResponse(
          { ok: false, error: verification.reason || 'Verificación humana incorrecta.' },
          400
        );
      }
      return jsonResponse({ ok: true });
    }

    return jsonResponse(
      { error: 'Endpoint no encontrado en Smith Solutions E-Commerce API' },
      404
    );
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return jsonResponse({ ok: false, error: 'Tamaño de carga útil excedido (máx 1 MB).' }, 413);
    }
    console.error('Cloudflare Pages API error:', err);
    return jsonResponse(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Error interno del servidor Cloudflare',
      },
      500
    );
  }
}
