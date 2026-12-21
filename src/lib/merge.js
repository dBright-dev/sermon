/**
 * Section-level three-way merge for co-editing.
 *
 *   base   = the last version we know the server has
 *   local  = what is on this person's screen now
 *   remote = the newest version on the server
 *
 * Changes that touch different things (different sections, the title vs a section, tags)
 * combine automatically. When both sides changed the same field or section differently, the local
 * version is kept and the clash is returned in `conflicts` so the person can choose.
 */

/** Stable stringify: Postgres jsonb reorders object keys, so plain JSON.stringify cannot compare. */
export function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  }
  return v === undefined ? 'null' : JSON.stringify(v);
}
export const same = (a, b) => canon(a) === canon(b);

const nDate = (v) => v || null;
const nText = (v) => v ?? '';
const nId = (v) => v ?? null;
const sectionsOf = (s) => s?.content?.sections || [];

/** 'l' keep local, 'r' take remote, 'x' both changed differently (keep local, report). */
function choose(b, l, r, norm = (x) => x) {
  const nb = norm(b), nl = norm(l), nr = norm(r);
  if (same(nl, nr)) return 'l';
  if (same(nb, nl)) return 'r';
  if (same(nb, nr)) return 'l';
  return 'x';
}

const SECTION_FIELDS = ['title', 'prompt', 'type', 'body'];

function mergeSection(b, l, r) {
  const out = { ...l };
  let conflict = false;
  for (const f of SECTION_FIELDS) {
    const c = choose(b?.[f], l[f], r[f], nText);
    if (c === 'r') out[f] = r[f];
    if (c === 'x') conflict = true;
  }
  return { section: out, conflict };
}

function mergeSections(base, local, remote, conflicts) {
  const bM = new Map(sectionsOf(base).map((s) => [s.id, s]));
  const lM = new Map(sectionsOf(local).map((s) => [s.id, s]));
  const rM = new Map(sectionsOf(remote).map((s) => [s.id, s]));
  const bI = [...bM.keys()], lI = [...lM.keys()], rI = [...rM.keys()];

  // A section survives unless it was removed and the other side did not touch it.
  const survives = (id) => {
    const inB = bM.has(id), inL = lM.has(id), inR = rM.has(id);
    if (!inB) return inL || inR;
    if (inL && inR) return true;
    if (!inL && !inR) return false;
    return !same(inL ? lM.get(id) : rM.get(id), bM.get(id));
  };

  const keep = new Set(bI.filter(survives));
  // Whoever reordered the sections we all still have wins; local if both did.
  const common = bI.filter((id) => lM.has(id) && rM.has(id));
  const localReordered = !same(lI.filter((id) => common.includes(id)), bI.filter((id) => common.includes(id)));
  const order = (localReordered ? lI : rI).filter((id) => keep.has(id));

  const insertAfterPrev = (id, list) => {
    const at = list.indexOf(id);
    let prev = -1;
    for (let i = at - 1; i >= 0 && prev < 0; i -= 1) prev = order.indexOf(list[i]);
    order.splice(prev + 1, 0, id);
  };
  for (const id of bI) if (keep.has(id) && !order.includes(id)) insertAfterPrev(id, lM.has(id) ? lI : rI);
  for (const id of lI) if (!order.includes(id) && survives(id)) insertAfterPrev(id, lI);
  for (const id of rI) if (!order.includes(id) && survives(id)) insertAfterPrev(id, rI);

  return order.map((id) => {
    const b = bM.get(id), l = lM.get(id), r = rM.get(id);
    if (l && r) {
      const m = mergeSection(b, l, r);
      if (m.conflict) conflicts[id] = { kind: 'section', label: l.title, theirs: r };
      return m.section;
    }
    return l || r;
  });
}

const FIELDS = [
  ['title', 'Title', nText],
  ['manuscript', 'Manuscript', nText],
  ['date', 'Date', nDate],
  ['status', 'Status', (x) => x],
];

export function merge3(base, local, remote) {
  const conflicts = {};
  const out = { ...local };

  for (const [f, label, norm] of FIELDS) {
    const c = choose(base[f], local[f], remote[f], norm);
    if (c === 'r') out[f] = remote[f];
    if (c === 'x') conflicts[f] = { kind: 'field', field: f, label, theirs: remote[f] };
  }
  for (const f of ['series_id', 'series_order']) {
    if (choose(base[f], local[f], remote[f], nId) === 'r') out[f] = remote[f];
  }

  // Tags: keep both sides' additions; a removal by either side sticks.
  const bs = new Set(base.tags || []), ls = new Set(local.tags || []), rs = new Set(remote.tags || []);
  const removed = new Set([...bs].filter((t) => !ls.has(t) || !rs.has(t)));
  // Sorted so every client arrives at the same order; otherwise each would keep re-saving its own.
  out.tags = [
    ...(local.tags || []).filter((t) => !removed.has(t)),
    ...(remote.tags || []).filter((t) => !bs.has(t) && !ls.has(t)),
  ].sort();

  // Content: sections merged one by one; any other content keys follow the same rule as fields.
  const rest = (s) => { const { sections, ...r } = s?.content || {}; return r; };
  const restChoice = choose(rest(base), rest(local), rest(remote));
  out.content = { ...(restChoice === 'r' ? rest(remote) : rest(local)), sections: mergeSections(base, local, remote, conflicts) };

  return { merged: out, conflicts };
}

/** True when the editable parts of `a` and `b` are identical, so saving would change nothing. */
export function sameContent(a, b) {
  const tags = (x) => [...(x.tags || [])].sort();
  return same(
    [a.title, nDate(a.date), a.status, tags(a), a.content, nText(a.manuscript), nId(a.series_id), a.series_order ?? 0],
    [b.title, nDate(b.date), b.status, tags(b), b.content, nText(b.manuscript), nId(b.series_id), b.series_order ?? 0],
  );
}

/** Apply one of the person's choices for a conflict. Returns the new local sermon. */
export function resolveConflict(local, key, conflict, choice) {
  if (choice === 'mine') return local;
  if (conflict.kind === 'field') return { ...local, [conflict.field]: conflict.theirs };
  const sections = sectionsOf(local).map((s) => (s.id === key ? conflict.theirs : s));
  return { ...local, content: { ...local.content, sections } };
}
