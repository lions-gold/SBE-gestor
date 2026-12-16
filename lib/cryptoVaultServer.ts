import crypto from 'crypto';

/**
 * High-grade server-side cryptographic vault using:
 * - HKDF-SHA256 domain-separated key derivation
 * - AES-256-GCM authenticated encryption (confidentiality + integrity + AAD context binding)
 * - Timing-safe comparison utilities
 */

let ephemeralRootSecret: Buffer | null = null;

function getMasterSecretBytes(secretOverride?: string): Buffer {
  const configured = (
    secretOverride ||
    process.env.AUTH_SECRET ||
    process.env.ANTIBOT_HMAC_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    ''
  ).trim();

  if (configured.length >= 16) {
    return Buffer.from(configured, 'utf8');
  }

  if (!ephemeralRootSecret) {
    ephemeralRootSecret = crypto.randomBytes(32);
  }
  return ephemeralRootSecret;
}

function deriveAes256Key(contextLabel: string, secretOverride?: string): Buffer {
  const master = getMasterSecretBytes(secretOverride);
  const salt = Buffer.from('smith-solutions-security-salt-v1', 'utf8');
  const info = Buffer.from(contextLabel, 'utf8');
  const rawKey = crypto.hkdfSync('sha256', master, salt, info, 32);
  return Buffer.from(rawKey);
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) {
    // Perform dummy comparison to minimize timing variance
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Encrypts a JSON-serializable payload with AES-256-GCM and AAD context binding.
 * Format: v1.<12-byte-iv-b64url>.<16-byte-tag-b64url>.<ciphertext-b64url>
 */
export function sealEncryptedEnvelope(
  payload: unknown,
  contextLabel: string,
  secretOverride?: string
): string {
  const key = deriveAes256Key(contextLabel, secretOverride);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(contextLabel, 'utf8'));

  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `v1.${iv.toString('base64url')}.${authTag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

/**
 * Decrypts and authenticates an AES-256-GCM envelope.
 * Returns null if tampered, wrong context, expired key, or malformed.
 */
export function openEncryptedEnvelope<T>(
  token: string,
  contextLabel: string,
  secretOverride?: string
): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;

  const [, ivB64, tagB64, ctB64] = parts;
  if (!ivB64 || !tagB64 || !ctB64) return null;

  try {
    const iv = Buffer.from(ivB64, 'base64url');
    const authTag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(ctB64, 'base64url');

    if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
      return null;
    }

    const key = deriveAes256Key(contextLabel, secretOverride);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(contextLabel, 'utf8'));
    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plaintext.toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}
