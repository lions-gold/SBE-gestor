import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  handlePendingNotificationSync,
  PendingReminderSyncPayload,
} from '../../../lib/pendingReminderServer';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, registeredCount: 0, error: 'Method Not Allowed' });
  }

  try {
    const result = await handlePendingNotificationSync(
      (req.body || {}) as PendingReminderSyncPayload,
      req.headers.authorization
    );
    if (result.status && result.status >= 400) {
      return res.status(result.status).json(result);
    }
    return res.status(200).json(result);
  } catch (err) {
    console.error('Vercel /api/stores/pending-notifications/sync error:', err);
    return res.status(500).json({
      ok: false,
      registeredCount: 0,
      message: 'Error interno al sincronizar cola de recordatorios.',
    });
  }
}
