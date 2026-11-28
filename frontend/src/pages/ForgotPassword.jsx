import { useState } from 'react';
import { Link } from 'react-router-dom';
import '../styles/Auth.css';

// UI only: there is no reset endpoint on the backend yet.
// To make it work, add POST /api/auth/forgot-password that emails a reset link.
export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSent(true);
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Reset your password</h1>
        {sent ? (
          <p className="auth-sub">
            If an account exists for <strong>{email}</strong>, a reset link will be sent. (Demo
            screen: no email is actually sent.)
          </p>
        ) : (
          <>
            <p className="auth-sub">Enter your email and we will send you a reset link.</p>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <button type="submit" className="btn btn-primary">
              Send reset link
            </button>
          </>
        )}
        <p className="auth-switch">
          <Link to="/login">Back to log in</Link>
        </p>
      </form>
    </div>
  );
}
