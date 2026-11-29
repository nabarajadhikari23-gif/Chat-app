import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import api, { getErrorMessage } from '../api/axios.js';
import Avatar from '../components/Avatar.jsx';
import '../styles/Auth.css';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login() {
  const { user, login, knownAccounts } = useAuth();
  const toast = useToast();

  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [needsVerification, setNeedsVerification] = useState('');
  const [devVerifyUrl, setDevVerifyUrl] = useState('');
  const [resending, setResending] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const submit = async (event) => {
    event.preventDefault();

    const next = {};
    if (!EMAIL_RE.test(form.email.trim())) next.email = 'Enter a valid email address';
    if (!form.password) next.password = 'Enter your password';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    setNeedsVerification('');
    try {
      await login(form.email.trim(), form.password);
    } catch (err) {
      if (err.response?.data?.code === 'EMAIL_NOT_VERIFIED') {
        setNeedsVerification(form.email.trim());
      } else {
        toast(getErrorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const resend = async () => {
    setResending(true);
    try {
      const { data } = await api.post('/users/resend-verification', { email: needsVerification });
      if (data.devVerifyUrl) setDevVerifyUrl(data.devVerifyUrl);
      toast('Verification email sent', 'success');
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="auth-shell">
      <section className="auth-brand">
        <div className="auth-brand-inner">
          <div className="auth-logo">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.8 8.8 0 0 1-3.5-.7L4 21l1.3-4.2A8.2 8.2 0 0 1 4 11.5 8.4 8.4 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5z" />
              <circle cx="9" cy="11.5" r=".9" fill="currentColor" />
              <circle cx="12.5" cy="11.5" r=".9" fill="currentColor" />
              <circle cx="16" cy="11.5" r=".9" fill="currentColor" />
            </svg>
            <span>Chat</span>
          </div>
          <h1>Talk to the people who matter.</h1>
          <p>
            Private one-to-one messages, voice and video calls, and a profile that is yours to shape.
            No feed, no noise.
          </p>
          <ul className="auth-points">
            <li>Messages encrypted before they are stored</li>
            <li>Message requests, so strangers start politely</li>
            <li>Your email is never shown to anyone else</li>
          </ul>
        </div>
      </section>

      <section className="auth-form-side">
        <form className="auth-card" onSubmit={submit} noValidate>
          <h2>Welcome back</h2>
          <p className="auth-sub">Log in to continue your conversations.</p>

          {needsVerification && (
            <div className="auth-alert">
              <strong>Verify your email first</strong>
              <p>We sent a link to {needsVerification}. Open it, then log in again.</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={resend} disabled={resending}>
                {resending ? 'Sending…' : 'Resend the link'}
              </button>
              {devVerifyUrl && (
                <a className="dev-link" href={devVerifyUrl}>Development link: verify now</a>
              )}
            </div>
          )}

          {knownAccounts.length > 0 && (
            <div className="known-accounts">
              <span className="known-label">Continue as</span>
              <div className="known-list">
                {knownAccounts.map((account) => (
                  <button
                    type="button"
                    key={account.email}
                    className={`known-account ${form.email === account.email ? 'active' : ''}`}
                    onClick={() => {
                      setForm({ ...form, email: account.email });
                      setErrors({ ...errors, email: '' });
                    }}
                  >
                    <Avatar user={account} size="xs" />
                    <span>{account.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={(e) => {
              setForm({ ...form, email: e.target.value });
              setErrors({ ...errors, email: '' });
            }}
            className={errors.email ? 'invalid' : ''}
          />
          {errors.email && <span className="field-error">{errors.email}</span>}

          <div className="label-row">
            <label htmlFor="password">Password</label>
            <Link to="/forgot-password" className="auth-inline-link">Forgot password?</Link>
          </div>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={form.password}
            onChange={(e) => {
              setForm({ ...form, password: e.target.value });
              setErrors({ ...errors, password: '' });
            }}
            className={errors.password ? 'invalid' : ''}
          />
          {errors.password && <span className="field-error">{errors.password}</span>}

          <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
            {submitting ? <span className="spinner small" /> : 'Log in'}
          </button>

          <p className="auth-switch">
            New here? <Link to="/signup">Create an account</Link>
          </p>
        </form>
      </section>
    </div>
  );
}
