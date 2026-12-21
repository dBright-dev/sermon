import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { formatDate } from '../lib/sermon.js';

const ROLE_TEXT = { editor: 'Can edit', commenter: 'Can comment', viewer: 'Can view' };

export default function SharedWithMePage() {
  const { session } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase
      .from('sermon_collaborators')
      .select('role, sermon:sermons(id,title,date,status,scripture_refs,tags,updated_at)')
      .eq('user_id', session.user.id)
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        else setRows((data || []).filter((r) => r.sermon).sort((a, b) => b.sermon.updated_at.localeCompare(a.sermon.updated_at)));
        setLoading(false);
      });
  }, [session.user.id]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="serif">Shared with me</h1>
          <p className="muted">Sermons other pastors and staff have invited you to.</p>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {loading ? (
        <div className="skeleton-list" aria-hidden="true">{[0, 1, 2].map((n) => <div key={n} className="skeleton" />)}</div>
      ) : rows.length === 0 ? (
        <div className="empty">
          <h2 className="serif">Nothing shared with you yet</h2>
          <p className="muted">When someone invites you to a sermon, it appears here.</p>
        </div>
      ) : (
        <div className="grid">
          {rows.map(({ role, sermon: s }) => (
            <article key={s.id} className="card sermon-card">
              <div className="row between muted small">
                <span className="status"><i className={`dot ${s.status}`} />{s.status}</span>
                <span>{s.date ? formatDate(s.date) : 'No date'}</span>
              </div>
              <h2 className="serif"><Link to={`/sermons/${s.id}`}>{s.title}</Link></h2>
              <div className="chips">
                <span className="chip role">{ROLE_TEXT[role]}</span>
                {s.scripture_refs.slice(0, 2).map((r) => <span key={r} className="chip scripture">{r}</span>)}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
