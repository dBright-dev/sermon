import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useAuth } from '../auth.jsx';
import ThemeSwitcher from './ThemeSwitcher.jsx';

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

export default function Layout() {
  const { session } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Primary">
        <Logo />
        <button className="btn primary block" onClick={() => navigate('/templates')}>+ New sermon</button>
        <NavLink end to="/" className="nav-link">All sermons</NavLink>
        <NavLink to="/library" className="nav-link">Library</NavLink>
        <NavLink to="/series" className="nav-link">Series</NavLink>
        <NavLink to="/calendar" className="nav-link">Calendar</NavLink>
        <NavLink to="/templates" className="nav-link">Templates</NavLink>
        <NavLink to="/shared" className="nav-link">Shared with me</NavLink>
        <div className="sidebar-foot">
          <ThemeSwitcher />
          <div className="muted small" title={session?.user?.email}>{session?.user?.email}</div>
          <button className="btn small-btn" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </nav>
      <main className="content"><Outlet /></main>
    </div>
  );
}
