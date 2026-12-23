import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { BUCKET, formatBytes } from '../lib/files.js';
import { childrenMap, descendantIds, flatten, pathOf } from '../lib/folders.js';
import FolderDialog from '../components/FolderDialog.jsx';
import UploadDialog from '../components/UploadDialog.jsx';
import { FolderIcon, KindBadge } from '../components/Icons.jsx';
import { formatDate } from '../lib/sermon.js';

const DRAG_TYPE = 'application/x-sanctuary-items';
const keyOf = (i) => `${i.kind}:${i.id}`;
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

export default function FilesPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = params.get('folder'); // null = all items, 'unfiled', or a folder id
  const [folders, setFolders] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [expanded, setExpanded] = useState(new Set());
  const [folderDialog, setFolderDialog] = useState(null);
  const [upload, setUpload] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [filesOver, setFilesOver] = useState(false);
  const dragDepth = useRef(0);

  const folderId = view && view !== 'unfiled' ? view : null;
  const currentFolder = folders.find((f) => f.id === folderId) || null;
  const byId = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);
  const tree = useMemo(() => childrenMap(folders), [folders]);
  const flat = useMemo(() => flatten(folders), [folders]);
  const crumbs = useMemo(() => (folderId ? pathOf(folders, folderId) : []), [folders, folderId]);

  const go = (v) => setParams(v ? { folder: v } : {});

  const loadFolders = useCallback(async () => {
    const { data, error: err } = await supabase.from('folders').select('*').order('name');
    if (err) setError(err.message); else setFolders(data);
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    let q = supabase.from('library_items').select('*').eq('owner_id', session.user.id).order('updated_at', { ascending: false });
    if (view === 'unfiled') q = q.is('folder_id', null);
    else if (view) q = q.eq('folder_id', view);
    const term = query.replace(/[%,()]/g, ' ').trim();
    if (term) q = q.ilike('title', `%${term}%`);
    const { data, error: err } = await q;
    if (err) setError(err.message); else { setItems(data); setError(''); }
    setLoading(false);
  }, [session.user.id, view, query]);

  useEffect(() => { loadFolders(); }, [loadFolders]);
  useEffect(() => {
    if (params.get('upload')) {
      setUpload({ files: [] });
      const next = new URLSearchParams(params); next.delete('upload'); setParams(next, { replace: true });
    }
  }, [params, setParams]);

  // Uploads that never finished (tab closed, signal lost) are cleaned up here, for this person's own files only.
  useEffect(() => {
    (async () => {
      const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { data } = await supabase.from('files').select('id,storage_path')
        .eq('owner_id', session.user.id).eq('status', 'uploading').lt('created_at', cutoff);
      if (!data?.length) return;
      await supabase.storage.from(BUCKET).remove(data.map((f) => f.storage_path));
      await supabase.from('files').delete().in('id', data.map((f) => f.id));
      loadItems();
    })();
    // runs once per visit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.user.id]);
  useEffect(() => {
    const t = setTimeout(loadItems, 250);
    return () => clearTimeout(t);
  }, [loadItems]);
  useEffect(() => setSelected(new Set()), [view, query]);

  // Keep the active folder visible in the tree.
  useEffect(() => {
    if (!folderId) return;
    setExpanded((prev) => new Set([...prev, ...pathOf(folders, folderId).map((f) => f.id)]));
  }, [folderId, folders]);

  async function moveItems(keys, target) {
    const sermonIds = keys.filter((k) => k.startsWith('sermon:')).map((k) => k.slice(7));
    const fileIds = keys.filter((k) => k.startsWith('file:')).map((k) => k.slice(5));
    const results = await Promise.all([
      sermonIds.length ? supabase.from('sermons').update({ folder_id: target }).in('id', sermonIds) : null,
      fileIds.length ? supabase.from('files').update({ folder_id: target }).in('id', fileIds) : null,
    ]);
    const failed = results.find((r) => r?.error);
    if (failed) setError(failed.error.message);
    setSelected(new Set());
    loadItems();
  }

  async function deleteItems(keys) {
    const n = keys.length;
    if (!window.confirm(`Delete ${n} ${n === 1 ? 'item' : 'items'}? This cannot be undone.`)) return;
    const sermonIds = keys.filter((k) => k.startsWith('sermon:')).map((k) => k.slice(7));
    const fileIds = keys.filter((k) => k.startsWith('file:')).map((k) => k.slice(5));
    let paths = [];
    if (fileIds.length) {
      const { data } = await supabase.from('files').select('storage_path').in('id', fileIds);
      paths = (data || []).map((r) => r.storage_path);
    }
    const results = await Promise.all([
      sermonIds.length ? supabase.from('sermons').delete().in('id', sermonIds) : null,
      fileIds.length ? supabase.from('files').delete().in('id', fileIds) : null,
    ]);
    const failed = results.find((r) => r?.error);
    if (failed) setError(failed.error.message);
    else if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
    setSelected(new Set());
    loadItems();
  }

  async function deleteFolder() {
    const below = descendantIds(folders, currentFolder.id).length;
    const extra = below ? ` and its ${below} ${below === 1 ? 'subfolder' : 'subfolders'}` : '';
    if (!window.confirm(`Delete the folder “${currentFolder.name}”${extra}? Items inside are kept and move to Unfiled.`)) return;
    const { error: err } = await supabase.from('folders').delete().eq('id', currentFolder.id);
    if (err) return setError(err.message);
    await loadFolders();
    go(currentFolder.parent_id || null);
  }

  async function newSermonHere() {
    const { data, error: err } = await supabase
      .from('sermons')
      .insert({ owner_id: session.user.id, title: 'Untitled sermon', status: 'draft', folder_id: folderId, content: { sections: [] } })
      .select('id').single();
    if (err) return setError(err.message);
    navigate(`/sermons/${data.id}`);
  }

  // Drag items onto folders in the tree.
  const dragStart = (e, item) => {
    const k = keyOf(item);
    const keys = selected.has(k) ? [...selected] : [k];
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(keys));
    e.dataTransfer.effectAllowed = 'move';
  };
  const dropProps = (target) => ({
    onDragOver: (e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); setDropTarget(target ?? 'unfiled'); } },
    onDragLeave: () => setDropTarget(null),
    onDrop: (e) => {
      const raw = e.dataTransfer.getData(DRAG_TYPE);
      setDropTarget(null);
      if (!raw) return;
      e.preventDefault();
      moveItems(JSON.parse(raw), target);
    },
  });

  // Drop files from the desktop anywhere on the right-hand pane.
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const paneProps = {
    onDragEnter: (e) => { if (hasFiles(e)) { dragDepth.current += 1; setFilesOver(true); } },
    onDragOver: (e) => { if (hasFiles(e)) e.preventDefault(); },
    onDragLeave: (e) => { if (hasFiles(e)) { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setFilesOver(false); } },
    onDrop: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setFilesOver(false);
      setUpload({ files: [...e.dataTransfer.files] });
    },
  };

  function renderNodes(parent, depth) {
    return (tree.get(parent) || []).map((f) => {
      const kids = tree.get(f.id) || [];
      const open = expanded.has(f.id);
      const active = folderId === f.id;
      return (
        <li key={f.id}>
          <div className={`tree-row${active ? ' active' : ''}${dropTarget === f.id ? ' over' : ''}`} style={{ paddingLeft: 6 + depth * 16 }} {...dropProps(f.id)}>
            {kids.length ? (
              <button className="caret" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${f.name}`}
                onClick={() => setExpanded((p) => { const n = new Set(p); n.has(f.id) ? n.delete(f.id) : n.add(f.id); return n; })}>
                {open ? '▾' : '▸'}
              </button>
            ) : <span className="caret-space" />}
            <button className="tree-link" onClick={() => go(f.id)} aria-current={active ? 'page' : undefined}>
              <FolderIcon color={f.color} /> <span>{f.name}</span>
            </button>
          </div>
          {kids.length > 0 && open && <ul className="tree">{renderNodes(f.id, depth + 1)}</ul>}
        </li>
      );
    });
  }

  const allSelected = items.length > 0 && items.every((i) => selected.has(keyOf(i)));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(items.map(keyOf)));
  const toggleOne = (k) => setSelected((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const heading = view === 'unfiled' ? 'Unfiled' : currentFolder ? currentFolder.name : 'All items';

  return (
    <div className="library">
      <aside className="folder-pane" aria-label="Folders">
        <div className="row between">
          <h2 className="eyebrow" style={{ margin: 0 }}>Folders</h2>
          <button className="link-btn" onClick={() => setFolderDialog({ mode: 'create', parentId: folderId || '' })}>+ New</button>
        </div>
        <ul className="tree">
          <li><div className={`tree-row${!view ? ' active' : ''}`}><span className="caret-space" /><button className="tree-link" onClick={() => go(null)} aria-current={!view ? 'page' : undefined}>All items</button></div></li>
          <li><div className={`tree-row${view === 'unfiled' ? ' active' : ''}${dropTarget === 'unfiled' ? ' over' : ''}`} {...dropProps(null)}><span className="caret-space" /><button className="tree-link" onClick={() => go('unfiled')} aria-current={view === 'unfiled' ? 'page' : undefined}>Unfiled</button></div></li>
          {renderNodes('root', 0)}
        </ul>
        {folders.length === 0 && <p className="muted small">Folders keep sermons and uploaded files together, such as “Easter 2027”.</p>}
      </aside>

      <section className={`items-pane${filesOver ? ' files-over' : ''}`} aria-label="Items" {...paneProps}>
        <header className="items-head">
          <div>
            <nav className="crumbs" aria-label="Breadcrumb">
              <button className="link-btn" onClick={() => go(null)}>Library</button>
              {crumbs.map((c, i) => (
                <span key={c.id}> / {i === crumbs.length - 1 ? <span aria-current="page">{c.name}</span> : <button className="link-btn" onClick={() => go(c.id)}>{c.name}</button>}</span>
              ))}
              {view === 'unfiled' && <span> / <span aria-current="page">Unfiled</span></span>}
            </nav>
            <h1 className="serif">{heading}</h1>
          </div>
          <div className="row gap wrap">
            <label className="search"><span className="sr-only">Search this view</span>
              <input type="search" placeholder="Search titles" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <button className="btn primary" onClick={() => setUpload({ files: [] })}>Upload</button>
          </div>
        </header>

        <div className="row gap wrap folder-actions">
          <button className="btn small-btn" onClick={() => setFolderDialog({ mode: 'create', parentId: folderId || '' })}>New folder</button>
          <button className="btn small-btn" onClick={newSermonHere}>New sermon here</button>
          {currentFolder && (
            <>
              <button className="btn small-btn" onClick={() => setFolderDialog({ mode: 'edit', folder: currentFolder })}>Rename or move</button>
              <button className="btn small-btn" onClick={deleteFolder}>Delete folder</button>
            </>
          )}
        </div>

        {selected.size > 0 && (
          <div className="bulk-bar" role="region" aria-label="Selected items">
            <strong>{selected.size} selected</strong>
            <label className="inline-field"><span className="sr-only">Move selected to</span>
              <select value="" onChange={(e) => e.target.value !== '' && moveItems([...selected], e.target.value === 'unfiled' ? null : e.target.value)}>
                <option value="">Move to…</option>
                <option value="unfiled">Unfiled</option>
                {flat.map((f) => <option key={f.id} value={f.id}>{'\u00A0\u00A0'.repeat(f.depth)}{f.name}</option>)}
              </select>
            </label>
            <button className="btn small-btn" onClick={() => deleteItems([...selected])}>Delete</button>
            <button className="link-btn" onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        )}

        {error && <p className="error" role="alert">{error}</p>}
        {filesOver && <div className="drop-hint" aria-hidden="true">Drop to upload{currentFolder ? ` into ${currentFolder.name}` : ''}</div>}

        {loading && items.length === 0 ? (
          <div className="skeleton-list" aria-hidden="true">{[0, 1, 2, 3].map((n) => <div key={n} className="skeleton" />)}</div>
        ) : items.length === 0 ? (
          <div className="empty">
            <h2 className="serif">{query ? 'No items match' : 'This folder is empty'}</h2>
            <p className="muted">{query ? 'Try a different search.' : 'Upload files or start a sermon here. You can also drag files onto this page.'}</p>
            <div className="row gap" style={{ justifyContent: 'center' }}>
              {query ? <button className="btn" onClick={() => setQuery('')}>Clear search</button> : (
                <>
                  <button className="btn primary" onClick={() => setUpload({ files: [] })}>Upload files</button>
                  <button className="btn" onClick={newSermonHere}>New sermon</button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="items">
              <thead>
                <tr>
                  <th className="cell-check"><input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all items" /></th>
                  <th scope="col">Title</th><th scope="col">Type</th><th scope="col">Folder</th><th scope="col">Updated</th><th scope="col">Size</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => {
                  const k = keyOf(i);
                  const isSermon = i.kind === 'sermon';
                  return (
                    <tr key={k} className={selected.has(k) ? 'sel' : ''} draggable onDragStart={(e) => dragStart(e, i)}>
                      <td className="cell-check"><input type="checkbox" checked={selected.has(k)} onChange={() => toggleOne(k)} aria-label={`Select ${i.title}`} /></td>
                      <td className="cell-title">
                        <Link to={isSermon ? `/sermons/${i.id}` : `/files/${i.id}`}>{i.title}</Link>
                      </td>
                      <td>
                        <KindBadge>{isSermon ? 'Sermon' : cap(i.category)}</KindBadge>
                        {isSermon && <span className="muted small"> {cap(i.status)}</span>}
                        {!isSermon && i.status !== 'ready' && <span className="error small"> {cap(i.status)}</span>}
                      </td>
                      <td className="muted">{i.folder_id ? byId.get(i.folder_id)?.name || '' : '—'}</td>
                      <td className="muted">{formatDate(i.updated_at.slice(0, 10))}</td>
                      <td className="muted">{isSermon ? '—' : formatBytes(i.size_bytes)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {folderDialog && (
        <FolderDialog {...folderDialog} folders={folders} onClose={() => setFolderDialog(null)}
          onSaved={async (id) => { setFolderDialog(null); await loadFolders(); if (folderDialog.mode === 'create') go(id); }} />
      )}
      {upload && (
        <UploadDialog folders={folders} defaultFolderId={folderId} initialFiles={upload.files}
          onClose={() => setUpload(null)} onDone={loadItems} />
      )}
    </div>
  );
}
