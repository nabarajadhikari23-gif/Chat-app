import { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext.jsx';
import { API_URL } from '../api/axios.js';

const SocketContext = createContext({ socket: null, onlineUsers: new Set() });

export function SocketProvider({ children }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState(new Set());

  // Connect when a user logs in, disconnect when they log out
  useEffect(() => {
    if (!user) {
      setSocket(null);
      setOnlineUsers(new Set());
      return;
    }

    // withCredentials sends the auth cookie with the socket handshake.
    // An empty API_URL means "connect to the same address as the page".
    const s = io(API_URL || undefined, { withCredentials: true });

    s.on('online_users', (ids) => setOnlineUsers(new Set(ids)));
    s.on('user_online', (id) => setOnlineUsers((prev) => new Set(prev).add(id)));
    s.on('user_offline', (id) =>
      setOnlineUsers((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      })
    );

    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, [user?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <SocketContext.Provider value={{ socket, onlineUsers }}>{children}</SocketContext.Provider>
  );
}

export const useSocket = () => useContext(SocketContext);
