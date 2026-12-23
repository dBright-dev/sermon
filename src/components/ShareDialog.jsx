import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { ORG_ACCESS, useMyOrg } from '../lib/useMyOrg.js';
import ShareLinks from './ShareLinks.jsx';
import { sendInviteEmail } from '../lib/notify.js';
import { useAuth } from '../auth.jsx';
import { markStep } from '../lib/onboarding.js';

export const ROLES = [
  ['editor', 'Editor', 'Can edit and comment'],
  ['commenter', 'Commenter', 'Can read and comment'],
  ['viewer', 'Viewer', 'Can read only'],
];

export default function ShareDialog({ sermonId, onClose }) {
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [inviting, setInviting] = useState(false);
  const [inviteMsg, setInviteMsg] = useState('');
  const { org } = useMyOrg();
  const { session } = useAuth();
  const [access, setAccess] = useState(null);

  useEffect(() => {
    supabase.from('sermons').select('org_id,org_access').eq('id', sermonId).single()
      .then(({ data }) => setAccess(data?.org_id ? data.org_access : 'none'));
  }, [sermonId]);

  async function changeAccess(value) {
    const before = access;
    setAccess(value);
    const changes = value === 'none' ? { org_id: null, org_access: 'none' } : { org_id: org.id, org_access: value };
    const { error: err } = await supabase.from('sermons').update(changes).eq('id', sermonId);
    if (err) { setAccess(before); setError(err.message); }
  }

  const load = useCallback(async () => {
    const p = await supabase.rpc('list_collaborators', { p_sermon: sermonId });
    if (!p.error) setPeople(p.data || []);
  }, [sermonId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function invite(e) {
    e.preventDefault();
    setInviting(true); setError(''); setInviteMsg('');
    const { error: err } = await supabase.rpc('invite_collaborator', { p_sermon: sermonId, p_email: email, p_role: role });
    setInviting(false);
    if (err) return setError(err.message);
    markStep(session.user.id, 'share');
    const sent = await sendInviteEmail({ kind: 'sermon', sermon_id: sermonId, email });
    setInviteMsg(sent ? `We emailed ${email}. They can open this sermon from “Shared with me”.` : `${email} can open this sermon from “Shared with me” after signing in with that email. We could not email them, so please tell them.`);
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

        {org && access !== null && (
          <section aria-labelledby="team-h" className="share-section">
            <h3 id="team-h" className="eyebrow">{org.name}</h3>
            <label className="field"><span className="sr-only">Team access</span>
              <select value={access} onChange={(e) => changeAccess(e.target.value)}>
                {ORG_ACCESS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            <p className="muted small">Everyone on the team gets this level. A person you invite below keeps the role you gave them.</p>
          </section>
        )}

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

        <ShareLinks table="share_links" fk="sermon_id" fkValue={sermonId} passwordRpc="set_link_password" path="/s/"
          heading="Read-only link" blurb="Anyone with the link can read this sermon. No account needed." onError={setError} />

        <div className="row end"><button className="btn" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
