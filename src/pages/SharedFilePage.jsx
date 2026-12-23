import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { Logo } from '../components/Layout.jsx';
import PasswordGate from '../components/PasswordGate.jsx';
import { formatBytes, typeLabel } from '../lib/files.js';

/** Public download page for a shared file. The Edge Function checks the token and password and signs the link. */
export default function SharedFilePage() {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true });

  const open = async (password) => {
    const { data, error } = await supabase.functions.invoke('file-share', { body: { token, password: password || null } });
    setState({ loading: false, file: data?.url ? data : null, locked: !!data?.locked, wrong: !!data?.wrong, error: error ? 'We could not reach the server. Try again in a moment.' : '' });
  };
  useEffect(() => { open(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [token]);

  const f = state.file;
  return (
    <div className="shared">
      <header className="shared-head"><Logo /></header>
      {state.loading && <p className="muted">Loading…</p>}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.locked && <PasswordGate title="This file is protected" onSubmit={open} wrong={state.wrong} />}
      {!state.loading && !f && !state.locked && !state.error && (
        <div className="card narrow">
          <h1 className="serif">This link is no longer available</h1>
          <p className="muted">It may have expired or been revoked. Ask the person who shared it for a new one.</p>
        </div>
      )}
      {f && (
        <div className="card narrow">
          <h1 className="serif">{f.title}</h1>
          <p className="muted small">{typeLabel(f.extension)} · {formatBytes(f.size_bytes)}</p>
          {f.description && <p>{f.description}</p>}
          <a className="btn primary" href={f.url} download={f.original_name}>Download</a>
          <p className="muted small">This download link works for a few minutes. Reload the page for a fresh one.</p>
        </div>
      )}
    </div>
  );
}
