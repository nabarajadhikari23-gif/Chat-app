import { memo, useRef, useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import Avatar from './Avatar.jsx';
import '../styles/Sidebar.css';

const listTime = (date) => {
  if (!date) return '';
  const value = new Date(date);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (value.toDateString() === today.toDateString()) {
    return value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (value.toDateString() === yesterday.toDateString()) return 'Yesterday';
  if (today.getTime() - value.getTime() < 7 * 86400000) {
    return value.toLocaleDateString([], { weekday: 'short' });
  }
  return value.toLocaleDateString([], { day: '2-digit', month: '2-digit' });
};

const TABS = [
  { id: 'chats', label: 'Chats' },
  { id: 'requests', label: 'Requests' },
  { id: 'contacts', label: 'Contacts' },
];

function Sidebar({
  me,
  tab,
  onTabChange,
  chats = [],
  requests = [],
  contacts = [],
  loading,
  onlineUsers,
  userStatus,
  selectedId,
  onOpenChat,
  onOpenProfile,
  onRespond,
  search,
  onSearchChange,
  searchResults,
  searching,
  onPickSearchResult,
  onOwnProfile,
  requestCount,
}) {
  const searchRef = useRef(null);

  // Keyboard shortcut for search, the way desktop chat apps behave
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const isOnline = (id) => onlineUsers?.has(id) || userStatus?.[id]?.isOnline;

  const row = (person, { preview, time, unread = 0, badge, onClick, selected = false, children }) => (
    <div
      key={person._id}
      role="button"
      tabIndex={0}
      className={`sidebar-item ${selected ? 'active' : ''}`}
      onClick={onClick}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onClick?.()}
    >
      <Avatar user={person} showStatus online={isOnline(person._id)} />
      <div className="sidebar-item-body">
        <div className="sidebar-item-top">
          <span className="sidebar-item-name">{person.name}</span>
          {time && <span className="sidebar-item-time">{time}</span>}
        </div>
        <div className="sidebar-item-bottom">
          <span className="sidebar-item-preview">{preview}</span>
          {badge}
          {unread > 0 && (
            <span className="unread-badge" aria-label={`${unread} unread messages`}>
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </div>
      </div>
      {children}
    </div>
  );

  const showSearchResults = search.trim().length >= 2;

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <button className="sidebar-me" onClick={onOwnProfile} title="My profile">
          <Avatar user={me} showStatus online />
          <span className="sidebar-me-text">
            <span className="sidebar-name">{me?.name}</span>
            {me?.username && <span className="sidebar-handle">@{me.username}</span>}
          </span>
        </button>
        <div className="sidebar-header-actions">
          <NavLink to="/settings" className="icon-btn" aria-label="Settings" title="Settings">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </NavLink>
        </div>
      </header>

      <div className="sidebar-search-wrap">
        <div className="sidebar-search">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <line x1="20" y1="20" x2="16.7" y2="16.7" />
          </svg>
          <input
            ref={searchRef}
            type="search"
            placeholder="Search people by name or @username"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Search people"
          />
          {search && (
            <button className="search-clear" onClick={() => onSearchChange('')} aria-label="Clear search">
              ×
            </button>
          )}
        </div>

        {showSearchResults && (
          <div className="search-results">
            {searching && <p className="search-state">Searching…</p>}
            {!searching && searchResults.length === 0 && (
              <p className="search-state">Nobody found. Try a different name or username.</p>
            )}
            {!searching &&
              searchResults.map((person) => (
                <button
                  key={person._id}
                  className="search-result"
                  onClick={() => onPickSearchResult(person)}
                >
                  <Avatar user={person} size="sm" showStatus online={isOnline(person._id)} />
                  <span className="search-result-text">
                    <span className="search-result-name">{person.name}</span>
                    <span className="search-result-handle">
                      {person.username ? `@${person.username}` : 'No username'}
                    </span>
                  </span>
                  {person.relationship === 'accepted' && <span className="search-tag">Chat</span>}
                  {person.relationship === 'request_sent' && <span className="search-tag pending">Pending</span>}
                  {person.relationship === 'request_received' && <span className="search-tag new">Request</span>}
                </button>
              ))}
          </div>
        )}
      </div>

      <nav className="sidebar-tabs" aria-label="Inbox sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            className={`sidebar-tab ${tab === item.id ? 'active' : ''}`}
            onClick={() => onTabChange(item.id)}
          >
            {item.label}
            {item.id === 'requests' && requestCount > 0 && (
              <span className="tab-count">{requestCount}</span>
            )}
          </button>
        ))}
      </nav>

      <div className="sidebar-list">
        {loading && <div className="sidebar-state"><div className="spinner" /></div>}

        {!loading && tab === 'chats' && chats.length === 0 && (
          <div className="sidebar-empty">
            <p className="sidebar-empty-title">No conversations yet</p>
            <p>Search for someone above to start a chat. Only people you message appear here.</p>
          </div>
        )}

        {!loading &&
          tab === 'chats' &&
          chats.map((chat) =>
            row(chat, {
              preview:
                chat.requestState === 'request_sent' && !chat.lastMessage
                  ? 'Request sent'
                  : chat.lastMessage?.text || 'No messages yet',
              time: listTime(chat.lastMessage?.createdAt),
              unread: chat.unreadCount,
              selected: chat._id === selectedId,
              onClick: () => onOpenChat(chat),
              badge:
                chat.requestState === 'request_sent' ? (
                  <span className="chat-pending">Pending</span>
                ) : null,
            })
          )}

        {!loading && tab === 'requests' && requests.length === 0 && (
          <div className="sidebar-empty">
            <p className="sidebar-empty-title">No message requests</p>
            <p>Messages from people you have not accepted show up here.</p>
          </div>
        )}

        {!loading &&
          tab === 'requests' &&
          requests.map((request) => (
            <div key={request._id} className="request-card">
              <button className="request-card-main" onClick={() => onOpenChat(request)}>
                <Avatar user={request} showStatus online={isOnline(request._id)} />
                <span className="request-card-text">
                  <span className="request-card-name">{request.name}</span>
                  <span className="request-card-preview">
                    {request.lastMessage?.text || request.requestMessage || 'Wants to message you'}
                  </span>
                </span>
              </button>
              <div className="request-card-actions">
                <button className="btn btn-primary btn-sm" onClick={() => onRespond(request, 'accept')}>
                  Accept
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => onRespond(request, 'decline')}>
                  Decline
                </button>
              </div>
            </div>
          ))}

        {!loading && tab === 'contacts' && contacts.length === 0 && (
          <div className="sidebar-empty">
            <p className="sidebar-empty-title">No contacts</p>
            <p>People you accept appear here, ready for a call.</p>
          </div>
        )}

        {!loading &&
          tab === 'contacts' &&
          contacts.map((contact) =>
            row(contact, {
              preview: contact.username ? `@${contact.username}` : contact.bio || 'Contact',
              selected: contact._id === selectedId,
              onClick: () => onOpenChat(contact),
            })
          )}
      </div>
    </aside>
  );
}

// The list only repaints when its own data changes, not every time the page
// around it renders.
export default memo(Sidebar);
