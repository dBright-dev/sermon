import { useEffect, useMemo } from 'react';
import { diffSermon } from '../lib/diff.js';

const LABEL = { added: 'Added since', removed: 'Removed since', changed: 'Changed since' };

/** Shows what is different between a saved version and the sermon as it is now. */
export default function VersionCompare({ version, current, canRestore, onRestore, onClose }) {
  const rows = useMemo(() => diffSermon(version, current), [version, current]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog card wide" role="dialog" aria-modal="true" aria-labelledby="compare-title">
        <h2 id="compare-title" className="serif">Compare with “{version.label || 'Snapshot'}”</h2>
        <p className="muted small">Saved {new Date(version.created_at).toLocaleString()}. Left is that version, right is now.</p>
        {rows.length === 0 ? <p>Nothing has changed since this version.</p> : (
          <ul className="diff-list">
            {rows.map((r) => (
              <li key={r.key}>
                <div className="diff-head">
                  <strong>{r.title}</strong>
                  <span className={`diff-tag ${r.status}`}>{LABEL[r.status]}</span>
                  {r.renamedFrom && <span className="muted small">was “{r.renamedFrom}”</span>}
                </div>
                <div className="diff-cols">
                  <pre aria-label="Before">{r.before || '(empty)'}</pre>
                  <pre aria-label="Now">{r.after || '(empty)'}</pre>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="row end gap">
          <button className="btn" onClick={onClose}>Close</button>
          {canRestore && <button className="btn primary" onClick={onRestore}>Restore this version</button>}
        </div>
      </div>
    </div>
  );
}
