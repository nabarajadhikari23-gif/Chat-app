import { useCallback, useEffect, useRef, useState } from 'react';
import api, { getErrorMessage } from '../api/axios.js';
import { useSocket } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Sidebar from '../components/Sidebar.jsx';
import ChatWindow from '../components/ChatWindow.jsx';
import '../styles/Chat.css';

export default function Chat() {
  const { socket } = useSocket();
  const toast = useToast();

  const [users, setUsers] = useState([]); // conversation list with unread counts
  const [search, setSearch] = useState('');
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [selected, setSelected] = useState(null); // user whose chat is open

  const requestId = useRef(0); // ignores out-of-date search responses
  const usersRef = useRef(users);
  usersRef.current = users;

  const loadUsers = useCallback(
    async (term) => {
      const id = ++requestId.current;
      try {
        const { data } = await api.get('/users', { params: { search: term } });
        if (id === requestId.current) setUsers(data.users);
      } catch (err) {
        toast(getErrorMessage(err));
      } finally {
        if (id === requestId.current) setLoadingUsers(false);
      }
    },
    [toast]
  );

  // Search with a short delay so we don't call the API on every keystroke
  useEffect(() => {
    const t = setTimeout(() => loadUsers(search), 300);
    return () => clearTimeout(t);
  }, [search, loadUsers]);

  // New message from anyone: update the sidebar preview and unread badge
  useEffect(() => {
    if (!socket) return;

    const onNewMessage = (msg) => {
      const fromId = msg.sender;
      // Sender not in the current list (e.g. active search): reload the list
      if (!usersRef.current.some((u) => u._id === fromId)) {
        loadUsers(search);
        return;
      }
      setUsers((prev) => {
        const idx = prev.findIndex((u) => u._id === fromId);
        if (idx === -1) return prev;
        const isOpen = selected?._id === fromId;
        const updated = {
          ...prev[idx],
          lastMessage: msg,
          unreadCount: isOpen ? 0 : (prev[idx].unreadCount || 0) + 1,
        };
        return [updated, ...prev.filter((_, i) => i !== idx)];
      });
    };

    socket.on('newMessage', onNewMessage);
    return () => socket.off('newMessage', onNewMessage);
  }, [socket, selected, search, loadUsers]);

  const handleSelect = (u) => {
    setSelected(u);
    // Opening a chat clears its unread badge
    setUsers((prev) => prev.map((x) => (x._id === u._id ? { ...x, unreadCount: 0 } : x)));
  };

  // After I send a message, update the preview and move the chat to the top
  const handleMessageSent = (msg, toId) => {
    setUsers((prev) => {
      const idx = prev.findIndex((u) => u._id === toId);
      if (idx === -1) return prev;
      return [{ ...prev[idx], lastMessage: msg }, ...prev.filter((_, i) => i !== idx)];
    });
  };

  return (
    // "has-chat" is used by the CSS to show only the chat on small screens
    <div className={`chat-page ${selected ? 'has-chat' : ''}`}>
      <Sidebar
        users={users}
        loading={loadingUsers}
        search={search}
        onSearch={setSearch}
        selectedId={selected?._id}
        onSelect={handleSelect}
      />
      <main className="chat-main">
        {selected ? (
          <ChatWindow
            key={selected._id}
            chatUser={selected}
            onBack={() => setSelected(null)}
            onMessageSent={handleMessageSent}
          />
        ) : (
          <div className="chat-empty">
            <h2>Select a conversation</h2>
            <p>Choose someone from the list, or search by name or email to start chatting.</p>
          </div>
        )}
      </main>
    </div>
  );
}
