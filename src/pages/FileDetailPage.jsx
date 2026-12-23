import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { BUCKET, formatBytes, typeLabel } from '../lib/files.js';
import { flatten, pathOf } from '../lib/folders.js';
import { sectionsFromTemplate } from '../lib/sermon.js';
import { formatDate } from '../lib/sermon.js';
import { useMyOrg } from '../lib/useMyOrg.js';
import FileShareDialog from '../components/FileShareDialog.jsx';

const IMPORTABLE = ['docx', 'md', 'txt'];

export default function FileDetailPage() {
  const { id } = useParams();
  const { session } = useAuth();
  const navigate = useNavigate();
  const { org } = useMyOrg();
  const [file, setFile] = useState(null);
  const [folders, setFolders] = useState([]);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);

  const load = useCallback(async () => {
    const [f, fo] = await Promise.all([
      supabase.from('files').select('*').eq('id', id).single(),
      supabase.from('folders').select('*').order('name'),
    ]);
    if (f.error) return setError(f.error.message);
    setFile(f.data); setTitle(f.data.title); setDesc(f.data.description || '');
    setFolders(fo.data || []);
    const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(f.data.storage_path, 600);
    setUrl(signed?.signedUrl || '');
  }, [id]);
  useEffect(() => { load(); }, [load]);

  // Signed links expire after 10 minutes; renew while the page stays open.
  useEffect(() => {
    if (!file?.storage_path) return undefined;
    const t = setInterval(async () => {
      const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(file.storage_path, 600);
      if (signed?.signedUrl) setUrl(signed.signedUrl);
    }, 8 * 60 * 1000);
    return () => clearInterval(t);
  }, [file?.storage_path]);

  const flash = (m) => { setNotice(m); setTimeout(() => setNotice(''), 2500); };

  async function save(changes) {
    const { error: err } = await supabase.from('files').update(changes).eq('id', id);
    if (err) return setError(err.message);
    setError('');
    setFile((f) => ({ ...f, ...changes }));
  }

  function saveTitle() {
    if (!title.trim()) { setError('A file needs a title.'); return setTitle(file.title); }
    if (title.trim() !== file.title) save({ title: title.trim() });
  }

  function addTag(e) {
    e.preventDefault();
    const t = tagDraft.trim().toLowerCase();
    if (t && !file.tags.includes(t)) save({ tags: [...file.tags, t] });
    setTagDraft('');
  }

  async function download() {
    const { data, error: err } = await supabase.storage.from(BUCKET).createSignedUrl(file.storage_path, 60, { download: file.original_name });
    if (err) return setError(err.message);
    window.location.href = data.signedUrl;
  }

  async function remove() {
    if (!window.confirm(`Delete “${file.title}”? This cannot be undone.`)) return;
    const { error: err } = await supabase.from('files').delete().eq('id', id);
    if (err) return setError(err.message);
    await supabase.storage.from(BUCKET).remove([file.storage_path]);
    navigate(file.folder_id ? `/library?folder=${file.folder_id}` : '/library');
  }

  async function openAsSermon() {
    setBusy(true); setError('');
    try {
      const { data: blob, error: dlErr } = await supabase.storage.from(BUCKET).download(file.storage_path);
      if (dlErr) throw dlErr;
      let text;
      if (file.extension === 'docx') {
        const mammoth = await import('mammoth/mammoth.browser');
        text = (await mammoth.extractRawText({ arrayBuffer: await blob.arrayBuffer() })).value;
      } else {
        text = await blob.text();
      }
      const { data, error: insErr } = await supabase.from('sermons').insert({
        owner_id: session.user.id,
        title: file.title,
        status: 'draft',
        folder_id: file.folder_id,
        manuscript: text.trim(),
        content: { sections: sectionsFromTemplate({ sections: [{ type: 'big_idea', title: 'Big Idea', prompt: 'What is the one thing the congregation should remember?' }] }), source_file_id: file.id },
      }).select('id').single();
      if (insErr) throw insErr;
      navigate(`/sermons/${data.id}?mode=manuscript`);
    } catch (err) {
      setError(`Could not import this file: ${err.message || err}`);
      setBusy(false);
    }
  }

  if (error && !file) return <div className="page"><p className="error">{error}</p><Link to="/library">Back to library</Link></div>;
  if (!file) return <div className="page muted">Loading…</div>;

  const crumbs = file.folder_id ? pathOf(folders, file.folder_id) : [];
  const options = flatten(folders);
  const cat = file.category;
  const ready = file.status === 'ready';
  const mine = file.owner_id === session.user.id;

  return (
    <div className="page file-page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/library">Library</Link>
        {crumbs.map((c) => <span key={c.id}> / <Link to={`/library?folder=${c.id}`}>{c.name}</Link></span>)}
      </nav>

      <header className="file-head">
        <div className="grow">
          <label className="sr-only" htmlFor="file-title">Title</label>
          <input id="file-title" className="title-input serif" value={title} onChange={(e) => setTitle(e.target.value)}
            readOnly={!mine} onBlur={saveTitle} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          <p className="muted small">{typeLabel(file.extension)} · {formatBytes(file.size_bytes)} · Added {formatDate(file.created_at.slice(0, 10))} · {file.original_name}</p>
        </div>
        <div className="row gap wrap">
          {IMPORTABLE.includes(file.extension) && ready && (
            <button className="btn" onClick={openAsSermon} disabled={busy}>{busy ? 'Importing…' : 'Open as sermon'}</button>
          )}
          {mine && ready && <button className="btn" onClick={() => setSharing(true)}>Share link</button>}
          {mine && <button className="btn" onClick={remove}>Delete</button>}
          <button className="btn primary" onClick={download} disabled={!ready}>Download</button>
        </div>
      </header>

      {!ready && <p className="banner warn" role="status">{file.status === 'uploading' ? 'This upload did not finish. Delete it and upload the file again.' : `This file is ${file.status}.`}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="file-meta">
        <label className="field"><span>Folder</span>
          <select disabled={!mine} value={file.folder_id || ''} onChange={(e) => save({ folder_id: e.target.value || null })}>
            <option value="">Unfiled</option>
            {options.map((f) => <option key={f.id} value={f.id}>{'\u00A0\u00A0'.repeat(f.depth)}{f.name}</option>)}
          </select>
        </label>
        <div>
          <div className="field"><span>Tags</span></div>
          <div className="chips">
            {file.tags.map((t) => (
              <button key={t} className="chip removable" disabled={!mine} onClick={() => save({ tags: file.tags.filter((x) => x !== t) })} aria-label={`Remove tag ${t}`}>{t}{mine && ' ✕'}</button>
            ))}
          </div>
          {mine && <form onSubmit={addTag} className="tag-form"><input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} placeholder="Add tag" aria-label="Add tag" /></form>}
        </div>
        {mine && org && (
          <label className="field team-toggle"><span>Team</span>
            <select value={file.org_id ? 'team' : 'me'} onChange={(e) => save({ org_id: e.target.value === 'team' ? org.id : null })}>
              <option value="me">Only me</option>
              <option value="team">Shared with {org.name}</option>
            </select>
          </label>
        )}
      </div>

      <section className="preview-box" aria-label="Preview">
        {!ready || !url ? <p className="muted">Preview unavailable.</p>
          : cat === 'image' ? <img src={url} alt={file.title} />
          : cat === 'audio' ? <audio controls src={url}>Your browser cannot play this audio.</audio>
          : cat === 'video' ? <video controls src={url} />
          : file.extension === 'pdf' ? <iframe title={`Preview of ${file.title}`} src={url} />
          : (
            <div className="no-preview">
              <p><strong>No preview for {typeLabel(file.extension)} files.</strong></p>
              <p className="muted">Download it to open in {file.extension === 'pptx' || file.extension === 'ppt' ? 'PowerPoint or Keynote' : 'its own app'}.</p>
              <button className="btn primary" onClick={download}>Download</button>
            </div>
          )}
      </section>

      <label className="field"><span>Description</span>
        <textarea rows={3} className="notes" readOnly={!mine} value={desc} placeholder="Notes about this file (optional)"
          onChange={(e) => setDesc(e.target.value)} onBlur={() => desc !== (file.description || '') && save({ description: desc })} />
      </label>
      {notice && <p className="toast" role="status">{notice}</p>}
      {sharing && <FileShareDialog fileId={file.id} onClose={() => setSharing(false)} />}
    </div>
  );
}
