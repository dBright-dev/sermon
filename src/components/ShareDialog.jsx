import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';

const token = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, '').slice(0, 24);
};

const EXPIRY = [
  ['never', 'Never expires', null],
  ['1d', 'Expires in 1 day', 1],
  ['7d', 'Expires in 7 days', 7],
];

export default function ShareDialog({ sermonId, onClose }) {
  const [links, setLinks] = useState([]);
  const [expiry, setExpiry] = useState('7d');
  const [copied, setCopied] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('share_links').select('*').eq('sermon_id', sermonId).order('created_at', { ascending: false });
    if (err) setError(err.message); else setLinks(data);
  }, [sermonId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function create() {
    const days = EXPIRY.find(([k]) => k === expiry)[2];
    const expires_at = days ? new Date(Date.now() + days * 86400000).toISOString() : null;
    const { error: err } = await supabase.from('share_links').insert({ sermon_id: sermonId, token: token(), expires_at });
    if (err) setError(err.message); else load();
  }

  async function revoke(id) {
    await supabase.from('share_links').delete().eq('id', id);
    load();
  }

  async function copy(t) {
    await navigator.clipboard.writeText(`${window.location.origin}/s/${t}`);
    setCopied(t);
    setTimeout(() => setCopied(''), 1500);
  }

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog card" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <h2 id="share-title" className="serif">Share a read-only link</h2>
        <p className="muted small">Anyone with the link can read this sermon. No account needed.</p>

        <div className="row gap wrap">
          <select value={expiry} onChange={(e) => setExpiry(e.target.value)} aria-label="Link expiry">
            {EXPIRY.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <button className="btn primary" onClick={create}>Create link</button>
        </div>

        {error && <p className="error" role="alert">{error}</p>}

        <ul className="link-list">
          {links.map((l) => {
            const expired = l.expires_at && new Date(l.expires_at) < new Date();
            return (
              <li key={l.id}>
                <code>{`${window.location.origin}/s/${l.token}`}</code>
                <span className="muted small">
                  {expired ? 'Expired' : l.expires_at ? `Expires ${new Date(l.expires_at).toLocaleString()}` : 'No expiry'}
                </span>
                <span className="row gap">
                  <button className="link-btn" onClick={() => copy(l.token)}>{copied === l.token ? 'Copied' : 'Copy'}</button>
                  <button className="link-btn danger-text" onClick={() => revoke(l.id)}>Revoke</button>
                </span>
              </li>
            );
          })}
          {links.length === 0 && <li className="muted small">No links yet.</li>}
        </ul>

        <div className="row end"><button className="btn" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
