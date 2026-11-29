import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import { assetUrl } from '../api/axios.js';
import '../styles/MessageBubble.css';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const clock = (date) =>
  new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const formatSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function MessageBubble({
  message,
  isOwn,
  me,
  peer,
  onReply,
  onReact,
  onEdit,
  onDelete,
  onOpenProfile,
  onJump,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.text || '');
  const [saving, setSaving] = useState(false);
  const wrapRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    if (!menuOpen && !reactionsOpen) return undefined;
    const onDown = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setMenuOpen(false);
        setReactionsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen, reactionsOpen]);

  useEffect(() => {
    if (editing) textareaRef.current?.focus();
  }, [editing]);

  const react = (emoji) => {
    onReact(message._id, emoji);
    setReactionsOpen(false);
  };

  const saveEdit = async () => {
    const next = draft.trim();
    if (!next || next === message.text) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const ok = await onEdit(message._id, next);
    setSaving(false);
    if (ok) setEditing(false);
  };

  const grouped = Object.entries(
    (message.reactions || []).reduce((acc, reaction) => {
      const key = reaction.emoji;
      acc[key] = acc[key] || [];
      acc[key].push(reaction);
      return acc;
    }, {})
  );

  const reactedByMe = (emoji) =>
    (message.reactions || []).some((r) => r.emoji === emoji && String(r.user) === String(me?._id));

  const author = isOwn ? me : peer;

  if (message.deleted) {
    return (
      <div className={`bubble-row ${isOwn ? 'own' : 'other'}`} id={`msg-${message._id}`}>
        {!isOwn && <Avatar user={peer} size="xs" className="bubble-avatar" />}
        <div className="bubble bubble-deleted">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="4.9" y1="4.9" x2="19.1" y2="19.1" />
          </svg>
          <span>This message was deleted</span>
          <span className="bubble-time">{clock(message.createdAt)}</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`bubble-row ${isOwn ? 'own' : 'other'}`} id={`msg-${message._id}`} ref={wrapRef}>
      {!isOwn && (
        <button className="bubble-avatar-btn" onClick={() => onOpenProfile?.(peer)} aria-label={`Open ${peer?.name}'s profile`}>
          <Avatar user={peer} size="xs" />
        </button>
      )}

      <div className="bubble-wrapper">
        {editing ? (
          <div className="bubble bubble-editing">
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  saveEdit();
                }
                if (e.key === 'Escape') setEditing(false);
              }}
              rows={2}
              maxLength={4000}
            />
            <div className="edit-actions">
              <button className="btn btn-sm btn-primary" onClick={saveEdit} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button className="btn btn-sm btn-ghost" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            {message.replyTo && (
              <button className="quoted" onClick={() => onJump?.(message.replyTo._id)}>
                <span className="quoted-author">
                  {String(message.replyTo.sender) === String(me?._id) ? 'You' : peer?.name}
                </span>
                <span className="quoted-text">
                  {message.replyTo.type === 'image' ? 'Photo' : message.replyTo.text || 'Message'}
                </span>
              </button>
            )}

            <div
              className={`bubble ${isOwn ? 'own' : ''}`}
              onDoubleClick={() => onReact(message._id, '❤️')}
            >
              {message.type === 'image' && message.media?.url && (
                <a
                  className="bubble-image-link"
                  href={assetUrl(message.media.url)}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <img src={assetUrl(message.media.url)} alt={message.media.filename || 'Shared picture'} loading="lazy" />
                </a>
              )}

              {message.text && <p className="bubble-text">{message.text}</p>}

              <span className="bubble-meta">
                {message.edited && <span className="bubble-edited">edited</span>}
                <span className="bubble-time">{clock(message.createdAt)}</span>
                {isOwn &&
                  (message.read ? (
                    <svg className="tick read" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <polyline points="1 12 5 16 13 7" />
                      <polyline points="9 12 13 16 21 7" />
                    </svg>
                  ) : (
                    <svg className="tick" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <polyline points="4 12 9 17 20 6" />
                    </svg>
                  ))}
              </span>
            </div>

            {grouped.length > 0 && (
              <div className="reaction-summary">
                {grouped.map(([emoji, list]) => (
                  <button
                    key={emoji}
                    className={`reaction-pill ${reactedByMe(emoji) ? 'mine' : ''}`}
                    onClick={() => react(emoji)}
                    title={`${list.length} reaction${list.length > 1 ? 's' : ''}`}
                  >
                    <span>{emoji}</span>
                    {list.length > 1 && <span className="reaction-count">{list.length}</span>}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {!editing && (
          <div className={`bubble-tools ${isOwn ? 'right' : 'left'}`}>
            <button className="tool" onClick={() => react('❤️')} title="Love this" aria-label="React with a heart">
              ❤️
            </button>
            <button
              className="tool"
              onClick={() => { setReactionsOpen((v) => !v); setMenuOpen(false); }}
              title="React"
              aria-label="Choose a reaction"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                <line x1="9" y1="9" x2="9.01" y2="9" />
                <line x1="15" y1="9" x2="15.01" y2="9" />
              </svg>
            </button>
            <button className="tool" onClick={() => onReply(message)} title="Reply" aria-label="Reply">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="9 14 4 9 9 4" />
                <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
              </svg>
            </button>
            <button
              className="tool"
              onClick={() => { setMenuOpen((v) => !v); setReactionsOpen(false); }}
              title="More"
              aria-label="More actions"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="5" cy="12" r="1.6" />
                <circle cx="12" cy="12" r="1.6" />
                <circle cx="19" cy="12" r="1.6" />
              </svg>
            </button>

            {reactionsOpen && (
              <div className={`reaction-bar ${isOwn ? 'right' : 'left'}`}>
                {QUICK_REACTIONS.map((emoji) => (
                  <button key={emoji} onClick={() => react(emoji)} aria-label={`React with ${emoji}`}>
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {menuOpen && (
              <div className={`bubble-menu ${isOwn ? 'right' : 'left'}`}>
                <button
                  onClick={() => {
                    setDraft(message.text || '');
                    setEditing(true);
                    setMenuOpen(false);
                  }}
                  disabled={!isOwn || message.type !== 'text'}
                >
                  Edit message
                </button>
                <button onClick={() => onReply(message)}>Reply</button>
                {isOwn ? (
                  <>
                    <button className="danger" onClick={() => { onDelete(message._id, true); setMenuOpen(false); }}>
                      Unsend for everyone
                    </button>
                    <button onClick={() => { onDelete(message._id, false); setMenuOpen(false); }}>
                      Remove for me
                    </button>
                  </>
                ) : (
                  <button className="danger" onClick={() => { onDelete(message._id, false); setMenuOpen(false); }}>
                    Remove for me
                  </button>
                )}
                <button onClick={() => { onOpenProfile?.(author); setMenuOpen(false); }}>
                  View profile
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export { formatSize };
