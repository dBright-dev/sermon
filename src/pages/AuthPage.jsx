import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { Logo } from '../components/Layout.jsx';
import ThemeSwitcher from '../components/ThemeSwitcher.jsx';

export default function AuthPage() {
  const { session } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (session) return <Navigate to="/" replace />;

  async function sendLink(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (err) setError(err.message);
    else setSent(true);
  }

  async function google() {
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (err) setError(err.message);
  }

  return (
    <div className="center-screen">
      <div className="card narrow">
        <Logo />
        <h1 className="serif">Prepare the Word with confidence</h1>
        <p className="muted">Capture, structure, write, share and reuse every sermon in one place.</p>
        {sent ? (
          <p role="status">Check <strong>{email}</strong> for your sign-in link.</p>
        ) : (
          <form onSubmit={sendLink} className="stack">
            <label className="field">
              <span>Email</span>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pastor@church.org" />
            </label>
            <button className="btn primary block" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
            <button type="button" className="btn block" onClick={google}>Continue with Google</button>
          </form>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <ThemeSwitcher />
      </div>
    </div>
  );
}
