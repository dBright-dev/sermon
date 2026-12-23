/** Small fuzzy matcher: every typed letter must appear in order. Higher score = better match. */
export function fuzzyScore(query, text) {
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  const t = (text || '').toLowerCase();
  const at = t.indexOf(q);
  if (at >= 0) return 1000 - at - t.length * 0.1 + (at === 0 || t[at - 1] === ' ' ? 200 : 0);
  let i = 0; let score = 0; let run = 0;
  for (let j = 0; j < t.length && i < q.length; j += 1) {
    if (t[j] === q[i]) { i += 1; run += 1; score += 5 + run * 3 + (j === 0 || t[j - 1] === ' ' ? 8 : 0); } else run = 0;
  }
  return i === q.length ? score : 0;
}

export function rank(items, query, textOf, limit = 8) {
  return items
    .map((item) => ({ item, score: fuzzyScore(query, textOf(item)) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);
}
