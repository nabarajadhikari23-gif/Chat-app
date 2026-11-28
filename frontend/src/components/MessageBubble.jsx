import '../styles/MessageBubble.css';

// Sent messages go on the right, received on the left (set by the "own"/"other" class)
export default function MessageBubble({ message, isOwn }) {
  const time = new Date(message.createdAt).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div className={`bubble-row ${isOwn ? 'own' : 'other'}`}>
      <div className="bubble">
        <p>{message.text}</p>
        <span className="bubble-time">{time}</span>
      </div>
    </div>
  );
}
