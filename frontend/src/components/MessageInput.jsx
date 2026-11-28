import { useEffect, useRef, useState } from 'react';
import '../styles/MessageInput.css';

export default function MessageInput({ onSend, onTypingChange }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const timer = useRef(null);
  const isTyping = useRef(false);
  const callback = useRef(onTypingChange);
  callback.current = onTypingChange; // always use the latest callback

  const stopTyping = () => {
    clearTimeout(timer.current);
    if (isTyping.current) {
      isTyping.current = false;
      callback.current(false);
    }
  };

  // Tell the other person we're typing; send "stop" after 1.5s of silence
  const handleChange = (e) => {
    setText(e.target.value);
    if (!isTyping.current) {
      isTyping.current = true;
      callback.current(true);
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(stopTyping, 1500);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const value = text.trim();
    if (!value || sending) return;

    stopTyping();
    setSending(true);
    const ok = await onSend(value);
    setSending(false);
    if (ok) setText(''); // keep the text if sending failed so nothing is lost
  };

  // Clean up when the chat closes
  useEffect(() => stopTyping, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <form className="message-input" onSubmit={handleSubmit}>
      <input
        type="text"
        placeholder="Type a message"
        value={text}
        onChange={handleChange}
        maxLength={2000}
        autoComplete="off"
        aria-label="Message"
      />
      <button type="submit" className="btn btn-primary" disabled={!text.trim() || sending}>
        Send
      </button>
    </form>
  );
}
