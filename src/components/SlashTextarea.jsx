import { useMemo, useRef, useState } from 'react';
import AutoTextarea from './AutoTextarea.jsx';
import { SECTION_TYPES } from '../lib/sermon.js';
import { fuzzyScore } from '../lib/fuzzy.js';

const TOKEN = /(^|\s)(\/[a-z]*)$/i;

/** A section body that opens a command menu when you type "/" at the start of a word. */
export default function SlashTextarea({ value, onValueChange, onAddSection, onComment, readOnly, id, ...rest }) {
  const ref = useRef(null);
  const [menu, setMenu] = useState(null); // { token, start, index }

  const commands = useMemo(() => [
    { id: 'scripture', label: 'Scripture reference', hint: 'Asks which passage', insert: () => { const r = window.prompt('Which passage? For example John 3:16'); return r ? `${r.trim()} ` : null; } },
    { id: 'bullet', label: 'Bullet', hint: '- ', insert: () => '- ' },
    { id: 'quote', label: 'Quote', hint: '> ', insert: () => '> ' },
    { id: 'illustration', label: 'Illustration', hint: 'Starts a line', insert: () => 'Illustration: ' },
    { id: 'application', label: 'Application', hint: 'Starts a line', insert: () => 'Application: ' },
    ...SECTION_TYPES.map((t) => ({ id: `section-${t.type}`, label: `New section: ${t.title}`, hint: 'Below this one', insert: () => { onAddSection(t.type); return ''; } })),
    { id: 'comment', label: 'Comment on this section', hint: 'Opens comments', insert: () => { onComment(); return ''; } },
  ], [onAddSection, onComment]);

  // A word of the label must start with what was typed; if nothing does, fall back to loose matching.
  const matches = (() => {
    if (!menu) return [];
    const q = menu.token.slice(1).toLowerCase();
    const starts = commands.filter((c) => !q || c.label.toLowerCase().split(/[\s:]+/).some((w) => w.startsWith(q)));
    if (starts.length) return starts;
    return commands.filter((c) => fuzzyScore(q, c.label) > 0).sort((x, y) => fuzzyScore(q, y.label) - fuzzyScore(q, x.label));
  })();

  const detect = (el) => {
    if (readOnly) return setMenu(null);
    const caret = el.selectionStart;
    const m = TOKEN.exec(el.value.slice(0, caret));
    if (!m) return setMenu(null);
    setMenu((old) => ({ token: m[2], start: caret - m[2].length, index: old && old.token === m[2] ? old.index : 0 }));
  };

  const choose = (cmd) => {
    const el = ref.current;
    if (!cmd || !el) return;
    const end = el.selectionStart;
    const text = cmd.insert();
    setMenu(null);
    if (text === null) return; // cancelled
    const next = value.slice(0, menu.start) + text + value.slice(end);
    onValueChange(next);
    const caret = menu.start + text.length;
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(caret, caret); });
  };

  const onKeyDown = (e) => {
    if (!menu || matches.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setMenu({ ...menu, index: (menu.index + 1) % matches.length }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setMenu({ ...menu, index: (menu.index - 1 + matches.length) % matches.length }); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(matches[menu.index]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenu(null); }
  };

  const listId = `${id}-slash`;
  return (
    <div className="slash-wrap">
      <AutoTextarea
        {...rest} inputRef={ref} value={value} readOnly={readOnly}
        role="combobox" aria-expanded={!!menu && matches.length > 0} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={menu && matches[menu.index] ? `${id}-opt-${menu.index}` : undefined}
        onChange={(e) => { onValueChange(e.target.value); detect(e.target); }}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => { if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) detect(e.target); }}
        onClick={(e) => detect(e.target)}
        onBlur={(e) => { setMenu(null); rest.onBlur?.(e); }}
      />
      {menu && matches.length > 0 && (
        <ul id={listId} role="listbox" className="slash-menu" aria-label="Insert">
          {matches.slice(0, 7).map((c, i) => (
            <li key={c.id} id={`${id}-opt-${i}`} role="option" aria-selected={i === menu.index} className={i === menu.index ? 'on' : ''}
              onMouseDown={(e) => { e.preventDefault(); choose(c); }} onMouseMove={() => setMenu({ ...menu, index: i })}>
              <span>{c.label}</span><span className="muted small">{c.hint}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
