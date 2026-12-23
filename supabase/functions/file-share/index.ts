// Public file download links. Deploy with: supabase functions deploy file-share --no-verify-jwt
// The page at /f/:token calls this. It checks the token, expiry and password in the database
// (resolve_file_share, which only the service role may run) and then signs a short-lived URL.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body: { token?: string; password?: string | null };
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const token = typeof body.token === 'string' ? body.token.slice(0, 64) : '';
  const password = typeof body.password === 'string' ? body.password.slice(0, 128) : null;
  if (!token) return json(null);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data, error } = await admin.rpc('resolve_file_share', { p_token: token, p_password: password });
  if (error) return json({ error: 'Something went wrong' }, 500);
  if (!data) return json(null);
  if (data.locked) return json({ locked: true, wrong: !!data.wrong });

  const { data: signed, error: signErr } = await admin.storage
    .from('sermon-files').createSignedUrl(data.storage_path, 300, { download: data.original_name });
  if (signErr || !signed) return json({ error: 'File unavailable' }, 404);

  return json({
    title: data.title, description: data.description, extension: data.extension,
    size_bytes: data.size_bytes, original_name: data.original_name, url: signed.signedUrl,
  });
});
