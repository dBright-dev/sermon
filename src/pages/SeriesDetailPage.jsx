import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { formatDate } from '../lib/sermon.js';
import { useMyOrg } from '../lib/useMyOrg.js';
import { artworkPath, validateArtwork, useSignedUrls } from '../lib/artwork.js';
import { BUCKET } from '../lib/files.js';

export default function SeriesDetailPage() {
  const { id } = useParams();
  const { session } = useAuth();
  const navigate = useNavigate();
  const [series, setSeries] = useState(null);
  const [form, setForm] = useState(null);
  const [sermons, setSermons] = useState([]);
  const [available, setAvailable] = useState([]);
  const [error, setError] = useState('');
  const { org } = useMyOrg();
  const [artBusy, setArtBusy] = useState(false);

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
  const art = useSignedUrls([series?.artwork_path]);
  const mine = series?.owner_id === session.user.id;

  async function uploadArt(file) {
    if (!file) return;
    const problem = validateArtwork(file);
    if (problem) return setError(problem);
    setArtBusy(true); setError('');
    const path = artworkPath(session.user.id, id, file);
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (upErr) { setArtBusy(false); return setError(upErr.message); }
    const old = series.artwork_path;
    const { error: dbErr } = await supabase.from('series').update({ artwork_path: path }).eq('id', id);
    if (dbErr) { await supabase.storage.from(BUCKET).remove([path]); setArtBusy(false); return setError(dbErr.message); }
    if (old) await supabase.storage.from(BUCKET).remove([old]);
    setSeries({ ...series, artwork_path: path }); setArtBusy(false);
  }
  async function removeArt() {
    if (!window.confirm('Remove the artwork?')) return;
    const old = series.artwork_path;
    const { error: dbErr } = await supabase.from('series').update({ artwork_path: null }).eq('id', id);
    if (dbErr) return setError(dbErr.message);
    await supabase.storage.from(BUCKET).remove([old]);
    setSeries({ ...series, artwork_path: null });
  }
  async function setTeam(value) {
    const org_id = value === 'team' ? org.id : null;
    const { error: err } = await supabase.from('series').update({ org_id }).eq('id', id);
    if (err) return setError(err.message);
    setSeries({ ...series, org_id });
  }

  async function saveMeta(field) {
    const value = form[field].trim?.() ?? form[field];
    if (field === 'title' && !value) { setError('A series needs a title.'); return setForm({ ...form, title: series.title }); }
    const next = value === '' && field !== 'title' ? null : value;
    if (next === (series[field] ?? null) || (next === null && !series[field])) return;
    const { error: err } = await supabase.from('series').update({ [field]: next }).eq('id', id);
    if (err) return setError(err.message);
    setSeries({ ...series, [field]: next });
  }

  async function renumber(list) {
    setSermons(list);
    const { error: err } = await supabase.rpc('reorder_series', { p_series: id, p_ids: list.map((s) => s.id) });
    if (err) { setError(err.message); load(); return; }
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
            readOnly={!mine} onChange={(e) => setForm({ ...form, title: e.target.value })} onBlur={() => saveMeta('title')} />
        </div>
        {mine && (
          <div className="row gap wrap">
            <button className="btn" onClick={deleteSeries}>Delete series</button>
            <button className="btn primary" onClick={newSermon}>New sermon in series</button>
          </div>
        )}
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="series-extras">
        <div className="art-box">
          {series.artwork_path && art[series.artwork_path]
            ? <img src={art[series.artwork_path]} alt={`Artwork for ${series.title}`} />
            : <div className="art-empty muted small">No artwork</div>}
          {mine && (
            <div className="row gap wrap">
              <label className="btn small-btn">
                {artBusy ? 'Uploading…' : series.artwork_path ? 'Replace artwork' : 'Add artwork'}
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={artBusy} onChange={(e) => { uploadArt(e.target.files[0]); e.target.value = ''; }} />
              </label>
              {series.artwork_path && <button className="btn small-btn" onClick={removeArt}>Remove</button>}
            </div>
          )}
        </div>
        {mine && org && (
          <label className="field team-toggle"><span>Team</span>
            <select value={series.org_id ? 'team' : 'me'} onChange={(e) => setTeam(e.target.value)}>
              <option value="me">Only me</option>
              <option value="team">Visible to {org.name}</option>
            </select>
          </label>
        )}
      </div>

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
