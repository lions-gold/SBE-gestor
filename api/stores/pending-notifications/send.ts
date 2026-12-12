import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  handlePendingNotificationSend,
  PendingReminderSendPayload,
} from '../../../lib/pendingReminderServer';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    const result = await handlePendingNotificationSend(
      (req.body || {}) as PendingReminderSendPayload,
      req.headers.authorization
    );
    if (result.status && result.status >= 400 && result.status !== 400) {
      return res.status(result.status).json(result);
    }
    return res.status(200).json(result);
  } catch (err) {
    console.error('Vercel /api/stores/pending-notifications/send error:', err);
    return res.status(500).json({
      ok: false,
      message: 'Error interno al despachar recordatorio persistente por correo.',
    });
  }
}
