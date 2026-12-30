import { useCallback, useEffect, useState } from 'react';
import { Download, History, Phone } from 'lucide-react';
import type { CallMode } from '../shared/signaling';
import { useWebRTCCall, type CallEndSummary } from './hooks/useWebRTCCall';
import { useMediaDevices } from './hooks/useMediaDevices';
import type { CustomIceSettings } from './lib/ice';
import {
  appendCallHistory,
  clearCallHistory,
  loadCallHistory,
  loadDisplayName,
  saveDisplayName,
  type CallRecord,
} from './lib/history';
import { generateRoomCode } from './lib/platform';
import { DialerView } from './components/DialerView';
import { HistoryView } from './components/HistoryView';
import { InstallCenter } from './components/InstallCenter';
import { CallStage } from './components/CallStage';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

type ActiveTab = 'dialer' | 'history' | 'install';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dialer');
  const [roomId, setRoomId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('room');
      if (param && /^[A-Za-z0-9]{4,12}$/.test(param.trim())) {
        return param.trim().toUpperCase();
      }
    }
    return generateRoomCode();
  });
  const [displayName, setDisplayName] = useState<string>(() => loadDisplayName());
  const [mode, setMode] = useState<CallMode>('video');
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState('');
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState('');
  const [customIce, setCustomIce] = useState<CustomIceSettings>({
    turnUrls: '',
    username: '',
    credential: '',
  });
  const [history, setHistory] = useState<CallRecord[]>(() => loadCallHistory());

  const { devices, refreshDevices } = useMediaDevices();

  const handleCallEnded = useCallback((summary: CallEndSummary) => {
    const next = appendCallHistory({
      roomId: summary.roomId,
      peerName: summary.peerName,
      peerPlatform: summary.peerPlatform,
      mode: summary.mode,
      durationSec: summary.durationSec,
      timestamp: Date.now(),
      connected: summary.connected,
    });
    setHistory(next);
  }, []);

  const call = useWebRTCCall(handleCallEnded);

  useEffect(() => {
    saveDisplayName(displayName);
  }, [displayName]);

  useEffect(() => {
    if (call.phase === 'connected' || call.phase === 'waiting') {
      refreshDevices();
    }
  }, [call.phase, refreshDevices]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const param = new URLSearchParams(window.location.search).get('room');
    if (param && /^[A-Za-z0-9]{4,12}$/.test(param.trim())) {
      setRoomId(param.trim().toUpperCase());
      setActiveTab('dialer');
    }
  }, []);

  const handleStartCall = () => {
    call.joinCall({
      roomId,
      name: displayName,
      mode,
      audioDeviceId: selectedAudioDeviceId || undefined,
      videoDeviceId: selectedVideoDeviceId || undefined,
      customIce,
    });
  };

  const handleRedial = (targetRoom: string, targetMode: CallMode) => {
    setRoomId(targetRoom);
    setMode(targetMode);
    setActiveTab('dialer');
    call.joinCall({
      roomId: targetRoom,
      name: displayName,
      mode: targetMode,
      audioDeviceId: selectedAudioDeviceId || undefined,
      videoDeviceId: selectedVideoDeviceId || undefined,
      customIce,
    });
  };

  const handleClearHistory = () => {
    clearCallHistory();
    setHistory([]);
  };

  const isInActiveCall =
    call.phase === 'preparing' ||
    call.phase === 'waiting' ||
    call.phase === 'connecting' ||
    call.phase === 'connected' ||
    call.phase === 'reconnecting';

  if (isInActiveCall) {
    return (
      <>
        <CallStage
          phase={call.phase}
          roomId={call.roomId}
          callMode={call.callMode}
          localStream={call.localStream}
          remoteStream={call.remoteStream}
          remoteAudioTrack={call.remoteAudioTrack}
          remoteVideoTrack={call.remoteVideoTrack}
          remoteTrackVersion={call.remoteTrackVersion}
          remotePeer={call.remotePeer}
          localName={displayName}
          audioEnabled={call.audioEnabled}
          videoEnabled={call.videoEnabled}
          screenSharing={call.screenSharing}
          facingMode={call.facingMode}
          devices={devices}
          activeAudioDeviceId={call.activeAudioDeviceId}
          activeVideoDeviceId={call.activeVideoDeviceId}
          durationSec={call.durationSec}
          notice={call.notice}
          stats={call.stats}
          onToggleAudio={call.toggleAudio}
          onToggleVideo={call.toggleVideo}
          onToggleScreenShare={call.toggleScreenShare}
          onSelectAudioInput={call.selectAudioInput}
          onSelectVideoInput={call.selectVideoInput}
          onSwitchCamera={call.switchCamera}
          onHangUp={call.hangUp}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#F6F7F9] text-slate-900">
      <header className="pt-safe sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('dialer')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            畅连 LinkCall
          </button>

          <nav
            aria-label="主导航"
            className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex"
          >
            <button
              type="button"
              onClick={() => setActiveTab('dialer')}
              className={`min-h-[40px] border-b-2 transition whitespace-nowrap shrink-0 ${
                activeTab === 'dialer'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              发起通话
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`min-h-[40px] border-b-2 transition whitespace-nowrap shrink-0 ${
                activeTab === 'history'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              通话记录
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('install')}
              className={`min-h-[40px] border-b-2 transition whitespace-nowrap shrink-0 ${
                activeTab === 'install'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              安装与打包
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <PWAInstallButton
              compact
              onOpenGuide={() => setActiveTab('install')}
            />
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 pb-24 pt-6 sm:px-6 md:pb-12 md:pt-10">
        {activeTab === 'dialer' && (
          <DialerView
            roomId={roomId}
            onRoomIdChange={setRoomId}
            onGenerateRoom={() => setRoomId(generateRoomCode())}
            displayName={displayName}
            onDisplayNameChange={setDisplayName}
            mode={mode}
            onModeChange={setMode}
            onStartCall={handleStartCall}
            devices={devices}
            selectedAudioDeviceId={selectedAudioDeviceId}
            selectedVideoDeviceId={selectedVideoDeviceId}
            onSelectAudioDevice={setSelectedAudioDeviceId}
            onSelectVideoDevice={setSelectedVideoDeviceId}
            onRefreshDevices={refreshDevices}
            customIce={customIce}
            onCustomIceChange={setCustomIce}
            hasTurn={call.hasTurn}
            errorMessage={call.errorMessage}
            onDismissError={call.dismissError}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            records={history}
            onRedial={handleRedial}
            onClear={handleClearHistory}
          />
        )}

        {activeTab === 'install' && <InstallCenter hasTurn={call.hasTurn} />}
      </main>

      <footer className="hidden border-t border-slate-200 bg-white/60 py-5 md:block">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 text-xs text-slate-500">
          <span>畅连 LinkCall</span>
          <span>WebRTC 端到端加密音视频通话 · 支持 PC 浏览器 / iOS / Android 互联网互通</span>
        </div>
      </footer>

      <nav
        aria-label="移动端底部导航"
        className="pb-safe fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden"
      >
        <div className="grid h-15 grid-cols-3 items-center">
          <button
            type="button"
            onClick={() => setActiveTab('dialer')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
              activeTab === 'dialer' ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            <Phone className="h-5 w-5" />
            <span>通话</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
              activeTab === 'history' ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            <History className="h-5 w-5" />
            <span>记录</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('install')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
              activeTab === 'install' ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            <Download className="h-5 w-5" />
            <span>安装打包</span>
          </button>
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
