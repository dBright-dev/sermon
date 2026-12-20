import { saveAs } from 'file-saver';
import { toMarkdown } from './sermon.js';

const safeName = (s) => (s || 'sermon').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'sermon';

function bodyParagraphs(text, { Paragraph, TextRun }) {
  return (text || '').split('\n').map((line) => {
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    if (bullet) return new Paragraph({ text: bullet[1], bullet: { level: 0 }, spacing: { after: 80 } });
    return new Paragraph({ children: [new TextRun(line)], spacing: { after: 120 } });
  });
}

export async function downloadDocx(sermon) {
  // Loaded on demand so the editor bundle stays small.
  const docx = await import('docx');
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = docx;
  const meta = [sermon.date, (sermon.scripture_refs || []).join(', ')].filter(Boolean).join(' · ');
  const children = [new Paragraph({ text: sermon.title, heading: HeadingLevel.TITLE })];
  if (meta) children.push(new Paragraph({ children: [new TextRun({ text: meta, italics: true })] }));

  for (const s of sermon.content?.sections || []) {
    children.push(new Paragraph({ text: s.title, heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 100 } }));
    children.push(...bodyParagraphs(s.body, docx));
  }
  if ((sermon.manuscript || '').trim()) {
    children.push(new Paragraph({ text: 'Manuscript', heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 100 } }));
    children.push(...bodyParagraphs(sermon.manuscript, docx));
  }

  const doc = new Document({ sections: [{ children }] });
  saveAs(await Packer.toBlob(doc), `${safeName(sermon.title)}.docx`);
}

export function downloadMarkdown(sermon) {
  const blob = new Blob([toMarkdown(sermon)], { type: 'text/markdown;charset=utf-8' });
  saveAs(blob, `${safeName(sermon.title)}.md`);
}
