import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';

/**
 * Live connection for one sermon.
 *  - presence: who else has it open, and which section they are in
 *  - change notifications: another tab or person saved, so the caller should fetch and merge
 *
 * The change notification carries no content on purpose. Large jsonb values can be left out of
 * realtime payloads, so the caller refetches the row instead of trusting the payload.
 */
export function useSermonRealtime({ sermonId, userId, name, clientId, onRemoteChange, onResync }) {
  const [peers, setPeers] = useState([]);
  const [status, setStatus] = useState('connecting'); // connecting | live | offline
  const channelRef = useRef(null);
  const handlers = useRef({ onRemoteChange, onResync });
  handlers.current = { onRemoteChange, onResync };
  const sectionRef = useRef(null);

  useEffect(() => {
    const channel = supabase.channel(`sermon:${sermonId}`, { config: { presence: { key: userId } } });
    let timer;
    let seenLive = false;

    channel
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sermons', filter: `id=eq.${sermonId}` }, (payload) => {
        if (payload.new?.last_client === clientId) return; // our own save
        clearTimeout(timer);
        timer = setTimeout(() => handlers.current.onRemoteChange(payload.new?.updated_by || null), 150);
      })
      .on('presence', { event: 'sync' }, () => {
        const people = Object.entries(channel.presenceState())
          .filter(([key]) => key !== userId)
          .map(([key, metas]) => ({
            user_id: key,
            name: metas[0]?.name || 'Someone',
            section: metas.map((m) => m.section).find(Boolean) || null,
          }));
        setPeers(people);
      })
      .subscribe(async (state) => {
        if (state === 'SUBSCRIBED') {
          setStatus('live');
          await channel.track({ name, section: sectionRef.current });
          // After a dropped connection, anything we missed has to be fetched.
          if (seenLive) handlers.current.onResync();
          seenLive = true;
        } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') {
          setStatus('offline');
        }
      });

    channelRef.current = channel;
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [sermonId, userId, name, clientId]);

  /** Tell others which section we are in (null when we leave it). */
  const setSection = useCallback((section) => {
    if (sectionRef.current === section) return;
    sectionRef.current = section;
    channelRef.current?.track({ name, section });
  }, [name]);

  return { peers, status, setSection };
}
