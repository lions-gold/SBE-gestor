import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { savePdfResilient } from './pdfExport';

export const CLOUDFLARE_PDF_FILENAME = 'guia-despliegue-cloudflare.pdf';

interface GuideStep {
  step: string;
  title: string;
  summary: string;
  bullets: string[];
  tip?: string;
}

const CLOUDFLARE_STEPS: GuideStep[] = [
  {
    step: 'PASO 1',
    title: 'Subir el proyecto actualizado a tu repositorio en GitHub (rama main)',
    summary:
      'La plataforma ya incluye wrangler.toml, la carpeta functions/ (API + Proxy Auth + SEO) y package-lock.json sincronizado para que Cloudflare Pages compile sin errores.',
    bullets: [
      'Asegúrate de incluir package-lock.json, wrangler.toml y toda la carpeta functions/ al hacer commit y push a main.',
      'No subas archivos .env reales con secretos a GitHub (.gitignore los bloquea automáticamente).',
      'Si usabas dev-dist/ anteriormente, asegúrate de no incluirlo en el repositorio.',
    ],
    tip: 'Si despliegas desde la terminal con Wrangler CLI: npm run deploy:cf',
  },
  {
    step: 'PASO 2',
    title: 'Crear el proyecto en Cloudflare Pages conectado a GitHub',
    summary:
      'Entra en dash.cloudflare.com -> Workers & Pages -> Create -> Pages -> Connect to Git y selecciona tu repositorio.',
    bullets: [
      'Production branch: main',
      'Framework preset: Vite (o None)',
      'Build command: npm run build',
      'Build output directory: dist',
      'Root directory: / (vacío)',
    ],
    tip: 'wrangler.toml ya define compatibility_date = "2025-03-01" y compatibility_flags = ["nodejs_compat"]. Verifica en Settings -> Functions que el flag nodejs_compat esté activo en Production y Preview.',
  },
  {
    step: 'PASO 3',
    title: 'Configurar Variables de Entorno y Secretos en Cloudflare Pages',
    summary:
      'Ve a tu proyecto en Cloudflare -> Settings -> Environment variables (Production y Preview). Agrega los secretos de servidor como Encrypted (Secret) y las VITE_* como variables públicas.',
    bullets: [
      'Secretos exclusivos de servidor (marcar Encrypt): AUTH_SECRET (genera 64 hex con openssl rand -hex 32), AUTH_URL (ej. https://tu-app.pages.dev), GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GEMINI_API_KEY, RESEND_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.',
      'Variables públicas del cliente (VITE_*): VITE_USE_SAME_ORIGIN_AUTH=true, VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_GA_MEASUREMENT_ID, VITE_GSC_VERIFICATION.',
      'IMPORTANTE SOBRE CORREOS EN CLOUDFLARE: En Cloudflare Workers/Pages usa RESEND_API_KEY + SMTP_FROM (ej. pagos@tu-dominio.com) porque los Workers no usan puertos SMTP TCP tradicionales de forma confiable.',
    ],
    tip: 'Después de guardar o modificar cualquier variable VITE_*, debes lanzar un nuevo Retry deployment en Cloudflare para que Vite la incluya en dist/.',
  },
  {
    step: 'PASO 4',
    title: 'Autorizar tu dominio Cloudflare en Firebase y Google Cloud OAuth',
    summary:
      'Para que "Continuar con Google" funcione en móvil (iOS Safari, Android) y escritorio sin bloqueos ni errores de dominio no autorizado:',
    bullets: [
      'Firebase Console -> Authentication -> Settings -> Authorized domains -> Add domain: agrega tu-app.pages.dev y tu dominio personalizado (ej. tienda.tudominio.com).',
      'Google Cloud Console -> APIs y servicios -> Credenciales -> tu Cliente OAuth Web -> URIs de redirección autorizados: agrega https://tu-app.pages.dev/__/auth/handler y https://tu-app.pages.dev/api/auth/callback/google.',
      'En Google Cloud -> Credenciales -> Restricciones de la API Key web de Firebase: restringe por Referentes HTTP permitiendo únicamente tus dominios reales.',
    ],
  },
  {
    step: 'PASO 5',
    title: 'Desplegar reglas de Firestore y activar el primer Super Admin y Tienda',
    summary:
      'Las reglas de seguridad (firestore.rules) ya protegen los datos por tienda y rol. Solo falta la carga inicial de datos de negocio dentro de la app:',
    bullets: [
      'Abre https://tu-app.pages.dev/admin e inicia sesión con el correo Super Admin verificado (empresaalhadiqainvest@gmail.com).',
      'Ve a Configuración de Facturación / Métodos de Pago y guarda tus cuentas reales (Pago Móvil, Transferencia, Binance Pay, Bybit) y el precio mensual.',
      'Aprueba tu primera tienda o regístrala desde "Vender · Mi Tienda", configura sus métodos de pago, sube productos y descarga su QR único (/@tienda).',
    ],
  },
  {
    step: 'PASO 6',
    title: 'Verificación final de funcionamiento al 100% en producción',
    summary:
      'Abre estas rutas directamente en tu dominio de Cloudflare Pages para confirmar que tanto el frontend SPA como las funciones edge (/api/*) operan sin fallos:',
    bullets: [
      'GET https://tu-app.pages.dev/api/health -> debe responder {"ok":true,"runtime":"cloudflare-pages",...} con geminiAi, transactionalEmail, openSourceGoogleOAuth y firebaseServerConfig en true.',
      'GET https://tu-app.pages.dev/api/bcv -> debe responder HTTP 200 con la tasa oficial BCV y Binance P2P (+100 Bs.).',
      'Abre https://tu-app.pages.dev/@tu-tienda y https://tu-app.pages.dev/catalogo/@tu-tienda -> debe cargar HTTP 200 (sin error 404) con título y vista previa social dinámica.',
      'Prueba un registro/login con Google, un pedido de prueba en catálogo y un envío de correo de comprobante o recordatorio.',
    ],
  },
];

export function buildCloudflareDeployGuideDoc(): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      doc.addPage();
      y = 16;
    }
  };

  // Header Banner (Aurora Night-Navy + Cyan/Violet accent strip)
  doc.setFillColor(11, 15, 30);
  doc.roundedRect(margin, y, contentWidth, 34, 3, 3, 'F');
  doc.setFillColor(34, 211, 238);
  doc.rect(margin, y, 3, 34, 'F');

  doc.setTextColor(34, 211, 238);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('SMITH SOLUTIONS E-COMMERCE  |  CLOUDFLARE PAGES + FUNCTIONS', margin + 7, y + 8);

  doc.setTextColor(241, 245, 249);
  doc.setFontSize(15);
  doc.text('Guía Paso a Paso de Despliegue en Cloudflare', margin + 7, y + 17);

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    'Configuración completa (Frontend SPA, /api/* Edge Functions, Proxy Auth, Resend, Firebase y Verificación)',
    margin + 7,
    y + 24
  );
  doc.setFontSize(8);
  doc.text(
    `Generado: ${new Date().toISOString().slice(0, 10)}  ·  Compatibility: nodejs_compat (2025-03-01)`,
    margin + 7,
    y + 30
  );

  y += 40;

  // Quick Overview Box
  doc.setFillColor(240, 249, 255);
  doc.setDrawColor(14, 116, 144);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, y, contentWidth, 19, 2.5, 2.5, 'FD');
  doc.setTextColor(14, 116, 144);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Resumen Rápido de Arquitectura Lista en el Repositorio', margin + 4, y + 6);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  const overviewLines = doc.splitTextToSize(
    'Tu proyecto ya contiene wrangler.toml, functions/api/[[route]].ts (todas las rutas /api/*), functions/[[route]].ts (SPA sin errores 404, proxy /__/auth/* para Safari/iOS y SEO dinámico por tienda /@tienda) y .github/workflows/deploy-cloudflare.yml.',
    contentWidth - 8
  );
  doc.text(overviewLines, margin + 4, y + 11.5);
  y += 24;

  // Steps 1-6
  for (const item of CLOUDFLARE_STEPS) {
    const summaryLines = doc.splitTextToSize(item.summary, contentWidth - 10);
    const bulletHeights = item.bullets.reduce((acc, b) => {
      const wrapped = doc.splitTextToSize(`• ${b}`, contentWidth - 14);
      return acc + wrapped.length * 4.1 + 1.4;
    }, 0);
    const tipLines = item.tip ? doc.splitTextToSize(`Nota: ${item.tip}`, contentWidth - 14) : [];
    const boxHeight = 14 + summaryLines.length * 4.2 + bulletHeights + (tipLines.length ? tipLines.length * 4 + 4 : 0);

    ensureSpace(boxHeight + 4);

    // Step card
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, contentWidth, boxHeight, 2.5, 2.5, 'FD');

    // Step badge
    doc.setFillColor(11, 15, 30);
    doc.roundedRect(margin + 4, y + 3.5, 18, 5.5, 1.2, 1.2, 'F');
    doc.setTextColor(34, 211, 238);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(item.step, margin + 13, y + 7.2, { align: 'center' });

    // Step title
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(item.title, margin + 25, y + 7.4);

    let innerY = y + 13;
    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(summaryLines, margin + 5, innerY);
    innerY += summaryLines.length * 4.2 + 1.5;

    for (const bullet of item.bullets) {
      const bLines = doc.splitTextToSize(`• ${bullet}`, contentWidth - 14);
      doc.setTextColor(30, 41, 59);
      doc.setFontSize(8.3);
      doc.text(bLines, margin + 7, innerY);
      innerY += bLines.length * 4.1 + 1.2;
    }

    if (tipLines.length > 0) {
      doc.setTextColor(109, 40, 217);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(tipLines, margin + 7, innerY + 1);
    }

    y += boxHeight + 4.5;
  }

  // Reference Table: Cloudflare Environment Variables
  ensureSpace(62);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Tabla de Variables para Cloudflare Pages (Settings -> Environment variables)', margin, y + 4);
  y += 7;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: {
      fillColor: [11, 15, 30],
      textColor: [34, 211, 238],
      fontStyle: 'bold',
      fontSize: 8.2,
    },
    bodyStyles: {
      fontSize: 7.8,
      textColor: [30, 41, 59],
      cellPadding: 2.2,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 52 },
      1: { cellWidth: 26 },
      2: { cellWidth: 'auto' },
    },
    head: [['Variable', 'Tipo', 'Valor / Uso en Cloudflare Pages']],
    body: [
      ['AUTH_SECRET', 'Secret (Encrypt)', '64 chars aleatorios (openssl rand -hex 32) para sesiones y anti-bot'],
      ['AUTH_URL', 'Plaintext', 'URL exacta de tu sitio (ej. https://tu-app.pages.dev)'],
      ['GOOGLE_CLIENT_ID', 'Plaintext', 'Client ID OAuth 2.0 de Google Cloud Console'],
      ['GOOGLE_CLIENT_SECRET', 'Secret (Encrypt)', 'Client Secret OAuth 2.0 de Google Cloud Console'],
      ['GEMINI_API_KEY', 'Secret (Encrypt)', 'API Key de Google AI Studio / Gemini para Vector IA y TTS'],
      ['RESEND_API_KEY', 'Secret (Encrypt)', 'API Key de Resend (re_...) para correos reales desde Edge'],
      ['SMTP_FROM', 'Plaintext', 'Remitente verificado en Resend (ej. noreply@tu-dominio.com)'],
      ['SUPABASE_URL', 'Plaintext', 'URL pública https://... de tu respaldo Supabase (opcional)'],
      ['SUPABASE_SERVICE_ROLE_KEY', 'Secret (Encrypt)', 'JWT service_role de Supabase (NUNCA usar prefijo VITE_)'],
      ['VITE_USE_SAME_ORIGIN_AUTH', 'Plaintext', 'true (activa proxy /__/auth/handler en Cloudflare Functions)'],
      ['VITE_SUPABASE_URL', 'Plaintext', 'Misma URL pública de Supabase para failover en navegador'],
      ['VITE_SUPABASE_ANON_KEY', 'Plaintext', 'JWT anon público de Supabase para failover en navegador'],
      ['VITE_GA_MEASUREMENT_ID', 'Plaintext', 'ID de Google Analytics 4 (ej. G-SM1TH2026EC)'],
      ['VITE_GSC_VERIFICATION', 'Plaintext', 'Código de verificación de Google Search Console'],
    ],
  });

  // Footer pagination
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Smith Solutions E-Commerce · Guía Oficial Cloudflare Pages · Página ${i} de ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  return doc;
}

export function downloadCloudflareDeployGuidePDF(): void {
  const doc = buildCloudflareDeployGuideDoc();
  savePdfResilient(doc, CLOUDFLARE_PDF_FILENAME);
}
