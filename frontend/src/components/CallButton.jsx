import { useCall } from '../context/CallContext.jsx';
import '../styles/CallButton.css';

// Two icon buttons used in the chat header
export default function CallButton({ user, disabled = false, disabledReason = '' }) {
  const { startCall } = useCall();

  return (
    <div className="call-button-wrapper">
      <button
        className="call-btn"
        onClick={() => startCall(user, 'audio')}
        disabled={disabled}
        title={disabled ? disabledReason : 'Voice call'}
        aria-label="Start a voice call"
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
        </svg>
      </button>
      <button
        className="call-btn"
        onClick={() => startCall(user, 'video')}
        disabled={disabled}
        title={disabled ? disabledReason : 'Video call'}
        aria-label="Start a video call"
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="1" y="5" width="15" height="14" rx="2" />
          <polygon points="23 7 16 12 23 17 23 7" />
        </svg>
      </button>
    </div>
  );
}
