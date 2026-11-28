import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import '../styles/Sidebar.css';

export default function Sidebar({ users, loading, search, onSearch, selectedId, onSelect }) {
  const { user, logout } = useAuth();
  const { onlineUsers } = useSocket();

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="sidebar-me">
          <div className="avatar">{user.name.charAt(0).toUpperCase()}</div>
          <span className="sidebar-name">{user.name}</span>
        </div>
        <button className="btn btn-ghost" onClick={logout}>
          Log out
        </button>
      </div>

      <div className="sidebar-search">
        <input
          type="search"
          placeholder="Search by name or email"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          aria-label="Search users"
        />
      </div>

      <div className="sidebar-list">
        {loading && (
          <div className="sidebar-state">
            <div className="spinner" aria-label="Loading users" />
          </div>
        )}

        {!loading && users.length === 0 && (
          <p className="sidebar-state">
            {search ? 'No users match your search.' : 'No other users yet. Invite a friend to sign up.'}
          </p>
        )}

        {!loading &&
          users.map((u) => {
            const last = u.lastMessage;
            const preview = last ? `${last.sender === user._id ? 'You: ' : ''}${last.text}` : u.email;
            return (
              <button
                key={u._id}
                className={`sidebar-item ${u._id === selectedId ? 'active' : ''}`}
                onClick={() => onSelect(u)}
              >
                <div className="avatar-wrap">
                  <div className="avatar">{u.name.charAt(0).toUpperCase()}</div>
                  {onlineUsers.has(u._id) && <span className="online-dot" title="Online" />}
                </div>
                <div className="sidebar-item-body">
                  <span className="sidebar-item-name">{u.name}</span>
                  <span className="sidebar-item-preview">{preview}</span>
                </div>
                {u.unreadCount > 0 && (
                  <span className="unread-badge" aria-label={`${u.unreadCount} unread`}>
                    {u.unreadCount > 99 ? '99+' : u.unreadCount}
                  </span>
                )}
              </button>
            );
          })}
      </div>
    </aside>
  );
}
