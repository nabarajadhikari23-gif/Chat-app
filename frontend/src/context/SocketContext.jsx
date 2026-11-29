import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext.jsx';
import { API_URL } from '../api/axios.js';

const SocketContext = createContext({
  socket: null,
  onlineUsers: new Set(),
  userStatus: {},
});

export function SocketProvider({ children }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState(new Set());
  const [userStatus, setUserStatus] = useState({});

  useEffect(() => {
    if (!user) {
      setSocket(null);
      setOnlineUsers(new Set());
      setUserStatus({});
      return undefined;
    }

    // withCredentials sends the httpOnly session cookie with the handshake
    const s = io(API_URL || undefined, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionDelay: 800,
      reconnectionDelayMax: 5000,
    });

    const onOnline = (ids) => setOnlineUsers(new Set(ids));

    const onStatus = ({ userId, isOnline, lastSeen }) => {
      setUserStatus((prev) => ({ ...prev, [userId]: { isOnline, lastSeen } }));
      setOnlineUsers((prev) => {
        const next = new Set(prev);
        if (isOnline) next.add(userId);
        else next.delete(userId);
        return next;
      });
    };

    s.on('online_users', onOnline);
    s.on('user_status_changed', onStatus);
    setSocket(s);

    return () => {
      s.off('online_users', onOnline);
      s.off('user_status_changed', onStatus);
      s.disconnect();
    };
  }, [user?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A stable value keeps every consumer from re-rendering for nothing
  const value = useMemo(() => ({ socket, onlineUsers, userStatus }), [socket, onlineUsers, userStatus]);

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);
