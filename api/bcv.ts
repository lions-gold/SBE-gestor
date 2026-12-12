import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getCachedOrLiveBCVData } from '../lib/bcvServer';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const latest = await getCachedOrLiveBCVData(forceRefresh);

    if (forceRefresh) {
      res.setHeader('Cache-Control', 'no-store');
    } else {
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');
    }

    return res.status(200).json(latest);
  } catch (err) {
    console.error('Vercel /api/bcv error:', err);
    return res.status(500).json({
      ok: false,
      error: 'Error al consultar la tasa oficial BCV y Binance P2P.',
    });
  }
}
