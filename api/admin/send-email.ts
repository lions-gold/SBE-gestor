import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  AdminEmailDispatchPayload,
  handleAdminEmailDispatch,
} from '../../lib/adminEmailServer';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    const result = await handleAdminEmailDispatch(
      (req.body || {}) as AdminEmailDispatchPayload,
      req.headers.authorization
    );
    const { statusCode, ...body } = result;
    return res.status(statusCode).json(body);
  } catch (err) {
    console.error('Vercel /api/admin/send-email error:', err);
    return res.status(500).json({
      ok: false,
      error: 'Error interno al procesar envío de correo administrativo.',
    });
  }
}
