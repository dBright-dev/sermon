import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase.js';

/** The signed-in person's team ({ id, name, role, member_count }), or null. `loading` is true until known. */
export function useMyOrg() {
  const [org, setOrg] = useState(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    const { data } = await supabase.rpc('my_org');
    setOrg(data || null);
    setLoading(false);
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { org, loading, reload };
}

export const ORG_ACCESS = [
  ['none', 'Only me and people I invite'],
  ['view', 'Team can view'],
  ['comment', 'Team can comment'],
  ['edit', 'Team can edit'],
];
