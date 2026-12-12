import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAntiBotChallenge } from '../../lib/securityShieldServer';

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const { token, answer } = (req.body || {}) as {
    token?: string;
    answer?: string | number;
  };
  const verification = verifyAntiBotChallenge(token || '', answer ?? '');
  if (!verification.valid) {
    return res.status(400).json({
      ok: false,
      error: verification.reason || 'Verificación humana incorrecta.',
    });
  }
  return res.status(200).json({ ok: true });
}
