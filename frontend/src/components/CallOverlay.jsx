import { useEffect, useRef, useState } from 'react';
import { useCall } from '../context/CallContext.jsx';
import Avatar from './Avatar.jsx';
import '../styles/Call.css';

const REASONS = {
  declined: 'Call declined',
  no_answer: 'No answer',
  missed: 'Missed call',
  hangup: 'Call ended',
  ended_by_other: 'Call ended',
  connection_failed: 'Connection lost',
  media_error: 'Microphone or camera unavailable',
  busy: 'They are on another call',
  not_allowed: 'You can only call your contacts',
};

export default function CallOverlay() {
  const {
    call, localStream, remoteStream, muted, cameraOff, error,
    acceptCall, rejectCall, hangUp, toggleMute, toggleCamera,
  } = useCall();

  const remoteRef = useRef(null);
  const localRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const [seconds, setSeconds] = useState(0);
  const [soundBlocked, setSoundBlocked] = useState(false);

  useEffect(() => {
    if (remoteRef.current && remoteStream) remoteRef.current.srcObject = remoteStream;
  }, [remoteStream, call?.status]);

  useEffect(() => {
    if (localRef.current && localStream) localRef.current.srcObject = localStream;
  }, [localStream, call?.status]);

  // Voice calls have no <video> to carry the sound, so a dedicated audio
  // element is bound to the remote stream. This is the piece that was missing:
  // without it an audio call connected but stayed completely silent.
  useEffect(() => {
    const element = remoteAudioRef.current;
    if (!element) return;
    if (element.srcObject !== remoteStream) element.srcObject = remoteStream || null;
    if (!remoteStream) return;

    element.muted = false;
    element.volume = 1;
    element.play().then(
      () => setSoundBlocked(false),
      () => setSoundBlocked(true)
    );
  }, [remoteStream, call?.status]);

  const resumeSound = () => {
    const element = remoteAudioRef.current;
    if (!element) return;
    element.play().then(
      () => setSoundBlocked(false),
      () => setSoundBlocked(true)
    );
  };

  // A soft ring while the call is being set up, so an incoming call is noticed
  // even when the tab is behind another window.
  useEffect(() => {
    if (call?.status !== 'ringing') return undefined;

    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return undefined;

    const context = new AudioCtor();
    let stopped = false;

    const beep = () => {
      if (stopped || context.state === 'closed') return;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const now = context.currentTime;

      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(call.direction === 'incoming' ? 880 : 520, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);

      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.65);
    };

    context.resume?.().catch(() => {});
    beep();
    if (call.direction === 'incoming') navigator.vibrate?.([320, 220, 320]);

    const timer = setInterval(() => {
      beep();
      if (call.direction === 'incoming') navigator.vibrate?.([320, 220, 320]);
    }, 1800);

    return () => {
      stopped = true;
      clearInterval(timer);
      context.close?.().catch(() => {});
    };
  }, [call?.status, call?.callId, call?.direction]);

  useEffect(() => {
    if (call?.status !== 'active' && call?.status !== 'connecting') {
      setSeconds(0);
      return undefined;
    }
    setSeconds(0);
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [call?.status, call?.callId]);

  if (!call) return null;

  const { peer, type, direction, status, reason } = call;
  const isVideo = type === 'video';
  const live = status === 'active' || status === 'connecting';
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const label = error
    ? error
    : status === 'ringing'
      ? direction === 'incoming'
        ? `Incoming ${isVideo ? 'video' : 'voice'} call`
        : 'Calling…'
      : status === 'connecting'
        ? 'Connecting…'
        : status === 'ended'
          ? REASONS[reason] || 'Call ended'
          : clock;

  return (
    <div className={`call-overlay ${isVideo && live ? 'call-overlay-video' : ''}`} role="dialog" aria-modal="true">
      <div className="call-card">
        {/* Audio-only calls play through this element, hidden but active. */}
        {!isVideo && <audio ref={remoteAudioRef} className="call-audio" autoPlay playsInline />}

        {isVideo && live ? (
          <div className="call-stage">
            <video ref={remoteRef} className="call-remote" autoPlay playsInline />
            {!remoteStream && (
              <div className="call-stage-waiting">
                <Avatar user={peer} size="xl" />
                <p>{status === 'connecting' ? 'Connecting…' : 'Waiting for them to join…'}</p>
              </div>
            )}
            {localStream && (
              <video ref={localRef} className={`call-local ${cameraOff ? 'hidden' : ''}`} autoPlay playsInline muted />
            )}
          </div>
        ) : (
          <div className={`call-portrait ${status === 'ringing' ? 'ringing' : ''}`}>
            <Avatar user={peer} size="xl" />
            <h2>{peer?.name}</h2>
            {peer?.username && <p className="call-username">@{peer.username}</p>}
            <p className={`call-status ${error ? 'error' : ''}`}>{label}</p>
            {isVideo && (
              <video ref={remoteRef} className="call-remote-audio-only" autoPlay playsInline />
            )}
            {!isVideo && live && soundBlocked && (
              <button type="button" className="call-audio-prompt" onClick={resumeSound}>
                Tap to turn the sound on
              </button>
            )}
          </div>
        )}

        {isVideo && live && (
          <div className="call-topbar">
            <span>{peer?.name}</span>
            <span className="call-timer">{status === 'active' ? clock : 'Connecting…'}</span>
          </div>
        )}

        {status === 'ringing' && direction === 'incoming' ? (
          <div className="call-actions">
            <button className="call-action decline" onClick={rejectCall} aria-label="Decline">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M23 1 1 23M17 7.5a11 11 0 0 1 3.4 2.1c.6.5.6 1.4.1 2l-1.6 1.9a1.6 1.6 0 0 1-2 .3l-2-1.2a1.6 1.6 0 0 1-.7-1.8l.3-1.1A11 11 0 0 0 7.5 6.4l-1.1.3a1.6 1.6 0 0 1-1.8-.7l-1.2-2a1.6 1.6 0 0 1 .3-2L5.6 1.5c.6-.5 1.5-.5 2 .1A11 11 0 0 1 9.7 5" />
              </svg>
              <span>Decline</span>
            </button>
            <button className="call-action accept" onClick={acceptCall} aria-label="Accept">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
              </svg>
              <span>{isVideo ? 'Accept video' : 'Accept'}</span>
            </button>
          </div>
        ) : (
          <div className="call-actions">
            {live && (
              <>
                <button className={`call-action control ${muted ? 'on' : ''}`} onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'}>
                  {muted ? (
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 5l8 8" />
                    </svg>
                  ) : (
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4" />
                    </svg>
                  )}
                  <span>{muted ? 'Unmute' : 'Mute'}</span>
                </button>
                {isVideo && (
                  <button className={`call-action control ${cameraOff ? 'on' : ''}`} onClick={toggleCamera} aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="1" y="5" width="15" height="14" rx="2" />
                      <polygon points="23 7 16 12 23 17 23 7" />
                      {cameraOff && <line x1="1" y1="5" x2="23" y2="19" />}
                    </svg>
                    <span>{cameraOff ? 'Camera on' : 'Camera off'}</span>
                  </button>
                )}
              </>
            )}
            <button className="call-action decline" onClick={hangUp} aria-label="End call">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
              </svg>
              <span>{status === 'ringing' && direction === 'outgoing' ? 'Cancel' : 'End'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
