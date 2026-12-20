import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import SermonDocument from '../components/SermonDocument.jsx';
import { Logo } from '../components/Layout.jsx';

/** Public, read-only sermon view. No account needed. */
export default function SharedPage() {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true, sermon: null, error: '' });

  useEffect(() => {
    supabase.rpc('get_shared_sermon', { p_token: token }).then(({ data, error }) => {
      setState({ loading: false, sermon: data, error: error ? error.message : '' });
    });
  }, [token]);

  return (
    <div className="shared">
      <header className="shared-head"><Logo /></header>
      {state.loading && <p className="muted">Loading…</p>}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {!state.loading && !state.sermon && !state.error && (
        <div className="card narrow">
          <h1 className="serif">This link is no longer available</h1>
          <p className="muted">It may have expired or been revoked. Ask the pastor for a new one.</p>
        </div>
      )}
      {state.sermon && <SermonDocument sermon={state.sermon} />}
    </div>
  );
}
