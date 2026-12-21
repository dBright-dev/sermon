import { canon } from './merge.js';
/**
 * Section-level comparison between an older snapshot (`before`) and the current
 * sermon (`after`). Returns only what changed.
 */
export function diffSermon(before, after) {
  const rows = [];
  const bSecs = before.content?.sections || [];
  const aSecs = after.content?.sections || [];
  const bById = new Map(bSecs.map((s) => [s.id, s]));
  const seen = new Set();

  if ((before.title || '') !== (after.title || '')) {
    rows.push({ key: 'title', title: 'Title', status: 'changed', before: before.title || '', after: after.title || '' });
  }

  for (const a of aSecs) {
    seen.add(a.id);
    const b = bById.get(a.id);
    if (!b) {
      rows.push({ key: a.id, title: a.title, status: 'added', before: '', after: a.body || '' });
    } else if ((b.body || '') !== (a.body || '') || b.title !== a.title) {
      rows.push({
        key: a.id, title: a.title, status: 'changed',
        before: b.body || '', after: a.body || '',
        renamedFrom: b.title !== a.title ? b.title : null,
      });
    }
  }
  for (const b of bSecs) {
    if (!seen.has(b.id)) rows.push({ key: b.id, title: b.title, status: 'removed', before: b.body || '', after: '' });
  }

  if ((before.manuscript || '') !== (after.manuscript || '')) {
    rows.push({ key: 'manuscript', title: 'Manuscript', status: 'changed', before: before.manuscript || '', after: after.manuscript || '' });
  }
  return rows;
}

export const snapshotKey = (s) => canon([s.title, s.content, s.manuscript]);
