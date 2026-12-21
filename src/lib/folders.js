/** Group folders by parent id ('root' for top level), sorted by order then name. */
export function childrenMap(folders) {
  const map = new Map();
  for (const f of folders) {
    const key = f.parent_id || 'root';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(f);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  }
  return map;
}

/** Depth-first list with a depth field, for indented selects. */
export function flatten(folders) {
  const map = childrenMap(folders);
  const out = [];
  const walk = (parent, depth) => {
    for (const f of map.get(parent) || []) {
      out.push({ ...f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk('root', 0);
  return out;
}

/** Root-to-leaf chain of folders ending at `id`. */
export function pathOf(folders, id) {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const chain = [];
  const seen = new Set();
  let cur = byId.get(id);
  while (cur && !seen.has(cur.id)) {
    chain.unshift(cur);
    seen.add(cur.id);
    cur = byId.get(cur.parent_id);
  }
  return chain;
}

/** Ids of every folder below `id` (not including `id`). */
export function descendantIds(folders, id) {
  const map = childrenMap(folders);
  const out = [];
  const walk = (parent) => {
    for (const f of map.get(parent) || []) {
      out.push(f.id);
      walk(f.id);
    }
  };
  walk(id);
  return out;
}

export const FOLDER_COLORS = ['primary', 'accent', 'success', 'warning', 'danger'];

export function friendlyFolderError(err) {
  if (err?.code === '23505') return 'A folder with that name already exists here.';
  return err?.message || 'Something went wrong.';
}
