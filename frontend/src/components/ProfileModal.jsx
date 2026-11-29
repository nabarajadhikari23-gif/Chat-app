import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { getErrorMessage } from '../api/axios.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useCall } from '../context/CallContext.jsx';
import Avatar from './Avatar.jsx';
import '../styles/Profile.css';

const RELATION_LABEL = {
  none: '',
  accepted: 'Contact',
  request_sent: 'Request sent',
  request_received: 'Wants to chat with you',
  declined_by_me: 'Request declined',
  declined_by_them: 'Request declined',
};

export default function ProfileModal({ userId, initialUser, onClose, onMessage, onChanged }) {
  const { user: me } = useAuth();
  const { startCall } = useCall();
  const toast = useToast();

  const [profile, setProfile] = useState(initialUser || null);
  const [relationship, setRelationship] = useState(initialUser?.relationship || 'accepted');
  const [loading, setLoading] = useState(!initialUser);
  const [busy, setBusy] = useState(false);

  const isMe = String(userId) === String(me?._id);

  const load = useCallback(async () => {
    if (isMe) {
      setProfile(me);
      setRelationship('self');
      setLoading(false);
      return;
    }
    try {
      const { data } = await api.get(`/users/${userId}`);
      setProfile(data.user);
      setRelationship(data.relationship);
    } catch (err) {
      toast(getErrorMessage(err, 'Could not load that profile'));
      onClose();
    } finally {
      setLoading(false);
    }
  }, [isMe, me, userId, toast, onClose]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const act = async (fn, successMessage) => {
    setBusy(true);
    try {
      await fn();
      if (successMessage) toast(successMessage, 'success');
      onChanged?.();
      onClose();
    } catch (err) {
      toast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const sendRequest = () =>
    act(() => api.post('/contacts/request', { userId }), 'Request sent');

  const block = () => {
    if (!window.confirm(`Block ${profile?.name}? They will not be able to message or call you.`)) return;
    act(() => api.post(`/contacts/block/${userId}`), 'Blocked');
  };

  const unblock = () => act(() => api.delete(`/contacts/block/${userId}`), 'Unblocked');

  const removeContact = () => {
    if (!window.confirm(`Remove ${profile?.name} from your contacts?`)) return;
    act(() => api.delete(`/contacts/${userId}`), 'Contact removed');
  };

  const openChat = () => {
    onMessage?.(profile || initialUser);
    onClose();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="profile-modal" role="dialog" aria-modal="true" aria-label="Profile">
        <button className="modal-close" onClick={onClose} aria-label="Close">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        {loading ? (
          <div className="profile-loading"><div className="spinner" /></div>
        ) : (
          <>
            <div className="profile-head">
              <Avatar user={profile} size="xl" />
              <h2>{profile?.name}</h2>
              {profile?.username ? (
                <p className="profile-username">@{profile.username}</p>
              ) : (
                isMe && <p className="profile-username muted">No username yet</p>
              )}
              {!isMe && RELATION_LABEL[relationship] && (
                <span className="profile-relation">{RELATION_LABEL[relationship]}</span>
              )}
            </div>

            {profile?.bio && <p className="profile-bio">{profile.bio}</p>}

            <dl className="profile-facts">
              <div>
                <dt>Member since</dt>
                <dd>
                  {profile?.createdAt
                    ? new Date(profile.createdAt).toLocaleDateString(undefined, {
                        month: 'long',
                        year: 'numeric',
                      })
                    : '—'}
                </dd>
              </div>
              {profile?.lastSeen && !profile.isOnline && (
                <div>
                  <dt>Last seen</dt>
                  <dd>{new Date(profile.lastSeen).toLocaleString()}</dd>
                </div>
              )}
            </dl>

            <div className="profile-actions">
              {isMe ? (
                <Link to="/settings" className="btn btn-primary" onClick={onClose}>
                  Edit my profile
                </Link>
              ) : (
                <>
                  {relationship === 'accepted' && (
                    <>
                      <button className="btn btn-primary" onClick={openChat} disabled={busy}>
                        Message
                      </button>
                      <div className="profile-call-row">
                        <button className="btn btn-secondary" onClick={() => startCall(profile, 'audio')} disabled={busy}>
                          Voice call
                        </button>
                        <button className="btn btn-secondary" onClick={() => startCall(profile, 'video')} disabled={busy}>
                          Video call
                        </button>
                      </div>
                    </>
                  )}

                  {(relationship === 'none' || relationship === 'declined_by_them' || relationship === 'declined_by_me') && (
                    <>
                      <button className="btn btn-primary" onClick={openChat} disabled={busy}>
                        Send a message
                      </button>
                      <button className="btn btn-secondary" onClick={sendRequest} disabled={busy}>
                        Add contact
                      </button>
                    </>
                  )}

                  {relationship === 'request_sent' && (
                    <button className="btn btn-secondary" onClick={openChat} disabled={busy}>
                      View request
                    </button>
                  )}

                  {relationship === 'request_received' && (
                    <button className="btn btn-primary" onClick={openChat} disabled={busy}>
                      Respond to request
                    </button>
                  )}

                  {relationship === 'blocked_by_me' ? (
                    <button className="btn btn-secondary" onClick={unblock} disabled={busy}>
                      Unblock
                    </button>
                  ) : (
                    <button className="btn btn-ghost profile-danger" onClick={block} disabled={busy}>
                      Block
                    </button>
                  )}

                  {relationship === 'accepted' && (
                    <button className="btn btn-ghost profile-danger" onClick={removeContact} disabled={busy}>
                      Remove contact
                    </button>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
