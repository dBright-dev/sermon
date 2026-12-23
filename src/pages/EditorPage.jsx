import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { useAutosave } from '../hooks/useAutosave.js';
import { useSermonRealtime } from '../hooks/useSermonRealtime.js';
import AutoTextarea from '../components/AutoTextarea.jsx';
import SlashTextarea from '../components/SlashTextarea.jsx';
import ShareDialog from '../components/ShareDialog.jsx';
import CommentsDialog from '../components/CommentsDialog.jsx';
import VersionCompare from '../components/VersionCompare.jsx';
import PreachedPanel from '../components/PreachedPanel.jsx';
import { markStep } from '../lib/onboarding.js';
import { rememberRecent } from '../lib/recent.js';
import { CommentIcon } from '../components/Icons.jsx';
import { downloadDocx, downloadMarkdown } from '../lib/export.js';
import { diffSermon, snapshotKey } from '../lib/diff.js';
import { merge3, resolveConflict, sameContent } from '../lib/merge.js';
import {
  SECTION_TYPES, STATUSES, deriveScriptureRefs, newSection, speakingMinutes,
  structureFromSermon, wordCount,
} from '../lib/sermon.js';

const STATUS_LABEL = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving…', error: 'Not saved yet' };
const AUTO_SNAPSHOT_MS = 30 * 60 * 1000;
const ROLE_NOTE = { viewer: 'You can read this sermon but not change it.', commenter: 'You can read this sermon and leave comments.' };
const initials = (name) => (name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const excerpt = (t, n = 140) => (t && t.length > n ? `${t.slice(0, n)}…` : t || '');

/** Remount per sermon so autosave and sync state never leak between sermons. */
export default function EditorPage() {
  const { id } = useParams();
  return <Editor key={id} id={id} />;
}

function Editor({ id }) {
  const { session } = useAuth();
  const userId = session.user.id;
  const myName = session.user.user_metadata?.name || session.user.email.split('@')[0];
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const [sermon, setSermon] = useState(null);
  const [role, setRole] = useState(null);
  const [mode, setMode] = useState(search.get('mode') === 'manuscript' ? 'manuscript' : 'outline');
  const [versions, setVersions] = useState([]);
  const [compare, setCompare] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [comments, setComments] = useState([]);
  const [commentSection, setCommentSection] = useState(null);
  const [seriesList, setSeriesList] = useState([]);
  const [prevIdea, setPrevIdea] = useState(null);
  const [tagDraft, setTagDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');
  const [conflicts, setConflicts] = useState({});
  const [online, setOnline] = useState(() => navigator.onLine);
  const [recovery, setRecovery] = useState(null);

  const clientId = useRef(crypto.randomUUID());   // identifies this tab, so it can ignore its own saves
  const baseRef = useRef(null);                    // the last version we know the server has
  const stampRef = useRef(null);                   // that version's updated_at
  const conflictsRef = useRef({});
  const queueRef = useRef(Promise.resolve());
  const sermonRef = useRef(null);
  const peersRef = useRef([]);
  const noticeTimer = useRef(null);
  const lastSnapRef = useRef('');
  sermonRef.current = sermon;

  const isOwner = role === 'owner';
  const canEdit = isOwner || role === 'editor';
  const canComment = canEdit || role === 'commenter';

  const flash = useCallback((msg, ms = 2500) => {
    setNotice(msg);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(''), ms);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      supabase.from('sermons').select('*').eq('id', id).single(),
      supabase.rpc('sermon_role', { sid: id }),
    ]).then(([s, r]) => {
      if (cancelled) return;
      if (s.error) return setLoadError(s.error.message);
      baseRef.current = s.data;
      stampRef.current = s.data.updated_at;
      lastSnapRef.current = snapshotKey(s.data);
      setRole(r.data || null);
      setSermon(s.data);
      rememberRecent({ type: 'sermon', id: s.data.id, title: s.data.title, path: `/sermons/${s.data.id}` });
      try {
        const raw = localStorage.getItem(`sanctuary-draft-${id}`);
        const b = raw && JSON.parse(raw);
        // Only offer it if the server has not moved on since the copy was taken.
        if (b && b.base === s.data.updated_at && !sameContent({ ...s.data, ...b.sermon }, s.data)) setRecovery(b);
        else if (b) localStorage.removeItem(`sanctuary-draft-${id}`);
      } catch { /* ignore */ }
    });
    return () => { cancelled = true; };
  }, [id]);

  const loadVersions = useCallback(async () => {
    const { data } = await supabase
      .from('sermon_versions').select('id,label,created_at,title,content,manuscript')
      .eq('sermon_id', id).order('created_at', { ascending: false }).limit(30);
    setVersions(data || []);
  }, [id]);
  useEffect(() => { loadVersions(); }, [loadVersions]);

  const loadComments = useCallback(async () => {
    const { data } = await supabase.rpc('list_comments', { p_sermon: id });
    setComments(data || []);
  }, [id]);
  useEffect(() => { loadComments(); }, [loadComments]);

  useEffect(() => {
    if (!isOwner) return;
    supabase.from('series').select('id,title').order('title').then(({ data }) => setSeriesList(data || []));
  }, [isOwner]);

  const seriesId = sermon?.series_id;
  useEffect(() => {
    setPrevIdea(null);
    if (!seriesId) return;
    supabase.from('sermons').select('id,title,series_order,date,content').eq('series_id', seriesId)
      .order('series_order').order('date', { nullsFirst: false }).then(({ data }) => {
        const list = data || [];
        const idx = list.findIndex((s) => s.id === id);
        const prev = idx > 0 ? list[idx - 1] : null;
        const idea = prev?.content?.sections?.find((s) => s.type === 'big_idea')?.body;
        if (prev) setPrevIdea({ title: prev.title, idea: idea?.trim() || '' });
      });
  }, [seriesId, id]);

  // ───────────── Live sync ─────────────
  // Fetch the newest server version and merge it with what is on screen. Changes to different
  // sections combine; the same section changed on both sides is held for the person to decide.
  const syncRemote = useCallback(async (byUser) => {
    const { data: remote, error } = await supabase.from('sermons').select('*').eq('id', id).single();
    const local = sermonRef.current;
    if (error || !remote || !local || remote.updated_at === stampRef.current) return;

    const before = baseRef.current;
    const { merged, conflicts: fresh } = merge3(before, local, remote);
    baseRef.current = remote;
    stampRef.current = remote.updated_at;

    const who = peersRef.current.find((p) => p.user_id === byUser)?.name || 'Someone';
    const freshKeys = Object.keys(fresh);
    if (freshKeys.length) {
      const tagged = Object.fromEntries(freshKeys.map((k) => [k, { ...fresh[k], by: who }]));
      conflictsRef.current = { ...conflictsRef.current, ...tagged };
      setConflicts(conflictsRef.current);
    }
    if (!sameContent(merged, local)) {
      sermonRef.current = merged;
      setSermon(merged);
    }
    const changed = diffSermon(before, remote).map((r) => r.title);
    if (changed.length) flash(`${who} updated ${changed.slice(0, 2).join(' and ')}${changed.length > 2 ? ` and ${changed.length - 2} more` : ''}`, 4500);
  }, [id, flash]);

  // Saves run one at a time. A save only lands if nobody saved since we last looked; if someone did,
  // we merge their version in and try again, so a stale save can never overwrite theirs.
  const persist = useCallback((first) => {
    const run = async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (Object.keys(conflictsRef.current).length) throw new Error('conflicts');
        const s = attempt === 0 ? first : sermonRef.current;
        if (sameContent(s, baseRef.current)) return; // nothing new to write, which also stops echo loops
        const { data, error } = await supabase.from('sermons').update({
          title: s.title.trim() || 'Untitled sermon',
          date: s.date || null,
          status: s.status,
          tags: s.tags,
          content: s.content,
          manuscript: s.manuscript,
          scripture_refs: deriveScriptureRefs(s),
          series_id: s.series_id ?? null,
          series_order: s.series_order ?? 0,
          last_client: clientId.current,
        }).eq('id', s.id).eq('updated_at', stampRef.current).select('updated_at');
        if (error) throw error;
        if (data?.length) {
          stampRef.current = data[0].updated_at;
          baseRef.current = { ...s, updated_at: data[0].updated_at };
          return;
        }
        await syncRemote(null);
      }
      throw new Error('Could not save after merging. Try again.');
    };
    queueRef.current = queueRef.current.then(run, run);
    return queueRef.current;
  }, [syncRemote]);

  const saveState = useAutosave(canEdit ? sermon : null, persist, 700);

  // A copy of unsaved work stays on this device, so a lost connection or a closed tab does not lose it.
  useEffect(() => {
    if (!sermon || !canEdit) return;
    try {
      if (saveState === 'saved') localStorage.removeItem(`sanctuary-draft-${id}`);
      else if (!recovery) {
        const { title, content, manuscript, date, status, tags } = sermon;
        localStorage.setItem(`sanctuary-draft-${id}`, JSON.stringify({ base: stampRef.current, at: Date.now(), sermon: { title, content, manuscript, date, status, tags } }));
      }
    } catch { /* storage full or blocked: the live copy still exists */ }
  }, [sermon, saveState, canEdit, id, recovery]);

  useEffect(() => {
    const on = () => { setOnline(true); setSermon((s) => (s ? { ...s } : s)); syncRemote(null); };
    const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [syncRemote]);

  const { peers, status: liveStatus, setSection } = useSermonRealtime({
    sermonId: id, userId, name: myName, clientId: clientId.current,
    onRemoteChange: syncRemote, onResync: () => syncRemote(null),
  });
  peersRef.current = peers;

  async function chooseConflict(key, choice) {
    const c = conflictsRef.current[key];
    if (!c) return;
    if (choice === 'mine') {
      // Their version is about to be overwritten. Keep a copy so nothing is ever lost.
      await supabase.from('sermon_versions').insert({
        sermon_id: id, title: baseRef.current.title, content: baseRef.current.content,
        manuscript: baseRef.current.manuscript, saved_by: userId, label: `${c.by}'s version of ${c.label}`,
      });
      loadVersions();
    }
    const { [key]: _gone, ...rest } = conflictsRef.current;
    conflictsRef.current = rest;
    setConflicts(rest);
    setSermon((s) => ({ ...resolveConflict(s, key, c, choice) })); // new object, so autosave runs again
  }

  // Automatic snapshot every 30 minutes, only if something changed.
  useEffect(() => {
    if (!canEdit) return undefined;
    const timer = setInterval(async () => {
      const cur = sermonRef.current;
      if (!cur || Object.keys(conflictsRef.current).length || snapshotKey(cur) === lastSnapRef.current) return;
      const { error } = await supabase.from('sermon_versions').insert({
        sermon_id: cur.id, title: cur.title, content: cur.content, manuscript: cur.manuscript, saved_by: userId, label: 'Auto-save',
      });
      if (!error) { lastSnapRef.current = snapshotKey(cur); loadVersions(); }
    }, AUTO_SNAPSHOT_MS);
    return () => clearInterval(timer);
  }, [canEdit, userId, loadVersions]);

  const patch = (changes) => canEdit && setSermon((s) => ({ ...s, ...changes }));
  const sections = sermon?.content?.sections || [];
  const setSections = (next) => canEdit && setSermon((s) => ({ ...s, content: { ...s.content, sections: next } }));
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
  const commentCounts = useMemo(() => {
    const m = {};
    for (const c of comments) m[c.section_id] = (m[c.section_id] || 0) + 1;
    return m;
  }, [comments]);

  async function saveVersion() {
    const label = window.prompt('Name this version (optional)') ?? null;
    if (label === null) return;
    const { error } = await supabase.from('sermon_versions').insert({
      sermon_id: sermon.id, title: sermon.title, content: sermon.content,
      manuscript: sermon.manuscript, saved_by: userId, label: label || null,
    });
    if (error) return flash(error.message);
    lastSnapRef.current = snapshotKey(sermon);
    flash('Version saved');
    loadVersions();
  }

  async function restore(v) {
    if (!window.confirm('Restore this version? Your current text is saved as a version first, so you can come back to it.')) return;
    const { error: snapErr } = await supabase.from('sermon_versions').insert({
      sermon_id: sermon.id, title: sermon.title, content: sermon.content,
      manuscript: sermon.manuscript, saved_by: userId, label: 'Before restore',
    });
    if (snapErr) return flash(`Could not keep a copy of the current text, so nothing was restored. ${snapErr.message}`, 5000);
    loadVersions();
    patch({ title: v.title ?? sermon.title, content: v.content, manuscript: v.manuscript });
    setCompare(null);
  }

  async function saveAsTemplate() {
    const name = window.prompt('Template name', sermon.title);
    if (!name) return;
    const { error } = await supabase.from('templates').insert({
      owner_id: userId, name, description: `Structure from “${sermon.title}”`,
      structure: structureFromSermon(sermon),
    });
    flash(error ? error.message : 'Saved to your templates');
  }

  async function changeSeries(newId) {
    if (!newId) return patch({ series_id: null, series_order: 0 });
    const { data } = await supabase.from('sermons').select('series_order').eq('series_id', newId).order('series_order', { ascending: false }).limit(1);
    patch({ series_id: newId, series_order: (data?.[0]?.series_order ?? -1) + 1 });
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
  const sectionComments = (sid) => comments.filter((c) => c.section_id === sid);
  const ro = !canEdit;
  const conflictKeys = Object.keys(conflicts);
  const hereIn = (sid) => peers.filter((p) => p.section === sid);
  const focusProps = (sid) => ({ onFocus: () => setSection(sid), onBlur: () => setSection(null) });
  const statusText = conflictKeys.length ? 'Paused until you choose' : !online && saveState !== 'saved' ? 'Kept on this device' : STATUS_LABEL[saveState];
  const statusClass = conflictKeys.length ? 'error' : saveState;

  return (
    <div className="editor">
      <div className="editor-main">
        <nav className="crumbs editor-crumbs" aria-label="Breadcrumb">
          <Link to={isOwner ? '/' : '/shared'}>{isOwner ? 'Sermons' : 'Shared with me'}</Link> / <span aria-current="page">{sermon.title || 'Untitled sermon'}</span>
        </nav>

        {conflictKeys.length > 0 && (
          <div className="banner warn conflict-banner" role="alert">
            <div>
              <strong>{conflicts[conflictKeys[0]].by} changed {conflictKeys.length === 1 ? 'something you also changed' : 'things you also changed'}.</strong>{' '}
              Your edits are kept on screen, and saving is paused until you choose.
            </div>
            <ul className="conflict-list">
              {conflictKeys.map((k) => {
                const c = conflicts[k];
                const theirs = c.kind === 'field' ? c.theirs : c.theirs.body;
                return (
                  <li key={k}>
                    <div className="grow">
                      <strong>{c.label}</strong>
                      <q className="small">{excerpt(typeof theirs === 'string' ? theirs : '') || '(empty)'}</q>
                    </div>
                    <button className="btn small-btn" onClick={() => chooseConflict(k, 'theirs')}>Use theirs</button>
                    <button className="btn small-btn" onClick={() => chooseConflict(k, 'mine')}>Keep mine</button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {!online && canEdit && <div className="banner warn" role="status">You are offline. Keep writing: your changes are kept on this device and save when the connection returns.</div>}
        {recovery && (
          <div className="banner warn" role="alert">
            <span>We kept changes from {new Date(recovery.at).toLocaleString()} that were never saved.</span>
            <span className="row gap">
              <button className="btn small-btn" onClick={() => { setSermon((s) => ({ ...s, ...recovery.sermon })); setRecovery(null); }}>Restore them</button>
              <button className="btn small-btn" onClick={() => { try { localStorage.removeItem(`sanctuary-draft-${id}`); } catch { /* ignore */ } setRecovery(null); }}>Discard</button>
            </span>
          </div>
        )}
        {ro && <div className="banner info" role="status">{ROLE_NOTE[role] || 'You have read-only access.'}</div>}

        <div className="editor-bar">
          <div className="segmented" role="group" aria-label="Editing mode">
            <button className={mode === 'outline' ? 'on' : ''} aria-pressed={mode === 'outline'} onClick={() => setMode('outline')}>Outline</button>
            <button className={mode === 'manuscript' ? 'on' : ''} aria-pressed={mode === 'manuscript'} onClick={() => setMode('manuscript')}>Manuscript</button>
          </div>
          <div className="row gap wrap">
            <div className="presence" role="group" aria-label="People here now">
              {peers.map((p) => (
                <span key={p.user_id} className="avatar" title={`${p.name}${p.section ? ' is editing' : ' is here'}`}>
                  {initials(p.name)}<span className="sr-only">{p.name}{p.section ? ' is editing' : ' is here'}</span>
                </span>
              ))}
              <span className={`live ${liveStatus}`} role="status"><i className="dot" />{liveStatus === 'live' ? 'Live' : liveStatus === 'offline' ? 'Offline' : 'Connecting…'}</span>
            </div>
            {canEdit && <span className={`save-state ${statusClass}`} role="status"><i className="dot" />{statusText}</span>}
          </div>
        </div>

        <article className="paper">
          <input className="title-input serif" aria-label="Sermon title" value={sermon.title} readOnly={ro} onChange={(e) => patch({ title: e.target.value })} placeholder="Sermon title"
            onFocus={() => setSection('title')} onBlur={() => { setSection(null); if (canEdit && !sermon.title.trim()) { patch({ title: 'Untitled sermon' }); flash('A sermon needs a title, so it is called Untitled sermon for now.'); } }} />
          <div className="meta-row">
            <label className="inline-field"><span className="sr-only">Date</span>
              <input type="date" value={sermon.date || ''} disabled={ro} onChange={(e) => patch({ date: e.target.value })} />
            </label>
            {refs.map((r) => <span key={r} className="chip scripture">{r}</span>)}
          </div>

          {mode === 'outline' ? (
            <>
              {sections.length === 0 && <p className="muted" style={{ marginTop: 24 }}>No sections yet. {canEdit ? 'Add one below to begin.' : ''}</p>}
              {sections.map((s, i) => (
                <section key={s.id} className={`block${conflicts[s.id] ? ' conflicted' : ''}${hereIn(s.id).length ? ' occupied' : ''}`}>
                  <div className="block-head">
                    <input className="block-title" aria-label="Section title" value={s.title} readOnly={ro} onChange={(e) => updateSection(s.id, { title: e.target.value })} {...focusProps(s.id)} />
                    <span className="block-tools always">
                      {hereIn(s.id).length > 0 && <span className="editing-badge" role="status">{hereIn(s.id).map((p) => p.name).join(', ')} {hereIn(s.id).length > 1 ? 'are' : 'is'} editing</span>}
                      <button className="icon-btn comment-btn" onClick={() => setCommentSection(s.id)} aria-label={`Comments on ${s.title}: ${commentCounts[s.id] || 0}`}>
                        <CommentIcon />{commentCounts[s.id] ? <span className="count">{commentCounts[s.id]}</span> : null}
                      </button>
                      {canEdit && (
                        <>
                          <button className="icon-btn" onClick={() => moveSection(i, -1)} disabled={i === 0} aria-label={`Move ${s.title} up`}>↑</button>
                          <button className="icon-btn" onClick={() => moveSection(i, 1)} disabled={i === sections.length - 1} aria-label={`Move ${s.title} down`}>↓</button>
                          <button className="icon-btn" onClick={() => removeSection(s.id)} aria-label={`Remove ${s.title}`}>✕</button>
                        </>
                      )}
                    </span>
                  </div>
                  {s.prompt && <p className="prompt">{s.prompt}</p>}
                  <SlashTextarea
                    id={`body-${s.id}`}
                    className={`body-input${s.type === 'big_idea' ? ' big' : ''}`}
                    aria-label={`${s.title} content`}
                    value={s.body}
                    readOnly={ro}
                    placeholder={ro ? '' : 'Write here. Type / for scripture, a quote or a new section.'}
                    onValueChange={(body) => updateSection(s.id, { body })}
                    onAddSection={(type) => { const next = [...sections]; next.splice(i + 1, 0, newSection(type)); setSections(next); }}
                    onComment={() => setCommentSection(s.id)}
                    {...focusProps(s.id)}
                  />
                </section>
              ))}
              {canEdit && (
                <div className="add-row">
                  <label className="inline-field">
                    <span className="sr-only">Add section</span>
                    <select value="" onChange={(e) => e.target.value && setSections([...sections, newSection(e.target.value)])}>
                      <option value="">+ Add section…</option>
                      {SECTION_TYPES.map((t) => <option key={t.type} value={t.type}>{t.title}</option>)}
                    </select>
                  </label>
                </div>
              )}
            </>
          ) : (
            <>
              {hereIn('manuscript').length > 0 && <p className="editing-badge" role="status">{hereIn('manuscript').map((p) => p.name).join(', ')} is editing the manuscript</p>}
              <AutoTextarea
                className="body-input manuscript"
                aria-label="Manuscript"
                minRows={18}
                value={sermon.manuscript}
                readOnly={ro}
                placeholder={ro ? '' : 'Write the full manuscript here.'}
                onChange={(e) => patch({ manuscript: e.target.value })}
                {...focusProps('manuscript')}
              />
            </>
          )}
        </article>
      </div>

      <aside className="inspector" aria-label="Sermon details">
        <div>
          <h3 className="eyebrow">Status</h3>
          <div className="status-steps">
            {STATUSES.map((s) => (
              <button key={s} className={`step${sermon.status === s ? ' on' : ''}`} aria-pressed={sermon.status === s} disabled={ro} onClick={() => patch({ status: s })}>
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

        {isOwner && (
          <div>
            <h3 className="eyebrow">Series</h3>
            <label className="field"><span className="sr-only">Series</span>
              <select value={sermon.series_id || ''} onChange={(e) => changeSeries(e.target.value)}>
                <option value="">Not in a series</option>
                {seriesList.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </label>
            {sermon.series_id && <Link className="small series-link" to={`/series/${sermon.series_id}`}>Open series</Link>}
            {prevIdea && (
              <div className="prev-idea">
                <div className="eyebrow">Previous sermon’s big idea</div>
                <div className="small"><strong>{prevIdea.title}</strong></div>
                <p className="small">{prevIdea.idea || 'No big idea written yet.'}</p>
              </div>
            )}
          </div>
        )}

        <div>
          <h3 className="eyebrow">Tags</h3>
          <div className="chips">
            {sermon.tags.map((t) => (
              <button key={t} className="chip removable" disabled={ro} onClick={() => patch({ tags: sermon.tags.filter((x) => x !== t) })} aria-label={`Remove tag ${t}`}>{t}{!ro && ' ✕'}</button>
            ))}
          </div>
          {canEdit && <form onSubmit={addTag} className="row gap tag-form"><input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} placeholder="Add tag (Advent, hope…)" aria-label="Add tag" /></form>}
        </div>

        <div>
          <h3 className="eyebrow">Export</h3>
          <div className="stack">
            <button className="btn" onClick={() => { markStep(userId, 'export'); downloadDocx(exportable); }}>Download Word (.docx)</button>
            <button className="btn" onClick={() => { markStep(userId, 'export'); downloadMarkdown(exportable); }}>Download Markdown</button>
            <button className="btn" onClick={() => { markStep(userId, 'export'); window.open(`/sermons/${sermon.id}/print?style=standard`, '_blank'); }}>Print or save as PDF</button>
            <button className="btn" onClick={() => window.open(`/sermons/${sermon.id}/print?style=pulpit`, '_blank')}>Pulpit notes (large type)</button>
          </div>
        </div>

        <PreachedPanel sermonId={sermon.id} canEdit={canEdit} />

        <div>
          <h3 className="eyebrow">Versions</h3>
          {canEdit && <button className="btn block" onClick={saveVersion}>Save version</button>}
          <ul className="version-list">
            {versions.map((v) => (
              <li key={v.id}>
                <span>
                  <strong>{v.label || 'Snapshot'}</strong>
                  <span className="muted small"> {new Date(v.created_at).toLocaleString()}</span>
                </span>
                <button className="link-btn" onClick={() => setCompare(v)}>Compare</button>
              </li>
            ))}
            {versions.length === 0 && <li className="muted small">No saved versions yet. A snapshot is also taken every 30 minutes while you edit.</li>}
          </ul>
        </div>

        <div className="stack">
          {isOwner && <button className="btn primary" onClick={() => setShareOpen(true)}>Share</button>}
          <button className="btn" onClick={saveAsTemplate}>Save as template</button>
          <button className="btn" onClick={() => navigate(isOwner ? '/' : '/shared')}>Back</button>
        </div>
        {notice && <p className="toast" role="status">{notice}</p>}
      </aside>

      {shareOpen && <ShareDialog sermonId={sermon.id} onClose={() => setShareOpen(false)} />}
      {commentSection && (
        <CommentsDialog
          sermonId={sermon.id} sectionId={commentSection}
          sectionTitle={sections.find((s) => s.id === commentSection)?.title || 'section'}
          comments={sectionComments(commentSection)} canComment={canComment} userId={userId}
          onChanged={loadComments} onClose={() => setCommentSection(null)}
        />
      )}
      {compare && <VersionCompare version={compare} current={sermon} canRestore={canEdit} onRestore={() => restore(compare)} onClose={() => setCompare(null)} />}
    </div>
  );
}
