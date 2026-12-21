import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';

export default function CommentsDialog({ sermonId, sectionId, sectionTitle, comments, canComment, userId, onChanged, onClose }) {
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function post(e) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    const { error: err } = await supabase.from('comments').insert({
      sermon_id: sermonId, section_id: sectionId, user_id: userId, body: body.trim(),
    });
    setBusy(false);
    if (err) return setError(err.message);
    setBody(''); setError('');
    onChanged();
  }

  async function remove(id) {
    const { error: err } = await supabase.from('comments').delete().eq('id', id);
    if (err) return setError(err.message);
    onChanged();
  }

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog card" role="dialog" aria-modal="true" aria-labelledby="comments-title">
        <h2 id="comments-title" className="serif">Comments on {sectionTitle}</h2>
        {comments.length === 0 ? <p className="muted small">No comments on this section yet.</p> : (
          <ul className="comment-list">
            {comments.map((c) => (
              <li key={c.id}>
                <div className="row between">
                  <strong>{c.author}</strong>
                  <span className="muted small">{new Date(c.created_at).toLocaleString()}</span>
                </div>
                <p>{c.body}</p>
                {c.user_id === userId && <button className="link-btn danger-text" onClick={() => remove(c.id)}>Delete</button>}
              </li>
            ))}
          </ul>
        )}
        {canComment ? (
          <form onSubmit={post} className="stack">
            <label className="field"><span>Add a comment</span>
              <textarea rows={3} className="notes" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Suggest a change or ask a question" autoFocus />
            </label>
            <div className="row end gap">
              <button type="button" className="btn" onClick={onClose}>Close</button>
              <button className="btn primary" disabled={busy || !body.trim()}>{busy ? 'Posting…' : 'Post comment'}</button>
            </div>
          </form>
        ) : <div className="row end"><button className="btn" onClick={onClose}>Close</button></div>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
