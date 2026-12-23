import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { formatDate } from '../lib/sermon.js';
import { useSignedUrls } from '../lib/artwork.js';

export default function SeriesPage() {
  const { session } = useAuth();
  const [series, setSeries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', start_date: '', end_date: '' });

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('series')
      .select('id,title,description,start_date,end_date,owner_id,org_id,artwork_path,sermons(count)')
      .order('start_date', { ascending: false, nullsFirst: false });
    if (err) setError(err.message); else setSeries(data);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const art = useSignedUrls(series.map((s) => s.artwork_path));

  async function create(e) {
    e.preventDefault();
    if (!form.title.trim()) return setError('Give the series a title.');
    const { error: err } = await supabase.from('series').insert({
      owner_id: session.user.id, title: form.title.trim(), description: form.description.trim() || null,
      start_date: form.start_date || null, end_date: form.end_date || null,
    });
    if (err) return setError(err.message);
    setForm({ title: '', description: '', start_date: '', end_date: '' });
    setCreating(false); setError('');
    load();
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="serif">Series</h1>
          <p className="muted">Group sermons into a run, in the order you will preach them.</p>
        </div>
        <button className="btn primary" onClick={() => setCreating((v) => !v)} aria-expanded={creating}>{creating ? 'Cancel' : 'New series'}</button>
      </header>

      {creating && (
        <form className="card series-form" onSubmit={create}>
          <label className="field"><span>Title</span><input autoFocus value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Romans: The Gospel Unpacked" /></label>
          <label className="field"><span>Description</span><textarea rows={2} className="notes" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <div className="row gap wrap">
            <label className="field grow"><span>Starts</span><input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></label>
            <label className="field grow"><span>Ends</span><input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></label>
          </div>
          <div className="row end"><button className="btn primary">Create series</button></div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {loading ? (
        <div className="skeleton-list" aria-hidden="true">{[0, 1, 2].map((n) => <div key={n} className="skeleton" />)}</div>
      ) : series.length === 0 ? (
        <div className="empty">
          <h2 className="serif">No series yet</h2>
          <p className="muted">A series keeps a run of sermons in order and shows you each one's big idea in turn.</p>
          <button className="btn primary" onClick={() => setCreating(true)}>Create a series</button>
        </div>
      ) : (
        <div className="grid">
          {series.map((s) => {
            const n = s.sermons?.[0]?.count ?? 0;
            return (
              <article key={s.id} className="card sermon-card">
                {s.artwork_path && art[s.artwork_path] && <img className="series-art" src={art[s.artwork_path]} alt="" loading="lazy" />}
                <div className="row between muted small">
                  <span>{n} {n === 1 ? 'sermon' : 'sermons'}{s.org_id && <span className="lock-badge">{s.owner_id === session.user.id ? 'Shared with team' : 'Team'}</span>}</span>
                  <span>{s.start_date ? formatDate(s.start_date) : 'No start date'}</span>
                </div>
                <h2 className="serif"><Link to={`/series/${s.id}`}>{s.title}</Link></h2>
                {s.description && <p className="muted small clamp">{s.description}</p>}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
