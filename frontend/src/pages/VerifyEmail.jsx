import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { getErrorMessage } from '../api/axios.js';
import '../styles/Auth.css';

export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState('working'); // working | ok | error
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setState('error');
      setMessage('This link is missing its token.');
      return;
    }

    let cancelled = false;
    api
      .post('/users/verify-email', { token })
      .then(({ data }) => {
        if (cancelled) return;
        setState('ok');
        setMessage(data.message || 'Your email address is verified.');
      })
      .catch((err) => {
        if (cancelled) return;
        setState('error');
        setMessage(getErrorMessage(err, 'Could not verify that link.'));
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="auth-shell single">
      <section className="auth-form-side">
        <div className="auth-card">
          {state === 'working' && (
            <>
              <div className="spinner" />
              <h2>Verifying your email</h2>
              <p className="auth-sub">One moment…</p>
            </>
          )}

          {state === 'ok' && (
            <>
              <div className="auth-badge-icon ok">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </div>
              <h2>Email verified</h2>
              <p className="auth-sub">{message}</p>
              <Link to="/login" className="btn btn-primary auth-submit">Log in</Link>
            </>
          )}

          {state === 'error' && (
            <>
              <h2>Verification failed</h2>
              <p className="auth-sub">{message}</p>
              <p className="auth-sub">
                Verification links expire after 24 hours. Log in and ask for a new one from Settings.
              </p>
              <Link to="/login" className="btn btn-primary auth-submit">Go to login</Link>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
