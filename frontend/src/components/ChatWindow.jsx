import { useEffect, useRef, useState } from 'react';
import api, { getErrorMessage } from '../api/axios.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import MessageBubble from './MessageBubble.jsx';
import MessageInput from './MessageInput.jsx';
import '../styles/ChatWindow.css';

// Adds a message unless it is already in the list (guards against duplicates)
const addMessage = (list, msg) => (list.some((m) => m._id === msg._id) ? list : [...list, msg]);

export default function ChatWindow({ chatUser, onBack, onMessageSent }) {
  const { user } = useAuth();
  const { socket, onlineUsers } = useSocket();
  const toast = useToast();

  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [typing, setTyping] = useState(false);
  const bottomRef = useRef(null);
  const typingTimer = useRef(null);

  const isOnline = onlineUsers.has(chatUser._id);

  // Load saved messages from MongoDB when the chat opens
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get(`/messages/${chatUser._id}`)
      .then(({ data }) => {
        if (!cancelled) setMessages(data.messages);
      })
      .catch((err) => toast(getErrorMessage(err)))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chatUser._id, toast]);

  // Real-time events for this conversation
  useEffect(() => {
    if (!socket) return;

    const onNewMessage = (msg) => {
      if (msg.sender !== chatUser._id) return; // belongs to another chat
      setMessages((prev) => addMessage(prev, msg));
      setTyping(false);
      socket.emit('mark_read', { from: chatUser._id }); // I'm looking at it
    };
    const onTyping = ({ from }) => {
      if (from !== chatUser._id) return;
      setTyping(true);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), 3000); // safety timeout
    };
    const onStopTyping = ({ from }) => {
      if (from === chatUser._id) setTyping(false);
    };

    socket.on('newMessage', onNewMessage);
    socket.on('typing', onTyping);
    socket.on('stop_typing', onStopTyping);
    return () => {
      socket.off('newMessage', onNewMessage);
      socket.off('typing', onTyping);
      socket.off('stop_typing', onStopTyping);
      clearTimeout(typingTimer.current);
    };
  }, [socket, chatUser._id]);

  // Auto-scroll to the newest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typing]);

  // Returns true on success so the input knows whether to clear itself
  const handleSend = async (text) => {
    try {
      const { data } = await api.post(`/messages/send/${chatUser._id}`, { text });
      setMessages((prev) => addMessage(prev, data.message));
      onMessageSent(data.message, chatUser._id);
      return true;
    } catch (err) {
      toast(getErrorMessage(err));
      return false;
    }
  };

  const handleTypingChange = (isTyping) => {
    socket?.emit(isTyping ? 'typing' : 'stop_typing', { to: chatUser._id });
  };

  return (
    <section className="chat-window">
      <header className="chat-header">
        <button className="back-btn" onClick={onBack} aria-label="Back to conversations">
          &larr;
        </button>
        <div className="avatar">{chatUser.name.charAt(0).toUpperCase()}</div>
        <div className="chat-header-info">
          <span className="chat-header-name">{chatUser.name}</span>
          <span className={`chat-header-status ${isOnline ? 'online' : ''}`}>
            {typing ? 'typing...' : isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
      </header>

      <div className="chat-messages">
        {loading && (
          <div className="chat-state">
            <div className="spinner" aria-label="Loading messages" />
          </div>
        )}
        {!loading && messages.length === 0 && (
          <p className="chat-state">No messages yet. Say hello to {chatUser.name}!</p>
        )}
        {!loading &&
          messages.map((m) => (
            <MessageBubble key={m._id} message={m} isOwn={m.sender === user._id} />
          ))}
        {typing && (
          <div className="typing-bubble" aria-label={`${chatUser.name} is typing`}>
            <span /> <span /> <span />
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <MessageInput onSend={handleSend} onTypingChange={handleTypingChange} />
    </section>
  );
}
