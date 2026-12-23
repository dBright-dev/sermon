import { supabase } from './supabase.js';
import { sectionsFromTemplate } from './sermon.js';

const BLANK = { sections: [{ type: 'big_idea', title: 'Big Idea', prompt: 'What is the one thing the congregation should remember?' }] };

export async function createBlankSermon(userId) {
  const { data, error } = await supabase.from('sermons')
    .insert({ owner_id: userId, title: 'Untitled sermon', status: 'draft', content: { sections: sectionsFromTemplate(BLANK) } })
    .select('id').single();
  if (error) throw error;
  return data.id;
}
