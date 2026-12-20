import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(url && key);

// A placeholder URL keeps the app rendering a setup screen instead of crashing.
export const supabase = createClient(url || 'https://placeholder.supabase.co', key || 'placeholder');
