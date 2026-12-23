import { useState } from 'react';

/** Asks for a link password. `onSubmit(password)` returns true when it was wrong. */
export default function PasswordGate({ title = 'This link is protected', onSubmit, wrong }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  async function go(e) {
    e.preventDefault();
    setBusy(true);
    await onSubmit(pw);
    setBusy(false);
  }
  return (
    <form className="card narrow gate" onSubmit={go}>
      <h1 className="serif">{title}</h1>
      <p className="muted">Ask the person who shared it for the password.</p>
      <label className="field"><span>Password</span>
        <input type="password" autoFocus autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={wrong} aria-describedby={wrong ? 'pw-err' : undefined} />
      </label>
      {wrong && <p id="pw-err" className="error" role="alert">That password did not work. Try again.</p>}
      <button className="btn primary" disabled={busy || !pw}>{busy ? 'Checking…' : 'Open'}</button>
    </form>
  );
}
