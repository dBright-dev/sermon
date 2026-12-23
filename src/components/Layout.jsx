import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import { useTheme } from '../theme.jsx';
import ThemeSwitcher from './ThemeSwitcher.jsx';
import CommandPalette, { ShortcutsDialog } from './CommandPalette.jsx';
import { createBlankSermon } from '../lib/newSermon.js';
import { markStep } from '../lib/onboarding.js';

export function Logo() {
  return (
    <span className="logo">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3v18M7 8h10M5 21h14" />
      </svg>
      <span className="serif">Sanctuary</span>
    </span>
  );
}

const FocusContext = createContext({ focus: false, setFocus: () => {} });
export const useFocus = () => useContext(FocusContext);
const isTyping = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

export default function Layout() {
  const { session } = useAuth();
  const { setMode, mode } = useTheme();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const userId = session?.user?.id;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [focus, setFocusState] = useState(() => { try { return localStorage.getItem('sanctuary-focus') === '1'; } catch { return false; } });
  const [toast, setToast] = useState('');
  const inEditor = /^\/sermons\/[^/]+$/.test(pathname);
  const focusActive = focus && inEditor;

  const setFocus = useCallback((v) => {
    setFocusState(v);
    try { localStorage.setItem('sanctuary-focus', v ? '1' : '0'); } catch { /* ignore */ }
  }, []);

  const newSermon = useCallback(async () => {
    try {
      const id = await createBlankSermon(userId);
      markStep(userId, 'first_sermon');
      navigate(`/sermons/${id}`);
    } catch (e) { setToast(e.message); setTimeout(() => setToast(''), 4000); }
  }, [userId, navigate]);

  const actions = useMemo(() => {
    const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
    return [
      { id: 'new', label: 'New blank sermon', run: newSermon },
      { id: 'tpl', label: 'New sermon from a template', run: () => navigate('/templates') },
      { id: 'upload', label: 'Upload files', run: () => navigate('/library?upload=1') },
      { id: 'series', label: 'Go to series', run: () => navigate('/series') },
      { id: 'focus', label: focus ? 'Leave focus mode' : 'Focus mode', hint: `${mod}⇧F`, run: () => { if (!inEditor) { setToast('Open a sermon to use focus mode.'); setTimeout(() => setToast(''), 3000); } else setFocus(!focus); } },
      { id: 'theme', label: mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode', run: () => setMode(mode === 'dark' ? 'light' : 'dark') },
      { id: 'help', label: 'Keyboard shortcuts', hint: '?', run: () => setHelpOpen(true) },
      { id: 'out', label: 'Sign out', run: () => supabase.auth.signOut() },
    ];
  }, [newSermon, navigate, focus, inEditor, mode, setMode, setFocus]);

  useEffect(() => {
    const onKey = (e) => {
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); }
      else if ((e.metaKey || e.ctrlKey) && e.shiftKey && key === 'f') { e.preventDefault(); if (inEditor) setFocus(!focus); }
      else if (e.key === '?' && !isTyping(document.activeElement) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setHelpOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus, inEditor, setFocus]);

  return (
    <FocusContext.Provider value={{ focus: focusActive, setFocus }}>
      <div className={`shell${focusActive ? ' focus-mode' : ''}`}>
        <nav className="sidebar" aria-label="Primary">
          <Logo />
          <button className="btn primary block" onClick={() => navigate('/templates')}>+ New sermon</button>
          <button className="palette-trigger" onClick={() => setPaletteOpen(true)} aria-label="Open command palette">
            <span>Search or jump to…</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
          <NavLink end to="/" className="nav-link">All sermons</NavLink>
          <NavLink to="/library" className="nav-link">Library</NavLink>
          <NavLink to="/series" className="nav-link">Series</NavLink>
          <NavLink to="/calendar" className="nav-link">Calendar</NavLink>
          <NavLink to="/templates" className="nav-link">Templates</NavLink>
          <NavLink to="/shared" className="nav-link">Shared with me</NavLink>
          <NavLink to="/team" className="nav-link">Team</NavLink>
          <div className="sidebar-foot">
            <ThemeSwitcher />
            <div className="muted small" title={session?.user?.email}>{session?.user?.email}</div>
            <button className="btn small-btn" onClick={() => setHelpOpen(true)}>Keyboard shortcuts</button>
            <button className="btn small-btn" onClick={() => supabase.auth.signOut()}>Sign out</button>
          </div>
        </nav>
        <main className="content"><Outlet /></main>
        {focusActive && <button className="focus-exit" onClick={() => setFocus(false)}>Exit focus mode</button>}
        {toast && <p className="toast" role="status">{toast}</p>}
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} userId={userId} actions={actions} />
        {helpOpen && <ShortcutsDialog onClose={() => setHelpOpen(false)} />}
      </div>
    </FocusContext.Provider>
  );
}
