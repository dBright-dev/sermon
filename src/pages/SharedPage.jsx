import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import SermonDocument from '../components/SermonDocument.jsx';
import { Logo } from '../components/Layout.jsx';
import PasswordGate from '../components/PasswordGate.jsx';

/** Public, read-only sermon view. No account needed. */
export default function SharedPage() {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true, sermon: null, error: '' });

  const open = async (password) => {
    const { data, error } = await supabase.rpc('get_shared_sermon', { p_token: token, p_password: password || null });
    setState({ loading: false, sermon: data?.locked ? null : data, locked: !!data?.locked, wrong: !!data?.wrong, error: error ? error.message : '' });
  };
  useEffect(() => { open(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [token]);

  return (
    <div className="shared">
      <header className="shared-head"><Logo /></header>
      {state.loading && <p className="muted">Loading…</p>}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.locked && <PasswordGate onSubmit={open} wrong={state.wrong} />}
      {!state.loading && !state.sermon && !state.locked && !state.error && (
        <div className="card narrow">
          <h1 className="serif">This link is no longer available</h1>
          <p className="muted">It may have expired or been revoked. Ask the pastor for a new one.</p>
        </div>
      )}
      {state.sermon && <SermonDocument sermon={state.sermon} />}
    </div>
  );
}
