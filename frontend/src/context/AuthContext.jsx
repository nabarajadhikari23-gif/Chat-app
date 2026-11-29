import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api from '../api/axios.js';

const AuthContext = createContext(null);

const ACCOUNTS_KEY = 'chat.knownAccounts';

const readAccounts = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
};

// Remembers the accounts used on this device so switching is one tap.
const rememberAccount = (user) => {
  if (!user?.email) return readAccounts();
  const entry = {
    _id: user._id,
    email: user.email,
    name: user.name,
    avatar: user.avatar || '',
  };
  const next = [entry, ...readAccounts().filter((a) => a.email !== entry.email)].slice(0, 5);
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
  return next;
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [knownAccounts, setKnownAccounts] = useState(readAccounts);

  const refreshUser = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/me');
      setUser(data.user);
      setKnownAccounts(rememberAccount(data.user));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  // Theme lives on the account, so it follows the person between devices.
  useEffect(() => {
    const theme = user?.settings?.theme || 'system';
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [user?.settings?.theme]);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    setUser(data.user);
    setKnownAccounts(rememberAccount(data.user));
    return data.user;
  };

  const signup = async (form) => {
    const { data } = await api.post('/auth/signup', form);
    if (data.user) {
      setUser(data.user);
      setKnownAccounts(rememberAccount(data.user));
    }
    return data;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
    }
  };

  const updateUser = (updates) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...updates };
      setKnownAccounts(rememberAccount(next));
      return next;
    });
  };

  const forgetAccount = (email) => {
    const next = readAccounts().filter((a) => a.email !== email);
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
    setKnownAccounts(next);
  };

  // Signing out but keeping the account on the switch list
  const switchAccount = async () => {
    await logout();
  };

  const value = useMemo(
    () => ({
      user,
      loading,
      login,
      signup,
      logout,
      switchAccount,
      updateUser,
      refreshUser,
      knownAccounts,
      forgetAccount,
    }),
    [user, loading, knownAccounts]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
