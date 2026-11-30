import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useSocket } from './SocketContext.jsx';

const CallContext = createContext(null);

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const newId = () =>
  (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// Matches the server's ring window, so both sides stop ringing together.
const RING_WINDOW_MS = 60 * 1000;

export function CallProvider({ children }) {
  const { user } = useAuth();
  const { socket } = useSocket();

  // { callId, peer, type, direction, status, reason }
  const [call, setCall] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [error, setError] = useState('');

  const peerRef = useRef(null);
  const localRef = useRef(null);
  const remoteDescSet = useRef(false);
  const queuedCandidates = useRef([]);
  const callRef = useRef(null);
  const ringTimeout = useRef(null);

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  const stopMedia = useCallback(() => {
    localRef.current?.getTracks().forEach((track) => track.stop());
    localRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraOff(false);
  }, []);

  const closePeer = useCallback(() => {
    if (peerRef.current) {
      peerRef.current.onicecandidate = null;
      peerRef.current.ontrack = null;
      peerRef.current.onconnectionstatechange = null;
      peerRef.current.close();
      peerRef.current = null;
    }
    remoteDescSet.current = false;
    queuedCandidates.current = [];
  }, []);

  const finish = useCallback(
    (reason) => {
      clearTimeout(ringTimeout.current);
      closePeer();
      stopMedia();
      setCall((prev) => (prev ? { ...prev, status: 'ended', reason: reason || prev.reason || '' } : null));
      setTimeout(() => {
        setCall((current) => (current?.status === 'ended' ? null : current));
      }, 1800);
    },
    [closePeer, stopMedia]
  );

  const getMedia = async (type) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser cannot access the microphone or camera. Use HTTPS or localhost.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: type === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    });
    localRef.current = stream;
    setLocalStream(stream);
    return stream;
  };

  const buildPeer = (stream, callId, peerId, type) => {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    peerRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket?.emit('call:signal', { to: peerId, candidate: event.candidate, callId });
      }
    };

    pc.ontrack = (event) => {
      // Audio-only calls normally arrive as a stream; the fallback covers
      // browsers that hand over a bare track instead.
      const stream = event.streams[0] || new MediaStream([event.track]);
      setRemoteStream(stream);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setCall((prev) => (prev ? { ...prev, status: 'active' } : prev));
      }
      if (pc.connectionState === 'failed') {
        finish('connection_failed');
      }
    };

    return pc;
  };

  const flushCandidates = async () => {
    const pc = peerRef.current;
    if (!pc) return;
    while (queuedCandidates.current.length) {
      const candidate = queuedCandidates.current.shift();
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* a late candidate for a closed peer is harmless */
      }
    }
  };

  const startCall = useCallback(
    async (peer, type) => {
      if (!socket || !peer?._id) return;
      if (callRef.current && callRef.current.status !== 'ended') return;

      setError('');
      const callId = newId();
      setCall({ callId, peer, type, direction: 'outgoing', status: 'ringing' });

      try {
        const stream = await getMedia(type);
        const pc = buildPeer(stream, callId, peer._id, type);
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: type === 'video' });
        await pc.setLocalDescription(offer);

        socket.emit('call:start', { to: peer._id, callType: type, offer, callId });

        ringTimeout.current = setTimeout(() => {
          if (callRef.current?.callId === callId && callRef.current.status === 'ringing') {
            socket.emit('call:end', { to: peer._id, callId });
            finish('no_answer');
          }
        }, RING_WINDOW_MS);
      } catch (err) {
        setError(err.message || 'Could not start the call');
        finish('media_error');
      }
    },
    [socket, finish] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const acceptCall = useCallback(async () => {
    const current = callRef.current;
    if (!current?.offer || !socket) return;
    setError('');

    try {
      const stream = await getMedia(current.type);
      const pc = buildPeer(stream, current.callId, current.peer._id, current.type);
      await pc.setRemoteDescription(new RTCSessionDescription(current.offer));
      remoteDescSet.current = true;
      await flushCandidates();

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit('call:accept', {
        to: current.peer._id,
        answer,
        callId: current.callId,
      });

      clearTimeout(ringTimeout.current);
      setCall((prev) => (prev ? { ...prev, status: 'connecting', offer: null } : prev));
    } catch (err) {
      setError(err.message || 'Could not answer the call');
      socket.emit('call:reject', { to: current.peer._id, callId: current.callId });
      finish('media_error');
    }
  }, [socket, finish]); // eslint-disable-line react-hooks/exhaustive-deps

  const rejectCall = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    clearTimeout(ringTimeout.current);
    socket?.emit('call:reject', { to: current.peer._id, callId: current.callId });
    finish('declined');
  }, [socket, finish]);

  const hangUp = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    socket?.emit('call:end', { to: current.peer._id, callId: current.callId });
    finish('hangup');
  }, [socket, finish]);

  const toggleMute = useCallback(() => {
    const track = localRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMuted(!track.enabled);
  }, []);

  const toggleCamera = useCallback(() => {
    const track = localRef.current?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCameraOff(!track.enabled);
  }, []);

  // ---- Socket wiring -------------------------------------------------------
  useEffect(() => {
    if (!socket || !user) return undefined;

    const onIncoming = (payload) => {
      const current = callRef.current;

      // The same call arriving twice (a live ring plus the replay after a
      // reconnect) must not ring twice, and must not be treated as a new call
      // that makes us reject the caller.
      if (current && current.callId === payload.callId) return;

      const busy = current && current.status !== 'ended';
      if (busy) {
        socket.emit('call:reject', { to: payload.from._id, callId: payload.callId });
        return;
      }

      setCall({
        callId: payload.callId,
        peer: payload.from,
        type: payload.callType,
        direction: 'incoming',
        status: 'ringing',
        offer: payload.offer,
        startedAt: payload.startedAt || Date.now(),
      });

      // A recovered call has already been ringing for a while, so it only gets
      // the time that is left of the original window.
      const elapsed = Math.max(0, Date.now() - (Number(payload.startedAt) || Date.now()));
      const remaining = Math.max(8000, RING_WINDOW_MS - elapsed);

      clearTimeout(ringTimeout.current);
      ringTimeout.current = setTimeout(() => {
        if (callRef.current?.callId === payload.callId) {
          socket.emit('call:reject', { to: payload.from._id, callId: payload.callId });
          finish('missed');
        }
      }, remaining);
    };

    const onAccepted = async ({ answer, callId }) => {
      const pc = peerRef.current;
      if (!pc || callRef.current?.callId !== callId) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
        remoteDescSet.current = true;
        await flushCandidates();
        clearTimeout(ringTimeout.current);
        setCall((prev) => (prev ? { ...prev, status: 'connecting' } : prev));
      } catch {
        finish('connection_failed');
      }
    };

    const onSignal = async ({ candidate }) => {
      if (!candidate) return;
      if (!peerRef.current || !remoteDescSet.current) {
        queuedCandidates.current.push(candidate);
        return;
      }
      try {
        await peerRef.current.addIceCandidate(candidate);
      } catch {
        /* ignore */
      }
    };

    const onRejected = () => {
      if (callRef.current?.status === 'ringing') finish('declined');
    };

    const onEnded = () => {
      if (callRef.current) finish('ended_by_other');
    };

    const onFailed = ({ reason }) => {
      if (!callRef.current) return;
      setError(
        reason === 'busy'
          ? 'They are on another call'
          : reason === 'not_allowed'
            ? 'You can only call your contacts'
            : 'The call could not start'
      );
      finish(reason);
    };

    // Ask for a call that is still ringing for us. This is what makes a call
    // reachable after the phone was locked: the push opens the app, the socket
    // comes up, and the ringing call is handed over instead of being lost.
    const askForPendingCall = () => socket.emit('call:pending');

    socket.on('call:incoming', onIncoming);
    socket.on('call:accepted', onAccepted);
    socket.on('call:signal', onSignal);
    socket.on('call:rejected', onRejected);
    socket.on('call:ended', onEnded);
    socket.on('call:failed', onFailed);
    socket.on('connect', askForPendingCall);

    askForPendingCall();

    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:accepted', onAccepted);
      socket.off('call:signal', onSignal);
      socket.off('call:rejected', onRejected);
      socket.off('call:ended', onEnded);
      socket.off('call:failed', onFailed);
      socket.off('connect', askForPendingCall);
    };
  }, [socket, user, finish]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the page or signing out must not leave a dangling call
  useEffect(() => () => {
    clearTimeout(ringTimeout.current);
    closePeer();
    localRef.current?.getTracks().forEach((t) => t.stop());
  }, [closePeer]);

  return (
    <CallContext.Provider
      value={{
        call,
        localStream,
        remoteStream,
        muted,
        cameraOff,
        error,
        startCall,
        acceptCall,
        rejectCall,
        hangUp,
        toggleMute,
        toggleCamera,
      }}
    >
      {children}
    </CallContext.Provider>
  );
}

export const useCall = () => useContext(CallContext);
