import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api, { getErrorMessage } from '../api/axios.js';
import { useToast } from '../context/ToastContext.jsx';
import '../styles/Auth.css';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const token = params.get('token') || '';
  const [status, setStatus] = useState('checking'); // checking | ready | invalid | done
  const [form, setForm] = useState({ password: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setStatus('invalid');
      return;
    }
    let cancelled = false;
    api
      .post('/users/verify-reset-token', { token })
      .then(() => !cancelled && setStatus('ready'))
      .catch(() => !cancelled && setStatus('invalid'));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const submit = async (event) => {
    event.preventDefault();
    const next = {};
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(form.password)) {
      next.password = 'At least 8 characters with a letter and a number';
    }
    if (form.password !== form.confirmPassword) next.confirmPassword = 'Passwords do not match';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    try {
      await api.post('/users/reset-password', { token, ...form });
      setStatus('done');
      toast('Password updated. Log in with your new password.', 'success');
      setTimeout(() => navigate('/login', { replace: true }), 1600);
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell single">
      <section className="auth-form-side">
        {status === 'checking' && (
          <div className="auth-card centered">
            <div className="spinner" />
            <p className="auth-sub">Checking your link…</p>
          </div>
        )}

        {status === 'invalid' && (
          <div className="auth-card">
            <h2>Link not valid</h2>
            <p className="auth-sub">This password reset link is invalid or has expired.</p>
            <Link to="/forgot-password" className="btn btn-primary auth-submit">Request a new link</Link>
          </div>
        )}

        {status === 'done' && (
          <div className="auth-card">
            <h2>Password updated</h2>
            <p className="auth-sub">Taking you to the login page…</p>
            <Link to="/login" className="btn btn-primary auth-submit">Log in</Link>
          </div>
        )}

        {status === 'ready' && (
          <form className="auth-card" onSubmit={submit} noValidate>
            <h2>Choose a new password</h2>
            <p className="auth-sub">Make it something you have not used here before.</p>

            <label htmlFor="password">New password</label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => {
                setForm({ ...form, password: e.target.value });
                setErrors({ ...errors, password: '' });
              }}
              className={errors.password ? 'invalid' : ''}
            />
            {errors.password ? (
              <span className="field-error">{errors.password}</span>
            ) : (
              <span className="field-hint">At least 8 characters with a letter and a number.</span>
            )}

            <label htmlFor="confirmPassword">Confirm new password</label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={(e) => {
                setForm({ ...form, confirmPassword: e.target.value });
                setErrors({ ...errors, confirmPassword: '' });
              }}
              className={errors.confirmPassword ? 'invalid' : ''}
            />
            {errors.confirmPassword && <span className="field-error">{errors.confirmPassword}</span>}

            <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
              {submitting ? <span className="spinner small" /> : 'Update password'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
