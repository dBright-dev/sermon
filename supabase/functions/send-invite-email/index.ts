// Emails people who are invited to a team or a sermon.
// Deploy: supabase functions deploy send-invite-email
// Secrets: RESEND_API_KEY, FROM_EMAIL (for example "Sanctuary <invites@yourchurch.org>"), APP_URL
// The caller's own sign-in is used to check that the invite really exists and that they are allowed
// to make it, so this function cannot be used to send mail to arbitrary addresses.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const me = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: user } = await me.auth.getUser();
  if (!user?.user) return json({ error: 'Sign in first' }, 401);

  let body: { kind?: string; email?: string; sermon_id?: string };
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
  if (!email) return json({ error: 'Email required' }, 400);

  const inviter = user.user.user_metadata?.name || user.user.email?.split('@')[0] || 'Someone';
  const appUrl = Deno.env.get('APP_URL') ?? '';
  let subject = ''; let what = '';

  if (body.kind === 'team') {
    const { data: invites, error } = await me.rpc('list_org_invites', { p_org: (await me.rpc('my_org')).data?.id });
    const org = (await me.rpc('my_org')).data;
    if (error || !org || !invites?.some((i: { email: string }) => i.email === email)) return json({ error: 'No such invite' }, 403);
    const role = invites.find((i: { email: string }) => i.email === email).role;
    subject = `${inviter} invited you to ${org.name} on Sanctuary`;
    what = `join <strong>${esc(org.name)}</strong> as ${esc(role)}`;
  } else if (body.kind === 'sermon' && body.sermon_id) {
    const { data: people, error } = await me.rpc('list_collaborators', { p_sermon: body.sermon_id });
    const person = people?.find((p: { email?: string }) => p.email?.toLowerCase() === email);
    if (error || !person) return json({ error: 'No such invite' }, 403);
    const { data: sermon } = await me.from('sermons').select('title').eq('id', body.sermon_id).single();
    subject = `${inviter} shared a sermon with you`;
    what = `open <strong>${esc(sermon?.title ?? 'a sermon')}</strong> (${esc(person.role)})`;
  } else {
    return json({ error: 'Unknown invite type' }, 400);
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: Deno.env.get('FROM_EMAIL'), to: [email], subject,
      html: `<p>${esc(inviter)} invited you to ${what}.</p><p><a href="${esc(appUrl)}">Open Sanctuary</a> and sign in with this email address (${esc(email)}).</p>`,
      text: `${inviter} invited you. Open ${appUrl} and sign in with ${email}.`,
    }),
  });
  if (!res.ok) return json({ error: 'Email provider refused the message' }, 502);
  return json({ sent: true });
});
