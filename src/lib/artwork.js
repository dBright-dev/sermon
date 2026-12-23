import { useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { BUCKET } from './files.js';

export const ARTWORK_MAX = 5 * 1024 * 1024;
export const ARTWORK_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

export function validateArtwork(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!ARTWORK_TYPES[ext]) return 'Use a PNG, JPG or WebP image.';
  if (file.type && file.type !== ARTWORK_TYPES[ext]) return 'The file type does not match its name. Export it again as a PNG or JPG.';
  if (file.size > ARTWORK_MAX) return 'Artwork must be 5 MB or smaller.';
  return '';
}

export const artworkPath = (userId, seriesId, file) =>
  `${userId}/series/${seriesId}/cover-${Date.now()}.${file.name.split('.').pop().toLowerCase()}`;

/** Signed URLs for a list of storage paths, as { path: url }. Renewed before they expire. */
export function useSignedUrls(paths) {
  const key = paths.filter(Boolean).sort().join('|');
  const [urls, setUrls] = useState({});
  useEffect(() => {
    const list = key ? key.split('|') : [];
    if (!list.length) { setUrls({}); return undefined; }
    let live = true;
    const run = async () => {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrls(list, 3600);
      if (live && data) setUrls(Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl])));
    };
    run();
    const t = setInterval(run, 50 * 60 * 1000);
    return () => { live = false; clearInterval(t); };
  }, [key]);
  return urls;
}
