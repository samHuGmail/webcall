import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Mic,
  Phone,
  RefreshCw,
  ShieldAlert,
  Video,
} from 'lucide-react';
import type { CallMode } from '../../shared/signaling';
import type { AvailableDevices } from '../hooks/useMediaDevices';
import type { CustomIceSettings } from '../lib/ice';
import {
  buildInviteUrl,
  detectConnectionType,
  isIOSDevice,
  isSecureWebRTCContext,
} from '../lib/platform';

interface DialerViewProps {
  roomId: string;
  onRoomIdChange: (value: string) => void;
  onGenerateRoom: () => void;
  displayName: string;
  onDisplayNameChange: (value: string) => void;
  mode: CallMode;
  onModeChange: (mode: CallMode) => void;
  onStartCall: () => void;
  devices: AvailableDevices;
  selectedAudioDeviceId: string;
  selectedVideoDeviceId: string;
  onSelectAudioDevice: (id: string) => void;
  onSelectVideoDevice: (id: string) => void;
  onRefreshDevices: () => void;
  customIce: CustomIceSettings;
  onCustomIceChange: (next: CustomIceSettings) => void;
  hasTurn: boolean;
  errorMessage: string | null;
  onDismissError: () => void;
}

export const DialerView: React.FC<DialerViewProps> = ({
  roomId,
  onRoomIdChange,
  onGenerateRoom,
  displayName,
  onDisplayNameChange,
  mode,
  onModeChange,
  onStartCall,
  devices,
  selectedAudioDeviceId,
  selectedVideoDeviceId,
  onSelectAudioDevice,
  onSelectVideoDevice,
  onRefreshDevices,
  customIce,
  onCustomIceChange,
  hasTurn,
  errorMessage,
  onDismissError,
}) => {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [previewOn, setPreviewOn] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [showAdvancedIce, setShowAdvancedIce] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const sanitizedRoom = roomId.trim().toUpperCase();
  const isRoomValid = /^[A-Za-z0-9]{4,12}$/.test(sanitizedRoom);
  const inviteUrl = isRoomValid ? buildInviteUrl(sanitizedRoom) : '';
  const secureContext = isSecureWebRTCContext();
  const networkLabel = detectConnectionType();
  const hasCustomTurnEntered = Boolean(
    customIce.turnUrls.trim() && customIce.username.trim() && customIce.credential.trim()
  );

  const stopPreview = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (previewStreamRef.current) {
      previewStreamRef.current.getTracks().forEach((t) => t.stop());
      previewStreamRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setMicLevel(0);
    setPreviewOn(false);
  };

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, []);

  const startPreview = async (audioId?: string, videoId?: string) => {
    stopPreview();
    setPreviewError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPreviewError('当前浏览器环境不支持调用摄像头或麦克风，请使用 HTTPS 地址访问。');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          ...(audioId ? { deviceId: { exact: audioId } } : {}),
        },
        video:
          mode === 'video'
            ? {
                ...(videoId ? { deviceId: { exact: videoId } } : { facingMode: 'user' }),
                width: { ideal: 640 },
                height: { ideal: 480 },
              }
            : false,
      });
      previewStreamRef.current = stream;
      setPreviewOn(true);
      onRefreshDevices();

      if (mode === 'video') {
        window.requestAnimationFrame(() => {
          if (previewVideoRef.current) {
            previewVideoRef.current.srcObject = stream;
            previewVideoRef.current.play().catch(() => {});
          }
        });
      }

      // Live microphone volume meter via Web Audio API (skip on iOS to avoid AVAudioSession routing issues)
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!isIOSDevice() && AudioCtx && stream.getAudioTracks().length > 0) {
        const ctx = new AudioCtx();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        const source = ctx.createMediaStreamSource(stream);
        source.connect(analyser);
        audioCtxRef.current = ctx;
        const data = new Uint8Array(analyser.frequencyBinCount);

        const updateMeter = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          const avg = sum / data.length;
          setMicLevel(Math.min(100, Math.round((avg / 120) * 100)));
          rafRef.current = requestAnimationFrame(updateMeter);
        };
        updateMeter();
      }
    } catch {
      setPreviewError('未获取到摄像头或麦克风权限，可在浏览器地址栏或系统设置中允许后重试。');
    }
  };

  const togglePreview = () => {
    if (previewOn) {
      stopPreview();
    } else {
      startPreview(selectedAudioDeviceId || undefined, selectedVideoDeviceId || undefined);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    stopPreview();
    onStartCall();
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl">
      <div className="mb-6 lg:mb-8">
        <h1 className="text-balance text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl lg:text-4xl">
          PC 浏览器与手机跨网音视频通话
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
          支持两台 PC 浏览器（Chrome / Edge / Firefox / Safari）通过互联网直接通话，并支持与 iOS、Android 及 5G 移动网络互通，内建屏幕共享与设备切换。
        </p>
      </div>

      {!secureContext && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <p className="leading-relaxed">
            当前页面处于非加密 HTTP 地址。浏览器仅在 <strong>HTTPS</strong> 或本地 localhost 下允许调用摄像头、麦克风与屏幕共享。
          </p>
        </div>
      )}

      {errorMessage && (
        <div className="mb-6 flex items-start justify-between gap-4 rounded-2xl bg-red-50 p-4 text-sm text-red-900 ring-1 ring-red-200">
          <p className="leading-relaxed">{errorMessage}</p>
          <button
            type="button"
            onClick={onDismissError}
            className="min-h-[36px] rounded-lg px-3 text-xs font-medium text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
          >
            关闭
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Left: Dialer & PC Device Tester */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-col justify-between rounded-2xl bg-white p-5 ring-1 ring-slate-200 sm:p-8 lg:col-span-7"
        >
          <div className="space-y-6">
            {/* Call mode toggle */}
            <div>
              <span className="block text-xs font-medium text-slate-600">通话模式</span>
              <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    onModeChange('video');
                    if (previewOn) stopPreview();
                  }}
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-medium transition ${
                    mode === 'video'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Video className="h-4 w-4" />
                  <span>视频通话</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onModeChange('audio');
                    if (previewOn) stopPreview();
                  }}
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-medium transition ${
                    mode === 'audio'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Phone className="h-4 w-4" />
                  <span>纯语音通话</span>
                </button>
              </div>
            </div>

            {/* Room number input */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="room-code-input" className="text-xs font-medium text-slate-600">
                  房间号（4–12 位数字或字母）
                </label>
                <button
                  type="button"
                  onClick={onGenerateRoom}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>随机生成</span>
                </button>
              </div>
              <input
                id="room-code-input"
                type="text"
                inputMode="text"
                autoComplete="off"
                maxLength={12}
                value={roomId}
                onChange={(e) => onRoomIdChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="例如 839204"
                className="mt-2 h-14 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 font-mono text-2xl font-semibold tracking-[0.2em] text-slate-900 tabular-nums transition placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>

            {/* Display name */}
            <div>
              <label htmlFor="display-name-input" className="block text-xs font-medium text-slate-600">
                你的昵称（对方可见，可留空）
              </label>
              <input
                id="display-name-input"
                type="text"
                maxLength={24}
                value={displayName}
                onChange={(e) => onDisplayNameChange(e.target.value)}
                placeholder="例如：办公室 PC 或 我的笔记本"
                className="mt-2 h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm text-slate-900 transition placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
            </div>

            {/* Device selection & live test */}
            <div className="border-t border-slate-100 pt-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-600">设备检测与选择</span>
                <button
                  type="button"
                  onClick={togglePreview}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {previewOn ? (
                    <>
                      <CameraOff className="h-3.5 w-3.5" />
                      <span>停止检测</span>
                    </>
                  ) : (
                    <>
                      {mode === 'video' ? (
                        <Camera className="h-3.5 w-3.5" />
                      ) : (
                        <Mic className="h-3.5 w-3.5" />
                      )}
                      <span>{mode === 'video' ? '测试摄像头与麦克风' : '测试麦克风'}</span>
                    </>
                  )}
                </button>
              </div>

              {(devices.audioInputs.length > 0 || devices.videoInputs.length > 0) && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {devices.audioInputs.length > 0 && (
                    <div>
                      <label htmlFor="audio-input-select" className="block text-[11px] text-slate-500">
                        麦克风
                      </label>
                      <select
                        id="audio-input-select"
                        value={selectedAudioDeviceId}
                        onChange={(e) => {
                          onSelectAudioDevice(e.target.value);
                          if (previewOn) {
                            startPreview(e.target.value, selectedVideoDeviceId || undefined);
                          }
                        }}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
                      >
                        <option value="">默认麦克风</option>
                        {devices.audioInputs.map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {mode === 'video' && devices.videoInputs.length > 0 && (
                    <div>
                      <label htmlFor="video-input-select" className="block text-[11px] text-slate-500">
                        摄像头
                      </label>
                      <select
                        id="video-input-select"
                        value={selectedVideoDeviceId}
                        onChange={(e) => {
                          onSelectVideoDevice(e.target.value);
                          if (previewOn) {
                            startPreview(selectedAudioDeviceId || undefined, e.target.value);
                          }
                        }}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
                      >
                        <option value="">默认摄像头</option>
                        {devices.videoInputs.map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {previewError && (
                <p className="mt-2 text-xs text-red-600">{previewError}</p>
              )}

              {previewOn && (
                <div className="mt-3 space-y-3">
                  {mode === 'video' && (
                    <div className="aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
                      <video
                        ref={previewVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className="mirror-video h-full w-full object-cover"
                      />
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <Mic className="h-4 w-4 shrink-0 text-slate-500" />
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-transform duration-75"
                        style={{
                          width: '100%',
                          transformOrigin: 'left center',
                          transform: `scaleX(${micLevel / 100})`,
                        }}
                      />
                    </div>
                    <span className="w-12 text-right text-[11px] font-mono tabular-nums text-slate-500">
                      {micLevel > 5 ? '正常' : '安静'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Optional custom TURN server settings for strict internet NAT */}
            <div className="border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setShowAdvancedIce((prev) => !prev)}
                className="flex min-h-[36px] w-full items-center justify-between text-left text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <span>互联网中继设置（可选，默认已内置 STUN）</span>
                {showAdvancedIce ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>

              {showAdvancedIce && (
                <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-4 text-xs">
                  <p className="leading-relaxed text-slate-600">
                    如果两台 PC 分处不同运营商网络或公司严格防火墙后无法直连，可在此临时填写你的 TURN 服务器地址（也可在服务端环境变量配置）。
                  </p>
                  <div>
                    <label htmlFor="turn-urls" className="block text-[11px] text-slate-500">
                      TURN 地址（多个用逗号分隔）
                    </label>
                    <input
                      id="turn-urls"
                      type="text"
                      value={customIce.turnUrls}
                      onChange={(e) =>
                        onCustomIceChange({ ...customIce, turnUrls: e.target.value })
                      }
                      placeholder="turn:turn.example.com:3478, turns:turn.example.com:5349"
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="turn-user" className="block text-[11px] text-slate-500">
                        用户名
                      </label>
                      <input
                        id="turn-user"
                        type="text"
                        value={customIce.username}
                        onChange={(e) =>
                          onCustomIceChange({ ...customIce, username: e.target.value })
                        }
                        placeholder="TURN 用户名"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="turn-pass" className="block text-[11px] text-slate-500">
                        密码 / 凭证
                      </label>
                      <input
                        id="turn-pass"
                        type="password"
                        value={customIce.credential}
                        onChange={(e) =>
                          onCustomIceChange({ ...customIce, credential: e.target.value })
                        }
                        placeholder="仅保留在当前会话内存"
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="mt-7">
            <button
              type="submit"
              disabled={!isRoomValid}
              className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 text-base font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {mode === 'video' ? <Video className="h-5 w-5" /> : <Phone className="h-5 w-5" />}
              <span>{mode === 'video' ? '进入视频通话房间' : '进入语音通话房间'}</span>
            </button>
            <p className="mt-3 text-center text-xs text-slate-500">
              {networkLabel}
              <span className="mx-2" aria-hidden="true">·</span>
              {hasTurn || hasCustomTurnEntered
                ? '已启用 TURN 中继（适合跨网 / 5G / 防火墙）'
                : '默认 Google / Cloudflare / Twilio STUN 穿透'}
            </p>
          </div>
        </form>

        {/* Right: Internet link share & QR invite */}
        <aside className="flex flex-col justify-between rounded-2xl bg-white p-5 ring-1 ring-slate-200 sm:p-8 lg:col-span-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">邀请另一台 PC 或手机加入</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">
              PC 对 PC 通话可直接复制下方链接发给对方打开；手机端可直接扫描二维码加入同一房间。
            </p>

            <div className="mt-6 flex flex-col items-center rounded-2xl bg-slate-50 p-6">
              {inviteUrl ? (
                <div className="rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200">
                  <QRCodeSVG value={inviteUrl} size={164} level="M" />
                </div>
              ) : (
                <div className="flex h-[192px] w-[192px] items-center justify-center rounded-xl bg-white text-xs text-slate-400 ring-1 ring-slate-200">
                  请输入有效的房间号
                </div>
              )}

              <div className="mt-4 font-mono text-xl font-semibold tracking-[0.2em] text-slate-900 tabular-nums">
                {isRoomValid ? sanitizedRoom : '------'}
              </div>

              <button
                type="button"
                disabled={!inviteUrl}
                onClick={handleCopyInvite}
                className="mt-4 inline-flex min-h-[44px] w-full max-w-[240px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800 active:scale-[0.98] disabled:opacity-40"
              >
                {copiedUrl ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-400" />
                    <span>已复制互联网通话链接</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    <span>复制互联网通话链接</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="mt-6 border-t border-slate-100 pt-5">
            <h3 className="text-xs font-semibold text-slate-900">互联网跨网通话说明</h3>
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600">
              <li>01. 两台不在同一局域网的 PC，请使用部署后的公开 HTTPS 链接访问即可建立互联网通话。</li>
              <li>02. 通话中 PC 浏览器支持一键共享屏幕，并可在不挂断的情况下切换麦克风、摄像头和扬声器。</li>
              <li>03. 所有音视频均经 WebRTC 端到端加密传输，若遇公司防火墙阻断，配置 TURN 中继即可穿透。</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
};
