import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Avatar from './Avatar.jsx';
import { assetUrl } from '../api/axios.js';
import { formatDuration } from '../utils/image.js';
import '../styles/MessageBubble.css';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const MENU_WIDTH = 208;
const MENU_HEIGHT = 240;
const REACTIONS_HEIGHT = 52;

const clock = (date) =>
  new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const formatSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const previewOf = (message) => {
  if (!message) return 'Message';
  if (message.type === 'image') return 'Photo';
  if (message.type === 'audio') return 'Voice message';
  if (message.type === 'video') return 'Video';
  if (message.type === 'file') return 'Attachment';
  return message.text || 'Message';
};

function MessageBubble({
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
  const [menuPos, setMenuPos] = useState(null);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [reactionPos, setReactionPos] = useState(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.text || '');
  const [saving, setSaving] = useState(false);

  const wrapRef = useRef(null);
  const menuRef = useRef(null);
  const textareaRef = useRef(null);
  const pressTimer = useRef(null);
  const pressOrigin = useRef(null);

  const closeAll = () => {
    setMenuOpen(false);
    setReactionsOpen(false);
    setMenuPos(null);
    setReactionPos(null);
  };

  // Tapping anywhere else closes the menu. The portal lives outside this
  // component's DOM tree, so its own node has to be checked as well.
  useEffect(() => {
    if (!menuOpen && !reactionsOpen) return undefined;

    const onDown = (event) => {
      if (wrapRef.current?.contains(event.target)) return;
      if (menuRef.current?.contains(event.target)) return;
      closeAll();
    };

    const onScroll = () => closeAll();

    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown, { passive: true });
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);

    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [menuOpen, reactionsOpen]);

  useEffect(() => {
    if (editing) textareaRef.current?.focus();
  }, [editing]);

  useEffect(() => () => clearTimeout(pressTimer.current), []);

  // Position a floating panel next to this bubble, kept inside the viewport.
  const placePanel = (height) => {
    const anchor = wrapRef.current?.getBoundingClientRect();
    if (!anchor) return null;

    const width = Math.min(MENU_WIDTH, window.innerWidth - 16);
    const preferredLeft = isOwn ? anchor.right - width : anchor.left;
    const left = Math.min(Math.max(8, preferredLeft), window.innerWidth - width - 8);

    let top = anchor.bottom + 8;
    if (top + height > window.innerHeight - 8) {
      top = Math.max(8, anchor.top - height - 8);
    }

    return { top, left, width };
  };

  const openMenu = () => {
    setReactionPos(null);
    setReactionsOpen(false);
    setMenuPos(placePanel(MENU_HEIGHT));
    setMenuOpen(true);
  };

  const openReactions = () => {
    setMenuPos(null);
    setMenuOpen(false);
    setReactionPos(placePanel(REACTIONS_HEIGHT));
    setReactionsOpen(true);
  };

  // Long press on a touch screen is the phone equivalent of hovering.
  const startPress = (event) => {
    if (event.pointerType !== 'touch') return;
    pressOrigin.current = { x: event.clientX, y: event.clientY };
    clearTimeout(pressTimer.current);
    pressTimer.current = setTimeout(() => {
      pressTimer.current = null;
      openMenu();
    }, 450);
  };

  const movePress = (event) => {
    if (!pressTimer.current || !pressOrigin.current) return;
    const dx = Math.abs(event.clientX - pressOrigin.current.x);
    const dy = Math.abs(event.clientY - pressOrigin.current.y);
    if (dx > 12 || dy > 12) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };

  const endPress = () => {
    clearTimeout(pressTimer.current);
    pressTimer.current = null;
    pressOrigin.current = null;
  };

  const react = (emoji) => {
    onReact(message._id, emoji);
    closeAll();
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
    <div
      className={`bubble-row ${isOwn ? 'own' : 'other'} ${menuOpen || reactionsOpen ? 'menu-open' : ''}`}
      id={`msg-${message._id}`}
      ref={wrapRef}
    >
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
                <span className="quoted-text">{previewOf(message.replyTo)}</span>
              </button>
            )}

            <div
              className={`bubble ${isOwn ? 'own' : ''}`}
              onDoubleClick={() => onReact(message._id, '❤️')}
              onPointerDown={startPress}
              onPointerMove={movePress}
              onPointerUp={endPress}
              onPointerCancel={endPress}
              onPointerLeave={endPress}
              onContextMenu={(event) => {
                // A long press on Android also fires this; use it to open the
                // same menu instead of the browser's own.
                event.preventDefault();
                openMenu();
              }}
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

              {message.type === 'audio' && message.media?.url && (
                <div className="bubble-audio">
                  <audio controls preload="metadata" src={assetUrl(message.media.url)} />
                  {message.media.duration ? (
                    <span className="bubble-audio-duration">{formatDuration(message.media.duration)}</span>
                  ) : null}
                </div>
              )}

              {message.text && <p className="bubble-text">{message.text}</p>}

              <span className="bubble-meta">
                {message.edited && <span className="bubble-edited">edited</span>}
                <span className="bubble-time">{clock(message.createdAt)}</span>
                {isOwn &&
                  (message.pending ? (
                    <svg className="tick pending" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-label="Sending">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" />
                    </svg>
                  ) : message.failed ? (
                    <svg className="tick failed" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-label="Not sent">
                      <circle cx="12" cy="12" r="9" />
                      <line x1="12" y1="8" x2="12" y2="13.5" />
                      <line x1="12" y1="16.5" x2="12.01" y2="16.5" />
                    </svg>
                  ) : message.read ? (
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
            <button className="tool" onClick={openReactions} title="React" aria-label="Choose a reaction">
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
            <button className="tool" onClick={openMenu} title="More" aria-label="More actions" aria-expanded={menuOpen}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="5" cy="12" r="1.6" />
                <circle cx="12" cy="12" r="1.6" />
                <circle cx="19" cy="12" r="1.6" />
              </svg>
            </button>
          </div>
        )}
      </div>

      {/* Floating panels live on <body> so no scroll container can clip them
          and no later message can paint over them. */}
      {reactionsOpen &&
        reactionPos &&
        createPortal(
          <div
            ref={menuRef}
            className={`reaction-bar portal ${isOwn ? 'right' : 'left'}`}
            style={{ top: reactionPos.top, left: reactionPos.left }}
            role="menu"
          >
            {QUICK_REACTIONS.map((emoji) => (
              <button key={emoji} onClick={() => react(emoji)} aria-label={`React with ${emoji}`}>
                {emoji}
              </button>
            ))}
          </div>,
          document.body
        )}

      {menuOpen &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            className={`bubble-menu portal ${isOwn ? 'right' : 'left'}`}
            style={{ top: menuPos.top, left: menuPos.left, width: menuPos.width }}
            role="menu"
          >
            <button
              onClick={() => {
                setDraft(message.text || '');
                setEditing(true);
                closeAll();
              }}
              disabled={!isOwn || message.type !== 'text'}
            >
              Edit message
            </button>
            <button
              onClick={() => {
                onReply(message);
                closeAll();
              }}
            >
              Reply
            </button>
            {isOwn ? (
              <>
                <button
                  className="danger"
                  onClick={() => {
                    onDelete(message._id, true);
                    closeAll();
                  }}
                >
                  Unsend for everyone
                </button>
                <button
                  onClick={() => {
                    onDelete(message._id, false);
                    closeAll();
                  }}
                >
                  Remove for me
                </button>
              </>
            ) : (
              <button
                className="danger"
                onClick={() => {
                  onDelete(message._id, false);
                  closeAll();
                }}
              >
                Remove for me
              </button>
            )}
            <button
              onClick={() => {
                onOpenProfile?.(author);
                closeAll();
              }}
            >
              View profile
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}

// A bubble only repaints when its own message or handlers change, so a long
// thread stays smooth while typing indicators and presence keep updating.
export default memo(MessageBubble);

export { formatSize };
