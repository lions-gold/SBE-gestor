import fs from 'fs';
import path from 'path';
import firebaseConfig from '../firebase-applet-config.json';
import { isOpenSourceOAuthConfigured } from './openSourceAuthServer';

export interface ProductionReadinessReport {
  ok: true;
  timestamp: string;
  runtime: 'vercel-serverless' | 'cloudflare-pages' | 'express-node';
  capabilities: {
    bcvAndBinanceRates: true;
    geminiAi: boolean;
    transactionalEmail: boolean;
    openSourceGoogleOAuth: boolean;
    supabaseServerBackup: boolean;
    supabaseClientBackup: boolean;
    firebaseServerConfig: boolean;
    antiBotStableSecret: boolean;
  };
}

function hasFirebaseConfig(): boolean {
  if ((process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '').trim()) {
    return true;
  }
  if (firebaseConfig && typeof firebaseConfig.apiKey === 'string' && firebaseConfig.apiKey) {
    return true;
  }
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
      return Boolean(parsed.apiKey);
    }
  } catch {
    // ignore
  }
  return false;
}

export function buildProductionReadinessReport(
  runtime: 'vercel-serverless' | 'cloudflare-pages' | 'express-node'
): ProductionReadinessReport {
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSupabaseServer = Boolean(
    (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
  const hasSupabaseClient = Boolean(
    process.env.VITE_SUPABASE_URL?.trim() && process.env.VITE_SUPABASE_ANON_KEY?.trim()
  );

  return {
    ok: true,
    timestamp: new Date().toISOString(),
    runtime,
    capabilities: {
      bcvAndBinanceRates: true,
      geminiAi: Boolean(process.env.GEMINI_API_KEY?.trim()),
      transactionalEmail: hasSmtp || hasResend,
      openSourceGoogleOAuth: isOpenSourceOAuthConfigured(),
      supabaseServerBackup: hasSupabaseServer,
      supabaseClientBackup: hasSupabaseClient,
      firebaseServerConfig: hasFirebaseConfig(),
      antiBotStableSecret:
        (process.env.ANTIBOT_HMAC_SECRET || process.env.AUTH_SECRET || '').trim().length >= 16,
    },
  };
}
