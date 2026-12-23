import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { rank } from '../lib/fuzzy.js';
import { getRecent, rememberRecent } from '../lib/recent.js';

const GO = [
  ['All sermons', '/'], ['Library', '/library'], ['Series', '/series'], ['Calendar', '/calendar'],
  ['Templates', '/templates'], ['Shared with me', '/shared'], ['Team', '/team'],
];
const TYPE_LABEL = { sermon: 'Sermon', series: 'Series', template: 'Template', file: 'File', folder: 'Folder', action: 'Action', page: 'Go to' };

/**
 * Command palette: jump to anything or run an action from the keyboard.
 * `actions` = [{ id, label, hint?, run }] supplied by the layout.
 */
export default function CommandPalette({ open, onClose, userId, actions }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [data, setData] = useState({ sermons: [], series: [], templates: [], files: [], folders: [] });
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setQuery(''); setIndex(0);
    setTimeout(() => inputRef.current?.focus(), 0);
    let live = true;
    Promise.all([
      supabase.from('sermons').select('id,title,scripture_refs,tags').eq('owner_id', userId).order('updated_at', { ascending: false }).limit(300),
      supabase.from('series').select('id,title').order('updated_at', { ascending: false }).limit(100),
      supabase.from('templates').select('id,name').limit(100),
      supabase.from('files').select('id,title').eq('owner_id', userId).order('updated_at', { ascending: false }).limit(300),
      supabase.from('folders').select('id,name').eq('owner_id', userId).limit(100),
    ]).then(([s, se, t, f, fo]) => {
      if (live) setData({ sermons: s.data || [], series: se.data || [], templates: t.data || [], files: f.data || [], folders: fo.data || [] });
    });
    return () => { live = false; };
  }, [open, userId]);

  const results = useMemo(() => {
    const q = query.trim();
    const open_ = (type, id, title, path) => ({ key: `${type}-${id}`, type, title, go: () => { rememberRecent({ type, id, title, path }); navigate(path); } });
    const acts = actions.map((a) => ({ key: `a-${a.id}`, type: 'action', title: a.label, hint: a.hint, go: a.run }));
    if (!q) {
      const recent = getRecent().map((r) => open_(r.type, r.id, r.title, r.path));
      return [...recent, ...acts.slice(0, 6)];
    }
    const out = [];
    out.push(...rank(acts, q, (a) => a.title, 4));
    out.push(...rank(GO, q, (g) => g[0], 3).map(([label, path]) => ({ key: `p-${path}`, type: 'page', title: label, go: () => navigate(path) })));
    out.push(...rank(data.sermons, q, (s) => `${s.title} ${(s.scripture_refs || []).join(' ')} ${(s.tags || []).join(' ')}`, 6).map((s) => open_('sermon', s.id, s.title, `/sermons/${s.id}`)));
    out.push(...rank(data.series, q, (s) => s.title, 3).map((s) => open_('series', s.id, s.title, `/series/${s.id}`)));
    out.push(...rank(data.files, q, (f) => f.title, 4).map((f) => open_('file', f.id, f.title, `/files/${f.id}`)));
    out.push(...rank(data.folders, q, (f) => f.name, 3).map((f) => open_('folder', f.id, f.name, `/library?folder=${f.id}`)));
    out.push(...rank(data.templates, q, (t) => t.name, 3).map((t) => open_('template', t.id, t.name, '/templates')));
    return out;
  }, [query, data, actions, navigate]);

  useEffect(() => { setIndex(0); }, [query]);
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [index]);

  if (!open) return null;

  const run = (r) => { if (!r) return; onClose(); r.go(); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(results[index]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'Tab') { e.preventDefault(); } // keep focus inside the dialog
  };

  return (
    <div className="overlay palette-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette card" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={inputRef} className="palette-input" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list"
          aria-activedescendant={results[index] ? `pal-${index}` : undefined}
          placeholder="Search sermons, files and series, or type a command" value={query}
          onChange={(e) => setQuery(e.target.value)} onKeyDown={onKey}
        />
        <ul id="palette-list" role="listbox" aria-label="Results" ref={listRef} className="palette-list">
          {results.map((r, i) => (
            <li key={r.key} id={`pal-${i}`} role="option" aria-selected={i === index} className={i === index ? 'on' : ''}
              onMouseMove={() => setIndex(i)} onMouseDown={(e) => { e.preventDefault(); run(r); }}>
              <span className="palette-title">{r.title}</span>
              {r.hint && <kbd>{r.hint}</kbd>}
              <span className="palette-type">{!query.trim() && r.type !== 'action' ? `Recent ${TYPE_LABEL[r.type].toLowerCase()}` : TYPE_LABEL[r.type]}</span>
            </li>
          ))}
          {results.length === 0 && <li className="palette-empty muted" role="option" aria-selected="false">Nothing matches “{query}”.</li>}
        </ul>
        <div className="palette-foot muted small"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
      </div>
    </div>
  );
}

export function ShortcutsDialog({ onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
  const rows = [
    [`${mod} K`, 'Open the command palette'], [`${mod} Shift F`, 'Focus mode on or off'], ['/', 'In a section: insert scripture, a quote or a new section'],
    ['?', 'Show this list'], ['Esc', 'Close a dialog or menu'],
  ];
  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog card" role="dialog" aria-modal="true" aria-labelledby="sc-title">
        <h2 id="sc-title" className="serif">Keyboard shortcuts</h2>
        <dl className="shortcut-list">
          {rows.map(([k, d]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{d}</dd></div>)}
        </dl>
        <div className="row end"><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}
