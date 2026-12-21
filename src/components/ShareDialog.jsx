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

export const ROLES = [
  ['editor', 'Editor', 'Can edit and comment'],
  ['commenter', 'Commenter', 'Can read and comment'],
  ['viewer', 'Viewer', 'Can read only'],
];

export default function ShareDialog({ sermonId, onClose }) {
  const [links, setLinks] = useState([]);
  const [people, setPeople] = useState([]);
  const [expiry, setExpiry] = useState('7d');
  const [copied, setCopied] = useState('');
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [inviting, setInviting] = useState(false);
  const [inviteMsg, setInviteMsg] = useState('');

  const load = useCallback(async () => {
    const [l, p] = await Promise.all([
      supabase.from('share_links').select('*').eq('sermon_id', sermonId).order('created_at', { ascending: false }),
      supabase.rpc('list_collaborators', { p_sermon: sermonId }),
    ]);
    if (l.error) setError(l.error.message); else setLinks(l.data);
    if (!p.error) setPeople(p.data || []);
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

  async function invite(e) {
    e.preventDefault();
    setInviting(true); setError(''); setInviteMsg('');
    const { error: err } = await supabase.rpc('invite_collaborator', { p_sermon: sermonId, p_email: email, p_role: role });
    setInviting(false);
    if (err) return setError(err.message);
    setInviteMsg(`${email} can now open this sermon from “Shared with me”.`);
    setEmail('');
    load();
  }

  async function changeRole(userId, next) {
    const { error: err } = await supabase.from('sermon_collaborators').update({ role: next }).eq('sermon_id', sermonId).eq('user_id', userId);
    if (err) setError(err.message); else load();
  }

  async function removePerson(userId) {
    const { error: err } = await supabase.from('sermon_collaborators').delete().eq('sermon_id', sermonId).eq('user_id', userId);
    if (err) setError(err.message); else load();
  }

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog card wide" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <h2 id="share-title" className="serif">Share this sermon</h2>
        {error && <p className="error" role="alert">{error}</p>}

        <section aria-labelledby="people-h" className="share-section">
          <h3 id="people-h" className="eyebrow">People</h3>
          <form onSubmit={invite} className="invite-form">
            <label className="field grow"><span className="sr-only">Email</span>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="associate@church.org" />
            </label>
            <label className="field"><span className="sr-only">Role</span>
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLES.map(([k, label, hint]) => <option key={k} value={k}>{label}: {hint}</option>)}
              </select>
            </label>
            <button className="btn primary" disabled={inviting}>{inviting ? 'Inviting…' : 'Invite'}</button>
          </form>
          {inviteMsg && <p className="muted small" role="status">{inviteMsg}</p>}
          <ul className="people-list">
            {people.map((p) => (
              <li key={p.user_id}>
                <span className="grow"><strong>{p.name || p.email || 'Collaborator'}</strong>{p.email && p.name && <span className="muted small"> {p.email}</span>}</span>
                <label className="field"><span className="sr-only">Role for {p.name || p.email}</span>
                  <select value={p.role} onChange={(e) => changeRole(p.user_id, e.target.value)}>
                    {ROLES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                  </select>
                </label>
                <button className="link-btn danger-text" onClick={() => removePerson(p.user_id)}>Remove</button>
              </li>
            ))}
            {people.length === 0 && <li className="muted small">Only you so far. Invite someone who already has a Sanctuary account.</li>}
          </ul>
        </section>

        <section aria-labelledby="link-h" className="share-section">
          <h3 id="link-h" className="eyebrow">Read-only link</h3>
          <p className="muted small">Anyone with the link can read this sermon. No account needed.</p>
          <div className="row gap wrap">
            <select value={expiry} onChange={(e) => setExpiry(e.target.value)} aria-label="Link expiry">
              {EXPIRY.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <button className="btn" onClick={create}>Create link</button>
          </div>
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
        </section>

        <div className="row end"><button className="btn" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
