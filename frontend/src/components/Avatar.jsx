import { assetUrl } from '../api/axios.js';

// One avatar everywhere: the uploaded picture, or the first letter of the name.
export default function Avatar({ user, size = 'md', showStatus = false, online = false, className = '' }) {
  const name = user?.name || '?';
  const initial = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <span className={`avatar avatar-${size} ${className}`.trim()} aria-hidden="true">
      {user?.avatar ? (
        <img src={assetUrl(user.avatar)} alt="" loading="lazy" decoding="async" />
      ) : (
        <span className="avatar-initial">{initial}</span>
      )}
      {showStatus && <span className={`presence-dot ${online ? 'online' : ''}`} />}
    </span>
  );
}
