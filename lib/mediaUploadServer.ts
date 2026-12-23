import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response } from 'express';
import { verifyUnifiedBearerToken } from './authSyncServer';

const MEDIA_BASE_DIR = path.resolve(process.cwd(), 'data', 'uploads');
const SAFE_MEDIA_FILENAME_RE = /^[a-zA-Z0-9_-]{8,96}\.(mp4|webm|mov|m4v|jpg|jpeg|png|webp)$/i;
const SAFE_STORE_ID_RE = /^[a-zA-Z0-9_-]{2,128}$/;

export const MAX_SERVER_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_SERVER_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB

interface MediaRule {
  ext: string;
  mime: string;
  kind: 'video' | 'image';
  maxBytes: number;
}

const MIME_TO_RULE: Record<string, MediaRule> = {
  'video/mp4': { ext: 'mp4', mime: 'video/mp4', kind: 'video', maxBytes: MAX_SERVER_VIDEO_BYTES },
  'video/webm': { ext: 'webm', mime: 'video/webm', kind: 'video', maxBytes: MAX_SERVER_VIDEO_BYTES },
  'video/quicktime': { ext: 'mov', mime: 'video/quicktime', kind: 'video', maxBytes: MAX_SERVER_VIDEO_BYTES },
  'video/x-m4v': { ext: 'm4v', mime: 'video/mp4', kind: 'video', maxBytes: MAX_SERVER_VIDEO_BYTES },
  'image/jpeg': { ext: 'jpg', mime: 'image/jpeg', kind: 'image', maxBytes: MAX_SERVER_IMAGE_BYTES },
  'image/jpg': { ext: 'jpg', mime: 'image/jpeg', kind: 'image', maxBytes: MAX_SERVER_IMAGE_BYTES },
  'image/png': { ext: 'png', mime: 'image/png', kind: 'image', maxBytes: MAX_SERVER_IMAGE_BYTES },
  'image/webp': { ext: 'webp', mime: 'image/webp', kind: 'image', maxBytes: MAX_SERVER_IMAGE_BYTES },
};

const EXT_TO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function hasValidMagicBytes(buf: Buffer, rule: MediaRule): boolean {
  if (buf.length < 12) return false;
  if (rule.ext === 'jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (rule.ext === 'png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (rule.ext === 'webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (rule.ext === 'webm') {
    // EBML header 0x1A 0x45 0xDF 0xA3
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  // MP4 / MOV / M4V ISO BMFF box signature ("ftyp", "moov", "mdat", "wide", "free")
  const boxType = buf.subarray(4, 8).toString('ascii');
  return (
    boxType === 'ftyp' ||
    boxType === 'moov' ||
    boxType === 'mdat' ||
    boxType === 'wide' ||
    boxType === 'free'
  );
}

function resolveSafeMediaPath(fileName: string): string | null {
  if (!SAFE_MEDIA_FILENAME_RE.test(fileName)) return null;
  const resolved = path.resolve(MEDIA_BASE_DIR, fileName);
  if (!resolved.startsWith(MEDIA_BASE_DIR + path.sep)) return null;
  return resolved;
}

function ensureUploadDir(): void {
  fs.mkdirSync(MEDIA_BASE_DIR, { recursive: true });
}

const EXT_TO_RULE: Record<string, MediaRule> = {
  mp4: { ext: 'mp4', mime: 'video/mp4', kind: 'video', maxBytes: MAX_SERVER_VIDEO_BYTES },
  webm: { ext: 'webm', mime: 'video/webm', kind: 'video', maxBytes: MAX_SERVER_VIDEO_BYTES },
  mov: { ext: 'mov', mime: 'video/quicktime', kind: 'video', maxBytes: MAX_SERVER_VIDEO_BYTES },
  m4v: { ext: 'm4v', mime: 'video/mp4', kind: 'video', maxBytes: MAX_SERVER_VIDEO_BYTES },
  jpg: { ext: 'jpg', mime: 'image/jpeg', kind: 'image', maxBytes: MAX_SERVER_IMAGE_BYTES },
  jpeg: { ext: 'jpg', mime: 'image/jpeg', kind: 'image', maxBytes: MAX_SERVER_IMAGE_BYTES },
  png: { ext: 'png', mime: 'image/png', kind: 'image', maxBytes: MAX_SERVER_IMAGE_BYTES },
  webp: { ext: 'webp', mime: 'image/webp', kind: 'image', maxBytes: MAX_SERVER_IMAGE_BYTES },
};

function resolveMediaRuleFromRequest(req: Request): MediaRule | null {
  const contentTypeHeader = String(req.headers['content-type'] || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (MIME_TO_RULE[contentTypeHeader]) {
    return MIME_TO_RULE[contentTypeHeader];
  }
  if (!contentTypeHeader || contentTypeHeader === 'application/octet-stream') {
    let rawFileName = String(req.headers['x-file-name'] || '').trim();
    try {
      rawFileName = decodeURIComponent(rawFileName);
    } catch {
      // keep raw
    }
    const ext = path.extname(rawFileName).slice(1).toLowerCase();
    if (ext && EXT_TO_RULE[ext]) {
      return EXT_TO_RULE[ext];
    }
  }
  return null;
}

export async function handleUploadProductMedia(req: Request, res: Response): Promise<void> {
  const verified = await verifyUnifiedBearerToken(req.headers.authorization);
  if (!verified.ok || !verified.uid) {
    res.status(401).json({
      ok: false,
      error: 'Debes iniciar sesión con tu cuenta verificada para subir archivos.',
    });
    return;
  }

  const rawStoreId = String(req.headers['x-store-id'] || '').trim();
  if (!rawStoreId || !SAFE_STORE_ID_RE.test(rawStoreId)) {
    res.status(400).json({ ok: false, error: 'Identificador de tienda inválido o faltante.' });
    return;
  }

  const rule = resolveMediaRuleFromRequest(req);
  if (!rule) {
    res.status(415).json({
      ok: false,
      error: 'Formato no permitido. Usa MP4, WebM, MOV para video o JPG, PNG, WebP para imagen.',
    });
    return;
  }

  const body = req.body;
  if (!Buffer.isBuffer(body) || body.length === 0) {
    res.status(400).json({
      ok: false,
      error: 'No se recibió contenido del archivo multimedia.',
    });
    return;
  }

  if (body.length > rule.maxBytes) {
    res.status(413).json({
      ok: false,
      error:
        rule.kind === 'video'
          ? 'El video excede el límite máximo de 25 MB.'
          : 'La imagen excede el límite máximo de 4 MB.',
    });
    return;
  }

  if (!hasValidMagicBytes(body, rule)) {
    res.status(400).json({
      ok: false,
      error: 'El archivo no coincide con un formato válido de imagen o video.',
    });
    return;
  }

  try {
    ensureUploadDir();
    const idToken = crypto.randomBytes(12).toString('hex');
    const fileName = `pm_${Date.now().toString(36)}_${idToken}.${rule.ext}`;
    const targetPath = resolveSafeMediaPath(fileName);
    if (!targetPath) {
      res.status(500).json({ ok: false, error: 'Ruta de almacenamiento inválida.' });
      return;
    }

    fs.writeFileSync(targetPath, body, { mode: 0o600 });
    res.status(201).json({
      ok: true,
      url: `/api/media/${fileName}`,
      fileId: fileName,
      mimeType: rule.mime,
      kind: rule.kind,
      sizeBytes: body.length,
    });
  } catch (err) {
    console.error('Server /api/stores/upload-media error:', err);
    res.status(500).json({
      ok: false,
      error: 'No se pudo guardar el archivo multimedia en el servidor.',
    });
  }
}

export function handleServeProductMedia(req: Request, res: Response): void {
  const rawName = String(req.params.fileName || '').trim();
  const safePath = resolveSafeMediaPath(rawName);
  if (!safePath) {
    res.status(400).json({ ok: false, error: 'Nombre de archivo inválido.' });
    return;
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(safePath);
  } catch {
    res.status(404).json({ ok: false, error: 'Archivo multimedia no encontrado.' });
    return;
  }
  if (!stat.isFile()) {
    res.status(404).json({ ok: false, error: 'Recurso no disponible.' });
    return;
  }

  const ext = path.extname(safePath).slice(1).toLowerCase();
  const mimeType = EXT_TO_MIME[ext] || 'application/octet-stream';
  const totalSize = stat.size;
  const isHead = req.method.toUpperCase() === 'HEAD';

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Content-Type', mimeType);

  const pipeSafeStream = (start?: number, end?: number) => {
    const stream =
      typeof start === 'number' && typeof end === 'number'
        ? fs.createReadStream(safePath, { start, end })
        : fs.createReadStream(safePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.end();
      }
    });
    stream.pipe(res);
  };

  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=/i.test(rangeHeader)) {
    const match = rangeHeader.replace(/^bytes=/i, '').match(/^(\d*)-(\d*)$/);
    if (!match || (!match[1] && !match[2])) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    let start: number;
    let end: number;
    if (!match[1] && match[2]) {
      const suffixLen = Number.parseInt(match[2], 10);
      if (Number.isNaN(suffixLen) || suffixLen <= 0) {
        res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      start = Math.max(0, totalSize - suffixLen);
      end = totalSize - 1;
    } else {
      start = Number.parseInt(match[1], 10);
      end = match[2] ? Math.min(totalSize - 1, Number.parseInt(match[2], 10)) : totalSize - 1;
    }
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    if (isHead) {
      res.end();
      return;
    }
    pipeSafeStream(start, end);
    return;
  }

  res.setHeader('Content-Length', String(totalSize));
  if (isHead) {
    res.end();
    return;
  }
  pipeSafeStream();
}
