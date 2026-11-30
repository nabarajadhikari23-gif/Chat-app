import { useEffect, useRef, useState } from 'react';
import { prepareImage } from '../utils/image.js';
import { formatDuration } from '../utils/image.js';
import '../styles/MessageInput.css';

const EMOJI_GROUPS = {
  Smileys: [
    '😀','😃','😄','😁','😆','😅','😂','🤣','😊','😇','🙂','🙃','😉','😌','😍','🥰','😘','😗','😙','😚',
    '😋','😛','😝','😜','🤪','🤨','🧐','🤓','😎','🤩','🥳','😏','😒','😞','😔','😟','😕','🙁','☹️','😣',
    '😖','😫','😩','🥺','😢','😭','😤','😠','😡','🤬','🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🤗',
    '🤔','🤭','🤫','🤥','😶','😐','😑','😬','🙄','😯','😦','😧','😮','😲','🥱','😴','🤤','😪','😵','🤐',
  ],
  Gestures: [
    '👍','👎','👌','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','👋','🤚','🖐','✋','🖖','👏','🙌',
    '🤝','🙏','✍️','💅','🤳','💪','🦾','👀','🫶','🤌','🫰','🫱','🫲','🫳','🫵','🤷','🤦','🙋','🙆','🙅',
  ],
  Hearts: [
    '❤️','🧡','💛','💚','💙','💜','🤎','🖤','🤍','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','💌',
  ],
  Animals: [
    '🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔','🐧','🦄','🐝','🦋',
  ],
  Food: [
    '🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍒','🍑','🍍','🥑','🍅','🌽','🥕','🍔','🍕','🍟',
    '🍣','🍜','🍩','🍪','🎂','🍰','🍫','🍿','☕','🍵',
  ],
  Symbols: [
    '🔥','✨','🎉','🎊','🎁','🎈','💡','⭐','🌟','✅','❌','❗','❓','💯','🔔','🎵','🎶','📌','📎','🚀',
    '☀️','🌙','⛅','🌈','⚡','❄️','🌊','🍀','🌹','🏆',
  ],
};

const MAX_RECORDING_SECONDS = 120;

export default function MessageInput({
  onSend,
  onSendImage,
  onSendVoice,
  onTypingChange,
  onError,
  focusKey,
  placeholder = 'Write a message',
  disabled = false,
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [group, setGroup] = useState('Smileys');

  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const emojiRef = useRef(null);
  const typingTimer = useRef(null);
  const typingNow = useRef(false);
  const typingCallback = useRef(onTypingChange);
  typingCallback.current = onTypingChange;

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const tickRef = useRef(null);
  const elapsedRef = useRef(0);
  const cancelledRef = useRef(false);

  const stopTyping = () => {
    clearTimeout(typingTimer.current);
    if (typingNow.current) {
      typingNow.current = false;
      typingCallback.current?.(false);
    }
  };

  useEffect(() => stopTyping, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Hitting "Reply" should put the cursor in the box, not make you tap it again.
  useEffect(() => {
    if (!focusKey) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: false });
    const end = input.value.length;
    try {
      input.setSelectionRange(end, end);
    } catch {
      /* some browsers refuse this until the element is focused */
    }
  }, [focusKey]);

  useEffect(() => {
    if (!showEmoji) return undefined;
    const onDown = (event) => {
      if (emojiRef.current && !emojiRef.current.contains(event.target)) setShowEmoji(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showEmoji]);

  // Never leave the microphone open when the composer goes away.
  useEffect(
    () => () => {
      clearInterval(tickRef.current);
      cancelledRef.current = true;
      try {
        if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      } catch {
        /* already stopped */
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    },
    []
  );

  const handleChange = (event) => {
    setText(event.target.value);
    if (!typingNow.current) {
      typingNow.current = true;
      typingCallback.current?.(true);
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 1600);
  };

  const submit = (event) => {
    event?.preventDefault();
    const value = text.trim();
    if (!value || disabled) return;
    if (sending) return;
    stopTyping();
    setText('');
    setSending(true);

    // onSend resolves immediately (the bubble is already on screen), so the
    // button frees up straight away.
    Promise.resolve(onSend(value))
      .catch(() => {})
      .finally(() => setSending(false));
  };

  const insertEmoji = (emoji) => {
    const input = inputRef.current;
    if (!input) {
      setText((prev) => prev + emoji);
      return;
    }
    const start = input.selectionStart ?? text.length;
    const end = input.selectionEnd ?? text.length;
    setText(`${text.slice(0, start)}${emoji}${text.slice(end)}`);
    requestAnimationFrame(() => {
      input.focus();
      input.selectionStart = input.selectionEnd = start + emoji.length;
    });
  };

  const handleFile = async (event) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    if (!chosen.type.startsWith('image/') && chosen.type !== '') {
      onError?.('Choose a picture to send');
      return;
    }

    setUploading(true);
    try {
      // Converts HEIC and other phone formats to JPEG, and shrinks big photos.
      const file = await prepareImage(chosen);
      if (file.size > 8 * 1024 * 1024) {
        onError?.('That picture is too large to send');
        return;
      }
      await onSendImage?.(file);
    } finally {
      setUploading(false);
    }
  };

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const finishRecording = (cancelled) => {
    cancelledRef.current = cancelled;
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      clearInterval(tickRef.current);
      stopStream();
      setRecording(false);
      return;
    }
    recorder.stop();
  };

  const startRecording = async () => {
    if (disabled || recording) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      onError?.('Voice messages are not supported in this browser');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;

      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const mimeType = preferred.find((type) => window.MediaRecorder.isTypeSupported?.(type)) || '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      cancelledRef.current = false;
      elapsedRef.current = 0;

      recorder.ondataavailable = (event) => {
        if (event.data?.size) chunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        clearInterval(tickRef.current);
        stopStream();
        setRecording(false);

        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];

        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        if (blob.size < 700) {
          onError?.('That recording was too short');
          return;
        }

        const rawExt = type.split(';')[0].split('/')[1] || 'webm';
        const ext = rawExt === 'x-m4a' ? 'm4a' : rawExt;
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type });

        setUploadingVoice(true);
        try {
          await onSendVoice?.(file, Math.max(1, Math.round(elapsedRef.current)));
        } finally {
          setUploadingVoice(false);
        }
      };

      recorder.start();
      setRecording(true);
      setElapsed(0);

      tickRef.current = setInterval(() => {
        elapsedRef.current += 1;
        setElapsed(elapsedRef.current);
        if (elapsedRef.current >= MAX_RECORDING_SECONDS) finishRecording(false);
      }, 1000);
    } catch {
      stopStream();
      onError?.('Allow the microphone to record a voice message');
    }
  };

  return (
    <form className="composer" onSubmit={submit}>
      {recording ? (
        <div className="composer-inner recording">
          <span className="rec-dot" />
          <span className="rec-time">{formatDuration(elapsed)}</span>
          <span className="rec-hint">Recording a voice message…</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => finishRecording(true)}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => finishRecording(false)}>
            Send
          </button>
        </div>
      ) : (
        <div className="composer-inner">
          <button
            type="button"
            className="composer-icon"
            onClick={() => fileRef.current?.click()}
            disabled={disabled || uploading || !onSendImage}
            title="Send a picture"
            aria-label="Send a picture"
          >
            {uploading ? (
              <span className="spinner small brand" />
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <circle cx="8.5" cy="8.5" r="1.6" />
                <path d="M21 15.5 16 10l-9 10" />
              </svg>
            )}
          </button>
          {/* No format list: phone cameras hand over HEIC and friends. The file
              is converted before it is uploaded. */}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={handleFile} />

          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            placeholder={disabled ? 'You cannot reply to this conversation' : placeholder}
            onChange={handleChange}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            maxLength={4000}
            disabled={disabled}
            aria-label="Message"
          />

          <div className="emoji-anchor" ref={emojiRef}>
            <button
              type="button"
              className={`composer-icon ${showEmoji ? 'active' : ''}`}
              onClick={() => setShowEmoji((v) => !v)}
              disabled={disabled}
              title="Emoji"
              aria-label="Insert an emoji"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="12" r="9.5" />
                <path d="M8 14.5s1.5 2 4 2 4-2 4-2" />
                <line x1="9" y1="9.5" x2="9.01" y2="9.5" />
                <line x1="15" y1="9.5" x2="15.01" y2="9.5" />
              </svg>
            </button>

            {showEmoji && (
              <div className="emoji-panel">
                <div className="emoji-tabs">
                  {Object.keys(EMOJI_GROUPS).map((name) => (
                    <button
                      type="button"
                      key={name}
                      className={group === name ? 'active' : ''}
                      onClick={() => setGroup(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <div className="emoji-grid">
                  {EMOJI_GROUPS[group].map((emoji, index) => (
                    <button
                      type="button"
                      key={`${emoji}-${index}`}
                      onClick={() => insertEmoji(emoji)}
                      aria-label={`Insert ${emoji}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {text.trim() ? (
            <button type="submit" className="send-button" disabled={disabled} aria-label="Send">
              {sending ? (
                <span className="spinner small" />
              ) : (
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <path d="M22 2 11 13" />
                  <path d="M22 2l-7 20-4-9-9-4z" />
                </svg>
              )}
            </button>
          ) : (
            <button
              type="button"
              className="send-button mic"
              onClick={startRecording}
              disabled={disabled || uploadingVoice || !onSendVoice}
              aria-label="Record a voice message"
              title="Record a voice message"
            >
              {uploadingVoice ? (
                <span className="spinner small brand" />
              ) : (
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                  <path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
                  <path d="M19 11a7 7 0 0 1-14 0" />
                  <line x1="12" y1="18" x2="12" y2="22" />
                </svg>
              )}
            </button>
          )}
        </div>
      )}
      <p className="composer-hint">Enter to send · Shift + Enter for a new line</p>
    </form>
  );
}
