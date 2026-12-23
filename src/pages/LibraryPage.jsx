import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import OnboardingCard from '../components/OnboardingCard.jsx';
import { STATUSES, formatDate } from '../lib/sermon.js';

export default function LibraryPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [sermons, setSermons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [tag, setTag] = useState('');
  const [limit, setLimit] = useState(24);
  const [more, setMore] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from('sermons')
      .select('id,title,date,status,tags,scripture_refs,updated_at')
      .eq('owner_id', session.user.id)
      .order('updated_at', { ascending: false });
    if (status !== 'all') q = q.eq('status', status);
    if (tag) q = q.contains('tags', [tag]);
    if (query.trim()) q = q.textSearch('search_tsv', query.trim(), { type: 'websearch', config: 'english' });
    const { data, error: err } = await q.range(0, limit); // one extra row tells us whether there is more
    if (err) setError(err.message);
    else { setMore(data.length > limit); setSermons(data.slice(0, limit)); setError(''); }
    setLoading(false);
  }, [query, status, tag, limit, session.user.id]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const [allTags, setAllTags] = useState([]);
  useEffect(() => {
    supabase.from('sermons').select('tags').eq('owner_id', session.user.id).then(({ data }) => {
      setAllTags([...new Set((data || []).flatMap((s) => s.tags || []))].sort());
    });
  }, [session.user.id, sermons.length]);

  async function duplicate(id) {
    const { data: src, error: e1 } = await supabase.from('sermons').select('*').eq('id', id).single();
    if (e1) return setError(e1.message);
    const { data, error: e2 } = await supabase
      .from('sermons')
      .insert({
        owner_id: session.user.id,
        title: `${src.title} (copy)`,
        status: 'draft',
        content: src.content,
        manuscript: src.manuscript,
        tags: src.tags,
        scripture_refs: src.scripture_refs,
        folder_id: src.folder_id,
        series_id: src.series_id,
        series_order: src.series_order ?? 0,
      })
      .select('id')
      .single();
    if (e2) return setError(e2.message);
    navigate(`/sermons/${data.id}`);
  }

  async function remove(id, title) {
    if (!window.confirm(`Delete “${title}”? This cannot be undone.`)) return;
    const { error: err } = await supabase.from('sermons').delete().eq('id', id);
    if (err) setError(err.message);
    else setSermons((list) => list.filter((s) => s.id !== id));
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="serif">All sermons</h1>
          <p className="muted">{sermons.length} {sermons.length === 1 ? 'sermon' : 'sermons'}</p>
        </div>
        <label className="search">
          <span className="sr-only">Search sermons</span>
          <input type="search" placeholder="Search “Easter”, “John 3”…" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(24); }} />
        </label>
      </header>

      <div className="pills" role="group" aria-label="Filter by status">
        {['all', ...STATUSES].map((s) => (
          <button key={s} className={`pill${status === s ? ' active' : ''}`} aria-pressed={status === s} onClick={() => setStatus(s)}>
            {s === 'all' ? 'All' : s[0].toUpperCase() + s.slice(1)}
          </button>
        ))}
        {allTags.length > 0 && (
          <select aria-label="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)} className="pill-select">
            <option value="">Any tag</option>
            {allTags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        )}
      </div>

      <OnboardingCard userId={session.user.id} sermonCount={sermons.length} />
      {error && <p className="error" role="alert">{error}</p>}
      {loading && <p className="muted">Loading…</p>}
      {!loading && sermons.length === 0 && (
        <div className="empty">
          <h2 className="serif">Nothing here yet</h2>
          <p className="muted">Start from a template and never begin with a blank page again.</p>
          <Link className="btn primary" to="/templates">Start a sermon</Link>
        </div>
      )}

      <div className="grid">
        {sermons.map((s) => (
          <article key={s.id} className="card sermon-card">
            <div className="row between muted small">
              <span className="status"><i className={`dot ${s.status}`} />{s.status}</span>
              <span>{formatDate(s.date) || 'No date'}</span>
            </div>
            <h2 className="serif"><Link to={`/sermons/${s.id}`}>{s.title}</Link></h2>
            <div className="chips">
              {s.scripture_refs.slice(0, 3).map((r) => <span key={r} className="chip scripture">{r}</span>)}
              {s.tags.slice(0, 3).map((t) => <span key={t} className="chip">{t}</span>)}
            </div>
            <div className="row gap card-actions">
              <button className="link-btn" onClick={() => duplicate(s.id)}>Duplicate</button>
              <button className="link-btn danger-text" onClick={() => remove(s.id, s.title)}>Delete</button>
            </div>
          </article>
        ))}
      </div>
      {more && <div className="row center-row"><button className="btn" onClick={() => setLimit((n) => n + 24)}>Show more sermons</button></div>}
    </div>
  );
}
