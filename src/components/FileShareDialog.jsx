import { useEffect, useState } from 'react';
import ShareLinks from './ShareLinks.jsx';

export default function FileShareDialog({ fileId, onClose }) {
  const [error, setError] = useState('');
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog card wide" role="dialog" aria-modal="true" aria-labelledby="fshare-title">
        <h2 id="fshare-title" className="serif">Share this file</h2>
        {error && <p className="error" role="alert">{error}</p>}
        <ShareLinks table="file_share_links" fk="file_id" fkValue={fileId} passwordRpc="set_file_link_password" path="/f/"
          heading="Download link" blurb="Anyone with the link can download this file. No account needed." onError={setError} />
        <div className="row end"><button className="btn" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
