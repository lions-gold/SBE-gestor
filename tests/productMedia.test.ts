import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isValidImageOrMediaUrl,
  isValidProductVideoUrl,
  normalizeProductVideoUrl,
  parseProductVideoSource,
  resolveUploadMimeType,
} from '../src/utils/productMedia';

test('normalizeProductVideoUrl prefixes bare YouTube and Vimeo links and preserves local media paths', () => {
  assert.equal(normalizeProductVideoUrl('youtu.be/dQw4w9WgXcQ'), 'https://youtu.be/dQw4w9WgXcQ');
  assert.equal(
    normalizeProductVideoUrl('vimeo.com/123456789'),
    'https://vimeo.com/123456789'
  );
  assert.equal(
    normalizeProductVideoUrl('/api/media/pm_12345678_abcdef12.mp4'),
    '/api/media/pm_12345678_abcdef12.mp4'
  );
});

test('isValidProductVideoUrl rejects javascript/data/traversal schemes and accepts valid video sources', () => {
  assert.equal(isValidProductVideoUrl('javascript:alert(1)'), false);
  assert.equal(isValidProductVideoUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isValidProductVideoUrl('/api/media/../../etc/passwd.mp4'), false);
  assert.equal(isValidProductVideoUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'), true);
  assert.equal(isValidProductVideoUrl('vimeo.com/76979871'), true);
  assert.equal(isValidProductVideoUrl('https://cdn.example.com/clip.mp4'), true);
  assert.equal(isValidProductVideoUrl('/api/media/pm_12345678_abcdef12.webm'), true);
});

test('parseProductVideoSource parses YouTube, Vimeo, direct MP4, and local uploaded media cleanly', () => {
  const yt = parseProductVideoSource('https://youtu.be/dQw4w9WgXcQ');
  assert.equal(yt?.kind, 'youtube');
  assert.ok(yt && yt.kind === 'youtube' && yt.embedUrl.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'));

  const vm = parseProductVideoSource('https://vimeo.com/76979871');
  assert.equal(vm?.kind, 'vimeo');
  assert.ok(vm && vm.kind === 'vimeo' && vm.embedUrl.includes('player.vimeo.com/video/76979871'));

  const local = parseProductVideoSource('/api/media/pm_12345678_abcdef12.mp4');
  assert.equal(local?.kind, 'direct');

  const direct = parseProductVideoSource('https://cdn.example.com/product.webm');
  assert.equal(direct?.kind, 'direct');
});

test('resolveUploadMimeType falls back to file extension when browser omits MIME type', () => {
  const movFile = { name: 'demo.MOV', type: '' } as unknown as File;
  assert.equal(resolveUploadMimeType(movFile), 'video/quicktime');

  const m4vFile = { name: 'clip.m4v', type: 'application/octet-stream' } as unknown as File;
  assert.equal(resolveUploadMimeType(m4vFile), 'video/mp4');

  const jpgFile = { name: 'photo.jpg', type: 'image/jpg' } as unknown as File;
  assert.equal(resolveUploadMimeType(jpgFile), 'image/jpeg');

  const exeFile = { name: 'payload.exe', type: 'application/octet-stream' } as unknown as File;
  assert.equal(resolveUploadMimeType(exeFile), null);
});

test('isValidImageOrMediaUrl accepts https, data:image, and safe /api/media paths only', () => {
  assert.equal(isValidImageOrMediaUrl('/api/media/pm_12345678_abcdef12.jpg'), true);
  assert.equal(isValidImageOrMediaUrl('https://cdn.example.com/item.webp'), true);
  assert.equal(isValidImageOrMediaUrl('data:image/png;base64,iVBOR'), true);
  assert.equal(isValidImageOrMediaUrl('javascript:alert(1)'), false);
  assert.equal(isValidImageOrMediaUrl('/api/media/../secret.png'), false);
});
