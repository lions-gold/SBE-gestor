import type { VercelRequest, VercelResponse } from '@vercel/node';
import { buildProductionReadinessReport } from '../lib/healthServer';

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(buildProductionReadinessReport('vercel-serverless'));
}
