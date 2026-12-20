import { createContext, useContext, useEffect, useMemo, useState } from 'react';

export const THEMES = [
  { id: 'sanctuary', label: 'Sanctuary' },
  { id: 'ember', label: 'Ink & Ember' },
  { id: 'dusk', label: 'Dusk Liturgy' },
];

const ThemeContext = createContext(null);
const read = (key, fallback) => {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
};

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => read('sanctuary-theme', 'sanctuary'));
  const [mode, setMode] = useState(() => read('sanctuary-mode', 'auto')); // auto | light | dark
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolved = mode === 'auto' ? (systemDark ? 'dark' : 'light') : mode;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.mode = resolved;
    try {
      localStorage.setItem('sanctuary-theme', theme);
      localStorage.setItem('sanctuary-mode', mode);
    } catch { /* storage unavailable: theme still applies for this session */ }
  }, [theme, mode, resolved]);

  const value = useMemo(() => ({ theme, mode, setTheme, setMode }), [theme, mode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
