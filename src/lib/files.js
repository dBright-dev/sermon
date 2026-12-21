export const BUCKET = 'sermon-files';
export const QUOTA_BYTES = 5 * 1024 ** 3; // 5 GB per user
const MB = 1024 * 1024;

// The first mime in each list is the canonical type sent to storage, so it must match
// the bucket's allowed_mime_types. Others are variants browsers are known to report.
const TYPES = {
  pdf:  { mimes: ['application/pdf'], category: 'document', label: 'PDF' },
  doc:  { mimes: ['application/msword'], category: 'document', label: 'Word' },
  docx: { mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'], category: 'document', label: 'Word' },
  txt:  { mimes: ['text/plain'], category: 'document', label: 'Text' },
  md:   { mimes: ['text/markdown', 'text/x-markdown'], category: 'document', label: 'Markdown' },
  rtf:  { mimes: ['application/rtf', 'text/rtf'], category: 'document', label: 'RTF' },
  ppt:  { mimes: ['application/vnd.ms-powerpoint'], category: 'presentation', label: 'PowerPoint' },
  pptx: { mimes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'], category: 'presentation', label: 'PowerPoint' },
  key:  { mimes: ['application/x-iwork-keynote-sffkey', 'application/vnd.apple.keynote'], category: 'presentation', label: 'Keynote' },
  xls:  { mimes: ['application/vnd.ms-excel'], category: 'spreadsheet', label: 'Excel' },
  xlsx: { mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], category: 'spreadsheet', label: 'Excel' },
  csv:  { mimes: ['text/csv', 'application/vnd.ms-excel'], category: 'spreadsheet', label: 'CSV' },
  png:  { mimes: ['image/png'], category: 'image', label: 'Image' },
  jpg:  { mimes: ['image/jpeg'], category: 'image', label: 'Image' },
  jpeg: { mimes: ['image/jpeg'], category: 'image', label: 'Image' },
  webp: { mimes: ['image/webp'], category: 'image', label: 'Image' },
  gif:  { mimes: ['image/gif'], category: 'image', label: 'Image' },
  mp3:  { mimes: ['audio/mpeg', 'audio/mp3'], category: 'audio', label: 'Audio' },
  m4a:  { mimes: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'], category: 'audio', label: 'Audio' },
  wav:  { mimes: ['audio/wav', 'audio/x-wav', 'audio/wave'], category: 'audio', label: 'Audio' },
  mp4:  { mimes: ['video/mp4'], category: 'video', label: 'Video' },
  mov:  { mimes: ['video/quicktime'], category: 'video', label: 'Video' },
};

const LIMIT_MB = { document: 25, presentation: 50, spreadsheet: 25, image: 10, audio: 100, video: 200 };

export const ACCEPT = Object.keys(TYPES).map((e) => `.${e}`).join(',');

export const extOf = (name) => {
  const i = (name || '').lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
};

export const stripExtension = (name) => {
  const i = (name || '').lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
};

export const inferCategory = (ext) => TYPES[ext]?.category || 'document';
export const typeLabel = (ext) => TYPES[ext]?.label || ext.toUpperCase();

/** Extension must be allowed, the browser-reported type must match it, and size must fit its category. */
export function validateFile(file) {
  const ext = extOf(file.name);
  const type = TYPES[ext];
  if (!type) return { ok: false, reason: 'This file type is not allowed' };
  if (file.size === 0) return { ok: false, reason: 'The file is empty' };
  if (file.type && !type.mimes.includes(file.type)) {
    return { ok: false, reason: 'The file contents do not match its extension' };
  }
  const limit = LIMIT_MB[type.category];
  if (file.size > limit * MB) return { ok: false, reason: `Too large (max ${limit} MB for ${type.category}s)` };
  return { ok: true, ext, mime: type.mimes[0], category: type.category };
}

export function formatBytes(n) {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  if (n < MB) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * MB) return `${(n / MB).toFixed(n < 10 * MB ? 1 : 0)} MB`;
  return `${(n / (1024 * MB)).toFixed(1)} GB`;
}

/** Storage keys reject many characters, so keep only a safe subset. */
export function safeStorageName(name) {
  const cleaned = (name || 'file')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.\- ]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^\.+/, '')
    .slice(-120);
  return cleaned || 'file';
}

export function storagePathFor(userId, fileId, originalName) {
  return `${userId}/${fileId}/${safeStorageName(originalName)}`;
}

/** Hashing a very large file in memory is slow, so checksums are skipped above 50 MB. */
export async function sha256(file) {
  if (file.size > 50 * MB || !globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
