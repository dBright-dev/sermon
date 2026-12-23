import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { useMyOrg } from '../lib/useMyOrg.js';
import { formatDate } from '../lib/sermon.js';
import { typeLabel } from '../lib/files.js';
import { sendInviteEmail } from '../lib/notify.js';

const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', member: 'Member' };
const ACCESS_LABEL = { view: 'Can view', comment: 'Can comment', edit: 'Can edit' };

export default function TeamPage() {
  const { org, loading, reload } = useMyOrg();
  if (loading) return <div className="page muted">Loading…</div>;
  return org ? <TeamHome org={org} reload={reload} /> : <NoTeam reload={reload} />;
}

function NoTeam({ reload }) {
  const [name, setName] = useState('');
  const [invites, setInvites] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadInvites = useCallback(async () => {
    const { data } = await supabase.rpc('my_invites');
    setInvites(data || []);
  }, []);
  useEffect(() => { loadInvites(); }, [loadInvites]);

  async function create(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const { error: err } = await supabase.rpc('create_org', { p_name: name });
    setBusy(false);
    if (err) return setError(err.message);
    reload();
  }
  async function respond(id, accept) {
    setError('');
    const { error: err } = await supabase.rpc(accept ? 'accept_invite' : 'decline_invite', { p_invite: id });
    if (err) return setError(err.message);
    if (accept) reload(); else loadInvites();
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="serif">Team</h1>
          <p className="muted">Bring your church staff together to share sermons, files and templates.</p>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      {invites.length > 0 && (
        <section className="card team-card" aria-labelledby="inv-h">
          <h2 id="inv-h" className="serif">You have been invited</h2>
          <ul className="team-list">
            {invites.map((i) => (
              <li key={i.id}>
                <div className="grow">
                  <strong>{i.org_name}</strong>
                  <span className="muted small"> as {i.role}{i.invited_by_name ? `, invited by ${i.invited_by_name}` : ''}</span>
                </div>
                <button className="btn primary small-btn" onClick={() => respond(i.id, true)}>Join</button>
                <button className="btn small-btn" onClick={() => respond(i.id, false)}>Decline</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card team-card" aria-labelledby="new-h">
        <h2 id="new-h" className="serif">Start a team</h2>
        <p className="muted">You become the owner. You can invite people by email and choose what each sermon shares with the team.</p>
        <form onSubmit={create} className="row gap wrap">
          <label className="field grow"><span className="sr-only">Team name</span>
            <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Grace Community Church" />
          </label>
          <button className="btn primary" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create team'}</button>
        </form>
      </section>
    </div>
  );
}

function TeamHome({ org, reload }) {
  const { session } = useAuth();
  const me = session.user.id;
  const isAdmin = org.role === 'owner' || org.role === 'admin';
  const isOwner = org.role === 'owner';
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [shared, setShared] = useState({ sermons: [], files: [], templates: [] });
  const [name, setName] = useState(org.name);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('member');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const flash = (m) => { setNotice(m); setTimeout(() => setNotice(''), 3000); };
  const rpc = async (fn, args, done) => {
    setError('');
    const { error: err } = await supabase.rpc(fn, args);
    if (err) { setError(err.message); return false; }
    if (done) flash(done);
    return true;
  };

  const load = useCallback(async () => {
    const [m, i, s, f, t] = await Promise.all([
      supabase.rpc('list_org_members', { p_org: org.id }),
      isAdmin ? supabase.rpc('list_org_invites', { p_org: org.id }) : Promise.resolve({ data: [] }),
      supabase.from('sermons').select('id,title,status,updated_at,owner_id,org_access').eq('org_id', org.id).neq('org_access', 'none').order('updated_at', { ascending: false }),
      supabase.from('files').select('id,title,extension,owner_id,updated_at').eq('org_id', org.id).order('updated_at', { ascending: false }),
      supabase.from('templates').select('id,name,owner_id').eq('org_id', org.id).order('name'),
    ]);
    if (m.error) setError(m.error.message);
    setMembers(m.data || []);
    setInvites(i.data || []);
    setShared({ sermons: s.data || [], files: f.data || [], templates: t.data || [] });
  }, [org.id, isAdmin]);
  useEffect(() => { load(); }, [load]);

  const names = useMemo(() => Object.fromEntries(members.map((m) => [m.user_id, m.name])), [members]);
  const by = (id) => (id === me ? 'You' : names[id] || 'Former member');

  async function rename(e) {
    e.preventDefault();
    if (name.trim() === org.name) return;
    if (await rpc('rename_org', { p_org: org.id, p_name: name }, 'Team renamed')) reload();
  }
  async function invite(e) {
    e.preventDefault();
    setBusy(true);
    const ok = await rpc('invite_to_org', { p_org: org.id, p_email: email, p_role: role });
    setBusy(false);
    if (ok) {
      const sent = await sendInviteEmail({ kind: 'team', email });
      flash(sent ? `Invitation emailed to ${email.trim().toLowerCase()}.` : `Invited ${email.trim().toLowerCase()}. We could not email them, so tell them to sign in with that address and open Team.`);
      setEmail(''); load();
    }
  }
  async function revoke(id) { if (await rpc('revoke_invite', { p_invite: id })) load(); }
  async function changeRole(m, next) { if (await rpc('set_member_role', { p_org: org.id, p_user: m.user_id, p_role: next })) load(); }
  async function remove(m) {
    if (!window.confirm(`Remove ${m.name} from the team? Their sermons, files and templates stay theirs but stop being shared.`)) return;
    if (await rpc('remove_member', { p_org: org.id, p_user: m.user_id }, `${m.name} removed`)) { reload(); load(); }
  }
  async function makeOwner(m) {
    if (!window.confirm(`Make ${m.name} the owner? You will become an admin.`)) return;
    if (await rpc('transfer_ownership', { p_org: org.id, p_user: m.user_id }, 'Ownership transferred')) reload();
  }
  async function leave() {
    if (!window.confirm('Leave this team? Everything you shared with it becomes private again.')) return;
    if (await rpc('leave_org', {})) reload();
  }
  async function deleteTeam() {
    const typed = window.prompt(`This ends the team for everyone. Nobody's sermons or files are deleted; they just stop being shared.\n\nType the team name to confirm: ${org.name}`);
    if (typed === null) return;
    if (typed.trim() !== org.name) return setError('The name did not match, so nothing was deleted.');
    if (await rpc('delete_org', { p_org: org.id })) reload();
  }

  const canRemove = (m) => m.user_id !== me && m.role !== 'owner' && (isOwner || (isAdmin && m.role === 'member'));

  return (
    <div className="page team-page">
      <header className="page-head">
        <div>
          <h1 className="serif">{org.name}</h1>
          <p className="muted"><span className={`role-badge ${org.role}`}>{ROLE_LABEL[org.role]}</span> {members.length} {members.length === 1 ? 'person' : 'people'}</p>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="toast" role="status">{notice}</p>}

      <section className="card team-card" aria-labelledby="shared-h">
        <h2 id="shared-h" className="serif">Shared with the team</h2>
        {shared.sermons.length + shared.files.length + shared.templates.length === 0 && (
          <p className="muted">Nothing is shared yet. Open a sermon and choose Share to give the team access, or share a file or template from its page.</p>
        )}
        {shared.sermons.length > 0 && (
          <>
            <h3 className="eyebrow">Sermons</h3>
            <ul className="team-list">
              {shared.sermons.map((s) => (
                <li key={s.id}>
                  <Link className="grow" to={`/sermons/${s.id}`}><strong>{s.title}</strong></Link>
                  <span className="muted small">{by(s.owner_id)} · {ACCESS_LABEL[s.org_access]} · {formatDate(s.updated_at.slice(0, 10))}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {shared.files.length > 0 && (
          <>
            <h3 className="eyebrow">Files</h3>
            <ul className="team-list">
              {shared.files.map((f) => (
                <li key={f.id}>
                  <Link className="grow" to={`/files/${f.id}`}><strong>{f.title}</strong></Link>
                  <span className="muted small">{by(f.owner_id)} · {typeLabel(f.extension)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {shared.templates.length > 0 && (
          <>
            <h3 className="eyebrow">Templates</h3>
            <ul className="team-list">
              {shared.templates.map((t) => (
                <li key={t.id}>
                  <Link className="grow" to="/templates"><strong>{t.name}</strong></Link>
                  <span className="muted small">{by(t.owner_id)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card team-card" aria-labelledby="members-h">
        <h2 id="members-h" className="serif">People</h2>
        <ul className="team-list">
          {members.map((m) => (
            <li key={m.user_id}>
              <div className="grow">
                <strong>{m.name}{m.user_id === me ? ' (you)' : ''}</strong>
                {m.email && <span className="muted small"> {m.email}</span>}
              </div>
              {isOwner && m.user_id !== me && m.role !== 'owner' ? (
                <label className="field"><span className="sr-only">Role for {m.name}</span>
                  <select value={m.role} onChange={(e) => changeRole(m, e.target.value)}>
                    <option value="admin">Admin</option>
                    <option value="member">Member</option>
                  </select>
                </label>
              ) : <span className={`role-badge ${m.role}`}>{ROLE_LABEL[m.role]}</span>}
              {isOwner && m.user_id !== me && <button className="btn small-btn" onClick={() => makeOwner(m)}>Make owner</button>}
              {canRemove(m) && <button className="btn small-btn" onClick={() => remove(m)} aria-label={`Remove ${m.name}`}>Remove</button>}
            </li>
          ))}
        </ul>
      </section>

      {isAdmin && (
        <section className="card team-card" aria-labelledby="invite-h">
          <h2 id="invite-h" className="serif">Invite people</h2>
          <form onSubmit={invite} className="row gap wrap">
            <label className="field grow"><span className="sr-only">Email</span>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="associate@church.org" />
            </label>
            <label className="field"><span className="sr-only">Role</span>
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="member">Member</option>
                {isOwner && <option value="admin">Admin</option>}
              </select>
            </label>
            <button className="btn primary" disabled={busy}>{busy ? 'Inviting…' : 'Invite'}</button>
          </form>
          <p className="muted small">Members can share their own work with the team. Admins can also invite and remove members and manage team templates.</p>
          {invites.length > 0 && (
            <>
              <h3 className="eyebrow">Waiting to join</h3>
              <ul className="team-list">
                {invites.map((i) => (
                  <li key={i.id}>
                    <span className="grow">{i.email} <span className="muted small">as {i.role}</span></span>
                    <button className="btn small-btn" onClick={() => revoke(i.id)} aria-label={`Revoke invite for ${i.email}`}>Revoke</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {isAdmin && (
        <section className="card team-card" aria-labelledby="name-h">
          <h2 id="name-h" className="serif">Team name</h2>
          <form onSubmit={rename} className="row gap wrap">
            <label className="field grow"><span className="sr-only">Team name</span>
              <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <button className="btn" disabled={!name.trim() || name.trim() === org.name}>Rename</button>
          </form>
        </section>
      )}

      <section className="card team-card danger-zone" aria-labelledby="leave-h">
        <h2 id="leave-h" className="serif">{isOwner ? 'End the team' : 'Leave the team'}</h2>
        {isOwner ? (
          <>
            <p className="muted">Everything stays with whoever made it; nothing is deleted. To leave without ending the team, make someone else the owner first.</p>
            <button className="btn" onClick={deleteTeam}>Delete team</button>
          </>
        ) : (
          <>
            <p className="muted">What you shared with the team becomes private again.</p>
            <button className="btn" onClick={leave}>Leave team</button>
          </>
        )}
      </section>
    </div>
  );
}
