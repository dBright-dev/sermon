import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { markStep } from '../lib/onboarding.js';
import {
  ACCEPT, BUCKET, QUOTA_BYTES, formatBytes, sha256, stripExtension, storagePathFor, validateFile,
} from '../lib/files.js';
import { flatten } from '../lib/folders.js';

let counter = 0;
function makeItem(file) {
  const v = validateFile(file);
  return {
    key: `u${++counter}`, file, fileId: null,
    status: v.ok ? 'queued' : 'rejected', error: v.ok ? '' : v.reason, meta: v.ok ? v : null,
  };
}

const STATUS_TEXT = { queued: 'Ready', uploading: 'Uploading…', done: 'Uploaded', failed: 'Failed', rejected: 'Not allowed' };

/**
 * Upload flow: validate in the browser, create the files row first (so the item has a stable id
 * and can be retried), upload to private storage, then mark the row ready.
 */
export default function UploadDialog({ folders, defaultFolderId, initialFiles = [], onClose, onDone }) {
  const { session } = useAuth();
  const [folderId, setFolderId] = useState(defaultFolderId || '');
  const [queue, setQueue] = useState(() => initialFiles.map(makeItem));
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('');
  const [over, setOver] = useState(false);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const options = useMemo(() => flatten(folders), [folders]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !running && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, running]);

  const patch = (key, changes) => setQueue((q) => q.map((i) => (i.key === key ? { ...i, ...changes } : i)));
  const addFiles = (list) => setQueue((q) => [...q, ...[...list].map(makeItem)]);
  const pending = queue.filter((i) => i.status === 'queued' || i.status === 'failed');
  const anyDone = queue.some((i) => i.status === 'done');

  async function run() {
    setMessage('');
    const todo = queueRef.current.filter((i) => i.status === 'queued' || i.status === 'failed');
    if (!todo.length) return;

    const { data: used } = await supabase.rpc('storage_used');
    const incoming = todo.reduce((n, i) => n + i.file.size, 0);
    if (Number(used || 0) + incoming > QUOTA_BYTES) {
      return setMessage(`This would go over your ${formatBytes(QUOTA_BYTES)} storage limit. You are using ${formatBytes(Number(used || 0))}.`);
    }

    setRunning(true);
    const userId = session.user.id;
    for (const item of todo) {
      patch(item.key, { status: 'uploading', error: '' });
      try {
        let fileId = item.fileId;
        if (!fileId) {
          fileId = crypto.randomUUID();
          const { error: insErr } = await supabase.from('files').insert({
            id: fileId,
            owner_id: userId,
            folder_id: folderId || null,
            title: stripExtension(item.file.name),
            original_name: item.file.name,
            storage_path: storagePathFor(userId, fileId, item.file.name),
            mime_type: item.meta.mime,
            extension: item.meta.ext,
            size_bytes: item.file.size,
            category: item.meta.category,
            status: 'uploading',
          });
          if (insErr) throw insErr;
          patch(item.key, { fileId });
        }
        const { error: upErr } = await supabase.storage
          .from(BUCKET)
          .upload(storagePathFor(userId, fileId, item.file.name), item.file, {
            cacheControl: '3600', upsert: true, contentType: item.meta.mime,
          });
        if (upErr) {
          await supabase.from('files').update({ status: 'failed' }).eq('id', fileId);
          throw upErr;
        }
        const checksum = await sha256(item.file).catch(() => null);
        const { error: finErr } = await supabase
          .from('files')
          .update({ status: 'ready', checksum, metadata: { lastModified: item.file.lastModified } })
          .eq('id', fileId);
        if (finErr) throw finErr;
        patch(item.key, { status: 'done' });
      } catch (err) {
        patch(item.key, { status: 'failed', error: err?.message || 'Upload failed. Try again.' });
      }
    }
    setRunning(false);
    markStep(session.user.id, 'upload');
    onDone();
  }

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !running && onClose()}>
      <div className="dialog card wide" role="dialog" aria-modal="true" aria-labelledby="upload-title">
        <h2 id="upload-title" className="serif">Upload files</h2>

        <label
          className={`dropzone${over ? ' over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
        >
          <input type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <strong>Drag files here, or click to choose</strong>
          <span className="muted small">PDF, Word, PowerPoint, Excel, images, audio and video</span>
        </label>

        <label className="field">
          <span>Destination folder</span>
          <select value={folderId} onChange={(e) => setFolderId(e.target.value)} disabled={running}>
            <option value="">Unfiled</option>
            {options.map((f) => <option key={f.id} value={f.id}>{'\u00A0\u00A0'.repeat(f.depth)}{f.name}</option>)}
          </select>
        </label>

        {queue.length > 0 && (
          <ul className="upload-list" aria-live="polite">
            {queue.map((i) => (
              <li key={i.key} className={`upload-row ${i.status}`}>
                <span className="upload-name">{i.file.name}</span>
                <span className="muted small">{formatBytes(i.file.size)}</span>
                <span className={`upload-status ${i.status}`}>
                  {i.status === 'uploading' && <span className="bar" aria-hidden="true" />}
                  {STATUS_TEXT[i.status]}
                </span>
                {i.error && <span className="error small upload-err">{i.error}</span>}
                {(i.status === 'queued' || i.status === 'rejected') && !running && (
                  <button className="link-btn" onClick={() => setQueue((q) => q.filter((x) => x.key !== i.key))} aria-label={`Remove ${i.file.name}`}>Remove</button>
                )}
              </li>
            ))}
          </ul>
        )}
        {message && <p className="error" role="alert">{message}</p>}

        <div className="row end gap">
          <button className="btn" onClick={onClose} disabled={running}>{anyDone && pending.length === 0 ? 'Done' : 'Cancel'}</button>
          <button className="btn primary" onClick={run} disabled={running || pending.length === 0}>
            {running ? 'Uploading…' : pending.some((i) => i.status === 'failed') ? 'Retry failed' : `Upload ${pending.length || ''}`.trim()}
          </button>
        </div>
      </div>
    </div>
  );
}
