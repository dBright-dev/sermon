import { supabase } from './supabase.js';

export const STEPS = [
  ['first_sermon', 'Write your first sermon', 'Start from a template or a blank page.'],
  ['template', 'Try a template', 'Templates ask the questions that shape a sermon.'],
  ['upload', 'Upload an old file', 'Bring in notes, slides or a Word document.'],
  ['share', 'Share with someone', 'A read-only link or an invitation.'],
  ['export', 'Export a sermon', 'Word, Markdown or print.'],
];

/** Record that a first-time step has been done. Never blocks or throws: this is only a checklist. */
export async function markStep(userId, key) {
  try {
    const { data } = await supabase.from('profiles').select('onboarding').eq('id', userId).single();
    const current = data?.onboarding || {};
    if (current[key]) return;
    await supabase.from('profiles').update({ onboarding: { ...current, [key]: true } }).eq('id', userId);
  } catch { /* ignore */ }
}
