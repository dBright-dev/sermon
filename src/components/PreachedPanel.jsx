import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { formatDate } from '../lib/sermon.js';

const today = () => new Date().toISOString().slice(0, 10);

/** Where and when a sermon has been preached, so it can be reused with its history in view. */
export default function PreachedPanel({ sermonId, canEdit }) {
  const [rows, setRows] = useState([]);
  const [date, setDate] = useState(today());
  const [place, setPlace] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('preached').select('id,preached_on,place')
      .eq('sermon_id', sermonId).order('preached_on', { ascending: false });
    if (err) setError(err.message); else setRows(data || []);
  }, [sermonId]);
  useEffect(() => { load(); }, [load]);

  async function add(e) {
    e.preventDefault();
    if (!date) return;
    const { error: err } = await supabase.from('preached').insert({ sermon_id: sermonId, preached_on: date, place: place.trim() || null });
    if (err) return setError(err.message);
    setPlace(''); setError(''); load();
  }
  async function remove(id) {
    const { error: err } = await supabase.from('preached').delete().eq('id', id);
    if (err) setError(err.message); else load();
  }

  return (
    <div>
      <h3 className="eyebrow">Preached</h3>
      {error && <p className="error small" role="alert">{error}</p>}
      <ul className="version-list">
        {rows.map((r) => (
          <li key={r.id}>
            <span><strong>{formatDate(r.preached_on)}</strong>{r.place && <span className="muted small"> {r.place}</span>}</span>
            {canEdit && <button className="link-btn danger-text" onClick={() => remove(r.id)} aria-label={`Remove ${formatDate(r.preached_on)}`}>Remove</button>}
          </li>
        ))}
        {rows.length === 0 && <li className="muted small">Not preached yet. Log each time you use it, so you can see where and when before you reuse it.</li>}
      </ul>
      {canEdit && (
        <form onSubmit={add} className="stack preached-form">
          <label className="field"><span className="sr-only">Date preached</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label className="field"><span className="sr-only">Place or service</span><input value={place} maxLength={120} onChange={(e) => setPlace(e.target.value)} placeholder="Service or place (optional)" /></label>
          <button className="btn">Log it</button>
        </form>
      )}
    </div>
  );
}
