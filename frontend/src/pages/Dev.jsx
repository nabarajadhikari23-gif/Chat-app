import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { getErrorMessage } from '../api/axios.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Avatar from '../components/Avatar.jsx';
import '../styles/Dev.css';

const TABS = [
  { id: 'overview', label: 'Overview', hint: 'Numbers and system state' },
  { id: 'users', label: 'Users', hint: 'Passwords, email, sessions' },
  { id: 'chats', label: 'Conversations', hint: 'Requests and chat links' },
  { id: 'messages', label: 'Messages', hint: 'Read and delete' },
];

const STRONG = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;

const randomPassword = () => {
  const letters = Math.random().toString(36).slice(2, 7);
  const digits = Math.floor(100 + Math.random() * 900);
  return `Chat-${letters}${digits}`;
};

const shortDate = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
};

const clock = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const ago = (value) => {
  if (!value) return 'never';
  const seconds = Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  return `${Math.round(seconds / 86400)}d ago`;
};

const uptime = (seconds = 0) => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
};

export default function Dev() {
  const { user } = useAuth();
  const toast = useToast();

  const [status, setStatus] = useState('checking');
  const [denied, setDenied] = useState('');
  const [deniedCode, setDeniedCode] = useState('');
  const [tab, setTab] = useState('overview');

  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [chats, setChats] = useState([]);
  const [messages, setMessages] = useState([]);

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [query, setQuery] = useState('');
  const [chatStatus, setChatStatus] = useState('all');
  const [messageUser, setMessageUser] = useState('');

  const [editor, setEditor] = useState(null); // { id, mode }
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(null);
  const [draftPassword, setDraftPassword] = useState('');
  const [savedPassword, setSavedPassword] = useState('');
  const [draft, setDraft] = useState({ name: '', username: '', email: '' });

  const [showCreate, setShowCreate] = useState(false);
  const [newUser, setNewUser] = useState({ name: '', email: '', username: '', password: '', verified: true });

  const copy = useCallback(
    async (value) => {
      try {
        await navigator.clipboard.writeText(value);
        toast('Copied to clipboard', 'success');
      } catch {
        toast('Could not copy. Select the text instead.');
      }
    },
    [toast]
  );

  // Gate: the server decides, never the client alone
  useEffect(() => {
    let alive = true;
    api
      .get('/admin/me')
      .then(() => {
        if (alive) setStatus('ready');
      })
      .catch((err) => {
        if (!alive) return;
        setDenied(getErrorMessage(err, 'This console is not available.'));
        setDeniedCode(err.response?.data?.code || '');
        setStatus('denied');
      });
    return () => {
      alive = false;
    };
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/overview');
      setOverview(data);
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadUsers = useCallback(
    async (term) => {
      setLoading(true);
      try {
        const { data } = await api.get('/admin/users', { params: { q: term || undefined } });
        setUsers(data.users);
      } catch (err) {
        toast(getErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  const loadChats = useCallback(
    async (state) => {
      setLoading(true);
      try {
        const { data } = await api.get('/admin/conversations', {
          params: { status: state === 'all' ? undefined : state },
        });
        setChats(data.conversations);
      } catch (err) {
        toast(getErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  const loadMessages = useCallback(
    async (userId) => {
      setLoading(true);
      try {
        const { data } = await api.get('/admin/messages', {
          params: { userId: userId || undefined },
        });
        setMessages(data.messages);
      } catch (err) {
        toast(getErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (status !== 'ready') return;
    if (tab === 'overview') loadOverview();
    if (tab === 'chats') loadChats(chatStatus);
    if (tab === 'messages') loadMessages(messageUser);
    // The filter values are applied by their own handlers; this runs on tab change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, tab]);

  // Typing in the search box only refetches once the typing pauses
  useEffect(() => {
    if (status !== 'ready' || tab !== 'users') return undefined;
    const timer = setTimeout(() => loadUsers(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [status, tab, query, loadUsers]);

  const refresh = () => {
    if (tab === 'overview') loadOverview();
    if (tab === 'users') loadUsers(query.trim());
    if (tab === 'chats') loadChats(chatStatus);
    if (tab === 'messages') loadMessages(messageUser);
  };

  const openEditor = (target, mode) => {
    setEditor({ id: target._id, mode });
    setDraftPassword('');
    setSavedPassword('');
    setDraft({ name: target.name, username: target.username, email: target.email });
  };

  const closeEditor = () => {
    setEditor(null);
    setDraftPassword('');
    setSavedPassword('');
  };

  // The full record for one account: stored hash, devices, chats.
  const openDetail = async (target) => {
    if (detail?.user?._id === target._id) {
      setDetail(null);
      return;
    }
    setDetailLoading(target._id);
    try {
      const { data } = await api.get(`/admin/users/${target._id}`);
      setDetail(data);
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setDetailLoading(null);
    }
  };

  const applyPassword = async (target) => {
    if (!STRONG.test(draftPassword)) {
      toast('Use at least 8 characters with a letter and a number');
      return;
    }
    setBusy(true);
    try {
      await api.post(`/admin/users/${target._id}/password`, { password: draftPassword });
      setSavedPassword(draftPassword);
      toast(`Password set for ${target.name}`, 'success');
      loadUsers(query.trim());
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const saveDetails = async (target) => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/admin/users/${target._id}`, draft);
      setUsers((rows) => rows.map((row) => (row._id === target._id ? { ...row, ...data.user } : row)));
      toast('Account updated', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const setVerified = async (target, verified) => {
    try {
      const { data } = await api.patch(`/admin/users/${target._id}`, { emailVerified: verified });
      setUsers((rows) => rows.map((row) => (row._id === target._id ? { ...row, ...data.user } : row)));
      toast(verified ? 'Email marked as verified' : 'Email marked as unverified', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const unlock = async (target) => {
    try {
      await api.post(`/admin/users/${target._id}/unlock`);
      setUsers((rows) =>
        rows.map((row) => (row._id === target._id ? { ...row, locked: false, lockUntil: null } : row))
      );
      toast('Lockout cleared', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const signOutEverywhere = async (target) => {
    if (!window.confirm(`Sign ${target.name} out of every device?`)) return;
    try {
      await api.post(`/admin/users/${target._id}/sign-out`);
      setUsers((rows) => rows.map((row) => (row._id === target._id ? { ...row, devices: 0 } : row)));
      toast('All sessions ended', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const removeUser = async (target) => {
    if (!window.confirm(`Delete ${target.name} and every message they sent or received? This cannot be undone.`)) {
      return;
    }
    try {
      await api.delete(`/admin/users/${target._id}`);
      setUsers((rows) => rows.filter((row) => row._id !== target._id));
      toast('Account deleted', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const createUser = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/admin/users', {
        name: newUser.name,
        email: newUser.email,
        username: newUser.username,
        password: newUser.password,
        emailVerified: newUser.verified,
      });
      toast(`${newUser.name} created`, 'success');
      setNewUser({ name: '', email: '', username: '', password: '', verified: true });
      setShowCreate(false);
      loadUsers(query.trim());
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const deleteChat = async (chat) => {
    if (!window.confirm('Delete this conversation link and every message between the two people?')) return;
    try {
      await api.delete(`/admin/conversations/${chat._id}`);
      setChats((rows) => rows.filter((row) => row._id !== chat._id));
      toast('Conversation deleted', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const deleteMessage = async (message) => {
    if (!window.confirm('Delete this message for both people?')) return;
    try {
      await api.delete(`/admin/messages/${message._id}`);
      setMessages((rows) => rows.filter((row) => row._id !== message._id));
      toast('Message deleted', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const counts = useMemo(() => overview?.counts || {}, [overview]);

  if (status === 'checking') {
    return (
      <div className="dev-gate">
        <div className="spinner" aria-label="Checking access" />
      </div>
    );
  }

  if (status === 'denied') {
    return (
      <div className="dev-gate">
        <div className="dev-denied">
          <span className="dev-denied-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <rect x="4" y="10" width="16" height="10" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
          </span>
          <h1>Developer console is locked</h1>
          <p>{denied}</p>
          <p className="dev-denied-help">
            {deniedCode === 'ADMIN_NOT_CONFIGURED' ? (
              <>
                The server has no <code>ADMIN_EMAILS</code> value at all, so the console is locked for
                everyone. Add your signup email to it, then restart: with Docker it lives in the project{' '}
                <code>.env</code> and you run <code>docker compose up -d</code>; when the backend runs
                directly it lives in <code>backend/.env</code>. On Render, open the service{' '}
                <strong> Environment</strong> page, add <code>ADMIN_EMAILS</code> and let it redeploy.
              </>
            ) : (
              <>
                You are signed in as <code>{user?.email || 'this account'}</code>, and that exact address has
                to be in the server's <code>ADMIN_EMAILS</code> list. Fix the spelling or spacing, then
                restart the backend so it reloads the file.
              </>
            )}
          </p>
          <p className="dev-denied-help">
            One command does all of it: <code>npm run admin -- your@gmail.com</code>
          </p>
          {user?.email && (
            <div className="dev-denied-mail">
              <span>Your account</span>
              <code>{user.email}</code>
              <button className="dev-btn" onClick={() => copy(user.email)}>
                Copy
              </button>
            </div>
          )}
          <Link to="/" className="btn btn-secondary">
            Back to chats
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="dev-page">
      <header className="dev-top">
        <Link to="/" className="dev-back">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
          Chats
        </Link>

        <div className="dev-title">
          <span className="dev-pulse" aria-hidden="true" />
          Developer console
          <span className="dev-env">{overview?.system?.environment || 'server'}</span>
        </div>

        <div className="dev-me">
          <span className="dev-me-name">{user?.name}</span>
          <Avatar user={user} size="sm" />
        </div>
      </header>

      <main className="dev-shell">
        <aside className="dev-nav">
          {TABS.map((item) => (
            <button
              key={item.id}
              className={tab === item.id ? 'active' : ''}
              onClick={() => setTab(item.id)}
            >
              <strong>{item.label}</strong>
              <span>{item.hint}</span>
            </button>
          ))}
          <div className="dev-nav-foot">
            <button className="dev-btn" onClick={refresh} disabled={loading}>
              {loading ? 'Loading…' : 'Refresh'}
            </button>
            <Link to="/settings" className="dev-link-btn">
              Account settings
            </Link>
          </div>
        </aside>

        <section className="dev-main">
          {tab === 'overview' && (
            <>
              <div className="dev-stats">
                {[
                  ['Accounts', counts.users],
                  ['Verified', counts.verified],
                  ['Online now', counts.online],
                  ['Messages', counts.messages],
                  ['Chats', counts.conversations],
                  ['Pending requests', counts.pendingRequests],
                ].map(([label, value]) => (
                  <div key={label} className="dev-stat">
                    <span>{label}</span>
                    <strong>{value ?? '—'}</strong>
                  </div>
                ))}
              </div>

              <div className="dev-split">
                <div className="dev-card">
                  <h2>Last 24 hours</h2>
                  <div className="dev-mini-stats">
                    <div>
                      <strong>{overview?.last24h?.users ?? '—'}</strong>
                      <span>new accounts</span>
                    </div>
                    <div>
                      <strong>{overview?.last24h?.messages ?? '—'}</strong>
                      <span>new messages</span>
                    </div>
                  </div>

                  <h2 className="dev-sub">Newest accounts</h2>
                  <ul className="dev-plain-list">
                    {(overview?.recentUsers || []).map((row) => (
                      <li key={row._id}>
                        <Avatar user={row} size="xs" />
                        <div>
                          <strong>{row.name}</strong>
                          <code>{row.email}</code>
                        </div>
                        <span className={`dev-badge ${row.emailVerified ? 'ok' : 'warn'}`}>
                          {row.emailVerified ? 'verified' : 'pending'}
                        </span>
                      </li>
                    ))}
                    {!overview?.recentUsers?.length && <li className="dev-empty">No accounts yet.</li>}
                  </ul>
                </div>

                <div className="dev-card">
                  <h2>Server</h2>
                  <dl className="dev-kv">
                    <div>
                      <dt>Environment</dt>
                      <dd>{overview?.system?.environment || '—'}</dd>
                    </div>
                    <div>
                      <dt>Node</dt>
                      <dd>{overview?.system?.node || '—'}</dd>
                    </div>
                    <div>
                      <dt>Uptime</dt>
                      <dd>{overview?.system ? uptime(overview.system.uptime) : '—'}</dd>
                    </div>
                    <div>
                      <dt>Memory</dt>
                      <dd>{overview?.system ? `${overview.system.memory} MB` : '—'}</dd>
                    </div>
                    <div>
                      <dt>Database</dt>
                      <dd>{overview?.system?.database || '—'}</dd>
                    </div>
                    <div>
                      <dt>Push</dt>
                      <dd>{overview?.system?.push || '—'}</dd>
                    </div>
                    <div>
                      <dt>Email</dt>
                      <dd>{overview?.system?.email || '—'}</dd>
                    </div>
                    <div>
                      <dt>Admins</dt>
                      <dd>{(overview?.system?.adminEmails || []).join(', ') || 'none configured'}</dd>
                    </div>
                  </dl>

                  <h2 className="dev-sub">Latest messages</h2>
                  <ul className="dev-plain-list">
                    {(overview?.recentMessages || []).map((row) => (
                      <li key={row._id}>
                        <div>
                          <strong>
                            {row.sender?.name || 'Someone'} → {row.receiver?.name || 'someone'}
                          </strong>
                          <p>{row.deleted ? 'deleted' : row.text || `[${row.type}]`}</p>
                        </div>
                        <span className="dev-time">{ago(row.createdAt)}</span>
                      </li>
                    ))}
                    {!overview?.recentMessages?.length && <li className="dev-empty">No messages yet.</li>}
                  </ul>
                </div>
              </div>
            </>
          )}

          {tab === 'users' && (
            <>
              <div className="dev-toolbar">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name, @username or email"
                  aria-label="Search users"
                />
                <button className="dev-btn primary" onClick={() => setShowCreate((open) => !open)}>
                  {showCreate ? 'Cancel' : 'New account'}
                </button>
              </div>

              {showCreate && (
                <form className="dev-card dev-create" onSubmit={createUser}>
                  <h2>Create an account</h2>
                  <div className="dev-form-grid">
                    <label>
                      Name
                      <input
                        value={newUser.name}
                        onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                        required
                        maxLength={50}
                      />
                    </label>
                    <label>
                      Username <span className="dev-optional">optional</span>
                      <input
                        value={newUser.username}
                        onChange={(e) => setNewUser({ ...newUser, username: e.target.value.toLowerCase() })}
                        pattern="[a-z0-9._]{3,30}"
                        maxLength={30}
                      />
                    </label>
                    <label>
                      Email
                      <input
                        type="email"
                        value={newUser.email}
                        onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                        required
                      />
                    </label>
                    <label>
                      Password
                      <span className="dev-inline-input">
                        <input
                          value={newUser.password}
                          onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                          minLength={8}
                          required
                        />
                        <button
                          type="button"
                          className="dev-btn"
                          onClick={() => setNewUser({ ...newUser, password: randomPassword() })}
                        >
                          Generate
                        </button>
                      </span>
                    </label>
                  </div>
                  <label className="dev-check">
                    <input
                      type="checkbox"
                      checked={newUser.verified}
                      onChange={(e) => setNewUser({ ...newUser, verified: e.target.checked })}
                    />
                    Mark the email as verified (skips the confirmation link)
                  </label>
                  <button className="dev-btn primary" disabled={busy}>
                    {busy ? 'Creating…' : 'Create account'}
                  </button>
                </form>
              )}

              <div className="dev-count">
                {users.length} account{users.length === 1 ? '' : 's'}
              </div>

              <ul className="dev-users">
                {users.map((row) => (
                  <li key={row._id} className="dev-user">
                    <div className="dev-user-main">
                      <Avatar user={row} size="md" showStatus online={row.isOnline} />
                      <div className="dev-user-id">
                        <div className="dev-user-name">
                          <strong>{row.name}</strong>
                          {row.username && <span className="dev-handle">@{row.username}</span>}
                          {row.isAdmin && <span className="dev-badge admin">admin</span>}
                          {row.locked && <span className="dev-badge danger">locked</span>}
                        </div>
                        <div className="dev-user-mail">
                          <code>{row.email}</code>
                          <button className="dev-link-btn" onClick={() => copy(row.email)}>
                            copy
                          </button>
                          <span className={`dev-badge ${row.emailVerified ? 'ok' : 'warn'}`}>
                            {row.emailVerified ? 'verified' : 'unverified'}
                          </span>
                        </div>
                      </div>
                      <dl className="dev-user-meta">
                        <div>
                          <dt>Joined</dt>
                          <dd>{shortDate(row.createdAt)}</dd>
                        </div>
                        <div>
                          <dt>Messages</dt>
                          <dd>{row.messages}</dd>
                        </div>
                        <div>
                          <dt>Devices</dt>
                          <dd>{row.devices}</dd>
                        </div>
                        <div>
                          <dt>Seen</dt>
                          <dd>{row.isOnline ? 'online' : ago(row.lastSeen)}</dd>
                        </div>
                      </dl>
                    </div>

                    <div className="dev-user-actions">
                      <button className="dev-btn" onClick={() => openDetail(row)} disabled={detailLoading === row._id}>
                        {detailLoading === row._id ? 'Loading…' : 'Inspect'}
                      </button>
                      <button className="dev-btn" onClick={() => openEditor(row, 'password')}>
                        Reset password
                      </button>
                      <button className="dev-btn" onClick={() => openEditor(row, 'details')}>
                        Edit
                      </button>
                      <button className="dev-btn" onClick={() => setVerified(row, !row.emailVerified)}>
                        {row.emailVerified ? 'Unverify' : 'Verify email'}
                      </button>
                      {row.locked && (
                        <button className="dev-btn" onClick={() => unlock(row)}>
                          Unlock
                        </button>
                      )}
                      <button className="dev-btn" onClick={() => signOutEverywhere(row)}>
                        Sign out
                      </button>
                      <button className="dev-btn danger" onClick={() => removeUser(row)} disabled={row._id === user?._id}>
                        Delete
                      </button>
                    </div>

                    {editor?.id === row._id && (
                      <div className="dev-editor">
                        {editor.mode === 'password' ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              applyPassword(row);
                            }}
                          >
                            <h3>Set a new password for {row.name}</h3>
                            <div className="dev-inline-input">
                              <input
                                value={draftPassword}
                                onChange={(e) => setDraftPassword(e.target.value)}
                                placeholder="At least 8 characters with a letter and a number"
                                autoComplete="new-password"
                              />
                              <button type="button" className="dev-btn" onClick={() => setDraftPassword(randomPassword())}>
                                Generate
                              </button>
                              <button type="submit" className="dev-btn primary" disabled={busy}>
                                Apply
                              </button>
                            </div>
                            <p className="dev-hint">
                              This signs every device out and clears any pending reset link. Pass it on through a
                              channel you trust.
                            </p>
                            {savedPassword && (
                              <div className="dev-result">
                                <code>{savedPassword}</code>
                                <button type="button" className="dev-btn" onClick={() => copy(savedPassword)}>
                                  Copy
                                </button>
                              </div>
                            )}
                          </form>
                        ) : (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              saveDetails(row);
                            }}
                          >
                            <h3>Account details</h3>
                            <div className="dev-form-grid">
                              <label>
                                Name
                                <input
                                  value={draft.name}
                                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                                  maxLength={50}
                                />
                              </label>
                              <label>
                                Username
                                <input
                                  value={draft.username}
                                  onChange={(e) => setDraft({ ...draft, username: e.target.value.toLowerCase() })}
                                  pattern="[a-z0-9._]{3,30}"
                                  maxLength={30}
                                />
                              </label>
                              <label>
                                Email
                                <input
                                  type="email"
                                  value={draft.email}
                                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                                />
                              </label>
                            </div>
                            <p className="dev-hint">Changing the email marks it unverified again.</p>
                            <div className="dev-actions">
                              <button type="submit" className="dev-btn primary" disabled={busy}>
                                {busy ? 'Saving…' : 'Save changes'}
                              </button>
                              <button type="button" className="dev-btn" onClick={closeEditor}>
                                Close
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}

                    {detail?.user?._id === row._id && (
                      <div className="dev-editor">
                        <div className="dev-actions" style={{ justifyContent: 'space-between' }}>
                          <h3>Full record · {detail.user.name}</h3>
                          <button type="button" className="dev-btn" onClick={() => setDetail(null)}>
                            Close
                          </button>
                        </div>

                        <dl className="dev-kv">
                          <div>
                            <dt>User id</dt>
                            <dd>
                              <code>{detail.user._id}</code>
                            </dd>
                          </div>
                          <div>
                            <dt>Email</dt>
                            <dd>{detail.user.email}</dd>
                          </div>
                          <div>
                            <dt>Password</dt>
                            <dd>
                              {detail.user.password.algorithm}
                              {detail.user.password.cost ? ` · cost ${detail.user.password.cost}` : ''}
                            </dd>
                          </div>
                          <div>
                            <dt>Stored hash</dt>
                            <dd>
                              <code>{detail.user.password.preview}</code> · {detail.user.password.length} chars
                            </dd>
                          </div>
                          <div>
                            <dt>Failed logins</dt>
                            <dd>{detail.user.loginAttempts}</dd>
                          </div>
                          <div>
                            <dt>Locked</dt>
                            <dd>{detail.user.locked ? `until ${clock(detail.user.lockUntil)}` : 'no'}</dd>
                          </div>
                          <div>
                            <dt>Sessions</dt>
                            <dd>{detail.sessions.length}</dd>
                          </div>
                          <div>
                            <dt>Messages</dt>
                            <dd>{detail.user.messages}</dd>
                          </div>
                        </dl>

                        <p className="dev-hint">
                          A password is stored only as a one-way bcrypt hash, so the original text is
                          not in the database and cannot be recovered — not by this console and not by
                          you. If someone needs to get in, use <strong>Reset password</strong>: it sets a
                          new password and signs their devices out.
                        </p>

                        <h3 className="dev-sub">Devices</h3>
                        <ul className="dev-plain-list">
                          {detail.sessions.map((session) => (
                            <li key={session.id}>
                              <div>
                                <strong>{session.userAgent}</strong>
                                <p>
                                  {session.ip || 'unknown address'} · signed in {clock(session.createdAt)} · active{' '}
                                  {ago(session.lastActive)}
                                </p>
                              </div>
                            </li>
                          ))}
                          {!detail.sessions.length && <li className="dev-empty">No signed-in devices.</li>}
                        </ul>

                        <h3 className="dev-sub">Chats</h3>
                        <ul className="dev-plain-list">
                          {detail.conversations.map((chat) => (
                            <li key={chat._id}>
                              <div>
                                <strong>{chat.peer?.name || 'Deleted account'}</strong>
                                <p>{chat.peer?.email || '—'}</p>
                              </div>
                              <span className={`dev-badge ${chat.status}`}>{chat.status}</span>
                            </li>
                          ))}
                          {!detail.conversations.length && <li className="dev-empty">No conversations.</li>}
                        </ul>
                      </div>
                    )}
                  </li>
                ))}
                {!users.length && !loading && (
                  <li className="dev-empty-card">No account matches that search.</li>
                )}
              </ul>
            </>
          )}

          {tab === 'chats' && (
            <>
              <div className="dev-toolbar">
                <div className="dev-segment">
                  {['all', 'accepted', 'pending', 'declined', 'blocked'].map((state) => (
                    <button
                      key={state}
                      className={chatStatus === state ? 'active' : ''}
                      onClick={() => {
                        setChatStatus(state);
                        loadChats(state);
                      }}
                    >
                      {state}
                    </button>
                  ))}
                </div>
                <span className="dev-count">{chats.length} shown</span>
              </div>

              <div className="dev-table">
                <div className="dev-table-head">
                  <span>People</span>
                  <span>Status</span>
                  <span>Request notes</span>
                  <span>Updated</span>
                  <span />
                </div>
                {chats.map((chat) => (
                  <div className="dev-table-row" key={chat._id}>
                    <div className="dev-pair">
                      <strong>
                        {chat.from?.name || 'deleted'} → {chat.to?.name || 'deleted'}
                      </strong>
                      <code>
                        {chat.from?.email || '—'} / {chat.to?.email || '—'}
                      </code>
                    </div>
                    <span className={`dev-badge ${chat.status}`}>{chat.status}</span>
                    <span className="dev-cell-muted">
                      {chat.pendingMessageCount} pending message{chat.pendingMessageCount === 1 ? '' : 's'}
                    </span>
                    <span className="dev-cell-muted">{clock(chat.updatedAt)}</span>
                    <button className="dev-btn danger" onClick={() => deleteChat(chat)}>
                      Delete
                    </button>
                  </div>
                ))}
                {!chats.length && !loading && <div className="dev-empty-card">Nothing here yet.</div>}
              </div>
            </>
          )}

          {tab === 'messages' && (
            <>
              <form
                className="dev-toolbar"
                onSubmit={(e) => {
                  e.preventDefault();
                  loadMessages(messageUser.trim());
                }}
              >
                <input
                  value={messageUser}
                  onChange={(e) => setMessageUser(e.target.value)}
                  placeholder="Filter by user id (paste an _id from Users)"
                  aria-label="Filter messages by user id"
                />
                <button className="dev-btn primary">Filter</button>
                <button
                  type="button"
                  className="dev-btn"
                  onClick={() => {
                    setMessageUser('');
                    loadMessages('');
                  }}
                >
                  Clear
                </button>
              </form>

              <div className="dev-messages">
                {messages.map((message) => (
                  <article key={message._id} className="dev-message">
                    <header>
                      <strong>{message.sender?.name || 'deleted'}</strong>
                      <span aria-hidden="true">→</span>
                      <strong>{message.receiver?.name || 'deleted'}</strong>
                      <span className={`dev-badge ${message.request ? 'pending' : 'ok'}`}>
                        {message.request ? 'request' : 'chat'}
                      </span>
                      {message.type !== 'text' && <span className="dev-badge">{message.type}</span>}
                      <time>{clock(message.createdAt)}</time>
                      <button className="dev-btn danger" onClick={() => deleteMessage(message)}>
                        Delete
                      </button>
                    </header>
                    <p className={message.deleted ? 'dev-message-deleted' : ''}>
                      {message.deleted
                        ? 'Message deleted'
                        : message.text || (message.media?.filename ? `[${message.type}] ${message.media.filename}` : `[${message.type}]`)}
                    </p>
                    <footer>
                      <code>{message._id}</code>
                      {message.edited && <span>edited</span>}
                      {message.read && <span>read</span>}
                    </footer>
                  </article>
                ))}
                {!messages.length && !loading && <div className="dev-empty-card">No messages found.</div>}
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
