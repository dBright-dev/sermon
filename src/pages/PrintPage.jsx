import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import SermonDocument from '../components/SermonDocument.jsx';
import { deriveScriptureRefs } from '../lib/sermon.js';

/** Clean paper layout. "Pulpit" style uses large type and a page break per section. */
export default function PrintPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const variant = params.get('style') === 'pulpit' ? 'pulpit' : 'standard';
  const [sermon, setSermon] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase.from('sermons').select('*').eq('id', id).single().then(({ data, error: err }) => {
      if (err) setError(err.message);
      else setSermon({ ...data, scripture_refs: deriveScriptureRefs(data) });
    });
  }, [id]);

  if (error) return <p className="error">{error}</p>;
  if (!sermon) return <p className="muted" style={{ padding: 24 }}>Loading…</p>;

  return (
    <div className="print-page">
      <div className="print-toolbar no-print">
        <span className="muted">{variant === 'pulpit' ? 'Pulpit notes' : 'Print view'}. Choose “Save as PDF” as the destination.</span>
        <button className="btn primary" onClick={() => window.print()}>Print / Save PDF</button>
      </div>
      <SermonDocument sermon={sermon} variant={variant} />
    </div>
  );
}
