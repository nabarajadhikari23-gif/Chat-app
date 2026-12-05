import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { getErrorMessage } from '../api/axios.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Avatar from '../components/Avatar.jsx';
import { APP_VERSION, BUILD_TIME, reloadLatest } from '../utils/version.js';
import { prepareImage } from '../utils/image.js';
import {
  disablePushNotifications,
  enablePushNotifications,
  notificationState,
  pushSupported,
} from '../utils/push.js';
import '../styles/Settings.css';

const TABS = [
  { id: 'profile', label: 'Profile' },
  { id: 'account', label: 'Account' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'sessions', label: 'Devices' },
  { id: 'about', label: 'About' },
  { id: 'danger', label: 'Delete account' },
];

const deviceName = (agent = '') => {
  const ua = agent.toLowerCase();
  if (ua.includes('iphone')) return 'iPhone';
  if (ua.includes('ipad')) return 'iPad';
  if (ua.includes('android')) return 'Android device';
  if (ua.includes('mac os')) return 'Mac';
  if (ua.includes('windows')) return 'Windows PC';
  if (ua.includes('linux')) return 'Linux computer';
  return agent || 'Unknown device';
};

export default function Settings() {
  const { user, updateUser, logout, knownAccounts } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const fileRef = useRef(null);

  const [tab, setTab] = useState('profile');
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [form, setForm] = useState({ name: '', username: '', bio: '', phone: '' });
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [prefs, setPrefs] = useState({
    theme: 'system',
    notifications: true,
    showOnlineStatus: true,
    readReceipts: true,
  });
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [devVerifyUrl, setDevVerifyUrl] = useState('');
  const [alerts, setAlerts] = useState(() => (typeof window === 'undefined' ? 'off' : notificationState()));
  const [alertsBusy, setAlertsBusy] = useState(false);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!user) return;
    setForm({
      name: user.name || '',
      username: user.username || '',
      bio: user.bio || '',
      phone: user.phone || '',
    });
    setPrefs({
      theme: user.settings?.theme || 'system',
      notifications: user.settings?.notifications ?? true,
      showOnlineStatus: user.settings?.showOnlineStatus ?? true,
      readReceipts: user.settings?.readReceipts ?? true,
    });
  }, [user]);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const { data } = await api.get('/users/sessions');
      setSessions(data.sessions);
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setLoadingSessions(false);
    }
  }, [toast]);

  useEffect(() => {
    if (tab === 'sessions') loadSessions();
  }, [tab, loadSessions]);

  const saveProfile = async (event) => {
    event?.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.patch('/users/me', form);
      updateUser(data.user);
      toast('Profile saved', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (event) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    if (!chosen.type.startsWith('image/') && chosen.type !== '') {
      toast('Choose a picture from your phone or computer');
      return;
    }

    setUploadingAvatar(true);
    try {
      // iPhone pictures are HEIC and most Android photos are far too big.
      // This turns them into a normal JPEG before upload.
      const file = await prepareImage(chosen);
      if (file.size > 8 * 1024 * 1024) {
        toast('That picture is too large');
        return;
      }

      const body = new FormData();
      body.append('avatar', file);
      const { data } = await api.post('/users/me/avatar', body);
      updateUser(data.user);
      toast('Profile picture updated', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const removeAvatar = async () => {
    setUploadingAvatar(true);
    try {
      const { data } = await api.delete('/users/me/avatar');
      updateUser(data.user);
      toast('Profile picture removed');
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const changePassword = async (event) => {
    event.preventDefault();
    if (passwords.newPassword !== passwords.confirmPassword) {
      toast('New passwords do not match');
      return;
    }
    setSaving(true);
    try {
      await api.patch('/users/password', passwords);
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast('Password changed. Other devices were signed out.', 'success');
      loadSessions();
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const savePrefs = async (next = prefs) => {
    setPrefs(next);
    try {
      const { data } = await api.patch('/users/me', { settings: next });
      updateUser({ settings: data.user.settings });
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const togglePref = (key) => savePrefs({ ...prefs, [key]: !prefs[key] });

  const resendVerification = async () => {
    try {
      const { data } = await api.post('/users/resend-verification', { email: user.email });
      if (data.devVerifyUrl) {
        setDevVerifyUrl(data.devVerifyUrl);
        toast('Development mode: use the link below to verify', 'info');
      } else {
        toast('Verification email sent', 'success');
      }
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const revokeSession = async (session) => {
    try {
      await api.delete(`/users/sessions/${session.id}`);
      loadSessions();
      toast('Device signed out', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const revokeOthers = async () => {
    try {
      await api.post('/users/sessions/revoke-others');
      loadSessions();
      toast('Every other device was signed out', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    }
  };

  const deleteAccount = async (event) => {
    event.preventDefault();
    if (!window.confirm('Delete your account and all your messages? This cannot be undone.')) return;
    setDeleting(true);
    try {
      await api.delete('/users/me', { data: { password: deletePassword } });
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const signOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const switchAccount = async () => {
    await logout();
    navigate('/login', { replace: true, state: { switch: true } });
  };

  const builtOn = BUILD_TIME
    ? new Date(BUILD_TIME).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';

  if (!user) return null;

  return (
    <div className="settings-page">
      <div className="settings-shell">
        <aside className="settings-side">
          <Link to="/" className="settings-back">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Back to chats
          </Link>

          <div className="settings-user">
            <Avatar user={user} size="md" />
            <div>
              <strong>{user.name}</strong>
              <span>{user.username ? `@${user.username}` : user.email}</span>
            </div>
          </div>

          <nav className="settings-nav">
            {TABS.map((item) => (
              <button
                key={item.id}
                className={tab === item.id ? 'active' : ''}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {user.isAdmin && (
            <Link to="/dev" className="settings-admin">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="14" rx="2" />
                <polyline points="7 9 10 12 7 15" />
                <line x1="13" y1="15" x2="17" y2="15" />
              </svg>
              Developer console
            </Link>
          )}

          <button className="btn btn-ghost settings-signout" onClick={signOut}>
            Log out
          </button>
          <span className="settings-version">Version {APP_VERSION}</span>
        </aside>

        <main className="settings-main">
          {tab === 'profile' && (
            <section className="settings-card">
              <header>
                <h1>Your profile</h1>
                <p>This is what other people see. Your email stays private.</p>
              </header>

              <div className="avatar-editor">
                <Avatar user={user} size="xl" />
                <div>
                  <div className="avatar-actions">
                    <button className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()} disabled={uploadingAvatar}>
                      {uploadingAvatar ? 'Uploading…' : 'Change picture'}
                    </button>
                    {user.avatar && (
                      <button className="btn btn-ghost btn-sm" onClick={removeAvatar} disabled={uploadingAvatar}>
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="muted small">Any picture from your phone. Large photos are shrunk automatically.</p>
                </div>
                {/* No format list: phone cameras hand over HEIC and friends, and
                    the file is converted before it is uploaded. */}
                <input ref={fileRef} type="file" accept="image/*" hidden onChange={uploadAvatar} />
              </div>

              <form onSubmit={saveProfile} className="settings-form">
                <label>
                  Display name
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    maxLength={50}
                    required
                  />
                  <span className="muted small">The name your contacts see.</span>
                </label>

                <label>
                  Username
                  <div className="input-prefix">
                    <span>@</span>
                    <input
                      value={form.username}
                      onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })}
                      placeholder="yourname"
                      pattern="[a-z0-9._]{3,30}"
                      maxLength={30}
                    />
                  </div>
                  <span className="muted small">Letters, numbers, dots and underscores. Used to find you.</span>
                </label>

                <label>
                  Bio
                  <textarea
                    value={form.bio}
                    onChange={(e) => setForm({ ...form, bio: e.target.value })}
                    rows={3}
                    maxLength={160}
                    placeholder="A line about you"
                  />
                  <span className="muted small">{form.bio.length}/160</span>
                </label>

                <label>
                  Phone number <span className="optional">optional</span>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+1 555 000 0000"
                    maxLength={24}
                  />
                </label>

                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save profile'}
                </button>
              </form>
            </section>
          )}

          {tab === 'account' && (
            <section className="settings-card">
              <header>
                <h1>Account</h1>
                <p>Your email address and password.</p>
              </header>

              <div className="settings-row">
                <div>
                  <strong>Email address</strong>
                  <p>{user.email}</p>
                </div>
                <span className={`status-pill ${user.emailVerified ? 'ok' : 'warn'}`}>
                  {user.emailVerified ? 'Verified' : 'Not verified'}
                </span>
              </div>

              {!user.emailVerified && (
                <div className="settings-note">
                  <p>Verify your address to secure the account and receive password reset links.</p>
                  <button className="btn btn-secondary btn-sm" onClick={resendVerification}>
                    Send verification email
                  </button>
                  {devVerifyUrl && (
                    <a className="dev-link" href={devVerifyUrl}>
                      Development link: verify now
                    </a>
                  )}
                </div>
              )}

              <div className="settings-divider" />

              <h2>Change password</h2>
              <form className="settings-form" onSubmit={changePassword}>
                <label>
                  Current password
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={passwords.currentPassword}
                    onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
                    required
                  />
                </label>
                <label>
                  New password
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={passwords.newPassword}
                    onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
                    minLength={8}
                    required
                  />
                  <span className="muted small">At least 8 characters with a letter and a number.</span>
                </label>
                <label>
                  Confirm new password
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={passwords.confirmPassword}
                    onChange={(e) => setPasswords({ ...passwords, confirmPassword: e.target.value })}
                    required
                  />
                </label>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Updating…' : 'Update password'}
                </button>
              </form>

              <div className="settings-divider" />
              <h2>Switch account</h2>
              <p className="muted small">
                Sign out and choose another account on this device.
                {knownAccounts.length > 1 ? ` ${knownAccounts.length} accounts saved here.` : ''}
              </p>
              <div className="button-row">
                <button className="btn btn-secondary" onClick={switchAccount}>Switch account</button>
                <button className="btn btn-ghost" onClick={signOut}>Log out</button>
              </div>
            </section>
          )}

          {tab === 'privacy' && (
            <section className="settings-card">
              <header>
                <h1>Privacy</h1>
                <p>Decide what other people can see and do.</p>
              </header>

              <div className="settings-row">
                <div>
                  <strong>Online status</strong>
                  <p>Show when you are online and when you were last active.</p>
                </div>
                <button
                  role="switch"
                  aria-checked={prefs.showOnlineStatus}
                  className={`switch ${prefs.showOnlineStatus ? 'on' : ''}`}
                  onClick={() => togglePref('showOnlineStatus')}
                >
                  <span />
                </button>
              </div>

              <div className="settings-row">
                <div>
                  <strong>Read receipts</strong>
                  <p>Let people see the second tick when you read their messages.</p>
                </div>
                <button
                  role="switch"
                  aria-checked={prefs.readReceipts}
                  className={`switch ${prefs.readReceipts ? 'on' : ''}`}
                  onClick={() => togglePref('readReceipts')}
                >
                  <span />
                </button>
              </div>

              <div className="settings-row">
                <div>
                  <strong>Notifications</strong>
                  <p>Show the unread counter in the browser tab title.</p>
                </div>
                <button
                  role="switch"
                  aria-checked={prefs.notifications}
                  className={`switch ${prefs.notifications ? 'on' : ''}`}
                  onClick={() => togglePref('notifications')}
                >
                  <span />
                </button>
              </div>

              <div className="settings-row">
                <div>
                  <strong>Phone and lock-screen alerts</strong>
                  <p>
                    {!pushSupported()
                      ? 'This browser cannot show notifications. Install the app or use Chrome.'
                      : alerts === 'blocked'
                        ? 'Notifications are blocked for this site. Allow them in your browser settings.'
                        : 'Hear about messages and incoming calls even when the app is closed.'}
                  </p>
                </div>
                {pushSupported() && alerts !== 'blocked' && (
                  <button
                    className={`btn btn-sm ${alerts === 'on' ? 'btn-secondary' : 'btn-primary'}`}
                    disabled={alertsBusy}
                    onClick={async () => {
                      setAlertsBusy(true);
                      try {
                        if (alerts === 'on') {
                          await disablePushNotifications();
                          setAlerts('off');
                          toast('Notifications turned off');
                        } else {
                          await enablePushNotifications();
                          setAlerts('on');
                          toast('Notifications are on', 'success');
                        }
                      } catch (err) {
                        toast(err.message || 'Could not change the notification settings');
                      } finally {
                        setAlertsBusy(false);
                      }
                    }}
                  >
                    {alertsBusy ? 'Working…' : alerts === 'on' ? 'Turn off' : 'Turn on'}
                  </button>
                )}
              </div>

              <div className="settings-divider" />

              <h2>Appearance</h2>
              <div className="theme-options">
                {['light', 'dark', 'system'].map((option) => (
                  <button
                    key={option}
                    className={`theme-option ${prefs.theme === option ? 'active' : ''}`}
                    onClick={() => savePrefs({ ...prefs, theme: option })}
                  >
                    {option[0].toUpperCase() + option.slice(1)}
                  </button>
                ))}
              </div>

              <div className="settings-note">
                <strong>How your messages are protected</strong>
                <p>
                  Passwords are stored as bcrypt hashes, never as text. Message bodies are encrypted
                  with AES-256-GCM before they are written to the database, all traffic is protected
                  by the session cookie (httpOnly) and every request is rate limited.
                </p>
              </div>
            </section>
          )}

          {tab === 'about' && (
            <section className="settings-card">
              <header>
                <h1>About this app</h1>
                <p>The version running on this device, and the way to force the newest one.</p>
              </header>

              <div className="settings-row">
                <div>
                  <strong>App version</strong>
                  <p>
                    {builtOn ? `Chat ${APP_VERSION}, built ${builtOn}.` : `Chat ${APP_VERSION}.`} The app
                    picks up a new build when it loads, so this number tells you which copy you have.
                  </p>
                </div>
                <span className="status-pill ok">v{APP_VERSION}</span>
              </div>

              <div className="settings-row">
                <div>
                  <strong>Use it like an app</strong>
                  <p>
                    On a phone, open the browser menu and choose “Add to Home Screen” or “Install app”.
                    It then opens full screen with its own icon.
                  </p>
                </div>
              </div>

              <div className="settings-row">
                <div>
                  <strong>Stuck on an old or slow copy?</strong>
                  <p>Clears the copy saved by the browser and loads the newest version.</p>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={updating}
                  onClick={async () => {
                    setUpdating(true);
                    await reloadLatest();
                  }}
                >
                  {updating ? 'Reloading…' : 'Reload'}
                </button>
              </div>
            </section>
          )}

          {tab === 'sessions' && (
            <section className="settings-card">
              <header>
                <h1>Devices</h1>
                <p>Everywhere this account is signed in right now.</p>
              </header>

              {loadingSessions ? (
                <div className="settings-loading"><div className="spinner" /></div>
              ) : (
                <ul className="session-list">
                  {sessions.map((session) => (
                    <li key={session.id} className="session-item">
                      <div>
                        <strong>
                          {deviceName(session.userAgent)}
                          {session.current && <span className="status-pill ok">This device</span>}
                        </strong>
                        <p>
                          {session.ip || 'Unknown address'} ·{' '}
                          {new Date(session.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      {!session.current && (
                        <button className="btn btn-ghost btn-sm" onClick={() => revokeSession(session)}>
                          Sign out
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="button-row">
                <button className="btn btn-secondary" onClick={revokeOthers}>
                  Sign out all other devices
                </button>
                <button className="btn btn-ghost" onClick={loadSessions}>Refresh</button>
              </div>
              <p className="muted small">
                Changing your password signs every other device out automatically.
              </p>
            </section>
          )}

          {tab === 'danger' && (
            <section className="settings-card danger-zone">
              <header>
                <h1>Delete account</h1>
                <p>This removes your profile, your messages and every contact request.</p>
              </header>
              <form className="settings-form" onSubmit={deleteAccount}>
                <label>
                  Confirm with your password
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    required
                  />
                </label>
                <button type="submit" className="btn btn-danger" disabled={deleting || !deletePassword}>
                  {deleting ? 'Deleting…' : 'Delete my account permanently'}
                </button>
              </form>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
