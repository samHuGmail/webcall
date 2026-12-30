import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CallMode,
  ClientToServerMessage,
  IceServerConfig,
  PeerInfo,
  ServerToClientMessage,
} from '../../shared/signaling';
import { callTones } from '../lib/ringtone';
import { detectPlatform } from '../lib/platform';
import { parseCustomIceServer, type CustomIceSettings } from '../lib/ice';

export type CallPhase =
  | 'idle'
  | 'preparing'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface CallStats {
  rttMs: number | null;
  packetLossPct: number | null;
  resolution: string | null;
  fps: number | null;
  bitrateKbps: number | null;
  candidateType: string;
  hasTurnConfigured: boolean;
  audioBytesReceived: number;
  videoBytesReceived: number;
  audioBytesSent: number;
  videoBytesSent: number;
  remoteAudioCount: number;
  remoteVideoCount: number;
  localAudioCount: number;
  localVideoCount: number;
  localAudioLevel: number;
  remoteAudioLevel: number;
  audioDirection: string;
  videoDirection: string;
}

export interface CallEndSummary {
  roomId: string;
  peerName: string;
  peerPlatform: PeerInfo['platform'] | null;
  mode: CallMode;
  durationSec: number;
  connected: boolean;
}

const DEFAULT_ICE_SERVERS: IceServerConfig = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
      ],
    },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
  hasTurn: false,
};

const EMPTY_STATS: CallStats = {
  rttMs: null,
  packetLossPct: null,
  resolution: null,
  fps: null,
  bitrateKbps: null,
  candidateType: '未知',
  hasTurnConfigured: false,
  audioBytesReceived: 0,
  videoBytesReceived: 0,
  audioBytesSent: 0,
  videoBytesSent: 0,
  remoteAudioCount: 0,
  remoteVideoCount: 0,
  localAudioCount: 0,
  localVideoCount: 0,
  localAudioLevel: 0,
  remoteAudioLevel: 0,
  audioDirection: '—',
  videoDirection: '—',
};

function getWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

function describeMediaError(err: unknown): string {
  if (!(err instanceof Error)) return '无法访问摄像头或麦克风，请检查系统权限。';
  switch (err.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return '浏览器未获授权访问摄像头或麦克风，请在地址栏/系统设置中允许权限后重试。';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return '未检测到可用的摄像头或麦克风设备，可尝试切换为纯语音通话。';
    case 'NotReadableError':
    case 'TrackStartError':
      return '摄像头或麦克风正被其他应用占用，请关闭后重试。';
    case 'OverconstrainedError':
      return '当前设备不支持所请求的分辨率，请重试。';
    default:
      return `媒体设备初始化失败：${err.message}`;
  }
}

function ensureIOSAudioSession() {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    audioSession?: { type: string };
  };
  if (nav.audioSession) {
    try {
      nav.audioSession.type = 'play-and-record';
    } catch {
      // Ignore unsupported audioSession APIs
    }
  }
}

async function attachLocalTracksToPeer(
  pc: RTCPeerConnection,
  local: MediaStream | null,
  mode: 'offer' | 'answer'
): Promise<void> {
  if (local) {
    for (const track of local.getTracks()) {
      const existingSenders = pc.getSenders();
      if (existingSenders.some((s) => s.track && s.track.id === track.id)) {
        continue;
      }
      // On answerer side (after setRemoteDescription), await replaceTrack on the matching transceiver
      // so SDP answer ALWAYS negotiates sendrecv properly on iOS Safari and PC browsers
      const matchingTransceiver = pc
        .getTransceivers()
        .find((t) => {
          const kind = t.receiver.track?.kind;
          return kind === track.kind && t.sender.track === null && t.currentDirection !== 'stopped';
        });

      if (matchingTransceiver) {
        await matchingTransceiver.sender.replaceTrack(track).catch(() => {});
        const senderWithStreams = matchingTransceiver.sender as RTCRtpSender & {
          setStreams?: (...streams: MediaStream[]) => void;
        };
        if (typeof senderWithStreams.setStreams === 'function') {
          try {
            senderWithStreams.setStreams(local);
          } catch {
            // Ignore browsers that reject setStreams on transceivers
          }
        }
        if (matchingTransceiver.direction === 'recvonly') {
          matchingTransceiver.direction = 'sendrecv';
        } else if (matchingTransceiver.direction === 'inactive') {
          matchingTransceiver.direction = 'sendonly';
        }
      } else {
        pc.addTrack(track, local);
      }
    }
  }

  if (mode === 'offer') {
    const transceivers = pc.getTransceivers();
    const hasAudio = transceivers.some(
      (t) => t.sender.track?.kind === 'audio' || t.receiver.track?.kind === 'audio'
    );
    const hasVideo = transceivers.some(
      (t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video'
    );
    if (!hasAudio) {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }
    if (!hasVideo) {
      pc.addTransceiver('video', { direction: 'recvonly' });
    }
  }
}

export function useWebRTCCall(onCallEnded?: (summary: CallEndSummary) => void) {
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [roomId, setRoomId] = useState<string>('');
  const [callMode, setCallMode] = useState<CallMode>('video');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [remoteAudioTrack, setRemoteAudioTrack] = useState<MediaStreamTrack | null>(null);
  const [remoteVideoTrack, setRemoteVideoTrack] = useState<MediaStreamTrack | null>(null);
  const [remoteTrackVersion, setRemoteTrackVersion] = useState(0);
  const [remotePeer, setRemotePeer] = useState<PeerInfo | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [activeAudioDeviceId, setActiveAudioDeviceId] = useState<string>('');
  const [activeVideoDeviceId, setActiveVideoDeviceId] = useState<string>('');
  const [durationSec, setDurationSec] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hasTurn, setHasTurn] = useState(false);
  const [stats, setStats] = useState<CallStats>(EMPTY_STATS);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraTrackBeforeShareRef = useRef<MediaStreamTrack | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const iceConfigRef = useRef<IceServerConfig>(DEFAULT_ICE_SERVERS);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const durationTimerRef = useRef<number | null>(null);
  const statsTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const prevBytesRef = useRef<{ bytes: number; timestamp: number } | null>(null);
  const iceRestartAttemptedRef = useRef(false);
  const connectedOnceRef = useRef(false);
  const activeRoomRef = useRef('');
  const activeModeRef = useRef<CallMode>('video');
  const audioEnabledRef = useRef(true);
  const videoEnabledRef = useRef(true);
  const screenSharingRef = useRef(false);
  const remotePeerRef = useRef<PeerInfo | null>(null);
  const callStartedAtRef = useRef<number | null>(null);
  const onCallEndedRef = useRef(onCallEnded);
  const isCleaningUpRef = useRef(false);

  onCallEndedRef.current = onCallEnded;
  audioEnabledRef.current = audioEnabled;
  videoEnabledRef.current = videoEnabled;
  screenSharingRef.current = screenSharing;

  useEffect(() => {
    let active = true;
    fetch('/api/ice-servers')
      .then((res) => (res.ok ? res.json() : DEFAULT_ICE_SERVERS))
      .then((cfg: IceServerConfig) => {
        if (!active || !cfg || !Array.isArray(cfg.iceServers)) return;
        iceConfigRef.current = cfg;
        setHasTurn(Boolean(cfg.hasTurn));
        setStats((prev) => ({ ...prev, hasTurnConfigured: Boolean(cfg.hasTurn) }));
      })
      .catch(() => {
        // Fallback to public STUN servers
      });
    return () => {
      active = false;
    };
  }, []);

  const clearTimers = useCallback(() => {
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    if (statsTimerRef.current !== null) {
      window.clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
  }, []);

  const sendSignal = useCallback((msg: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const closePeerConnection = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    pendingCandidatesRef.current = [];
    prevBytesRef.current = null;
    iceRestartAttemptedRef.current = false;
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => {
        t.onunmute = null;
        t.onmute = null;
        t.onended = null;
        t.stop();
      });
      remoteStreamRef.current = null;
    }
    setRemoteStream(null);
    setRemoteAudioTrack(null);
    setRemoteVideoTrack(null);
    setRemoteTrackVersion((v) => v + 1);
  }, []);

  const stopLocalMedia = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (cameraTrackBeforeShareRef.current) {
      cameraTrackBeforeShareRef.current.stop();
      cameraTrackBeforeShareRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setScreenSharing(false);
    setLocalStream(null);
  }, []);

  const finalizeCall = useCallback(
    (notifyRemote: boolean, nextPhase: CallPhase = 'idle', nextError: string | null = null) => {
      if (isCleaningUpRef.current) return;
      isCleaningUpRef.current = true;

      const endedRoom = activeRoomRef.current;
      const endedPeer = remotePeerRef.current;
      const endedMode = activeModeRef.current;
      const startedAt = callStartedAtRef.current;
      const wasConnected = connectedOnceRef.current;
      const elapsedSec =
        startedAt && wasConnected ? Math.max(1, Math.floor((Date.now() - startedAt) / 1000)) : 0;

      if (notifyRemote) {
        sendSignal({ type: 'leave' });
      }

      clearTimers();
      closePeerConnection();
      stopLocalMedia();

      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.onmessage = null;
        wsRef.current.close();
        wsRef.current = null;
      }

      if (endedRoom && (wasConnected || nextPhase === 'idle')) {
        if (wasConnected) {
          callTones.playEnded();
        }
        onCallEndedRef.current?.({
          roomId: endedRoom,
          peerName: endedPeer?.name || '等待加入',
          peerPlatform: endedPeer?.platform || null,
          mode: endedMode,
          durationSec: elapsedSec,
          connected: wasConnected,
        });
      }

      activeRoomRef.current = '';
      remotePeerRef.current = null;
      callStartedAtRef.current = null;
      connectedOnceRef.current = false;

      setRemotePeer(null);
      setDurationSec(0);
      setNotice(null);
      setStats({ ...EMPTY_STATS, hasTurnConfigured: iceConfigRef.current.hasTurn });
      setErrorMessage(nextError);
      setPhase(nextPhase);
      if (nextPhase === 'idle') {
        setRoomId('');
      }

      isCleaningUpRef.current = false;
    },
    [clearTimers, closePeerConnection, sendSignal, stopLocalMedia]
  );

  const startStatsPolling = useCallback((pc: RTCPeerConnection) => {
    if (statsTimerRef.current !== null) {
      window.clearInterval(statsTimerRef.current);
    }

    const poll = async () => {
      if (pc.connectionState === 'closed') return;
      try {
        const report = await pc.getStats();
        let rttMs: number | null = null;
        let packetsLost = 0;
        let packetsReceived = 0;
        let resolution: string | null = null;
        let fps: number | null = null;
        let audioBytesReceived = 0;
        let videoBytesReceived = 0;
        let audioBytesSent = 0;
        let videoBytesSent = 0;
        let localAudioLevel = 0;
        let remoteAudioLevel = 0;
        let candidateType = '直连探测中';
        const localCandidates = new Map<string, string>();

        report.forEach((stat) => {
          if (stat.type === 'local-candidate') {
            localCandidates.set(stat.id, String(stat.candidateType || 'unknown'));
          }
        });

        report.forEach((stat) => {
          if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && stat.nominated) {
            if (typeof stat.currentRoundTripTime === 'number') {
              rttMs = Math.round(stat.currentRoundTripTime * 1000);
            }
            const cType = localCandidates.get(stat.localCandidateId);
            if (cType === 'relay') candidateType = 'TURN 中继 (跨网稳连)';
            else if (cType === 'srflx' || cType === 'prflx') candidateType = 'STUN P2P 互联网穿透';
            else if (cType === 'host') candidateType = '局域网直连';
          }

          if (stat.type === 'media-source' && stat.kind === 'audio') {
            if (typeof stat.audioLevel === 'number') {
              localAudioLevel = Math.min(100, Math.round(stat.audioLevel * 140));
            }
          }

          if (stat.type === 'inbound-rtp') {
            if (typeof stat.packetsLost === 'number') packetsLost += Math.max(0, stat.packetsLost);
            if (typeof stat.packetsReceived === 'number') packetsReceived += stat.packetsReceived;
            if (stat.kind === 'audio') {
              if (typeof stat.bytesReceived === 'number') audioBytesReceived += stat.bytesReceived;
              if (typeof stat.audioLevel === 'number') {
                remoteAudioLevel = Math.min(100, Math.round(stat.audioLevel * 140));
              }
            }
            if (stat.kind === 'video') {
              if (typeof stat.bytesReceived === 'number') videoBytesReceived += stat.bytesReceived;
              if (stat.frameWidth && stat.frameHeight) {
                resolution = `${stat.frameWidth}×${stat.frameHeight}`;
              }
              if (typeof stat.framesPerSecond === 'number') {
                fps = Math.round(stat.framesPerSecond);
              }
            }
          }

          if (stat.type === 'outbound-rtp') {
            if (stat.kind === 'audio' && typeof stat.bytesSent === 'number') {
              audioBytesSent += stat.bytesSent;
            }
            if (stat.kind === 'video' && typeof stat.bytesSent === 'number') {
              videoBytesSent += stat.bytesSent;
            }
          }
        });

        const totalReceived = audioBytesReceived + videoBytesReceived;
        let bitrateKbps: number | null = null;
        const now = performance.now();
        if (prevBytesRef.current) {
          const dt = (now - prevBytesRef.current.timestamp) / 1000;
          const db = totalReceived - prevBytesRef.current.bytes;
          if (dt > 0 && db >= 0) {
            bitrateKbps = Math.round((db * 8) / dt / 1000);
          }
        }
        prevBytesRef.current = { bytes: totalReceived, timestamp: now };

        const totalPackets = packetsLost + packetsReceived;
        const packetLossPct =
          totalPackets > 0 ? Number(((packetsLost / totalPackets) * 100).toFixed(1)) : 0;

        const remoteTracks = remoteStreamRef.current?.getTracks() || [];
        const localTracks = localStreamRef.current?.getTracks() || [];
        const transceivers = pc.getTransceivers();
        const audioT = transceivers.find(
          (t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio'
        );
        const videoT = transceivers.find(
          (t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video'
        );

        setStats({
          rttMs,
          packetLossPct,
          resolution,
          fps,
          bitrateKbps,
          candidateType,
          hasTurnConfigured: iceConfigRef.current.hasTurn,
          audioBytesReceived,
          videoBytesReceived,
          audioBytesSent,
          videoBytesSent,
          remoteAudioCount: remoteTracks.filter((t) => t.kind === 'audio' && t.readyState === 'live').length,
          remoteVideoCount: remoteTracks.filter((t) => t.kind === 'video' && t.readyState === 'live').length,
          localAudioCount: localTracks.filter((t) => t.kind === 'audio' && t.readyState === 'live').length,
          localVideoCount: localTracks.filter((t) => t.kind === 'video' && t.readyState === 'live').length,
          localAudioLevel,
          remoteAudioLevel,
          audioDirection: audioT?.currentDirection || audioT?.direction || '—',
          videoDirection: videoT?.currentDirection || videoT?.direction || '—',
        });
      } catch {
        // Ignore transient stats errors
      }
    };

    poll();
    statsTimerRef.current = window.setInterval(poll, 800);
  }, []);

  const markConnected = useCallback(
    (pc: RTCPeerConnection) => {
      ensureIOSAudioSession();
      iceRestartAttemptedRef.current = false;
      setPhase('connected');
      setNotice(null);
      if (!connectedOnceRef.current) {
        connectedOnceRef.current = true;
        callStartedAtRef.current = Date.now();
        callTones.playConnected();
        if (durationTimerRef.current !== null) {
          window.clearInterval(durationTimerRef.current);
        }
        durationTimerRef.current = window.setInterval(() => {
          if (callStartedAtRef.current) {
            setDurationSec(Math.floor((Date.now() - callStartedAtRef.current) / 1000));
          }
        }, 1000);
      }
      startStatsPolling(pc);
    },
    [startStatsPolling]
  );

  const ensurePeerConnection = useCallback(() => {
    if (pcRef.current && pcRef.current.connectionState !== 'closed') {
      return pcRef.current;
    }

    const pc = new RTCPeerConnection({
      iceServers: iceConfigRef.current.iceServers,
      iceCandidatePoolSize: 6,
    });

    const remote = new MediaStream();
    remoteStreamRef.current = remote;
    setRemoteStream(remote);

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({
          type: 'ice-candidate',
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (event) => {
      const incomingTrack = event.track;
      if (!incomingTrack) return;

      const addTrackSafely = (track: MediaStreamTrack) => {
        if (!remote.getTracks().some((t) => t.id === track.id)) {
          remote.addTrack(track);
        }
        if (track.kind === 'audio') {
          ensureIOSAudioSession();
          setRemoteAudioTrack(track);
        } else if (track.kind === 'video') {
          setRemoteVideoTrack(track);
        }
        track.onunmute = () => {
          if (track.kind === 'audio') {
            ensureIOSAudioSession();
            setRemoteAudioTrack(track);
          } else if (track.kind === 'video') {
            setRemoteVideoTrack(track);
          }
          setRemoteTrackVersion((v) => v + 1);
        };
        track.onmute = () => {
          setRemoteTrackVersion((v) => v + 1);
        };
        track.onended = () => {
          remote.removeTrack(track);
          if (track.kind === 'audio') {
            setRemoteAudioTrack((prev) => (prev?.id === track.id ? null : prev));
          } else if (track.kind === 'video') {
            setRemoteVideoTrack((prev) => (prev?.id === track.id ? null : prev));
          }
          setRemoteTrackVersion((v) => v + 1);
        };
      };

      addTrackSafely(incomingTrack);
      event.streams.forEach((s) => {
        s.getTracks().forEach(addTrackSafely);
      });

      setRemoteStream(remote);
      setRemoteTrackVersion((v) => v + 1);
    };

    const handleStateUpdate = () => {
      const connState = pc.connectionState;
      const iceState = pc.iceConnectionState;

      if (connState === 'connected' || iceState === 'connected' || iceState === 'completed') {
        markConnected(pc);
        return;
      }

      if (connState === 'connecting' || iceState === 'checking') {
        if (!connectedOnceRef.current) {
          setPhase('connecting');
        }
        return;
      }

      if (connState === 'disconnected' || iceState === 'disconnected') {
        setPhase('reconnecting');
        setNotice('网络波动或切换，正在自动重连...');
        if (!iceRestartAttemptedRef.current) {
          iceRestartAttemptedRef.current = true;
          pc.createOffer({ iceRestart: true })
            .then((offer) => pc.setLocalDescription(offer))
            .then(() => {
              if (pc.localDescription) {
                sendSignal({ type: 'offer', sdp: pc.localDescription });
              }
            })
            .catch(() => {});
        }
        return;
      }

      if (connState === 'failed' || iceState === 'failed') {
        setPhase('reconnecting');
        setNotice(
          iceConfigRef.current.hasTurn
            ? '跨网通道中断，正在尝试重新建立连接...'
            : '当前网络受限（对称 NAT / 企业防火墙），请在服务端或高级网络设置中配置 TURN 中继。'
        );
      }
    };

    pc.onconnectionstatechange = handleStateUpdate;
    pc.oniceconnectionstatechange = handleStateUpdate;

    pcRef.current = pc;
    startStatsPolling(pc);
    return pc;
  }, [markConnected, sendSignal, startStatsPolling]);

  const flushPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingCandidatesRef.current.splice(0, pendingCandidatesRef.current.length);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }, []);

  const createAndSendOffer = useCallback(async () => {
    const pc = ensurePeerConnection();
    await attachLocalTracksToPeer(pc, localStreamRef.current, 'offer');
    try {
      setPhase('connecting');
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (pc.localDescription) {
        sendSignal({ type: 'offer', sdp: pc.localDescription });
      }
    } catch {
      setNotice('建立通话协商失败，正在重试...');
    }
  }, [ensurePeerConnection, sendSignal]);

  const acquireLocalStream = useCallback(
    async (
      mode: CallMode,
      requestedFacing: 'user' | 'environment',
      audioDeviceId?: string,
      videoDeviceId?: string
    ): Promise<MediaStream> => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('当前环境不支持音视频采集，请使用 HTTPS 地址并在 Chrome / Edge / Safari 中打开。');
      }

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(audioDeviceId ? { deviceId: { exact: audioDeviceId } } : {}),
      };

      const videoConstraints: MediaTrackConstraints = {
        ...(videoDeviceId
          ? { deviceId: { exact: videoDeviceId } }
          : { facingMode: { ideal: requestedFacing } }),
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 30, max: 30 },
      };

      const constraints: MediaStreamConstraints =
        mode === 'video'
          ? { audio: audioConstraints, video: videoConstraints }
          : { audio: audioConstraints, video: false };

      return navigator.mediaDevices.getUserMedia(constraints);
    },
    []
  );

  const joinCall = useCallback(
    async (options: {
      roomId: string;
      name: string;
      mode: CallMode;
      audioDeviceId?: string;
      videoDeviceId?: string;
      customIce?: CustomIceSettings | null;
    }) => {
      const normalizedRoom = options.roomId.trim().toUpperCase();
      if (!/^[A-Za-z0-9]{4,12}$/.test(normalizedRoom)) {
        setErrorMessage('请输入 4–12 位数字或字母房间号。');
        setPhase('error');
        return;
      }

      ensureIOSAudioSession();
      setErrorMessage(null);
      setNotice(null);
      setPhase('preparing');
      setRoomId(normalizedRoom);
      setCallMode(options.mode);
      activeRoomRef.current = normalizedRoom;
      activeModeRef.current = options.mode;

      let stream: MediaStream;
      try {
        stream = await acquireLocalStream(
          options.mode,
          facingMode,
          options.audioDeviceId,
          options.videoDeviceId
        );
      } catch (err) {
        setErrorMessage(describeMediaError(err));
        setPhase('error');
        activeRoomRef.current = '';
        return;
      }

      localStreamRef.current = stream;
      setLocalStream(stream);
      setAudioEnabled(true);
      const hasVideo = options.mode === 'video' && stream.getVideoTracks().length > 0;
      setVideoEnabled(hasVideo);
      setScreenSharing(false);
      setActiveAudioDeviceId(stream.getAudioTracks()[0]?.getSettings().deviceId || options.audioDeviceId || '');
      setActiveVideoDeviceId(stream.getVideoTracks()[0]?.getSettings().deviceId || options.videoDeviceId || '');

      let nextIceConfig: IceServerConfig = iceConfigRef.current;
      try {
        const res = await fetch('/api/ice-servers');
        if (res.ok) {
          const cfg = (await res.json()) as IceServerConfig;
          if (Array.isArray(cfg.iceServers)) {
            nextIceConfig = {
              iceServers: [...cfg.iceServers],
              hasTurn: Boolean(cfg.hasTurn),
            };
          }
        }
      } catch {
        // Keep cached ICE config
      }

      const customServer = parseCustomIceServer(options.customIce || null);
      if (customServer) {
        const customUrls = Array.isArray(customServer.urls) ? customServer.urls : [customServer.urls];
        const hasCustomTurn = customUrls.some((u) => /^turns?:/i.test(u));
        nextIceConfig = {
          iceServers: [...nextIceConfig.iceServers, customServer],
          hasTurn: nextIceConfig.hasTurn || hasCustomTurn,
        };
      }

      iceConfigRef.current = nextIceConfig;
      setHasTurn(nextIceConfig.hasTurn);
      setStats((prev) => ({
        ...prev,
        hasTurnConfigured: nextIceConfig.hasTurn,
        localAudioCount: stream.getAudioTracks().length,
        localVideoCount: stream.getVideoTracks().length,
      }));

      const ws = new WebSocket(getWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        sendSignal({
          type: 'join',
          roomId: normalizedRoom,
          name: options.name.trim() || '通话成员',
          platform: detectPlatform(),
          callMode: options.mode,
          audioEnabled: true,
          videoEnabled: hasVideo,
        });

        pingTimerRef.current = window.setInterval(() => {
          sendSignal({ type: 'ping' });
        }, 20_000);
      };

      ws.onmessage = async (event) => {
        let message: ServerToClientMessage;
        try {
          message = JSON.parse(event.data) as ServerToClientMessage;
        } catch {
          return;
        }

        if (message.type === 'pong') return;

        if (message.type === 'error') {
          if (message.code === 'ROOM_FULL' || message.code === 'INVALID_ROOM') {
            finalizeCall(false, 'error', message.message);
          } else {
            setNotice(message.message);
          }
          return;
        }

        if (message.type === 'joined') {
          if (message.peers.length > 0) {
            const firstPeer = message.peers[0];
            remotePeerRef.current = firstPeer;
            setRemotePeer(firstPeer);
            callTones.playJoined();
            if (message.shouldInitiate) {
              await createAndSendOffer();
            } else {
              setPhase('connecting');
            }
          } else {
            setPhase('waiting');
          }
          return;
        }

        if (message.type === 'peer-joined') {
          remotePeerRef.current = message.peer;
          setRemotePeer(message.peer);
          setNotice(null);
          callTones.playJoined();
          setPhase('connecting');
          return;
        }

        if (message.type === 'peer-left') {
          closePeerConnection();
          remotePeerRef.current = null;
          setRemotePeer(null);
          callStartedAtRef.current = null;
          connectedOnceRef.current = false;
          setDurationSec(0);
          if (durationTimerRef.current !== null) {
            window.clearInterval(durationTimerRef.current);
            durationTimerRef.current = null;
          }
          setPhase('waiting');
          setNotice('对方已离开通话房间，你可以继续等待重新加入或挂断。');
          callTones.playEnded();
          return;
        }

        if (message.type === 'offer') {
          const pc = ensurePeerConnection();
          try {
            // Set remote offer FIRST in Unified Plan so local tracks cleanly bind to the same transceivers.
            // Rollback sequentially rather than Promise.all for Safari/WebKit safety.
            if (pc.signalingState !== 'stable') {
              await pc.setLocalDescription({ type: 'rollback' });
            }
            await pc.setRemoteDescription(new RTCSessionDescription(message.sdp));
            await attachLocalTracksToPeer(pc, localStreamRef.current, 'answer');
            await flushPendingCandidates(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            if (pc.localDescription) {
              sendSignal({ type: 'answer', sdp: pc.localDescription });
            }
            setPhase('connecting');
          } catch {
            setNotice('应答信令处理失败，正在等待重连...');
          }
          return;
        }

        if (message.type === 'answer') {
          const pc = pcRef.current;
          if (!pc || pc.signalingState !== 'have-local-offer') return;
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(message.sdp));
            await flushPendingCandidates(pc);
          } catch {
            // Ignore duplicate answer races
          }
          return;
        }

        if (message.type === 'ice-candidate') {
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(message.candidate));
            } catch {
              // Ignore stale ICE candidates
            }
          } else {
            pendingCandidatesRef.current.push(message.candidate);
          }
          return;
        }

        if (message.type === 'media-state') {
          setRemotePeer((prev) =>
            prev
              ? {
                  ...prev,
                  audioEnabled: message.audioEnabled,
                  videoEnabled: message.videoEnabled,
                  screenSharing: message.screenSharing,
                  callMode: message.callMode || prev.callMode,
                }
              : prev
          );
        }
      };

      ws.onerror = () => {
        if (activeRoomRef.current) {
          setNotice('信令服务器连接异常，请检查网络状态。');
        }
      };

      ws.onclose = () => {
        if (activeRoomRef.current && !isCleaningUpRef.current) {
          finalizeCall(false, 'error', '与信令服务器的连接已断开，请重新进入房间。');
        }
      };
    },
    [
      acquireLocalStream,
      closePeerConnection,
      createAndSendOffer,
      ensurePeerConnection,
      facingMode,
      finalizeCall,
      flushPendingCandidates,
      sendSignal,
    ]
  );

  const hangUp = useCallback(() => {
    finalizeCall(true, 'idle', null);
  }, [finalizeCall]);

  const dismissError = useCallback(() => {
    setErrorMessage(null);
    setPhase('idle');
  }, []);

  const toggleAudio = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !audioEnabledRef.current;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = next;
    });
    setAudioEnabled(next);
    sendSignal({
      type: 'media-state',
      audioEnabled: next,
      videoEnabled: videoEnabledRef.current || screenSharingRef.current,
      screenSharing: screenSharingRef.current,
      callMode: activeModeRef.current,
    });
  }, [sendSignal]);

  const stopScreenShare = useCallback(async () => {
    if (!screenSharingRef.current) return;
    const screenStream = screenStreamRef.current;
    const stream = localStreamRef.current;
    const pc = pcRef.current;
    const savedCam = cameraTrackBeforeShareRef.current;

    if (screenStream) {
      screenStream.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      screenStreamRef.current = null;
    }

    if (stream) {
      const currentVideo = stream.getVideoTracks()[0];
      if (savedCam && savedCam.readyState === 'live') {
        if (pc) {
          const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
          if (sender) {
            await sender.replaceTrack(savedCam).catch(() => {});
          }
        }
        if (currentVideo) stream.removeTrack(currentVideo);
        stream.addTrack(savedCam);
        savedCam.enabled = videoEnabledRef.current;
        cameraTrackBeforeShareRef.current = null;
        setLocalStream(new MediaStream(stream.getTracks()));
      } else {
        if (currentVideo) {
          if (pc) {
            const sender = pc.getSenders().find((s) => s.track && s.track.id === currentVideo.id);
            if (sender) {
              await sender.replaceTrack(null).catch(() => {});
            }
          }
          stream.removeTrack(currentVideo);
        }
        setVideoEnabled(false);
        setLocalStream(new MediaStream(stream.getTracks()));
      }
    }

    setScreenSharing(false);
    sendSignal({
      type: 'media-state',
      audioEnabled: audioEnabledRef.current,
      videoEnabled: Boolean(savedCam && videoEnabledRef.current),
      screenSharing: false,
      callMode: activeModeRef.current,
    });
  }, [sendSignal]);

  const toggleScreenShare = useCallback(async () => {
    if (screenSharingRef.current) {
      await stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setNotice('当前浏览器不支持屏幕共享，请在 PC 版 Chrome / Edge / Firefox / Safari 中使用。');
      return;
    }
    const stream = localStreamRef.current;
    if (!stream) return;

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenStreamRef.current = displayStream;
      const existingVideoTrack = stream.getVideoTracks()[0];
      if (existingVideoTrack) {
        cameraTrackBeforeShareRef.current = existingVideoTrack;
      }

      const pc = pcRef.current;
      if (pc && pc.connectionState !== 'closed') {
        const videoTransceiver = pc
          .getTransceivers()
          .find((t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video');
        if (videoTransceiver) {
          await videoTransceiver.sender.replaceTrack(screenTrack);
          if (videoTransceiver.direction === 'recvonly') {
            videoTransceiver.direction = 'sendrecv';
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            if (pc.localDescription) {
              sendSignal({ type: 'offer', sdp: pc.localDescription });
            }
          }
        } else {
          pc.addTrack(screenTrack, stream);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            sendSignal({ type: 'offer', sdp: pc.localDescription });
          }
        }
      }

      if (existingVideoTrack) {
        stream.removeTrack(existingVideoTrack);
      }
      stream.addTrack(screenTrack);
      setLocalStream(new MediaStream(stream.getTracks()));
      setScreenSharing(true);

      sendSignal({
        type: 'media-state',
        audioEnabled: audioEnabledRef.current,
        videoEnabled: true,
        screenSharing: true,
        callMode: 'video',
      });

      screenTrack.onended = () => {
        stopScreenShare().catch(() => {});
      };
    } catch {
      // User cancelled screen picker
    }
  }, [sendSignal, stopScreenShare]);

  const toggleVideo = useCallback(async () => {
    const stream = localStreamRef.current;
    if (!stream) return;

    if (screenSharingRef.current) {
      await stopScreenShare();
      return;
    }

    const existingVideoTracks = stream.getVideoTracks();
    if (existingVideoTracks.length === 0) {
      try {
        const videoStream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...(activeVideoDeviceId
              ? { deviceId: { exact: activeVideoDeviceId } }
              : { facingMode: { ideal: facingMode } }),
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
          },
        });
        const newTrack = videoStream.getVideoTracks()[0];
        if (!newTrack) return;
        stream.addTrack(newTrack);
        setLocalStream(new MediaStream(stream.getTracks()));
        setCallMode('video');
        activeModeRef.current = 'video';
        setVideoEnabled(true);
        setActiveVideoDeviceId(newTrack.getSettings().deviceId || activeVideoDeviceId);

        const pc = pcRef.current;
        if (pc && pc.connectionState !== 'closed') {
          const videoTransceiver = pc
            .getTransceivers()
            .find((t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video');
          if (videoTransceiver) {
            await videoTransceiver.sender.replaceTrack(newTrack);
            if (videoTransceiver.direction === 'recvonly') {
              videoTransceiver.direction = 'sendrecv';
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              if (pc.localDescription) {
                sendSignal({ type: 'offer', sdp: pc.localDescription });
              }
            }
          } else {
            pc.addTrack(newTrack, stream);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            if (pc.localDescription) {
              sendSignal({ type: 'offer', sdp: pc.localDescription });
            }
          }
        }
        sendSignal({
          type: 'media-state',
          audioEnabled: audioEnabledRef.current,
          videoEnabled: true,
          screenSharing: false,
          callMode: 'video',
        });
      } catch (err) {
        setNotice(describeMediaError(err));
      }
      return;
    }

    const next = !videoEnabledRef.current;
    existingVideoTracks.forEach((track) => {
      track.enabled = next;
    });
    setVideoEnabled(next);
    sendSignal({
      type: 'media-state',
      audioEnabled: audioEnabledRef.current,
      videoEnabled: next,
      screenSharing: false,
      callMode: activeModeRef.current,
    });
  }, [activeVideoDeviceId, facingMode, sendSignal, stopScreenShare]);

  const selectAudioInput = useCallback(async (deviceId: string) => {
    const stream = localStreamRef.current;
    if (!stream || !deviceId) return;
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: deviceId },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      const newTrack = nextStream.getAudioTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = audioEnabledRef.current;

      const oldTrack = stream.getAudioTracks()[0];
      const pc = pcRef.current;
      if (pc) {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }
      if (oldTrack) {
        stream.removeTrack(oldTrack);
        oldTrack.stop();
      }
      stream.addTrack(newTrack);
      setActiveAudioDeviceId(deviceId);
      setLocalStream(new MediaStream(stream.getTracks()));
    } catch {
      setNotice('切换麦克风失败，请确认设备未被占用。');
    }
  }, []);

  const selectVideoInput = useCallback(async (deviceId: string) => {
    const stream = localStreamRef.current;
    if (!stream || !deviceId) return;
    if (screenSharingRef.current) {
      await stopScreenShare();
    }
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: { exact: deviceId },
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
        },
        audio: false,
      });
      const newTrack = nextStream.getVideoTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = videoEnabledRef.current;

      const oldTrack = stream.getVideoTracks()[0];
      const pc = pcRef.current;
      if (pc) {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }
      if (oldTrack) {
        stream.removeTrack(oldTrack);
        oldTrack.stop();
      }
      stream.addTrack(newTrack);
      setActiveVideoDeviceId(deviceId);
      setLocalStream(new MediaStream(stream.getTracks()));
    } catch {
      setNotice('切换摄像头失败，请确认设备未被占用。');
    }
  }, [stopScreenShare]);

  const switchCamera = useCallback(async () => {
    const stream = localStreamRef.current;
    if (!stream || stream.getVideoTracks().length === 0 || screenSharingRef.current) return;

    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { exact: nextFacing },
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
        },
      });
      const newVideoTrack = nextStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const oldVideoTrack = stream.getVideoTracks()[0];
      const pc = pcRef.current;
      if (pc && oldVideoTrack) {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newVideoTrack);
        }
      }

      if (oldVideoTrack) {
        stream.removeTrack(oldVideoTrack);
        oldVideoTrack.stop();
      }
      stream.addTrack(newVideoTrack);
      newVideoTrack.enabled = videoEnabledRef.current;
      setFacingMode(nextFacing);
      setActiveVideoDeviceId(newVideoTrack.getSettings().deviceId || '');
      setLocalStream(new MediaStream(stream.getTracks()));
    } catch {
      setNotice('当前设备只有一个可用摄像头，无法切换前后镜头。');
    }
  }, [facingMode]);

  useEffect(() => {
    return () => {
      finalizeCall(true, 'idle', null);
    };
  }, [finalizeCall]);

  return {
    phase,
    roomId,
    callMode,
    localStream,
    remoteStream,
    remoteAudioTrack,
    remoteVideoTrack,
    remoteTrackVersion,
    remotePeer,
    audioEnabled,
    videoEnabled,
    screenSharing,
    facingMode,
    activeAudioDeviceId,
    activeVideoDeviceId,
    durationSec,
    errorMessage,
    notice,
    hasTurn,
    stats,
    joinCall,
    hangUp,
    dismissError,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    selectAudioInput,
    selectVideoInput,
    switchCamera,
  };
}
