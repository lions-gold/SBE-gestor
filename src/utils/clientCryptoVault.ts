/**
 * Client-side AES-256-GCM browser vault powered by Web Crypto API (SubtleCrypto).
 * Protects sensitive merchant credentials cached offline so plaintext API keys or
 * SMTP passwords are never written unencrypted to localStorage.
 */

const DEVICE_SALT_KEY = 'smith_crypto_device_salt_v1';
const MEMORY_SECRETS_FALLBACK = new Map<string, string>();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getOrCreateDeviceSalt(): Uint8Array {
  if (typeof window === 'undefined' || !window.crypto) {
    return new Uint8Array(16);
  }
  try {
    const existing = sessionStorage.getItem(DEVICE_SALT_KEY) || localStorage.getItem(DEVICE_SALT_KEY);
    if (existing) {
      const decoded = base64ToBytes(existing);
      if (decoded.length === 16) return decoded;
    }
    const fresh = window.crypto.getRandomValues(new Uint8Array(16));
    const encoded = bytesToBase64(fresh);
    localStorage.setItem(DEVICE_SALT_KEY, encoded);
    return fresh;
  } catch {
    return new Uint8Array(16);
  }
}

async function deriveVaultKey(scopeId: string): Promise<CryptoKey | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return null;
  }
  const salt = getOrCreateDeviceSalt();
  const origin = window.location.origin || 'smith-solutions';
  const rawMaterial = new TextEncoder().encode(`smith-vault-v1:${origin}:${scopeId}`);

  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    rawMaterial,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 120000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function sealBrowserSecret(
  storageKey: string,
  scopeId: string,
  payload: Record<string, string>
): Promise<void> {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(payload);
  MEMORY_SECRETS_FALLBACK.set(`${scopeId}:${storageKey}`, serialized);

  try {
    const key = await deriveVaultKey(scopeId);
    if (!key) return;

    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(serialized);
    const cipherBuf = await window.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: new TextEncoder().encode(scopeId) as BufferSource,
      },
      key,
      encoded as BufferSource
    );

    const envelope = JSON.stringify({
      v: 1,
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuf)),
    });
    sessionStorage.setItem(storageKey, envelope);
  } catch {
    // Keep memory-only copy if Web Crypto or storage fails
  }
}

export async function openBrowserSecret<T extends Record<string, string>>(
  storageKey: string,
  scopeId: string
): Promise<T | null> {
  if (typeof window === 'undefined') return null;

  const mem = MEMORY_SECRETS_FALLBACK.get(`${scopeId}:${storageKey}`);
  if (mem) {
    try {
      return JSON.parse(mem) as T;
    } catch {
      // fall through
    }
  }

  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { v?: number; iv?: string; ct?: string };
    if (parsed.v !== 1 || !parsed.iv || !parsed.ct) return null;

    const key = await deriveVaultKey(scopeId);
    if (!key) return null;

    const iv = base64ToBytes(parsed.iv);
    const ct = base64ToBytes(parsed.ct);
    const plainBuf = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: new TextEncoder().encode(scopeId) as BufferSource,
      },
      key,
      ct as BufferSource
    );

    const decoded = new TextDecoder().decode(plainBuf);
    MEMORY_SECRETS_FALLBACK.set(`${scopeId}:${storageKey}`, decoded);
    return JSON.parse(decoded) as T;
  } catch {
    return null;
  }
}

export function setMemoryOnlySecret(scopeId: string, storageKey: string, payload: Record<string, string>): void {
  MEMORY_SECRETS_FALLBACK.set(`${scopeId}:${storageKey}`, JSON.stringify(payload));
}

export function getMemoryOnlySecret<T extends Record<string, string>>(
  scopeId: string,
  storageKey: string
): T | null {
  const raw = MEMORY_SECRETS_FALLBACK.get(`${scopeId}:${storageKey}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
