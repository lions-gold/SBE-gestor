import {
  buildYouTubeEmbedUrl,
  buildYouTubeThumbnailUrl,
  extractYouTubeVideoId,
} from './youtube';

export const MAX_PRODUCT_VIDEOS = 4;
export const MAX_UPLOADED_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_UPLOADED_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB

const SAFE_LOCAL_MEDIA_PATH_RE =
  /^\/api\/media\/[a-zA-Z0-9_-]{8,96}\.(mp4|webm|mov|m4v|jpg|jpeg|png|webp)$/i;

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogg|ogv)(\?|#|$)/i;
const VIMEO_ID_RE = /^[0-9]{6,12}$/;
const VIMEO_HOSTS = new Set(['vimeo.com', 'www.vimeo.com', 'player.vimeo.com']);

export type ParsedVideoSource =
  | {
      kind: 'youtube';
      src: string;
      embedUrl: string;
      thumbnailUrl: string;
      label: string;
    }
  | {
      kind: 'vimeo';
      src: string;
      embedUrl: string;
      thumbnailUrl?: string;
      label: string;
    }
  | {
      kind: 'direct';
      src: string;
      label: string;
    };

export function isValidProductVideoUrl(raw?: string | null): boolean {
  const clean = (raw || '').trim();
  if (!clean || clean.length > 500) return false;
  if (SAFE_LOCAL_MEDIA_PATH_RE.test(clean)) return true;
  if (extractYouTubeVideoId(clean)) return true;
  if (extractVimeoVideoId(clean)) return true;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return true;
  } catch {
    return false;
  }
}

export function extractVimeoVideoId(rawInput: string): string | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (!VIMEO_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    const segments = parsed.pathname.split('/').filter(Boolean);
    for (let i = segments.length - 1; i >= 0; i--) {
      if (VIMEO_ID_RE.test(segments[i])) return segments[i];
    }
    return null;
  } catch {
    return null;
  }
}

export function parseProductVideoSource(raw?: string | null): ParsedVideoSource | null {
  const clean = (raw || '').trim();
  if (!clean || clean.length > 500) return null;

  if (SAFE_LOCAL_MEDIA_PATH_RE.test(clean)) {
    return {
      kind: 'direct',
      src: clean,
      label: 'Video subido',
    };
  }

  const ytId = extractYouTubeVideoId(clean);
  if (ytId) {
    return {
      kind: 'youtube',
      src: clean,
      embedUrl: buildYouTubeEmbedUrl(ytId),
      thumbnailUrl: buildYouTubeThumbnailUrl(ytId),
      label: 'YouTube',
    };
  }

  const vimeoId = extractVimeoVideoId(clean);
  if (vimeoId) {
    return {
      kind: 'vimeo',
      src: clean,
      embedUrl: `https://player.vimeo.com/video/${vimeoId}?title=0&byline=0&portrait=0`,
      label: 'Vimeo',
    };
  }

  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const isDirectExt = DIRECT_VIDEO_EXT_RE.test(parsed.pathname);
    return {
      kind: 'direct',
      src: parsed.toString(),
      label: isDirectExt ? 'Video MP4/WebM' : 'Video externo',
    };
  } catch {
    return null;
  }
}

export function isValidImageOrMediaUrl(raw?: string | null): boolean {
  const clean = (raw || '').trim();
  if (!clean) return false;
  if (SAFE_LOCAL_MEDIA_PATH_RE.test(clean)) return true;
  if (clean.startsWith('data:image/')) return true;
  return /^https?:\/\//i.test(clean);
}

export interface ProductMediaUploadResult {
  ok: boolean;
  url?: string;
  fileId?: string;
  mimeType?: string;
  kind?: 'image' | 'video';
  error?: string;
}

/**
 * Uploads an image or video file to the authenticated server media endpoint
 * (/api/stores/upload-media) so videos and high-res photos stream cleanly
 * without overflowing Firestore's 1MB document limit.
 */
export async function uploadProductMediaFile(
  file: File,
  storeId: string,
  idToken: string
): Promise<ProductMediaUploadResult> {
  const mime = (file.type || '').toLowerCase();
  const isVideo = mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
  const isImage = mime.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(file.name);

  if (!isVideo && !isImage) {
    return {
      ok: false,
      error: 'Formato no permitido. Usa MP4, WebM, MOV para video o JPG, PNG, WebP para imagen.',
    };
  }

  const maxBytes = isVideo ? MAX_UPLOADED_VIDEO_BYTES : MAX_UPLOADED_IMAGE_BYTES;
  if (file.size > maxBytes) {
    return {
      ok: false,
      error: isVideo
        ? 'El video supera el máximo de 25 MB. Comprímelo o pega un enlace de YouTube/Vimeo.'
        : 'La imagen supera el máximo de 4 MB.',
    };
  }

  try {
    const resp = await fetch('/api/stores/upload-media', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': mime || (isVideo ? 'video/mp4' : 'image/jpeg'),
        'X-Store-Id': storeId,
        'X-File-Name': encodeURIComponent(file.name || (isVideo ? 'video.mp4' : 'image.jpg')),
      },
      body: file,
    });

    const data = (await resp.json().catch(() => ({}))) as ProductMediaUploadResult;
    if (!resp.ok || !data.ok || !data.url) {
      return {
        ok: false,
        error: data.error || 'No se pudo subir el archivo multimedia al servidor.',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      error: 'Error de conexión al subir el archivo multimedia.',
    };
  }
}
