import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { formatDate } from '../lib/sermon.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Six-week grid that starts on the Sunday on or before the 1st. */
function buildGrid(year, month) {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

export default function CalendarPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const today = new Date();
  const [cursor, setCursor] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [sermons, setSermons] = useState([]);
  const [upcoming, setUpcoming] = useState([]);
  const [error, setError] = useState('');

  const grid = useMemo(() => buildGrid(cursor.y, cursor.m), [cursor]);
  const monthLabel = new Date(cursor.y, cursor.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('sermons').select('id,title,status,date,owner_id').gte('date', ymd(grid[0])).lte('date', ymd(grid[41])).order('title'),
      supabase.from('sermons').select('id,title,status,date').gte('date', ymd(new Date())).order('date').limit(6),
    ]);
    if (a.error) return setError(a.error.message);
    setSermons(a.data); setUpcoming(b.data || []); setError('');
  }, [grid]);
  useEffect(() => { load(); }, [load]);

  const byDate = useMemo(() => {
    const m = new Map();
    for (const s of sermons) (m.get(s.date) || m.set(s.date, []).get(s.date)).push(s);
    return m;
  }, [sermons]);

  const shift = (delta) => setCursor(({ y, m }) => { const d = new Date(y, m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  async function addOn(date) {
    const { data, error: err } = await supabase.from('sermons').insert({
      owner_id: session.user.id, title: 'Untitled sermon', status: 'draft', date: ymd(date), content: { sections: [] },
    }).select('id').single();
    if (err) return setError(err.message);
    navigate(`/sermons/${data.id}`);
  }

  const todayKey = ymd(today);
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="serif">Calendar</h1>
          <p className="muted">Your preaching schedule, including sermons shared with you.</p>
        </div>
        <div className="row gap wrap">
          <button className="btn" onClick={() => shift(-1)} aria-label="Previous month">←</button>
          <strong className="month-label" aria-live="polite">{monthLabel}</strong>
          <button className="btn" onClick={() => shift(1)} aria-label="Next month">→</button>
          <button className="btn" onClick={() => setCursor({ y: today.getFullYear(), m: today.getMonth() })}>Today</button>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="cal-layout">
        <div className="cal-scroll">
          <div className="cal" role="grid" aria-label={monthLabel}>
            <div className="cal-head" role="row">{DAYS.map((d) => <div key={d} role="columnheader">{d}</div>)}</div>
            <div className="cal-body">
              {grid.map((d) => {
                const key = ymd(d);
                const inMonth = d.getMonth() === cursor.m;
                const list = byDate.get(key) || [];
                return (
                  <div key={key} role="gridcell" className={`cal-day${inMonth ? '' : ' out'}${key === todayKey ? ' today' : ''}`}>
                    <div className="cal-num">
                      <span>{d.getDate()}</span>
                      <button className="cal-add" onClick={() => addOn(d)}
                        aria-label={`Add a sermon on ${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`}>+</button>
                    </div>
                    {list.map((s) => (
                      <Link key={s.id} to={`/sermons/${s.id}`} className="cal-item" title={`${s.title} (${s.status})`}>
                        <i className={`dot ${s.status}`} />{s.title}<span className="sr-only"> ({s.status})</span>
                      </Link>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <aside className="card upcoming" aria-label="Upcoming sermons">
          <h2 className="eyebrow">Coming up</h2>
          {upcoming.length === 0 ? <p className="muted small">Nothing scheduled. Use the + on any day to plan a sermon.</p> : (
            <ul>
              {upcoming.map((s) => (
                <li key={s.id}>
                  <Link to={`/sermons/${s.id}`}>{s.title}</Link>
                  <span className="muted small"><i className={`dot ${s.status}`} />{formatDate(s.date)} · {s.status}</span>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
