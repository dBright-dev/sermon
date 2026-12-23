import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { isConfigured } from './lib/supabase.js';
import Layout from './components/Layout.jsx';
import AuthPage from './pages/AuthPage.jsx';
import LibraryPage from './pages/LibraryPage.jsx';
import EditorPage from './pages/EditorPage.jsx';
import TemplatesPage from './pages/TemplatesPage.jsx';
import PrintPage from './pages/PrintPage.jsx';
import SharedPage from './pages/SharedPage.jsx';
import SharedFilePage from './pages/SharedFilePage.jsx';
import FilesPage from './pages/FilesPage.jsx';
import FileDetailPage from './pages/FileDetailPage.jsx';
import SeriesPage from './pages/SeriesPage.jsx';
import SeriesDetailPage from './pages/SeriesDetailPage.jsx';
import CalendarPage from './pages/CalendarPage.jsx';
import TeamPage from './pages/TeamPage.jsx';
import SharedWithMePage from './pages/SharedWithMePage.jsx';

function SetupNotice() {
  return (
    <div className="center-screen">
      <div className="card narrow">
        <h1 className="serif">Connect Supabase</h1>
        <p className="muted">
          Copy <code>.env.example</code> to <code>.env</code>, add your project URL and anon key, then restart
          the dev server. Run <code>supabase/migrations/001_init.sql</code> in the SQL editor first.
        </p>
      </div>
    </div>
  );
}

function Protected() {
  const { session, loading } = useAuth();
  if (loading) return <div className="center-screen muted">Loading…</div>;
  if (!session) return <Navigate to="/login" replace />;
  return <Outlet />;
}

export default function App() {
  if (!isConfigured) return <SetupNotice />;
  return (
    <Routes>
      <Route path="/login" element={<AuthPage />} />
      <Route path="/s/:token" element={<SharedPage />} />
      <Route path="/f/:token" element={<SharedFilePage />} />
      <Route element={<Protected />}>
        <Route path="/sermons/:id/print" element={<PrintPage />} />
        <Route element={<Layout />}>
          <Route index element={<LibraryPage />} />
          <Route path="/sermons/:id" element={<EditorPage />} />
          <Route path="/templates" element={<TemplatesPage />} />
          <Route path="/library" element={<FilesPage />} />
          <Route path="/files/:id" element={<FileDetailPage />} />
          <Route path="/series" element={<SeriesPage />} />
          <Route path="/series/:id" element={<SeriesDetailPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/shared" element={<SharedWithMePage />} />
          <Route path="/team" element={<TeamPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
