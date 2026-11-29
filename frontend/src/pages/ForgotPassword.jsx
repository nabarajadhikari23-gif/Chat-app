import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../context/ToastContext.jsx';
import api, { getErrorMessage } from '../api/axios.js';
import '../styles/Auth.css';

export default function ForgotPassword() {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [devResetUrl, setDevResetUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (!email.trim()) return;

    setSubmitting(true);
    try {
      const { data } = await api.post('/users/forgot-password', { email: email.trim() });
      setSent(true);
      if (data.devResetUrl) setDevResetUrl(data.devResetUrl);
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell single">
      <section className="auth-form-side">
        <form className="auth-card" onSubmit={submit} noValidate>
          <h2>Reset your password</h2>

          {sent ? (
            <>
              <p className="auth-sub">
                If an account exists for <strong>{email}</strong>, a reset link is on its way.
                The link works for one hour.
              </p>
              {devResetUrl && (
                <div className="auth-alert">
                  <strong>Email delivery is not configured</strong>
                  <p>Use this link to continue in this environment.</p>
                  <a className="dev-link" href={devResetUrl}>Choose a new password</a>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="auth-sub">Enter your email and we will send you a reset link.</p>
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
                {submitting ? <span className="spinner small" /> : 'Send reset link'}
              </button>
            </>
          )}

          <p className="auth-switch">
            <Link to="/login">Back to log in</Link>
          </p>
        </form>
      </section>
    </div>
  );
}
