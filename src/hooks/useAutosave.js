import { useEffect, useRef, useState } from 'react';

/**
 * Debounced autosave. `value` is the whole editable state; `save` persists it.
 * The first non-null value is treated as the loaded baseline and is not saved.
 * Returns 'saved' | 'dirty' | 'saving' | 'error'.
 */
export function useAutosave(value, save, delay = 1200) {
  const [status, setStatus] = useState('saved');
  const baseline = useRef(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    if (value == null) return undefined;
    if (baseline.current === null) {
      baseline.current = value;
      return undefined;
    }
    if (value === baseline.current) return undefined;

    setStatus('dirty');
    const timer = setTimeout(async () => {
      setStatus('saving');
      try {
        await saveRef.current(value);
        baseline.current = value;
        setStatus('saved');
      } catch (err) {
        console.error('Autosave failed', err);
        setStatus('error');
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  // Warn before closing the tab with unsaved work.
  useEffect(() => {
    if (status !== 'dirty' && status !== 'error') return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  return status;
}
