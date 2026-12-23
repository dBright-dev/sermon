const KEY = 'sanctuary-recent';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };

/** The last few things opened, for the top of the command palette. Stored on this device only. */
export const getRecent = () => read();
export function rememberRecent(entry) {
  try {
    const next = [entry, ...read().filter((r) => !(r.type === entry.type && r.id === entry.id))].slice(0, 6);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* storage unavailable: recents are a convenience */ }
}
