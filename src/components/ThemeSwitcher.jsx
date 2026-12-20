import { THEMES, useTheme } from '../theme.jsx';

export default function ThemeSwitcher() {
  const { theme, mode, setTheme, setMode } = useTheme();
  return (
    <div className="theme-switcher">
      <label className="sr-only" htmlFor="theme-select">Theme</label>
      <select id="theme-select" value={theme} onChange={(e) => setTheme(e.target.value)}>
        {THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      <div className="segmented" role="group" aria-label="Color mode">
        {['auto', 'light', 'dark'].map((m) => (
          <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m[0].toUpperCase() + m.slice(1)}
          </button>
        ))}
      </div>
    </div>
  );
}
