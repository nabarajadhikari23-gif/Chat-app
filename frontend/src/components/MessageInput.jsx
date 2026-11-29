import { useEffect, useRef, useState } from 'react';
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

export default function MessageInput({ onSend, onSendImage, onTypingChange, placeholder = 'Write a message', disabled = false }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [group, setGroup] = useState('Smileys');

  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const emojiRef = useRef(null);
  const typingTimer = useRef(null);
  const typingNow = useRef(false);
  const typingCallback = useRef(onTypingChange);
  typingCallback.current = onTypingChange;

  const stopTyping = () => {
    clearTimeout(typingTimer.current);
    if (typingNow.current) {
      typingNow.current = false;
      typingCallback.current?.(false);
    }
  };

  useEffect(() => stopTyping, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!showEmoji) return undefined;
    const onDown = (event) => {
      if (emojiRef.current && !emojiRef.current.contains(event.target)) setShowEmoji(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showEmoji]);

  const handleChange = (event) => {
    setText(event.target.value);
    if (!typingNow.current) {
      typingNow.current = true;
      typingCallback.current?.(true);
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 1600);
  };

  const submit = async (event) => {
    event?.preventDefault();
    const value = text.trim();
    if (!value || sending || disabled) return;
    setSending(true);
    stopTyping();
    const ok = await onSend(value);
    setSending(false);
    if (ok) setText('');
  };

  const insertEmoji = (emoji) => {
    const input = inputRef.current;
    if (!input) {
      setText((prev) => prev + emoji);
      return;
    }
    const start = input.selectionStart ?? text.length;
    const end = input.selectionEnd ?? text.length;
    const next = `${text.slice(0, start)}${emoji}${text.slice(end)}`;
    setText(next);
    requestAnimationFrame(() => {
      input.focus();
      input.selectionStart = input.selectionEnd = start + emoji.length;
    });
  };

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return;
    if (file.size > 5 * 1024 * 1024) return;
    setUploading(true);
    await onSendImage(file);
    setUploading(false);
  };

  return (
    <form className="composer" onSubmit={submit}>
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
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={handleFile} />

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

        <button type="submit" className="send-button" disabled={!text.trim() || sending || disabled} aria-label="Send">
          {sending ? (
            <span className="spinner small" />
          ) : (
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <path d="M22 2 11 13" />
              <path d="M22 2l-7 20-4-9-9-4z" />
            </svg>
          )}
        </button>
      </div>
      <p className="composer-hint">Enter to send · Shift + Enter for a new line</p>
    </form>
  );
}
