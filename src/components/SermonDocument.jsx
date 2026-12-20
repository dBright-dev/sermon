import { formatDate } from '../lib/sermon.js';

/** Render plain text where lines starting with "- " become bullets. */
function Body({ text }) {
  const blocks = [];
  let list = [];
  const flush = () => { if (list.length) { blocks.push({ list }); list = []; } };
  (text || '').split('\n').forEach((line) => {
    const m = line.match(/^\s*[-*•]\s+(.*)$/);
    if (m) list.push(m[1]);
    else { flush(); if (line.trim()) blocks.push({ p: line }); }
  });
  flush();
  return blocks.map((b, i) =>
    b.list ? <ul key={i}>{b.list.map((li, j) => <li key={j}>{li}</li>)}</ul> : <p key={i}>{b.p}</p>
  );
}

/** Read-only sermon rendering used by the print view and public share page. */
export default function SermonDocument({ sermon, variant = 'standard' }) {
  const meta = [formatDate(sermon.date), (sermon.scripture_refs || []).join(', ')].filter(Boolean).join(' · ');
  return (
    <article className={`doc ${variant}`}>
      <header>
        {meta && <div className="doc-meta">{meta}</div>}
        <h1 className="serif">{sermon.title}</h1>
      </header>
      {(sermon.content?.sections || []).map((s) => (
        <section key={s.id || s.title} className="doc-section">
          <h2 className="serif">{s.title}</h2>
          <Body text={s.body} />
        </section>
      ))}
      {(sermon.manuscript || '').trim() && variant !== 'pulpit' && (
        <section className="doc-section">
          <h2 className="serif">Manuscript</h2>
          <Body text={sermon.manuscript} />
        </section>
      )}
    </article>
  );
}
