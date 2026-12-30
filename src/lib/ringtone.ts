import { isIOSDevice } from './platform';

class CallTonePlayer {
  private ctx: AudioContext | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    // Skip WebAudio chimes on iOS/iPadOS Safari so AVAudioSession never conflicts with WebRTC audio routing
    if (isIOSDevice()) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(freq: number, durationMs: number, volume = 0.04, delayMs = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + delayMs / 1000;
      const end = start + durationMs / 1000;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    } catch {
      // Ignore autoplay restrictions
    }
  }

  playConnected() {
    this.playTone(523.25, 100, 0.04, 0);
    this.playTone(659.25, 140, 0.04, 90);
  }

  playEnded() {
    this.playTone(440, 110, 0.035, 0);
    this.playTone(329.63, 150, 0.03, 100);
  }

  playJoined() {
    this.playTone(587.33, 80, 0.035, 0);
  }
}

export const callTones = new CallTonePlayer();
