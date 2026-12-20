import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { useAutosave } from '../hooks/useAutosave.js';
import AutoTextarea from '../components/AutoTextarea.jsx';
import ShareDialog from '../components/ShareDialog.jsx';
import { downloadDocx, downloadMarkdown } from '../lib/export.js';
import {
  SECTION_TYPES, STATUSES, deriveScriptureRefs, newSection, speakingMinutes,
  structureFromSermon, wordCount,
} from '../lib/sermon.js';

const STATUS_LABEL = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving…', error: 'Save failed. Retrying on next edit' };

export default function EditorPage() {
  const { id } = useParams();
  const { session } = useAuth();
  const navigate = useNavigate();
  const [sermon, setSermon] = useState(null);
  const [mode, setMode] = useState('outline');
  const [versions, setVersions] = useState([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setSermon(null);
    supabase.from('sermons').select('*').eq('id', id).single().then(({ data, error }) => {
      if (cancelled) return;
      if (error) setLoadError(error.message); else setSermon(data);
    });
    return () => { cancelled = true; };
  }, [id]);

  const loadVersions = useCallback(async () => {
    const { data } = await supabase
      .from('sermon_versions').select('id,label,created_at,title,content,manuscript')
      .eq('sermon_id', id).order('created_at', { ascending: false }).limit(20);
    setVersions(data || []);
  }, [id]);
  useEffect(() => { loadVersions(); }, [loadVersions]);

  const persist = useCallback(async (s) => {
    const { error } = await supabase.from('sermons').update({
      title: s.title,
      date: s.date || null,
      status: s.status,
      tags: s.tags,
      content: s.content,
      manuscript: s.manuscript,
      scripture_refs: deriveScriptureRefs(s),
    }).eq('id', s.id);
    if (error) throw error;
  }, []);

  const saveState = useAutosave(sermon, persist);

  const patch = (changes) => setSermon((s) => ({ ...s, ...changes }));
  const sections = sermon?.content?.sections || [];
  const setSections = (next) => setSermon((s) => ({ ...s, content: { ...s.content, sections: next } }));
  const updateSection = (sid, changes) => setSections(sections.map((s) => (s.id === sid ? { ...s, ...changes } : s)));
  const moveSection = (index, dir) => {
    const next = [...sections];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    setSections(next);
  };
  const removeSection = (sid) => {
    const target = sections.find((s) => s.id === sid);
    if (target?.body?.trim() && !window.confirm(`Remove “${target.title}” and its content?`)) return;
    setSections(sections.filter((s) => s.id !== sid));
  };

  const refs = useMemo(() => (sermon ? deriveScriptureRefs(sermon) : []), [sermon]);
  const wc = sermon ? wordCount(sermon) : 0;
  const minutes = speakingMinutes(wc);

  function flash(msg) {
    setNotice(msg);
    setTimeout(() => setNotice(''), 2500);
  }

  async function saveVersion() {
    const label = window.prompt('Name this version (optional)') ?? null;
    if (label === null) return;
    const { error } = await supabase.from('sermon_versions').insert({
      sermon_id: sermon.id, title: sermon.title, content: sermon.content,
      manuscript: sermon.manuscript, saved_by: session.user.id, label: label || null,
    });
    if (error) return flash(error.message);
    flash('Version saved');
    loadVersions();
  }

  function restore(v) {
    if (!window.confirm('Restore this version? Your current text stays in version history only if you saved it.')) return;
    patch({ title: v.title ?? sermon.title, content: v.content, manuscript: v.manuscript });
  }

  async function saveAsTemplate() {
    const name = window.prompt('Template name', sermon.title);
    if (!name) return;
    const { error } = await supabase.from('templates').insert({
      owner_id: session.user.id, name, description: `Structure from “${sermon.title}”`,
      structure: structureFromSermon(sermon),
    });
    flash(error ? error.message : 'Saved to your templates');
  }

  function addTag(e) {
    e.preventDefault();
    const t = tagDraft.trim().toLowerCase();
    if (t && !sermon.tags.includes(t)) patch({ tags: [...sermon.tags, t] });
    setTagDraft('');
  }

  if (loadError) return <div className="page"><p className="error">{loadError}</p><Link to="/">Back to sermons</Link></div>;
  if (!sermon) return <div className="page muted">Loading…</div>;
  const exportable = { ...sermon, scripture_refs: refs };

  return (
    <div className="editor">
      <div className="editor-main">
        <div className="editor-bar">
          <div className="segmented" role="group" aria-label="Editing mode">
            <button className={mode === 'outline' ? 'on' : ''} aria-pressed={mode === 'outline'} onClick={() => setMode('outline')}>Outline</button>
            <button className={mode === 'manuscript' ? 'on' : ''} aria-pressed={mode === 'manuscript'} onClick={() => setMode('manuscript')}>Manuscript</button>
          </div>
          <span className={`save-state ${saveState}`} role="status"><i className="dot" />{STATUS_LABEL[saveState]}</span>
        </div>

        <article className="paper">
          <input className="title-input serif" aria-label="Sermon title" value={sermon.title} onChange={(e) => patch({ title: e.target.value })} placeholder="Sermon title" />
          <div className="meta-row">
            <label className="inline-field"><span className="sr-only">Date</span>
              <input type="date" value={sermon.date || ''} onChange={(e) => patch({ date: e.target.value })} />
            </label>
            {refs.map((r) => <span key={r} className="chip scripture">{r}</span>)}
          </div>

          {mode === 'outline' ? (
            <>
              {sections.map((s, i) => (
                <section key={s.id} className="block">
                  <div className="block-head">
                    <input className="block-title" aria-label="Section title" value={s.title} onChange={(e) => updateSection(s.id, { title: e.target.value })} />
                    <span className="block-tools">
                      <button className="icon-btn" onClick={() => moveSection(i, -1)} disabled={i === 0} aria-label={`Move ${s.title} up`}>↑</button>
                      <button className="icon-btn" onClick={() => moveSection(i, 1)} disabled={i === sections.length - 1} aria-label={`Move ${s.title} down`}>↓</button>
                      <button className="icon-btn" onClick={() => removeSection(s.id)} aria-label={`Remove ${s.title}`}>✕</button>
                    </span>
                  </div>
                  {s.prompt && <p className="prompt">{s.prompt}</p>}
                  <AutoTextarea
                    className={`body-input${s.type === 'big_idea' ? ' big' : ''}`}
                    aria-label={`${s.title} content`}
                    value={s.body}
                    placeholder="Write here. Start a line with “- ” for a bullet."
                    onChange={(e) => updateSection(s.id, { body: e.target.value })}
                  />
                </section>
              ))}
              <div className="add-row">
                <label className="inline-field">
                  <span className="sr-only">Add section</span>
                  <select value="" onChange={(e) => e.target.value && setSections([...sections, newSection(e.target.value)])}>
                    <option value="">+ Add section…</option>
                    {SECTION_TYPES.map((t) => <option key={t.type} value={t.type}>{t.title}</option>)}
                  </select>
                </label>
              </div>
            </>
          ) : (
            <AutoTextarea
              className="body-input manuscript"
              aria-label="Manuscript"
              minRows={18}
              value={sermon.manuscript}
              placeholder="Write the full manuscript here."
              onChange={(e) => patch({ manuscript: e.target.value })}
            />
          )}
        </article>
      </div>

      <aside className="inspector" aria-label="Sermon details">
        <div>
          <h3 className="eyebrow">Status</h3>
          <div className="status-steps">
            {STATUSES.map((s) => (
              <button key={s} className={`step${sermon.status === s ? ' on' : ''}`} aria-pressed={sermon.status === s} onClick={() => patch({ status: s })}>
                <i className={`dot ${s}`} />{s}
              </button>
            ))}
          </div>
        </div>

        <div className="card stat">
          <div className="row between muted small"><span>Words</span><span>Speaking time</span></div>
          <div className="row between serif big-num"><span>{wc.toLocaleString()}</span><span>~{minutes} min</span></div>
          <div className="muted small">At 140 words per minute</div>
        </div>

        <div>
          <h3 className="eyebrow">Tags</h3>
          <div className="chips">
            {sermon.tags.map((t) => (
              <button key={t} className="chip removable" onClick={() => patch({ tags: sermon.tags.filter((x) => x !== t) })} aria-label={`Remove tag ${t}`}>{t} ✕</button>
            ))}
          </div>
          <form onSubmit={addTag} className="row gap tag-form">
            <input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} placeholder="Add tag (Advent, hope…)" aria-label="Add tag" />
          </form>
        </div>

        <div>
          <h3 className="eyebrow">Export</h3>
          <div className="stack">
            <button className="btn" onClick={() => downloadDocx(exportable)}>Download Word (.docx)</button>
            <button className="btn" onClick={() => downloadMarkdown(exportable)}>Download Markdown</button>
            <button className="btn" onClick={() => window.open(`/sermons/${sermon.id}/print?style=standard`, '_blank')}>Print or save as PDF</button>
            <button className="btn" onClick={() => window.open(`/sermons/${sermon.id}/print?style=pulpit`, '_blank')}>Pulpit notes (large type)</button>
          </div>
        </div>

        <div>
          <h3 className="eyebrow">Versions</h3>
          <button className="btn block" onClick={saveVersion}>Save version</button>
          <ul className="version-list">
            {versions.map((v) => (
              <li key={v.id}>
                <span>
                  <strong>{v.label || 'Snapshot'}</strong>
                  <span className="muted small"> {new Date(v.created_at).toLocaleString()}</span>
                </span>
                <button className="link-btn" onClick={() => restore(v)}>Restore</button>
              </li>
            ))}
            {versions.length === 0 && <li className="muted small">No saved versions yet.</li>}
          </ul>
        </div>

        <div className="stack">
          <button className="btn primary" onClick={() => setShareOpen(true)}>Share</button>
          <button className="btn" onClick={saveAsTemplate}>Save as template</button>
          <button className="btn" onClick={() => navigate('/')}>Back to sermons</button>
        </div>
        {notice && <p className="toast" role="status">{notice}</p>}
      </aside>

      {shareOpen && <ShareDialog sermonId={sermon.id} onClose={() => setShareOpen(false)} />}
    </div>
  );
}
