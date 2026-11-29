import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { getErrorMessage } from '../api/axios.js';
import '../styles/Auth.css';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;

export default function Signup() {
  const { user, signup } = useAuth();
  const toast = useToast();

  const [form, setForm] = useState({
    name: '',
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [pending, setPending] = useState(null); // { email, devVerifyUrl }

  if (user) return <Navigate to="/" replace />;

  const update = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    setErrors({ ...errors, [key]: '' });
  };

  const submit = async (event) => {
    event.preventDefault();

    const next = {};
    if (!form.name.trim()) next.name = 'Enter your name';
    if (form.username && !/^[a-z0-9._]{3,30}$/.test(form.username.trim().toLowerCase())) {
      next.username = '3-30 characters: letters, numbers, dots or underscores';
    }
    if (!EMAIL_RE.test(form.email.trim())) next.email = 'Enter a valid email address';
    if (!PASSWORD_RE.test(form.password)) {
      next.password = 'At least 8 characters with a letter and a number';
    }
    if (form.password !== form.confirmPassword) next.confirmPassword = 'Passwords do not match';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    try {
      const result = await signup({
        name: form.name.trim(),
        username: form.username.trim().toLowerCase() || undefined,
        email: form.email.trim(),
        password: form.password,
        confirmPassword: form.confirmPassword,
      });

      if (!result.user) {
        setPending({ email: form.email.trim(), devVerifyUrl: result.devVerifyUrl || '' });
      } else {
        toast('Account created', 'success');
      }
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (pending) {
    return (
      <div className="auth-shell single">
        <section className="auth-form-side">
          <div className="auth-card">
            <div className="auth-badge-icon">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <path d="m2 6 10 7 10-7" />
              </svg>
            </div>
            <h2>Check your inbox</h2>
            <p className="auth-sub">
              We sent a verification link to <strong>{pending.email}</strong>. Open it to activate the
              account, then log in.
            </p>
            {pending.devVerifyUrl && (
              <div className="auth-alert">
                <strong>Email delivery is not configured</strong>
                <p>Use this link to verify the account in this environment.</p>
                <a className="dev-link" href={pending.devVerifyUrl}>Verify my email</a>
              </div>
            )}
            <p className="auth-switch">
              <Link to="/login">Back to log in</Link>
            </p>
          </div>
        </section>
      </div>
    );
  }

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
          <h1>An account that works for you.</h1>
          <p>
            Choose a username, add a picture and a short bio. Reach people by name instead of
            sharing your email address.
          </p>
          <ul className="auth-points">
            <li>Email verification keeps impostors out</li>
            <li>Block and report-free message requests</li>
            <li>Sign in from several devices, revoke any of them</li>
          </ul>
        </div>
      </section>

      <section className="auth-form-side">
        <form className="auth-card" onSubmit={submit} noValidate>
          <h2>Create your account</h2>
          <p className="auth-sub">It takes less than a minute.</p>

          <label htmlFor="name">Name</label>
          <input
            id="name"
            autoComplete="name"
            value={form.name}
            onChange={update('name')}
            maxLength={50}
            className={errors.name ? 'invalid' : ''}
          />
          {errors.name && <span className="field-error">{errors.name}</span>}

          <label htmlFor="username">Username <span className="optional">optional</span></label>
          <div className="input-prefix">
            <span>@</span>
            <input
              id="username"
              value={form.username}
              onChange={update('username')}
              placeholder="yourname"
              autoComplete="username"
              maxLength={30}
              className={errors.username ? 'invalid' : ''}
            />
          </div>
          {errors.username ? (
            <span className="field-error">{errors.username}</span>
          ) : (
            <span className="field-hint">How people find you. You can change it later.</span>
          )}

          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={update('email')}
            className={errors.email ? 'invalid' : ''}
          />
          {errors.email ? (
            <span className="field-error">{errors.email}</span>
          ) : (
            <span className="field-hint">Only you can see this. We never show it to other people.</span>
          )}

          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={update('password')}
            className={errors.password ? 'invalid' : ''}
          />
          {errors.password ? (
            <span className="field-error">{errors.password}</span>
          ) : (
            <span className="field-hint">At least 8 characters, with a letter and a number.</span>
          )}

          <label htmlFor="confirmPassword">Confirm password</label>
          <input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={update('confirmPassword')}
            className={errors.confirmPassword ? 'invalid' : ''}
          />
          {errors.confirmPassword && <span className="field-error">{errors.confirmPassword}</span>}

          <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
            {submitting ? <span className="spinner small" /> : 'Create account'}
          </button>

          <p className="auth-switch">
            Already have an account? <Link to="/login">Log in</Link>
          </p>
        </form>
      </section>
    </div>
  );
}
