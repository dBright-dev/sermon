import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { STEPS } from '../lib/onboarding.js';
import { sectionsFromTemplate } from '../lib/sermon.js';

const SAMPLE = [
  { type: 'big_idea', title: 'Big Idea', prompt: '', body: 'God keeps his promises, even when we cannot see how.' },
  { type: 'intro', title: 'Opening', prompt: '', body: 'Start with a story from this week. Then name the question the passage answers.' },
  { type: 'point', title: 'Main Point', prompt: '', body: '- What the text says\n- Why it matters\n\nRomans 8:28 gives the turn in the passage.' },
  { type: 'application', title: 'Application', prompt: '', body: 'Application: Choose one promise to hold on to this week.' },
];

export default function OnboardingCard({ userId, sermonCount }) {
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [p, f, l] = await Promise.all([
        supabase.from('profiles').select('onboarding').eq('id', userId).single(),
        supabase.from('files').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
        supabase.from('sermons').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
      ]);
      const saved = p.data?.onboarding || {};
      // People who already did something before this checklist existed start with it ticked.
      const next = { ...saved, first_sermon: saved.first_sermon || (l.count || 0) > 0, upload: saved.upload || (f.count || 0) > 0 };
      setState(next);
    })();
  }, [userId, sermonCount]);

  async function save(next) {
    setState(next);
    await supabase.from('profiles').update({ onboarding: next }).eq('id', userId);
  }

  async function sample() {
    setBusy(true);
    const { data, error } = await supabase.from('sermons').insert({
      owner_id: userId, title: 'Sample: Hope in the waiting', status: 'draft', tags: ['sample'],
      content: { sections: sectionsFromTemplate({ sections: SAMPLE }).map((s, i) => ({ ...s, body: SAMPLE[i].body })) },
    }).select('id').single();
    setBusy(false);
    if (!error) { await save({ ...state, first_sermon: true }); navigate(`/sermons/${data.id}`); }
  }

  if (!state || state.dismissed) return null;
  const done = STEPS.filter(([k]) => state[k]).length;
  if (done === STEPS.length) return null;

  return (
    <section className="card onboarding" aria-labelledby="ob-h">
      <div className="row between">
        <h2 id="ob-h" className="serif">Getting started <span className="muted small">{done} of {STEPS.length}</span></h2>
        <button className="link-btn" onClick={() => save({ ...state, dismissed: true })}>Hide</button>
      </div>
      <div className="ob-bar" role="progressbar" aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={done} aria-label="Setup progress"><i style={{ width: `${(done / STEPS.length) * 100}%` }} /></div>
      <ul className="ob-list">
        {STEPS.map(([key, title, hint]) => (
          <li key={key} className={state[key] ? 'done' : ''}>
            <span className="ob-check" aria-hidden="true">{state[key] ? '✓' : ''}</span>
            <span><strong>{title}</strong><span className="muted small"> {hint}</span></span>
            <span className="sr-only">{state[key] ? 'Done' : 'Not done yet'}</span>
          </li>
        ))}
      </ul>
      {sermonCount === 0 && <button className="btn" onClick={sample} disabled={busy}>{busy ? 'Creating…' : 'Open a sample sermon'}</button>}
    </section>
  );
}
