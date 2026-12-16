export interface CloudflareFetcher {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>;
}

export interface CloudflarePagesEnv extends Record<string, unknown> {
  ASSETS: CloudflareFetcher;
}

export interface CloudflarePagesContext<Env = CloudflarePagesEnv> {
  request: Request;
  env: Env;
  params: Record<string, string | string[]>;
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  next(input?: Request | string, init?: RequestInit): Promise<Response>;
}

/**
 * Syncs string environment variables and secrets bound in Cloudflare Pages `context.env`
 * into `process.env` so shared Node-compatible modules in `lib/*.ts` read them seamlessly.
 */
export function syncCloudflareEnvToProcess(env: Record<string, unknown> | undefined): void {
  if (!env || typeof process === 'undefined' || !process.env) return;
  for (const [key, val] of Object.entries(env)) {
    if (typeof val === 'string' && val.length > 0 && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

import { HARDENED_CSP_POLICY } from '../lib/securityShieldServer';

export function withCloudflareSecurityHeaders(response: Response, noIndex = false): Response {
  const headers = new Headers(response.headers);
  if (!headers.has('Strict-Transport-Security')) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
  if (!headers.has('X-Content-Type-Options')) {
    headers.set('X-Content-Type-Options', 'nosniff');
  }
  if (!headers.has('X-XSS-Protection')) {
    headers.set('X-XSS-Protection', '1; mode=block');
  }
  if (!headers.has('Cross-Origin-Opener-Policy')) {
    headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  }
  if (!headers.has('Cross-Origin-Resource-Policy')) {
    headers.set('Cross-Origin-Resource-Policy', 'same-site');
  }
  if (!headers.has('Referrer-Policy')) {
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  if (!headers.has('Permissions-Policy')) {
    headers.set('Permissions-Policy', 'geolocation=(), microphone=(), payment=(), usb=(), camera=(self)');
  }
  if (!headers.has('X-Permitted-Cross-Domain-Policies')) {
    headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  }
  if (!headers.has('Content-Security-Policy')) {
    headers.set('Content-Security-Policy', HARDENED_CSP_POLICY);
  }
  if (noIndex && !headers.has('X-Robots-Tag')) {
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
