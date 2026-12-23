import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { useMyOrg } from '../lib/useMyOrg.js';
import { markStep } from '../lib/onboarding.js';
import { sectionsFromTemplate } from '../lib/sermon.js';

const BLANK = {
  id: 'blank',
  name: 'Blank sermon',
  description: 'Start with just a Big Idea and build from there.',
  is_system: true,
  structure: { sections: [{ type: 'big_idea', title: 'Big Idea', prompt: 'What is the one thing the congregation should remember?' }] },
};

export default function TemplatesPage() {
  const { session } = useAuth();
  const { org } = useMyOrg();
  const navigate = useNavigate();
  const [templates, setTemplates] = useState([]);
  const [favs, setFavs] = useState(new Set());
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const [t, f] = await Promise.all([
        supabase.from('templates').select('*').order('is_system', { ascending: false }).order('name'),
        supabase.from('favorites').select('template_id'),
      ]);
      if (t.error) return setError(t.error.message);
      setTemplates([BLANK, ...t.data]);
      setSelected(t.data[0] || BLANK);
      setFavs(new Set((f.data || []).map((x) => x.template_id)));
    })();
  }, []);

  async function useTemplate(tpl) {
    const { data, error: err } = await supabase
      .from('sermons')
      .insert({
        owner_id: session.user.id,
        title: 'Untitled sermon',
        status: 'draft',
        content: { sections: sectionsFromTemplate(tpl.structure) },
      })
      .select('id')
      .single();
    if (err) return setError(err.message);
    markStep(session.user.id, 'template'); markStep(session.user.id, 'first_sermon');
    navigate(`/sermons/${data.id}`);
  }

  async function toggleFav(tpl) {
    if (tpl.id === 'blank') return;
    const next = new Set(favs);
    if (next.has(tpl.id)) {
      next.delete(tpl.id);
      await supabase.from('favorites').delete().eq('template_id', tpl.id).eq('user_id', session.user.id);
    } else {
      next.add(tpl.id);
      await supabase.from('favorites').insert({ template_id: tpl.id, user_id: session.user.id });
    }
    setFavs(next);
  }

  async function toggleTeam(tpl) {
    const org_id = tpl.org_id ? null : org.id;
    const { error: err } = await supabase.from('templates').update({ org_id }).eq('id', tpl.id);
    if (err) return setError(err.message);
    const next = { ...tpl, org_id };
    setTemplates((list) => list.map((x) => (x.id === tpl.id ? next : x)));
    setSelected(next);
  }

  async function removeTemplate(tpl) {
    if (!window.confirm(`Delete template “${tpl.name}”?`)) return;
    const { error: err } = await supabase.from('templates').delete().eq('id', tpl.id);
    if (err) return setError(err.message);
    setTemplates((list) => list.filter((t) => t.id !== tpl.id));
    setSelected(BLANK);
  }

  const visible = templates.filter((t) =>
    filter === 'all' ? true : filter === 'favorites' ? favs.has(t.id) : filter === 'mine' ? t.owner_id === session.user.id : filter === 'team' ? !!t.org_id : t.is_system
  );

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="serif">Templates</h1>
          <p className="muted">Start from a structure that coaches you through each section.</p>
        </div>
      </header>

      <div className="pills" role="group" aria-label="Filter templates">
        {[['all', 'All'], ['system', 'System'], ['mine', 'Mine'], ...(org ? [['team', org.name]] : []), ['favorites', 'Favorites']].map(([k, label]) => (
          <button key={k} className={`pill${filter === k ? ' active' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="split">
        <div className="grid small-cols">
          {visible.map((t) => (
            <div key={t.id} className={`card tpl${selected?.id === t.id ? ' selected' : ''}`}>
              <button className="tpl-main" onClick={() => setSelected(t)} aria-pressed={selected?.id === t.id}>
                <span className="eyebrow">{t.is_system ? 'System' : 'Mine'} · {t.structure.sections.length} {t.structure.sections.length === 1 ? 'section' : 'sections'}</span>
                <span className="serif tpl-name">{t.name}</span>
                <span className="muted small">{t.description}</span>
              </button>
              {t.id !== 'blank' && (
                <button className="star" onClick={() => toggleFav(t)} aria-label={favs.has(t.id) ? 'Remove favorite' : 'Add favorite'} aria-pressed={favs.has(t.id)}>
                  {favs.has(t.id) ? '★' : '☆'}
                </button>
              )}
            </div>
          ))}
        </div>

        {selected && (
          <aside className="card preview" aria-label="Template preview">
            <div className="eyebrow">Preview</div>
            <h2 className="serif">{selected.name}</h2>
            <p className="muted">{selected.description}</p>
            <ol className="prompt-list">
              {selected.structure.sections.map((s, i) => (
                <li key={i}>
                  <strong>{s.title}</strong>
                  {s.prompt && <em className="muted">{s.prompt}</em>}
                </li>
              ))}
            </ol>
            <div className="row gap">
              <button className="btn primary grow" onClick={() => useTemplate(selected)}>Use template</button>
              {selected.owner_id === session.user.id && org && (
                <button className="btn" onClick={() => toggleTeam(selected)}>{selected.org_id ? 'Stop sharing' : 'Share with team'}</button>
              )}
              {(selected.owner_id === session.user.id || (selected.org_id && ['owner', 'admin'].includes(org?.role))) && !selected.is_system && (
                <button className="btn" onClick={() => removeTemplate(selected)}>Delete</button>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
