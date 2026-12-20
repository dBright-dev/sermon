import { findScriptureRefs } from './scripture.js';

export const STATUSES = ['idea', 'draft', 'ready', 'delivered', 'archived'];

export const SECTION_TYPES = [
  { type: 'big_idea', title: 'Big Idea', prompt: 'What is the one thing the congregation should remember?' },
  { type: 'intro', title: 'Introduction', prompt: 'What opens the door to this message?' },
  { type: 'point', title: 'Main Point', prompt: 'What does the text say, and why does it matter?' },
  { type: 'illustration', title: 'Illustration', prompt: 'What story or image makes this land?' },
  { type: 'application', title: 'Application', prompt: 'What should we believe, do, or stop doing?' },
  { type: 'conclusion', title: 'Conclusion', prompt: 'Restate the big idea and land the plane.' },
  { type: 'response', title: 'Altar Call / Response', prompt: 'How will you invite people to respond?' },
];

export const uid = () => Math.random().toString(36).slice(2, 10);

export function sectionsFromTemplate(structure) {
  return (structure?.sections || []).map((s) => ({
    id: uid(),
    type: s.type,
    title: s.title,
    prompt: s.prompt || '',
    body: '',
  }));
}

export function newSection(type) {
  const t = SECTION_TYPES.find((x) => x.type === type) || SECTION_TYPES[2];
  return { id: uid(), type: t.type, title: t.title, prompt: t.prompt, body: '' };
}

/** Keep headings and prompts, drop the written content. */
export function structureFromSermon(sermon) {
  return {
    sections: (sermon.content?.sections || []).map(({ type, title, prompt }) => ({ type, title, prompt })),
  };
}

export function fullText(sermon) {
  const outline = (sermon.content?.sections || []).map((s) => `${s.title}\n${s.body}`).join('\n');
  return `${sermon.title}\n${outline}\n${sermon.manuscript || ''}`;
}

export function deriveScriptureRefs(sermon) {
  return findScriptureRefs(fullText(sermon));
}

const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** Manuscript words when a manuscript exists, otherwise outline words. */
export function wordCount(sermon) {
  const ms = sermon.manuscript || '';
  if (ms.trim()) return words(ms);
  return (sermon.content?.sections || []).reduce((n, s) => n + words(s.body || ''), 0);
}

export const speakingMinutes = (wc, wpm = 140) => Math.max(0, Math.round(wc / wpm));

export function toMarkdown(sermon) {
  const lines = [`# ${sermon.title}`, ''];
  const meta = [sermon.date, (sermon.scripture_refs || []).join(', ')].filter(Boolean).join(' · ');
  if (meta) lines.push(`*${meta}*`, '');
  for (const s of sermon.content?.sections || []) {
    lines.push(`## ${s.title}`, '', s.body || '', '');
  }
  if ((sermon.manuscript || '').trim()) lines.push('## Manuscript', '', sermon.manuscript, '');
  return lines.join('\n');
}

export function formatDate(d) {
  if (!d) return '';
  return new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
