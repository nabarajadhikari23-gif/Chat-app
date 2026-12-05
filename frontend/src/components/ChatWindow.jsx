import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api, { getErrorMessage } from '../api/axios.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Avatar from './Avatar.jsx';
import MessageBubble from './MessageBubble.jsx';
import MessageInput from './MessageInput.jsx';
import CallButton from './CallButton.jsx';
import '../styles/ChatWindow.css';

const appendOnce = (list, message) =>
  list.some((item) => item._id === message._id) ? list : [...list, message];

// Swaps the placeholder bubble for the copy the server saved. The socket may
// have delivered it first, so the saved id is checked before appending.
const settle = (list, tempId, saved) => {
  const withoutTemp = list.filter((item) => item._id !== tempId);
  if (withoutTemp.some((item) => item._id === saved._id)) return withoutTemp;
  return [...withoutTemp, saved];
};

// A conversation that was open before is painted straight from here, so
// switching between people is instant; the server copy quietly replaces it.
const THREAD_CACHE_LIMIT = 12;
const threadCache = new Map();

const rememberThread = (peerId, entry) => {
  if (!peerId) return;
  threadCache.delete(peerId);
  threadCache.set(peerId, entry);
  while (threadCache.size > THREAD_CACHE_LIMIT) {
    threadCache.delete(threadCache.keys().next().value);
  }
};

const dayLabel = (dateString) => {
  const date = new Date(dateString);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
};

const lastSeenLabel = (date) => {
  if (!date) return 'Offline';
  const diff = Date.now() - new Date(date).getTime();
  if (diff < 60000) return 'Active just now';
  if (diff < 3600000) return `Active ${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `Active ${Math.floor(diff / 3600000)}h ago`;
  return `Last seen ${new Date(date).toLocaleDateString()}`;
};

export default function ChatWindow({ chatUser, onBack, onMessageSent, onOpenProfile, onConversationChanged }) {
  const { user: me } = useAuth();
  const { socket, onlineUsers, userStatus } = useSocket();
  const toast = useToast();

  // Read once when the thread mounts: a conversation opened before starts from
  // the cached copy instead of an empty pane and a spinner.
  const cached = threadCache.get(chatUser._id);

  const [peer, setPeer] = useState(cached?.peer || chatUser);
  const [messages, setMessages] = useState(cached?.messages || []);
  const [loading, setLoading] = useState(!cached);
  const [hasMore, setHasMore] = useState(cached?.hasMore || false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [requestState, setRequestState] = useState(
    cached?.requestState || chatUser.requestState || 'accepted'
  );
  const [requestId, setRequestId] = useState(cached ? cached.requestId : chatUser.requestId || null);
  const [typing, setTyping] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyTick, setReplyTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  const bottomRef = useRef(null);
  const scrollRef = useRef(null);
  const typingTimer = useRef(null);
  const menuRef = useRef(null);

  // Refs keep live updates from tearing down listeners or refetching the thread
  const socketRef = useRef(socket);
  const latest = useRef({});
  const loadedRef = useRef(Boolean(cached));
  const firstPaint = useRef(true);
  const stickToBottom = useRef(true);
  const suppressAutoScroll = useRef(false);
  socketRef.current = socket;
  latest.current = { toast, onBack, onConversationChanged };

  const peerId = peer?._id;
  const isOnline = onlineUsers.has(peerId) || userStatus[peerId]?.isOnline;
  const liveLastSeen = userStatus[peerId]?.lastSeen || peer?.lastSeen;
  const canCall = requestState === 'accepted';
  const composerDisabled = ['blocked_by_me', 'blocked_me', 'declined_by_them', 'declined_by_me'].includes(requestState);

  const loadMessages = useCallback(async () => {
    // Only the first open of a thread shows the loader; later syncs stay invisible
    if (!loadedRef.current) setLoading(true);
    try {
      const { data } = await api.get(`/messages/${peerId}`);
      setMessages(data.messages);
      setHasMore(data.hasMore);
      setPeer((prev) => ({ ...prev, ...data.peer }));
      setRequestState(data.request.state);
      setRequestId(data.request.id || null);
      loadedRef.current = true;
      socketRef.current?.emit('mark_read', { from: peerId });
    } catch (err) {
      const status = err.response?.status;
      // The conversation was blocked or deleted since it was cached: drop the
      // copy and leave instead of showing messages that are no longer allowed.
      if (status === 403 || status === 404) {
        threadCache.delete(peerId);
        latest.current.onBack?.();
        return;
      }
      latest.current.toast?.(getErrorMessage(err, 'Could not open this conversation'));
      if (!loadedRef.current) latest.current.onBack?.();
    } finally {
      setLoading(false);
    }
  }, [peerId]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  // Keep the cached copy in step with what is on screen.
  useEffect(() => {
    if (!loadedRef.current) return;
    rememberThread(peerId, { messages, hasMore, peer, requestState, requestId });
  }, [messages, hasMore, peer, requestState, requestId, peerId]);

  // Real-time updates for the open conversation
  useEffect(() => {
    if (!socket) return undefined;

    const onNewMessage = (message) => {
      const involvesPeer =
        String(message.sender) === String(peerId) || String(message.receiver) === String(peerId);
      if (!involvesPeer) return;
      setMessages((prev) => appendOnce(prev, message));
      setTyping(false);
      if (String(message.sender) === String(peerId)) {
        socket.emit('mark_read', { from: peerId });
      }
    };

    const onEdited = ({ _id, text, edited }) =>
      setMessages((prev) => prev.map((m) => (m._id === _id ? { ...m, text, edited } : m)));

    const onDeleted = ({ messageId }) =>
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? { ...m, deleted: true, text: '', media: null, reactions: [] } : m))
      );

    const onRemoved = ({ messageId }) =>
      setMessages((prev) => prev.filter((m) => m._id !== messageId));

    const onReacted = ({ messageId, reactions }) =>
      setMessages((prev) => prev.map((m) => (m._id === messageId ? { ...m, reactions } : m)));

    const onRead = ({ by }) => {
      if (String(by) !== String(peerId)) return;
      setMessages((prev) => prev.map((m) => (String(m.receiver) === String(peerId) ? { ...m, read: true } : m)));
    };

    const onTyping = ({ from }) => {
      if (String(from) !== String(peerId)) return;
      setTyping(true);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), 3500);
    };

    const onStopTyping = ({ from }) => {
      if (String(from) === String(peerId)) setTyping(false);
    };

    const onAccepted = () => {
      setRequestState('accepted');
      latest.current.onConversationChanged?.();
    };

    const onDeclined = () => {
      setRequestState('declined_by_them');
      latest.current.onConversationChanged?.();
    };

    const onContactRemoved = ({ by }) => {
      if (String(by) !== String(peerId)) return;
      setRequestState('declined_by_them');
      latest.current.onConversationChanged?.();
    };

    socket.on('newMessage', onNewMessage);
    socket.on('message_edited', onEdited);
    socket.on('message_deleted', onDeleted);
    socket.on('message_removed', onRemoved);
    socket.on('message_reacted', onReacted);
    socket.on('messages_read', onRead);
    socket.on('typing', onTyping);
    socket.on('stop_typing', onStopTyping);
    socket.on('request:accepted', onAccepted);
    socket.on('request:declined', onDeclined);
    socket.on('contact:removed', onContactRemoved);

    return () => {
      socket.off('newMessage', onNewMessage);
      socket.off('message_edited', onEdited);
      socket.off('message_deleted', onDeleted);
      socket.off('message_removed', onRemoved);
      socket.off('message_reacted', onReacted);
      socket.off('messages_read', onRead);
      socket.off('typing', onTyping);
      socket.off('stop_typing', onStopTyping);
      socket.off('request:accepted', onAccepted);
      socket.off('request:declined', onDeclined);
      socket.off('contact:removed', onContactRemoved);
      clearTimeout(typingTimer.current);
    };
  }, [socket, peerId]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  // Jump to the newest message, but never yank the view while reading history.
  // The first paint jumps instead of gliding: a long thread scrolling itself
  // down is what made opening a chat feel like buffering.
  useEffect(() => {
    if (loading) return;
    if (suppressAutoScroll.current) {
      suppressAutoScroll.current = false;
      firstPaint.current = false;
      return;
    }
    if (!stickToBottom.current) return;
    const behavior = firstPaint.current ? 'auto' : 'smooth';
    firstPaint.current = false;
    bottomRef.current?.scrollIntoView({ behavior, block: 'end' });
  }, [messages.length, typing, loading]);

  // The bubble appears the instant you press send and the network work happens
  // behind it, so sending feels instant instead of waiting for a round trip.
  const sendText = (text) => {
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const replySnapshot = replyingTo;

    stickToBottom.current = true;
    setMessages((prev) => [
      ...prev,
      {
        _id: tempId,
        sender: me._id,
        receiver: peerId,
        text,
        type: 'text',
        media: null,
        reactions: [],
        read: false,
        pending: true,
        createdAt: new Date().toISOString(),
        replyTo: replySnapshot
          ? {
              _id: replySnapshot._id,
              text: replySnapshot.text || '',
              sender: replySnapshot.sender,
              type: replySnapshot.type,
            }
          : null,
      },
    ]);
    setReplyingTo(null);

    (async () => {
      try {
        const payload = { text };
        if (replySnapshot) payload.replyTo = replySnapshot._id;
        const { data } = await api.post(`/messages/send/${peerId}`, payload);
        setMessages((prev) => settle(prev, tempId, data.message));
        setRequestState(data.requestState);
        onMessageSent?.(data.message, peerId);
      } catch (err) {
        setMessages((prev) =>
          prev.map((m) => (m._id === tempId ? { ...m, pending: false, failed: true } : m))
        );
        toast(getErrorMessage(err, 'Could not send the message'));
      }
    })();

    return Promise.resolve(true);
  };

  const sendMedia = async (media, fallback) => {
    try {
      const payload = { media, text: '' };
      if (replyingTo) payload.replyTo = replyingTo._id;
      const { data } = await api.post(`/messages/send/${peerId}`, payload);
      stickToBottom.current = true;
      setMessages((prev) => appendOnce(prev, data.message));
      setRequestState(data.requestState);
      setReplyingTo(null);
      onMessageSent?.(data.message, peerId);
      return true;
    } catch (err) {
      toast(getErrorMessage(err, fallback));
      return false;
    }
  };

  const sendImage = async (file) => {
    try {
      const form = new FormData();
      form.append('file', file);
      const { data: uploaded } = await api.post('/messages/upload', form);
      return await sendMedia({ ...uploaded, type: 'image' }, 'Could not send the picture');
    } catch (err) {
      toast(getErrorMessage(err, 'Could not send the picture'));
      return false;
    }
  };

  const sendVoice = async (file, duration) => {
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('duration', String(duration || 0));
      const { data: uploaded } = await api.post('/messages/upload/voice', form);
      return await sendMedia(
        { ...uploaded, type: 'audio', duration: duration || uploaded.duration || 0 },
        'Could not send the voice message'
      );
    } catch (err) {
      toast(getErrorMessage(err, 'Could not send the voice message'));
      return false;
    }
  };

  // Reply opens the composer with the cursor already in it.
  const startReply = useCallback((message) => {
    setReplyingTo(message);
    setReplyTick((tick) => tick + 1);
  }, []);

  // Stable handlers keep every bubble from repainting when the thread does.
  const editMessage = useCallback(
    async (messageId, text) => {
      try {
        const { data } = await api.patch(`/messages/${messageId}`, { text });
        setMessages((prev) =>
          prev.map((m) => (m._id === messageId ? { ...m, text: data.message.text, edited: true } : m))
        );
        return true;
      } catch (err) {
        toast(getErrorMessage(err));
        return false;
      }
    },
    [toast]
  );

  const deleteMessage = useCallback(
    async (messageId, forEveryone) => {
      try {
        await api.delete(`/messages/${messageId}`, { data: { forEveryone } });
        setMessages((prev) =>
          forEveryone
            ? prev.map((m) =>
                m._id === messageId ? { ...m, deleted: true, text: '', media: null, reactions: [] } : m
              )
            : prev.filter((m) => m._id !== messageId)
        );
      } catch (err) {
        toast(getErrorMessage(err));
      }
    },
    [toast]
  );

  const react = useCallback(
    async (messageId, emoji) => {
      // Optimistic so the tap feels immediate
      setMessages((prev) =>
        prev.map((m) => {
          if (m._id !== messageId) return m;
          const list = m.reactions || [];
          const mine = list.find((r) => String(r.user) === String(me._id) && r.emoji === emoji);
          return {
            ...m,
            reactions: mine
              ? list.filter((r) => r !== mine)
              : [...list, { user: me._id, emoji }],
          };
        })
      );
      try {
        const { data } = await api.post(`/messages/${messageId}/react`, { emoji });
        setMessages((prev) =>
          prev.map((m) => (m._id === messageId ? { ...m, reactions: data.reactions } : m))
        );
      } catch (err) {
        toast(getErrorMessage(err));
      }
    },
    [me._id, toast]
  );

  const acceptRequest = async () => {
    if (!requestId) return;
    try {
      await api.patch(`/contacts/requests/${requestId}/accept`);
      setRequestState('accepted');
      toast('Request accepted', 'success');
      onConversationChanged?.();
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const declineRequest = async () => {
    if (!requestId) return;
    try {
      await api.patch(`/contacts/requests/${requestId}/decline`);
      setRequestState('declined_by_me');
      onConversationChanged?.();
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const blockPeer = async () => {
    if (!window.confirm(`Block ${peer?.name}?`)) return;
    try {
      await api.post(`/contacts/block/${peerId}`);
      setRequestState('blocked_by_me');
      onConversationChanged?.();
    } catch (err) {
      toast(getErrorMessage(err));
    }
    setMenuOpen(false);
  };

  const loadOlder = async () => {
    if (!messages.length || loadingMore) return;
    setLoadingMore(true);
    const container = scrollRef.current;
    const previousHeight = container?.scrollHeight || 0;
    try {
      const { data } = await api.get(`/messages/${peerId}`, {
        params: { before: messages[0].createdAt },
      });
      suppressAutoScroll.current = true;
      setMessages((prev) => [...data.messages, ...prev]);
      setHasMore(data.hasMore);
      requestAnimationFrame(() => {
        if (container) container.scrollTop = container.scrollHeight - previousHeight;
      });
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const jumpTo = useCallback((messageId) => {
    const node = document.getElementById(`msg-${messageId}`);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    node.classList.add('flash');
    setTimeout(() => node.classList.remove('flash'), 1200);
  }, []);

  const onTypingChange = (isTyping) => {
    socket?.emit(isTyping ? 'typing' : 'stop_typing', { to: peerId });
  };

  const groups = useMemo(
    () =>
      messages.reduce((acc, message) => {
        const label = dayLabel(message.createdAt);
        if (!acc[label]) acc[label] = [];
        acc[label].push(message);
        return acc;
      }, {}),
    [messages]
  );

  return (
    <section className="chat-window">
      <header className="chat-header">
        <button className="icon-btn back-btn" onClick={onBack} aria-label="Back to conversations">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        <button className="chat-peer" onClick={() => onOpenProfile?.(peer)}>
          <Avatar user={peer} showStatus online={isOnline} />
          <span className="chat-peer-text">
            <span className="chat-peer-name" id="conversation-title">{peer?.name}</span>
            <span className={`chat-peer-status ${isOnline ? 'online' : ''}`}>
              {typing ? 'typing…' : isOnline ? 'Online' : lastSeenLabel(liveLastSeen)}
            </span>
          </span>
        </button>

        <div className="chat-header-actions">
          <CallButton
            user={peer}
            disabled={!canCall}
            disabledReason="Accept the conversation before calling"
          />
          <div className="chat-menu-wrap" ref={menuRef}>
            <button
              className="icon-btn"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Conversation options"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="1.7" />
                <circle cx="12" cy="12" r="1.7" />
                <circle cx="12" cy="19" r="1.7" />
              </svg>
            </button>
            {menuOpen && (
              <div className="chat-menu">
                <button onClick={() => { onOpenProfile?.(peer); setMenuOpen(false); }}>View profile</button>
                <button onClick={blockPeer} className="danger">Block {peer?.name}</button>
              </div>
            )}
          </div>
        </div>
      </header>

      {requestState === 'request_received' && (
        <div className="request-banner">
          <div>
            <strong>{peer?.name}</strong> wants to message you. Replying accepts the request.
          </div>
          <div className="request-banner-actions">
            <button className="btn btn-primary btn-sm" onClick={acceptRequest}>Accept</button>
            <button className="btn btn-secondary btn-sm" onClick={declineRequest}>Decline</button>
          </div>
        </div>
      )}

      {requestState === 'request_sent' && (
        <div className="request-banner subtle">
          Message request sent. You can send up to 5 messages until {peer?.name} accepts.
        </div>
      )}

      {requestState === 'declined_by_them' && (
        <div className="request-banner subtle">
          This conversation was declined. You can still send a new request from their profile.
        </div>
      )}

      {['blocked_by_me', 'blocked_me'].includes(requestState) && (
        <div className="request-banner subtle">
          {requestState === 'blocked_by_me' ? 'You blocked this person.' : 'You can no longer message this person.'}
        </div>
      )}

      <div
        className="chat-scroll"
        ref={scrollRef}
        onScroll={(event) => {
          const el = event.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
        }}
      >
        {hasMore && (
          <div className="load-more">
            <button className="btn btn-ghost btn-sm" onClick={loadOlder} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}

        {loading ? (
          <div className="chat-state"><div className="spinner" /></div>
        ) : messages.length === 0 ? (
          <div className="chat-empty-thread">
            <Avatar user={peer} size="lg" />
            <h2>{peer?.name}</h2>
            <p>
              {peer?.username ? `@${peer.username} · ` : ''}
              {requestState === 'accepted'
                ? 'No messages yet. Say hello.'
                : 'The first message you send becomes a request.'}
            </p>
          </div>
        ) : (
          Object.entries(groups).map(([label, list]) => (
            <div key={label} className="day-group">
              <div className="day-divider"><span>{label}</span></div>
              {list.map((message) => (
                <MessageBubble
                  key={message._id}
                  message={message}
                  isOwn={String(message.sender) === String(me._id)}
                  me={me}
                  peer={peer}
                  onReply={startReply}
                  onReact={react}
                  onEdit={editMessage}
                  onDelete={deleteMessage}
                  onOpenProfile={onOpenProfile}
                  onJump={jumpTo}
                />
              ))}
            </div>
          ))
        )}

        {typing && (
          <div className="typing-row" aria-label={`${peer?.name} is typing`}>
            <span /><span /><span />
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {replyingTo && (
        <div className="composer-reply">
          <div>
            <span className="composer-reply-author">
              Replying to {String(replyingTo.sender) === String(me._id) ? 'yourself' : peer?.name}
            </span>
            <span className="composer-reply-text">
              {replyingTo.type === 'image' ? 'Photo' : replyingTo.text}
            </span>
          </div>
          <button className="icon-btn" onClick={() => setReplyingTo(null)} aria-label="Cancel reply">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}

      <MessageInput
        onSend={sendText}
        onSendImage={sendImage}
        onSendVoice={sendVoice}
        onTypingChange={onTypingChange}
        onError={toast}
        focusKey={replyingTo ? replyTick : null}
        disabled={composerDisabled}
        placeholder={requestState === 'accepted' ? 'Write a message' : 'Send your message request'}
      />
    </section>
  );
}
