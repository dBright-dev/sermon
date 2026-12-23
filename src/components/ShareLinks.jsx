import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { markStep } from '../lib/onboarding.js';

const token = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, '').slice(0, 24);
};

const EXPIRY = [
  ['never', 'Never expires', null],
  ['1d', 'Expires in 1 day', 1],
  ['7d', 'Expires in 7 days', 7],
  ['30d', 'Expires in 30 days', 30],
];

/**
 * Create, copy and revoke public links, with an optional password.
 * Used for sermons (share_links) and files (file_share_links).
 */
export default function ShareLinks({ table, fk, fkValue, passwordRpc, path, heading, blurb, onError }) {
  const { session } = useAuth();
  const [links, setLinks] = useState([]);
  const [expiry, setExpiry] = useState('7d');
  const [password, setPassword] = useState('');
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from(table).select('id,token,expires_at,has_password,created_at')
      .eq(fk, fkValue).order('created_at', { ascending: false });
    if (error) onError(error.message); else setLinks(data || []);
  }, [table, fk, fkValue, onError]);
  useEffect(() => { load(); }, [load]);

  async function create(e) {
    e.preventDefault();
    if (password && password.length < 4) return onError('Use a password of at least 4 characters, or leave it empty.');
    setBusy(true); onError('');
    const days = EXPIRY.find(([k]) => k === expiry)[2];
    const expires_at = days ? new Date(Date.now() + days * 86400000).toISOString() : null;
    const { data, error } = await supabase.from(table).insert({ [fk]: fkValue, token: token(), expires_at }).select('id').single();
    if (error) { setBusy(false); return onError(error.message); }
    if (password) {
      const { error: pwErr } = await supabase.rpc(passwordRpc, { p_link: data.id, p_password: password });
      if (pwErr) {
        await supabase.from(table).delete().eq('id', data.id); // never leave an unprotected link behind
        setBusy(false); return onError(pwErr.message);
      }
    }
    markStep(session.user.id, 'share');
    setPassword(''); setBusy(false); load();
  }

  async function changePassword(l) {
    const next = window.prompt('New password (at least 4 characters)');
    if (next === null) return;
    const { error } = await supabase.rpc(passwordRpc, { p_link: l.id, p_password: next });
    if (error) onError(error.message); else load();
  }
  async function removePassword(l) {
    if (!window.confirm('Remove the password? Anyone with the link will be able to open it.')) return;
    const { error } = await supabase.rpc(passwordRpc, { p_link: l.id, p_password: '' });
    if (error) onError(error.message); else load();
  }
  async function revoke(id) {
    await supabase.from(table).delete().eq('id', id);
    load();
  }
  async function copy(t) {
    await navigator.clipboard.writeText(`${window.location.origin}${path}${t}`);
    setCopied(t);
    setTimeout(() => setCopied(''), 1500);
  }

  return (
    <section aria-labelledby={`${table}-h`} className="share-section">
      <h3 id={`${table}-h`} className="eyebrow">{heading}</h3>
      <p className="muted small">{blurb}</p>
      <form onSubmit={create} className="row gap wrap">
        <select value={expiry} onChange={(e) => setExpiry(e.target.value)} aria-label="Link expiry">
          {EXPIRY.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <label className="field grow"><span className="sr-only">Password (optional)</span>
          <input type="text" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (optional)" />
        </label>
        <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create link'}</button>
      </form>
      <ul className="link-list">
        {links.map((l) => {
          const expired = l.expires_at && new Date(l.expires_at) < new Date();
          return (
            <li key={l.id}>
              <code>{`${window.location.origin}${path}${l.token}`}</code>
              <span className="muted small">
                {l.has_password && <span className="lock-badge">Password</span>}{' '}
                {expired ? 'Expired' : l.expires_at ? `Expires ${new Date(l.expires_at).toLocaleString()}` : 'No expiry'}
              </span>
              <span className="row gap wrap">
                <button className="link-btn" onClick={() => copy(l.token)}>{copied === l.token ? 'Copied' : 'Copy'}</button>
                <button className="link-btn" onClick={() => changePassword(l)}>{l.has_password ? 'Change password' : 'Add password'}</button>
                {l.has_password && <button className="link-btn" onClick={() => removePassword(l)}>Remove password</button>}
                <button className="link-btn danger-text" onClick={() => revoke(l.id)}>Revoke</button>
              </span>
            </li>
          );
        })}
        {links.length === 0 && <li className="muted small">No links yet.</li>}
      </ul>
    </section>
  );
}
