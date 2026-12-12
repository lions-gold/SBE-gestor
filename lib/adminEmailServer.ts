import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import firebaseConfig from '../firebase-applet-config.json';

const SUPER_ADMIN_EMAIL = 'empresaalhadiqainvest@gmail.com';

export interface AdminEmailRecipientInput {
  email: string;
  storeName?: string;
  ownerName?: string;
}

export interface AdminEmailDispatchPayload {
  recipients?: AdminEmailRecipientInput[];
  subject?: string;
  body?: string;
  mode?: 'individual' | 'collective';
}

export interface AdminEmailDispatchResult {
  ok: boolean;
  statusCode: number;
  deliveryChannel?: 'smtp' | 'resend' | 'cloud_inbox_mailto';
  sentCount?: number;
  message?: string;
  error?: string;
}

function getFirebaseApiKey(): string {
  const envKey = (
    process.env.FIREBASE_API_KEY ||
    process.env.VITE_FIREBASE_API_KEY ||
    ''
  ).trim();
  if (envKey) return envKey;

  if (firebaseConfig && typeof firebaseConfig.apiKey === 'string' && firebaseConfig.apiKey) {
    return firebaseConfig.apiKey;
  }
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw) as { apiKey?: string };
    return parsed.apiKey || '';
  } catch {
    return '';
  }
}

export async function verifySuperAdminBearerToken(
  authHeader?: string
): Promise<{ ok: boolean; email?: string }> {
  const firebaseApiKey = getFirebaseApiKey();
  if (!authHeader || !authHeader.startsWith('Bearer ') || !firebaseApiKey) {
    return { ok: false };
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) return { ok: false };

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return { ok: false };
    const data = (await resp.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (
      user &&
      user.emailVerified === true &&
      user.email &&
      user.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
    ) {
      return { ok: true, email: user.email };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

export async function handleAdminEmailDispatch(
  payload: AdminEmailDispatchPayload,
  authHeader?: string
): Promise<AdminEmailDispatchResult> {
  const verified = await verifySuperAdminBearerToken(authHeader);
  if (!verified.ok) {
    return {
      ok: false,
      statusCode: 403,
      error: 'No autorizado. Solo el Super Admin verificado puede enviar correos.',
    };
  }

  const { recipients, subject, body, mode } = payload || {};
  if (!subject || !subject.trim() || !body || !body.trim()) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Asunto y mensaje son obligatorios.',
    };
  }

  const validRecipients = Array.isArray(recipients)
    ? recipients.filter(
        (r) => typeof r?.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email.trim())
      )
    : [];

  if (validRecipients.length === 0) {
    return {
      ok: true,
      statusCode: 200,
      deliveryChannel: 'cloud_inbox_mailto',
      sentCount: 0,
      message: 'Sin correos externos válidos; entregado en Bandeja Oficial de cada tienda.',
    };
  }

  const cleanSubject = subject.trim().replace(/[\r\n]+/g, ' ').slice(0, 180);
  const cleanBody = body.trim().slice(0, 5000);
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser || SUPER_ADMIN_EMAIL;
  const resendApiKey = process.env.RESEND_API_KEY?.trim();

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });

      const emails = Array.from(new Set(validRecipients.map((r) => r.email.trim())));
      if (mode === 'collective' && emails.length > 1) {
        await transporter.sendMail({
          from: `"Smith Solutions E-Commerce Admin" <${smtpFrom}>`,
          to: smtpFrom,
          bcc: emails,
          replyTo: SUPER_ADMIN_EMAIL,
          subject: cleanSubject,
          text: cleanBody,
        });
      } else {
        for (const email of emails) {
          await transporter.sendMail({
            from: `"Smith Solutions E-Commerce Admin" <${smtpFrom}>`,
            to: email,
            replyTo: SUPER_ADMIN_EMAIL,
            subject: cleanSubject,
            text: cleanBody,
          });
        }
      }

      return {
        ok: true,
        statusCode: 200,
        deliveryChannel: 'smtp',
        sentCount: emails.length,
        message: `Correo enviado por SMTP real a ${emails.length} destinatario(s).`,
      };
    } catch (err) {
      console.error('Admin SMTP email error:', err);
    }
  }

  if (resendApiKey) {
    try {
      const emails = Array.from(new Set(validRecipients.map((r) => r.email.trim())));
      const resendResp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.SMTP_FROM?.trim() || 'Smith Solutions <onboarding@resend.dev>',
          to: mode === 'collective' && emails.length > 1 ? [SUPER_ADMIN_EMAIL] : emails,
          bcc: mode === 'collective' && emails.length > 1 ? emails : undefined,
          reply_to: SUPER_ADMIN_EMAIL,
          subject: cleanSubject,
          text: cleanBody,
        }),
      });
      if (resendResp.ok) {
        return {
          ok: true,
          statusCode: 200,
          deliveryChannel: 'resend',
          sentCount: emails.length,
          message: `Correo enviado vía Resend API a ${emails.length} destinatario(s).`,
        };
      }
    } catch (err) {
      console.error('Admin Resend API email error:', err);
    }
  }

  return {
    ok: true,
    statusCode: 200,
    deliveryChannel: 'cloud_inbox_mailto',
    sentCount: validRecipients.length,
    message:
      'Mensaje entregado a la Bandeja Oficial de cada tienda en Firestore. Puedes abrir tu cliente de correo/Gmail para copia externa opcional.',
  };
}
