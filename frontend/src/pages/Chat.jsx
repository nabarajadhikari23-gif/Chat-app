import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import api, { getErrorMessage } from '../api/axios.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Sidebar from '../components/Sidebar.jsx';
import ChatWindow from '../components/ChatWindow.jsx';
import ProfileModal from '../components/ProfileModal.jsx';
import Avatar from '../components/Avatar.jsx';
import '../styles/Chat.css';

const stateFromRelationship = (relationship) => {
  if (relationship === 'accepted') return 'accepted';
  if (relationship === 'request_sent') return 'request_sent';
  if (relationship === 'request_received') return 'request_received';
  if (relationship === 'declined_by_me' || relationship === 'declined_by_them') return 'declined_by_them';
  return 'none';
};

export default function Chat() {
  const { user: me, loading: authLoading } = useAuth();
  const { socket, onlineUsers, userStatus } = useSocket();
  const toast = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState({ chats: [], requests: [], contacts: [], unreadTotal: 0 });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('chats');
  const [selected, setSelected] = useState(null);
  const [profileTarget, setProfileTarget] = useState(null);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const reloadTimer = useRef(null);
  const respondingRef = useRef(new Set());
  const selectedRef = useRef(null);
  const dataRef = useRef(data);
  selectedRef.current = selected;
  dataRef.current = data;

  const loadOverview = useCallback(async () => {
    try {
      const { data: payload } = await api.get('/users/overview');
      setData(payload);
    } catch (err) {
      if (err.response?.status !== 401) toast(getErrorMessage(err, 'Could not load your chats'));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const reloadSoon = useCallback(() => {
    clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(loadOverview, 200);
  }, [loadOverview]);

  useEffect(() => () => clearTimeout(reloadTimer.current), []);

  // Search people (never by email)
  useEffect(() => {
    const term = search.trim();
    if (term.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const { data: payload } = await api.get('/users/search', { params: { q: term } });
        setResults(payload.users);
      } catch (err) {
        toast(getErrorMessage(err, 'Search failed'));
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [search, toast]);

  // Live updates for the sidebar
  useEffect(() => {
    if (!socket) return undefined;

    const onNewMessage = (message) => {
      reloadSoon();
      const fromId = String(message.sender);
      if (selectedRef.current && fromId === String(selectedRef.current._id)) {
        socket.emit('mark_read', { from: fromId });
      }

      // The tab is in the background (or the phone screen is off): raise a
      // system notification so the message is noticed without the app open.
      if (document.hidden && fromId !== String(me?._id)) {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          const body =
            message.type === 'audio'
              ? 'Voice message'
              : message.type === 'image'
                ? 'Photo'
                : String(message.text || 'New message').slice(0, 120);
          const title = message.senderProfile?.name || 'New message';
          const options = { body, icon: '/icon-192.png', tag: `chat-${fromId}` };

          // Phones only accept notifications through the service worker.
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready
              .then((registration) => registration.showNotification(title, options))
              .catch(() => {});
          } else {
            try {
              const note = new Notification(title, options);
              note.onclick = () => {
                window.focus();
                note.close();
              };
            } catch {
              /* nothing else to fall back to */
            }
          }
        }
      }
    };

    const onRequest = ({ from }) => {
      toast(`${from?.name || 'Someone'} sent you a message request`, 'info');
      reloadSoon();
    };

    const onAccepted = () => reloadSoon();

    const onDeclined = () => {
      toast('Your message request was declined', 'warning');
      reloadSoon();
    };

    const onRemoved = ({ by }) => {
      if (selectedRef.current && String(by) === String(selectedRef.current._id)) {
        setSelected(null);
      }
      reloadSoon();
    };

    const onCancelled = () => reloadSoon();

    socket.on('newMessage', onNewMessage);
    socket.on('request:new', onRequest);
    socket.on('request:accepted', onAccepted);
    socket.on('request:declined', onDeclined);
    socket.on('contact:removed', onRemoved);
    socket.on('request:cancelled', onCancelled);
    socket.on('messages_read', reloadSoon);

    return () => {
      socket.off('newMessage', onNewMessage);
      socket.off('request:new', onRequest);
      socket.off('request:accepted', onAccepted);
      socket.off('request:declined', onDeclined);
      socket.off('contact:removed', onRemoved);
      socket.off('request:cancelled', onCancelled);
      socket.off('messages_read', reloadSoon);
    };
  }, [socket, reloadSoon, toast, me?._id]);

  // The tab title shows how many messages are waiting
  useEffect(() => {
    const total = data.unreadTotal || 0;
    document.title = total > 0 ? `(${total}) Chat` : 'Chat';
    return () => {
      document.title = 'Chat';
    };
  }, [data.unreadTotal]);

  // Every handler below is stable, so live updates never re-mount the thread
  const openChat = useCallback((person) => {
    if (!person?._id) return;
    setSelected({
      _id: person._id,
      name: person.name,
      username: person.username || '',
      avatar: person.avatar || '',
      bio: person.bio || '',
      isOnline: person.isOnline,
      lastSeen: person.lastSeen,
      requestState: person.requestState || 'accepted',
      requestId: person.requestId || null,
    });
    setSearch('');
    setResults([]);
  }, []);

  const openFromSearch = useCallback(
    (person) => {
      openChat({
        ...person,
        requestState: stateFromRelationship(person.relationship),
        requestId: person.requestId || null,
      });
    },
    [openChat]
  );

  const respondToRequest = useCallback(
    async (request, action) => {
      // `_id` is the other person; the API wants the request row stored beside it.
      const requestId = request.requestId || request._id;
      if (!requestId || respondingRef.current.has(requestId)) return;
      respondingRef.current.add(requestId);
      try {
        await api.patch(`/contacts/requests/${requestId}/${action}`);
        toast(action === 'accept' ? 'Request accepted' : 'Request declined', 'success');
        if (action === 'accept') {
          openChat({ ...request, requestState: 'accepted', requestId });
        }
        loadOverview();
      } catch (err) {
        toast(getErrorMessage(err));
        // The row may already have been answered in another tab or device
        if (err.response?.status === 404) loadOverview();
      } finally {
        respondingRef.current.delete(requestId);
      }
    },
    [loadOverview, openChat, toast]
  );

  const handleMessageSent = useCallback(
    (message, peerId) => {
      const existing = dataRef.current.chats.find((chat) => chat._id === peerId);
      if (!existing) {
        // A brand new conversation: pull the full row from the server
        loadOverview();
        return;
      }
      const updated = {
        ...existing,
        lastMessage: { text: message.text || 'Photo', createdAt: message.createdAt, sender: message.sender },
      };
      setData((prev) => ({
        ...prev,
        chats: [updated, ...prev.chats.filter((c) => c._id !== peerId)],
      }));
    },
    [loadOverview]
  );

  const handleConversationChanged = useCallback(() => {
    loadOverview();
    if (selectedRef.current) {
      setSelected((prev) => (prev ? { ...prev, requestState: 'accepted' } : prev));
    }
  }, [loadOverview]);

  const handleBack = useCallback(() => setSelected(null), []);

  const handleOpenProfile = useCallback((person) => {
    if (!person?._id) return;
    setProfileTarget({ userId: person._id, initialUser: person });
  }, []);

  const handleOwnProfile = useCallback(() => {
    if (me?._id) setProfileTarget({ userId: me._id, initialUser: me });
  }, [me]);

  const handleTabChange = useCallback((next) => {
    setTab(next);
    if (next !== 'chats') setSelected(null);
  }, []);

  if (!me && !authLoading) return <Navigate to="/login" replace />;

  const activeSelection = selected;

  return (
    <div className={`chat-page ${activeSelection ? 'has-chat' : ''}`}>
      <Sidebar
        me={me}
        tab={tab}
        onTabChange={handleTabChange}
        chats={data.chats}
        requests={data.requests}
        contacts={data.contacts}
        loading={loading}
        onlineUsers={onlineUsers}
        userStatus={userStatus}
        selectedId={activeSelection?._id}
        onOpenChat={openChat}
        onOpenProfile={handleOpenProfile}
        onRespond={respondToRequest}
        search={search}
        onSearchChange={setSearch}
        searchResults={results}
        searching={searching}
        onPickSearchResult={openFromSearch}
        onOwnProfile={handleOwnProfile}
        requestCount={data.requests.length}
      />

      <main className="chat-main">
        {activeSelection ? (
          <ChatWindow
            key={activeSelection._id}
            chatUser={activeSelection}
            onBack={handleBack}
            onMessageSent={handleMessageSent}
            onOpenProfile={handleOpenProfile}
            onConversationChanged={handleConversationChanged}
          />
        ) : (
          <div className="welcome-pane">
            <div className="welcome-card">
              <Avatar user={me} size="lg" />
              <h2>Welcome back{me?.name ? `, ${me.name.split(' ')[0]}` : ''}</h2>
              <p>
                Search for someone by name or @username to start a conversation. People only appear in
                Chats after you message them.
              </p>
              <div className="welcome-actions">
                <button className="btn btn-primary" onClick={handleOwnProfile}>
                  View my profile
                </button>
                <button className="btn btn-secondary" onClick={() => navigate('/settings')}>
                  Settings
                </button>
              </div>
              {data.unreadTotal > 0 && (
                <p className="welcome-unread">
                  You have {data.unreadTotal} unread message{data.unreadTotal === 1 ? '' : 's'}.
                </p>
              )}
            </div>
          </div>
        )}
      </main>

      {profileTarget && (
        <ProfileModal
          userId={profileTarget.userId}
          initialUser={profileTarget.initialUser}
          onClose={() => setProfileTarget(null)}
          onMessage={openChat}
          onChanged={loadOverview}
        />
      )}
    </div>
  );
}
