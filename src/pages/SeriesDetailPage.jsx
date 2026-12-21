import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { formatDate } from '../lib/sermon.js';

export default function SeriesDetailPage() {
  const { id } = useParams();
  const { session } = useAuth();
  const navigate = useNavigate();
  const [series, setSeries] = useState(null);
  const [form, setForm] = useState(null);
  const [sermons, setSermons] = useState([]);
  const [available, setAvailable] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [s, inSeries, free] = await Promise.all([
      supabase.from('series').select('*').eq('id', id).single(),
      supabase.from('sermons').select('id,title,status,date,series_order').eq('series_id', id)
        .order('series_order').order('date', { nullsFirst: false }),
      supabase.from('sermons').select('id,title').eq('owner_id', session.user.id).is('series_id', null).order('updated_at', { ascending: false }),
    ]);
    if (s.error) return setError(s.error.message);
    setSeries(s.data);
    setForm({ title: s.data.title, description: s.data.description || '', start_date: s.data.start_date || '', end_date: s.data.end_date || '' });
    setSermons(inSeries.data || []);
    setAvailable(free.data || []);
  }, [id, session.user.id]);
  useEffect(() => { load(); }, [load]);

  async function saveMeta(field) {
    const value = form[field].trim?.() ?? form[field];
    if (field === 'title' && !value) return setForm({ ...form, title: series.title });
    const next = value === '' && field !== 'title' ? null : value;
    if (next === (series[field] ?? null) || (next === null && !series[field])) return;
    const { error: err } = await supabase.from('series').update({ [field]: next }).eq('id', id);
    if (err) return setError(err.message);
    setSeries({ ...series, [field]: next });
  }

  async function renumber(list) {
    setSermons(list);
    const changed = list.map((s, i) => ({ s, i })).filter(({ s, i }) => s.series_order !== i);
    const results = await Promise.all(changed.map(({ s, i }) => supabase.from('sermons').update({ series_order: i }).eq('id', s.id)));
    const failed = results.find((r) => r.error);
    if (failed) setError(failed.error.message);
    setSermons(list.map((s, i) => ({ ...s, series_order: i })));
  }

  const move = (index, dir) => {
    const j = index + dir;
    if (j < 0 || j >= sermons.length) return;
    const next = [...sermons];
    [next[index], next[j]] = [next[j], next[index]];
    renumber(next);
  };

  async function addExisting(sermonId) {
    if (!sermonId) return;
    const { error: err } = await supabase.from('sermons').update({ series_id: id, series_order: sermons.length }).eq('id', sermonId);
    if (err) return setError(err.message);
    load();
  }

  async function removeFromSeries(sermonId) {
    const { error: err } = await supabase.from('sermons').update({ series_id: null, series_order: 0 }).eq('id', sermonId);
    if (err) return setError(err.message);
    load();
  }

  async function newSermon() {
    const { data, error: err } = await supabase.from('sermons').insert({
      owner_id: session.user.id, title: 'Untitled sermon', status: 'draft', series_id: id, series_order: sermons.length, content: { sections: [] },
    }).select('id').single();
    if (err) return setError(err.message);
    navigate(`/sermons/${data.id}`);
  }

  async function deleteSeries() {
    if (!window.confirm(`Delete the series “${series.title}”? Its sermons are kept.`)) return;
    const { error: err } = await supabase.from('series').delete().eq('id', id);
    if (err) return setError(err.message);
    navigate('/series');
  }

  if (error && !series) return <div className="page"><p className="error">{error}</p><Link to="/series">Back to series</Link></div>;
  if (!series) return <div className="page muted">Loading…</div>;

  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb"><Link to="/series">Series</Link> / <span aria-current="page">{series.title}</span></nav>
      <header className="file-head">
        <div className="grow">
          <label className="sr-only" htmlFor="series-title">Series title</label>
          <input id="series-title" className="title-input serif" value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })} onBlur={() => saveMeta('title')} />
        </div>
        <div className="row gap wrap">
          <button className="btn" onClick={deleteSeries}>Delete series</button>
          <button className="btn primary" onClick={newSermon}>New sermon in series</button>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="file-meta">
        <label className="field"><span>Description</span>
          <textarea rows={3} className="notes" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} onBlur={() => saveMeta('description')} />
        </label>
        <div className="stack">
          <label className="field"><span>Starts</span><input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} onBlur={() => saveMeta('start_date')} /></label>
          <label className="field"><span>Ends</span><input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} onBlur={() => saveMeta('end_date')} /></label>
        </div>
      </div>

      <h2 className="eyebrow" style={{ marginTop: 28 }}>Sermons in order</h2>
      {sermons.length === 0 ? (
        <p className="muted">No sermons in this series yet. Add one below or start a new one.</p>
      ) : (
        <ol className="series-list">
          {sermons.map((s, i) => (
            <li key={s.id} className="card">
              <span className="series-num serif">{i + 1}</span>
              <div className="grow">
                <Link to={`/sermons/${s.id}`} className="series-title">{s.title}</Link>
                <div className="muted small"><i className={`dot ${s.status}`} />{s.status[0].toUpperCase() + s.status.slice(1)} · {s.date ? formatDate(s.date) : 'No date'}</div>
              </div>
              <span className="row">
                <button className="icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${s.title} earlier`}>↑</button>
                <button className="icon-btn" onClick={() => move(i, 1)} disabled={i === sermons.length - 1} aria-label={`Move ${s.title} later`}>↓</button>
                <button className="link-btn" onClick={() => removeFromSeries(s.id)}>Remove</button>
              </span>
            </li>
          ))}
        </ol>
      )}

      {available.length > 0 && (
        <label className="field" style={{ maxWidth: 420, marginTop: 20 }}>
          <span>Add an existing sermon</span>
          <select value="" onChange={(e) => addExisting(e.target.value)}>
            <option value="">Choose a sermon…</option>
            {available.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
