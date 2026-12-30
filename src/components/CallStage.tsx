import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity,
  Check,
  Copy,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  SlidersHorizontal,
  SwitchCamera,
  User,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CallMode, PeerInfo } from '../../shared/signaling';
import type { CallPhase, CallStats } from '../hooks/useWebRTCCall';
import type { AvailableDevices } from '../hooks/useMediaDevices';
import { buildInviteUrl, formatDuration, getPlatformLabel } from '../lib/platform';

interface CallStageProps {
  phase: CallPhase;
  roomId: string;
  callMode: CallMode;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  remoteAudioTrack: MediaStreamTrack | null;
  remoteVideoTrack: MediaStreamTrack | null;
  remoteTrackVersion: number;
  remotePeer: PeerInfo | null;
  localName: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  facingMode: 'user' | 'environment';
  devices: AvailableDevices;
  activeAudioDeviceId: string;
  activeVideoDeviceId: string;
  durationSec: number;
  notice: string | null;
  stats: CallStats;
  onToggleAudio: () => void;
  onToggleVideo: () => void;
  onToggleScreenShare: () => void;
  onSelectAudioInput: (deviceId: string) => void;
  onSelectVideoInput: (deviceId: string) => void;
  onSwitchCamera: () => void;
  onHangUp: () => void;
}

const PHASE_LABEL: Record<CallPhase, string> = {
  idle: '准备就绪',
  preparing: '正在请求设备权限...',
  waiting: '等待对方加入',
  connecting: '正在建立通话...',
  connected: '通话中',
  reconnecting: '正在重新连接...',
  error: '通话异常',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const CallStage: React.FC<CallStageProps> = ({
  phase,
  roomId,
  callMode,
  localStream,
  remoteStream,
  remoteAudioTrack,
  remoteVideoTrack,
  remoteTrackVersion,
  remotePeer,
  localName,
  audioEnabled,
  videoEnabled,
  screenSharing,
  facingMode,
  devices,
  activeAudioDeviceId,
  activeVideoDeviceId,
  durationSec,
  notice,
  stats,
  onToggleAudio,
  onToggleVideo,
  onToggleScreenShare,
  onSelectAudioInput,
  onSelectVideoInput,
  onSwitchCamera,
  onHangUp,
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);

  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioPlayState, setAudioPlayState] = useState<'idle' | 'playing' | 'waiting' | 'muted' | 'blocked' | 'paused'>('idle');
  const [remoteVideoReady, setRemoteVideoReady] = useState(false);
  const [localVideoReady, setLocalVideoReady] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showDevicePanel, setShowDevicePanel] = useState(false);
  const [selectedSinkId, setSelectedSinkId] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const canScreenShare =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices);
  const canSelectSpeaker =
    typeof HTMLMediaElement !== 'undefined' &&
    'setSinkId' in HTMLMediaElement.prototype &&
    devices.audioOutputs.length > 0;

  const inviteUrl = buildInviteUrl(roomId);
  const remoteIsSharing = Boolean(remotePeer?.screenSharing);

  const localVideoTracks = localStream?.getVideoTracks() || [];
  const localAudioTracks = localStream?.getAudioTracks() || [];
  const remoteVideoTracks = remoteStream?.getVideoTracks() || [];
  const remoteAudioTracks = remoteStream?.getAudioTracks() || [];

  const activeRemoteAudio =
    remoteAudioTrack && remoteAudioTrack.readyState === 'live'
      ? remoteAudioTrack
      : remoteAudioTracks.find((t) => t.readyState === 'live') || null;
  const activeRemoteVideo =
    remoteVideoTrack && remoteVideoTrack.readyState === 'live'
      ? remoteVideoTrack
      : remoteVideoTracks.find((t) => t.readyState === 'live') || null;

  const hasRemoteLiveAudioTrack = Boolean(activeRemoteAudio);
  const hasRemoteLiveVideoTrack = Boolean(activeRemoteVideo);

  const showRemoteVideo =
    hasRemoteLiveVideoTrack &&
    remoteVideoReady &&
    (remotePeer ? remotePeer.videoEnabled || remoteIsSharing : true);

  const liveLocalAudioCount = localAudioTracks.filter((t) => t.readyState === 'live').length;
  const liveLocalVideoCount = localVideoTracks.filter((t) => t.readyState === 'live').length;
  const liveRemoteAudioCount = remoteAudioTracks.filter((t) => t.readyState === 'live').length;
  const liveRemoteVideoCount = remoteVideoTracks.filter((t) => t.readyState === 'live').length;

  const hasLocalVideo =
    Boolean(localStream && localVideoTracks.some((t) => t.readyState === 'live')) &&
    (videoEnabled || screenSharing);

  // Bind local stream cleanly to its dedicated muted video window
  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (localStream) {
      if (el.srcObject !== localStream) {
        el.srcObject = localStream;
      }
      el.muted = true;
      el.play().catch(() => {});
    } else {
      el.srcObject = null;
      setLocalVideoReady(false);
    }
  }, [localStream, hasLocalVideo]);

  // Bind REMOTE AUDIO ONLY to a dedicated <audio> element (iOS Safari / WebKit best practice).
  // Completely decoupled from video/screen-share tracks and zero AudioContext conflicts!
  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;

    if (!activeRemoteAudio) {
      audioEl.srcObject = null;
      audioStreamRef.current = null;
      setAudioBlocked(false);
      setAudioPlayState('idle');
      return;
    }

    const currentTrackId = audioStreamRef.current?.getAudioTracks()[0]?.id;
    if (currentTrackId !== activeRemoteAudio.id) {
      audioStreamRef.current = new MediaStream([activeRemoteAudio]);
      audioEl.srcObject = audioStreamRef.current;
    }

    audioEl.volume = 1;
    audioEl.muted = speakerMuted;

    if (speakerMuted) {
      setAudioPlayState('muted');
      setAudioBlocked(false);
      return;
    }

    const hasAudioPackets = stats.audioBytesReceived > 0 || !activeRemoteAudio.muted;
    audioEl
      .play()
      .then(() => {
        setAudioBlocked(false);
        setAudioPlayState(hasAudioPackets ? 'playing' : 'waiting');
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setAudioBlocked(true);
          setAudioPlayState('blocked');
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRemoteAudio, remoteTrackVersion, speakerMuted]);

  // Upgrade status from 'waiting' to 'playing' as soon as RTP audio bytes arrive or track unmutes
  useEffect(() => {
    if (speakerMuted || !activeRemoteAudio) return;
    if (audioPlayState === 'waiting' && (stats.audioBytesReceived > 0 || !activeRemoteAudio.muted)) {
      setAudioPlayState('playing');
    }
  }, [audioPlayState, speakerMuted, activeRemoteAudio, stats.audioBytesReceived]);

  // Auto-resume remote audio on any tap/click if browser blocked autoplay or iOS paused it
  useEffect(() => {
    const shouldResume = (audioBlocked || audioPlayState === 'paused') && !speakerMuted;
    if (!shouldResume) return;
    const resume = () => {
      const audioEl = remoteAudioRef.current;
      if (!audioEl || !activeRemoteAudio) return;
      audioEl.muted = false;
      audioEl.volume = 1;
      const hasAudioPackets = stats.audioBytesReceived > 0 || !activeRemoteAudio.muted;
      audioEl
        .play()
        .then(() => {
          setAudioBlocked(false);
          setAudioPlayState(hasAudioPackets ? 'playing' : 'waiting');
        })
        .catch(() => {});
    };
    window.addEventListener('pointerdown', resume, { once: true });
    return () => {
      window.removeEventListener('pointerdown', resume);
    };
  }, [audioBlocked, audioPlayState, speakerMuted, activeRemoteAudio, stats.audioBytesReceived]);

  // Bind REMOTE VIDEO ONLY to a dedicated MUTED <video> element (always autoplays reliably on iOS & PC)
  useEffect(() => {
    const videoEl = remoteVideoRef.current;
    if (!videoEl) return;

    if (!activeRemoteVideo) {
      videoEl.srcObject = null;
      videoStreamRef.current = null;
      setRemoteVideoReady(false);
      return;
    }

    const currentTrackId = videoStreamRef.current?.getVideoTracks()[0]?.id;
    if (currentTrackId !== activeRemoteVideo.id) {
      videoStreamRef.current = new MediaStream([activeRemoteVideo]);
      videoEl.srcObject = videoStreamRef.current;
    }

    videoEl.muted = true;
    videoEl.play().catch(() => {});
  }, [activeRemoteVideo, remoteTrackVersion]);

  const rebindRemoteAudio = () => {
    if (typeof navigator !== 'undefined') {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) {
        try {
          nav.audioSession.type = 'play-and-record';
        } catch {
          // Ignore unsupported audioSession APIs
        }
      }
    }
    const audioEl = remoteAudioRef.current;
    if (!audioEl || !activeRemoteAudio) return;
    setSpeakerMuted(false);
    // Force a fresh MediaStream binding to recover silently stalled iOS Safari <audio> routes
    const freshStream = new MediaStream([activeRemoteAudio]);
    audioStreamRef.current = freshStream;
    audioEl.srcObject = freshStream;
    audioEl.muted = false;
    audioEl.volume = 1;
    const hasAudioPackets = stats.audioBytesReceived > 0 || !activeRemoteAudio.muted;
    audioEl
      .play()
      .then(() => {
        setAudioBlocked(false);
        setAudioPlayState(hasAudioPackets ? 'playing' : 'waiting');
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setAudioBlocked(true);
          setAudioPlayState('blocked');
        }
      });
  };

  const handleUnlockAudio = () => {
    rebindRemoteAudio();
  };

  const handleToggleSpeaker = () => {
    const next = !speakerMuted;
    setSpeakerMuted(next);
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = next;
    if (next) {
      setAudioPlayState('muted');
      setAudioBlocked(false);
    } else {
      rebindRemoteAudio();
    }
  };

  const handleSpeakerDeviceChange = async (sinkId: string) => {
    setSelectedSinkId(sinkId);
    const el = remoteAudioRef.current as (HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    }) | null;
    if (el?.setSinkId) {
      try {
        await el.setSinkId(sinkId);
      } catch {
        // Ignore unsupported sinkId error
      }
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const remoteInitial = (remotePeer?.name || '对').slice(0, 1);

  const audioPlayLabel =
    audioPlayState === 'playing'
      ? '播放中'
      : audioPlayState === 'waiting'
        ? '等待音频包'
        : audioPlayState === 'muted'
          ? '已静音播放'
          : audioPlayState === 'blocked'
            ? '被浏览器拦截'
            : audioPlayState === 'paused'
              ? '已暂停'
              : '等待音频流';

  const needsAudioRecovery = audioBlocked || audioPlayState === 'paused';

  return (
    <div className="fixed inset-0 z-40 flex h-[100dvh] w-full flex-col overflow-hidden bg-[#090D16] text-white">
      {/* Dedicated remote audio element: isolated from video & never conflicts with iOS AVAudioSession */}
      <audio
        ref={remoteAudioRef}
        id="remote-audio"
        autoPlay
        playsInline
        onPlay={() => {
          if (!speakerMuted && activeRemoteAudio) {
            const hasAudioPackets = stats.audioBytesReceived > 0 || !activeRemoteAudio.muted;
            setAudioPlayState(hasAudioPackets ? 'playing' : 'waiting');
            setAudioBlocked(false);
          }
        }}
        onPause={() => {
          if (!speakerMuted && activeRemoteAudio) {
            setAudioPlayState('paused');
          }
        }}
      />

      {/* Top Bar */}
      <header className="pt-safe relative z-20 flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#0B1220] px-4 py-2.5 sm:px-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-white">
              {remotePeer
                ? phase === 'connected'
                  ? `通话中 · ${remotePeer.name}`
                  : remotePeer.name
                : `房间 ${roomId}`}
            </span>
            {remotePeer && (
              <span className="text-xs text-slate-400 shrink-0">
                {getPlatformLabel(remotePeer.platform)}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              {phase === 'connected' ? formatDuration(durationSec) : PHASE_LABEL[phase]}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{roomId}</span>
            {stats.rttMs !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-emerald-400">{stats.rttMs} ms</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowDevicePanel((prev) => !prev);
              setShowStats(false);
            }}
            className={`flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition whitespace-nowrap shrink-0 ${
              showDevicePanel ? 'bg-white text-slate-900' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="hidden sm:inline">设备</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowStats((prev) => !prev);
              setShowDevicePanel(false);
            }}
            className={`flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition whitespace-nowrap shrink-0 ${
              showStats ? 'bg-white text-slate-900' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Activity className="h-4 w-4" />
            <span>诊断</span>
          </button>
        </div>
      </header>

      {/* Transient notices */}
      {(notice || needsAudioRecovery) && (
        <div className="relative z-20 flex flex-wrap items-center justify-center gap-3 border-b border-white/10 bg-slate-900 px-4 py-2 text-xs">
          {notice && <span className="text-amber-300">{notice}</span>}
          {needsAudioRecovery && (
            <button
              type="button"
              onClick={handleUnlockAudio}
              className="min-h-[36px] rounded-lg bg-emerald-600 px-4 py-1.5 font-medium text-white hover:bg-emerald-500"
            >
              点击开启对方声音
            </button>
          )}
        </div>
      )}

      {/* Separate side-by-side (desktop) / top-bottom (mobile) video windows */}
      <div className="relative flex-1 overflow-hidden p-3 sm:p-5">
        <div className="mx-auto grid h-full w-full max-w-7xl grid-cols-1 grid-rows-2 gap-3 sm:gap-5 md:grid-cols-2 md:grid-rows-1">
          {/* WINDOW 1: REMOTE PEER */}
          <section className="relative flex h-full w-full flex-col overflow-hidden rounded-2xl bg-[#111827] ring-1 ring-white/10">
            {/* Dedicated muted video element: always autoplays cleanly on iOS & PC */}
            <video
              ref={remoteVideoRef}
              id="remote-video"
              autoPlay
              playsInline
              muted
              onLoadedMetadata={(e) => {
                if (e.currentTarget.videoWidth > 0) setRemoteVideoReady(true);
              }}
              onPlaying={(e) => {
                if (e.currentTarget.videoWidth > 0) setRemoteVideoReady(true);
              }}
              onResize={(e) => {
                setRemoteVideoReady(e.currentTarget.videoWidth > 0);
              }}
              onEmptied={() => setRemoteVideoReady(false)}
              className={`h-full w-full ${
                remoteIsSharing ? 'bg-black object-contain' : 'object-cover'
              } ${showRemoteVideo && phase !== 'waiting' ? 'opacity-100' : 'opacity-0'}`}
            />

            {(!showRemoteVideo || phase === 'waiting') && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#111827] px-6 text-center">
                {phase === 'waiting' ? (
                  <div className="flex w-full max-w-xs flex-col items-center">
                    <div className="rounded-xl bg-white p-3 shadow-lg">
                      <QRCodeSVG value={inviteUrl || roomId} size={132} level="M" />
                    </div>
                    <p className="mt-4 text-xs text-slate-300">
                      等待对方加入 · 复制链接发给另一台 PC 或手机扫码
                    </p>
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-white/10 px-3 font-mono text-base font-semibold tracking-[0.15em] text-white tabular-nums hover:bg-white/15"
                      >
                        <span>{roomId}</span>
                        {copiedCode ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-slate-300" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-medium text-white hover:bg-emerald-500"
                      >
                        {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedLink ? '已复制' : '复制链接'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center">
                    <div className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-800 text-2xl font-semibold text-white ring-1 ring-white/10">
                      {remotePeer ? remoteInitial : <User className="h-8 w-8 text-slate-400" />}
                    </div>
                    <p className="mt-3 text-base font-semibold text-white">
                      {remotePeer?.name || '对方'}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      {phase === 'connected'
                        ? hasRemoteLiveVideoTrack
                          ? '正在解码对方视频画面...'
                          : '对方已关闭摄像头 · 纯语音通话中'
                        : PHASE_LABEL[phase]}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Remote Window Header Overlay */}
            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2 text-xs">
                <span className="truncate font-semibold text-white">
                  对方 · {remotePeer?.name || '等待加入'}
                </span>
                {remoteIsSharing && <span className="text-emerald-300 shrink-0">屏幕共享</span>}
                {remotePeer && !remotePeer.audioEnabled && (
                  <span className="inline-flex items-center gap-1 text-amber-300 shrink-0">
                    <MicOff className="h-3 w-3" />
                    已静音
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleToggleSpeaker}
                aria-label={speakerMuted ? '开启对方声音' : '静音对方声音'}
                className="pointer-events-auto flex h-8 items-center gap-1 rounded-lg bg-black/55 px-2.5 text-[11px] font-medium text-white backdrop-blur-sm transition hover:bg-black/75"
              >
                {speakerMuted ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5 text-amber-300" />
                    <span>已静音播放</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span>声音开</span>
                  </>
                )}
              </button>
            </div>

            {/* Remote Window Footer Overlay (pure WebRTC stats audio meter) */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 bg-gradient-to-t from-black/75 to-transparent px-3.5 py-2.5 text-[11px] text-slate-200">
              <div className="flex items-center gap-2">
                <Volume2 className="h-3.5 w-3.5 text-slate-300" />
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-transform duration-150"
                    style={{
                      width: '100%',
                      transformOrigin: 'left center',
                      transform: `scaleX(${speakerMuted ? 0 : stats.remoteAudioLevel / 100})`,
                    }}
                  />
                </div>
              </div>
              <span className="font-mono tabular-nums text-slate-300">
                {stats.resolution
                  ? `${stats.resolution}`
                  : hasRemoteLiveAudioTrack
                    ? audioPlayState === 'playing'
                      ? '音频播放中'
                      : audioPlayLabel
                    : '无流'}
              </span>
            </div>
          </section>

          {/* WINDOW 2: LOCAL USER */}
          <section className="relative flex h-full w-full flex-col overflow-hidden rounded-2xl bg-[#111827] ring-1 ring-white/10">
            <video
              ref={localVideoRef}
              id="local-video"
              autoPlay
              playsInline
              muted
              onLoadedMetadata={() => setLocalVideoReady(true)}
              onPlaying={() => setLocalVideoReady(true)}
              className={`h-full w-full ${
                screenSharing ? 'bg-black object-contain' : 'object-cover'
              } ${!screenSharing && facingMode === 'user' ? 'mirror-video' : ''} ${
                hasLocalVideo ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {!hasLocalVideo && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#111827] px-6 text-center text-slate-300">
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-800 ring-1 ring-white/10">
                  <VideoOff className="h-8 w-8 text-slate-400" />
                </div>
                <p className="mt-3 text-base font-semibold text-white">{localName || '我（本地）'}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {callMode === 'audio' ? '纯语音模式 · 可随时点下方开启视频' : '本地摄像头已关闭'}
                </p>
              </div>
            )}

            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-white">我（本地）· {localName || '本机'}</span>
                {screenSharing && <span className="text-emerald-300">正在共享屏幕</span>}
              </div>
              {!audioEnabled && (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <MicOff className="h-3 w-3" />
                  麦克风已关
                </span>
              )}
            </div>

            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 bg-gradient-to-t from-black/75 to-transparent px-3.5 py-2.5 text-[11px] text-slate-200">
              <div className="flex items-center gap-2">
                {audioEnabled ? (
                  <Mic className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <MicOff className="h-3.5 w-3.5 text-amber-300" />
                )}
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-transform duration-150"
                    style={{
                      width: '100%',
                      transformOrigin: 'left center',
                      transform: `scaleX(${audioEnabled ? stats.localAudioLevel / 100 : 0})`,
                    }}
                  />
                </div>
              </div>
              <span className="font-mono tabular-nums text-slate-300">
                {localVideoReady && hasLocalVideo ? '画面正常' : callMode === 'audio' ? '语音' : '本地静音预览'}
              </span>
            </div>
          </section>
        </div>

        {/* Mid-call Device Switcher Drawer */}
        {showDevicePanel && (
          <div className="absolute right-4 top-4 z-30 w-72 rounded-2xl bg-slate-950/95 p-4 text-xs text-slate-200 shadow-2xl backdrop-blur-md ring-1 ring-white/15 sm:right-6">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">切换音视频设备</span>
              <button
                type="button"
                onClick={() => setShowDevicePanel(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                aria-label="关闭设备面板"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
              <div>
                <label htmlFor="stage-mic" className="block text-[11px] text-slate-400">
                  麦克风
                </label>
                <select
                  id="stage-mic"
                  value={activeAudioDeviceId}
                  onChange={(e) => onSelectAudioInput(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                >
                  {devices.audioInputs.length === 0 ? (
                    <option value="">默认麦克风</option>
                  ) : (
                    devices.audioInputs.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label htmlFor="stage-cam" className="block text-[11px] text-slate-400">
                  摄像头
                </label>
                <select
                  id="stage-cam"
                  value={activeVideoDeviceId}
                  onChange={(e) => onSelectVideoInput(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                >
                  {devices.videoInputs.length === 0 ? (
                    <option value="">默认摄像头</option>
                  ) : (
                    devices.videoInputs.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {canSelectSpeaker && (
                <div>
                  <label htmlFor="stage-speaker" className="block text-[11px] text-slate-400">
                    扬声器输出
                  </label>
                  <select
                    id="stage-speaker"
                    value={selectedSinkId}
                    onChange={(e) => handleSpeakerDeviceChange(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                  >
                    {devices.audioOutputs.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Real-time Diagnostics Panel */}
        {showStats && (
          <div className="absolute right-4 top-4 z-30 w-76 rounded-2xl bg-slate-950/95 p-4 text-xs text-slate-200 shadow-2xl backdrop-blur-md ring-1 ring-white/15 sm:right-6">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">音视频实时诊断</span>
              <button
                type="button"
                onClick={() => setShowStats(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                aria-label="关闭诊断面板"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-3 space-y-2 border-t border-white/10 pt-3">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">连接通道</dt>
                <dd className="text-right font-medium text-emerald-400">{stats.candidateType}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">往返延迟 / 丢包</dt>
                <dd className="font-mono tabular-nums text-white">
                  {stats.rttMs !== null ? `${stats.rttMs} ms` : '—'} / {stats.packetLossPct !== null ? `${stats.packetLossPct}%` : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">音频 / 视频方向</dt>
                <dd className="font-mono text-white">
                  {stats.audioDirection} / {stats.videoDirection}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">远端音频播放器</dt>
                <dd className={audioPlayState === 'playing' ? 'text-emerald-400' : 'text-amber-300'}>
                  {audioPlayLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">本地轨道（音 / 视）</dt>
                <dd className="font-mono tabular-nums text-white">
                  {liveLocalAudioCount} / {liveLocalVideoCount}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">远端轨道（音 / 视）</dt>
                <dd className="font-mono tabular-nums text-white">
                  {liveRemoteAudioCount} / {liveRemoteVideoCount}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">已发送（音 / 视）</dt>
                <dd className="font-mono tabular-nums text-white">
                  {formatBytes(stats.audioBytesSent)} / {formatBytes(stats.videoBytesSent)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">已接收（音 / 视）</dt>
                <dd className="font-mono tabular-nums text-white">
                  {formatBytes(stats.audioBytesReceived)} / {formatBytes(stats.videoBytesReceived)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">对方分辨率 / 码率</dt>
                <dd className="font-mono tabular-nums text-white">
                  {stats.resolution || '—'} · {stats.bitrateKbps !== null ? `${stats.bitrateKbps} kbps` : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">TURN 中继</dt>
                <dd className="text-white">{stats.hasTurnConfigured ? '已启用' : '未配置 (仅 STUN)'}</dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={rebindRemoteAudio}
              disabled={!activeRemoteAudio}
              className="mt-3 flex h-9 w-full items-center justify-center rounded-lg bg-emerald-600 px-3 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-slate-400"
            >
              听不到声音？点此重新激活音频
            </button>
          </div>
        )}
      </div>

      {/* Bottom control dock */}
      <div className="pb-safe relative shrink-0 border-t border-white/10 bg-[#0B1220] px-4 py-3.5">
        <div className="mx-auto flex max-w-lg items-center justify-around gap-2">
          <button
            type="button"
            onClick={onToggleAudio}
            className={`flex min-h-[52px] min-w-[56px] flex-col items-center justify-center gap-1 rounded-2xl px-2 text-xs transition active:scale-95 ${
              audioEnabled ? 'bg-white/10 text-white hover:bg-white/20' : 'bg-white text-slate-900'
            }`}
          >
            {audioEnabled ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
            <span>{audioEnabled ? '静音' : '已静音'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleVideo}
            className={`flex min-h-[52px] min-w-[56px] flex-col items-center justify-center gap-1 rounded-2xl px-2 text-xs transition active:scale-95 ${
              videoEnabled && !screenSharing
                ? 'bg-white/10 text-white hover:bg-white/20'
                : 'bg-white text-slate-900'
            }`}
          >
            {videoEnabled && !screenSharing ? (
              <Video className="h-5 w-5" />
            ) : (
              <VideoOff className="h-5 w-5" />
            )}
            <span>{screenSharing ? '切回相机' : videoEnabled ? '摄像头' : '开视频'}</span>
          </button>

          {canScreenShare ? (
            <button
              type="button"
              onClick={onToggleScreenShare}
              className={`flex min-h-[52px] min-w-[56px] flex-col items-center justify-center gap-1 rounded-2xl px-2 text-xs transition active:scale-95 ${
                screenSharing
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {screenSharing ? (
                <MonitorOff className="h-5 w-5" />
              ) : (
                <MonitorUp className="h-5 w-5" />
              )}
              <span>{screenSharing ? '停止共享' : '共享屏幕'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSwitchCamera}
              disabled={!hasLocalVideo || screenSharing}
              className="flex min-h-[52px] min-w-[56px] flex-col items-center justify-center gap-1 rounded-2xl bg-white/10 px-2 text-xs text-white transition hover:bg-white/20 active:scale-95 disabled:opacity-35"
            >
              <SwitchCamera className="h-5 w-5" />
              <span>翻转</span>
            </button>
          )}

          <button
            type="button"
            onClick={onHangUp}
            className="flex min-h-[52px] min-w-[68px] flex-col items-center justify-center gap-1 rounded-2xl bg-red-600 px-3 text-xs font-medium text-white transition hover:bg-red-500 active:scale-95"
          >
            <PhoneOff className="h-5 w-5" />
            <span>挂断</span>
          </button>
        </div>
      </div>
    </div>
  );
};
