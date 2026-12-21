import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { FOLDER_COLORS, descendantIds, flatten, friendlyFolderError } from '../lib/folders.js';
import { FolderIcon } from './Icons.jsx';

/** Create a folder, or rename / recolour / move an existing one. */
export default function FolderDialog({ mode, folder, parentId, folders, onClose, onSaved }) {
  const { session } = useAuth();
  const editing = mode === 'edit';
  const [name, setName] = useState(editing ? folder.name : '');
  const [parent, setParent] = useState((editing ? folder.parent_id : parentId) || '');
  const [color, setColor] = useState(editing ? folder.color || '' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // A folder cannot move into itself or anything below it.
  const options = useMemo(() => {
    const blocked = editing ? new Set([folder.id, ...descendantIds(folders, folder.id)]) : new Set();
    return flatten(folders).filter((f) => !blocked.has(f.id));
  }, [folders, editing, folder]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) return setError('Give the folder a name.');
    setBusy(true);
    setError('');
    const fields = { name: name.trim(), parent_id: parent || null, color: color || null };
    const { data, error: err } = editing
      ? await supabase.from('folders').update(fields).eq('id', folder.id).select('id').single()
      : await supabase.from('folders').insert({ ...fields, owner_id: session.user.id }).select('id').single();
    setBusy(false);
    if (err) return setError(friendlyFolderError(err));
    onSaved(data.id);
  }

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog card" role="dialog" aria-modal="true" aria-labelledby="folder-title" onSubmit={submit}>
        <h2 id="folder-title" className="serif">{editing ? 'Edit folder' : 'New folder'}</h2>
        <label className="field">
          <span>Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Easter 2027" />
        </label>
        <label className="field">
          <span>Inside</span>
          <select value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">Library (top level)</option>
            {options.map((f) => <option key={f.id} value={f.id}>{'\u00A0\u00A0'.repeat(f.depth)}{f.name}</option>)}
          </select>
        </label>
        <fieldset className="color-field">
          <legend>Colour (optional)</legend>
          <div className="row gap wrap">
            <label className="swatch"><input type="radio" name="fcolor" checked={color === ''} onChange={() => setColor('')} /><span className="swatch-none">None</span></label>
            {FOLDER_COLORS.map((c) => (
              <label key={c} className="swatch" title={c}>
                <input type="radio" name="fcolor" checked={color === c} onChange={() => setColor(c)} />
                <span className="swatch-dot" style={{ background: `var(--${c})` }}><span className="sr-only">{c}</span></span>
              </label>
            ))}
            <FolderIcon color={color || undefined} size={22} />
          </div>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row end gap">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save' : 'Create folder'}</button>
        </div>
      </form>
    </div>
  );
}
