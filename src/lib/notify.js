import { supabase } from './supabase.js';

/** Emails an invitation. Never throws: the invite is already saved, so a failure only changes the message shown. */
export async function sendInviteEmail(payload) {
  try {
    const { data, error } = await supabase.functions.invoke('send-invite-email', { body: payload });
    return !error && !!data?.sent;
  } catch {
    return false;
  }
}
