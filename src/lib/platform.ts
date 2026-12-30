import type { ClientPlatform } from '../../shared/signaling';

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return true;
  // iPadOS 13+ desktop Safari reports Macintosh with touch points
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

export function detectPlatform(): ClientPlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  if (isIOSDevice()) return 'ios';
  const ua = navigator.userAgent.toLowerCase();
  if (/android/.test(ua)) return 'android';
  return 'desktop';
}

export function getPlatformLabel(platform: ClientPlatform): string {
  switch (platform) {
    case 'ios':
      return 'iOS';
    case 'android':
      return 'Android';
    default:
      return 'PC 浏览器';
  }
}

export function generateRoomCode(): string {
  const digits = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(digits);
    return String(100000 + (digits[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const d = new Date(timestamp);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function buildInviteUrl(roomId: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', roomId);
  return url.toString();
}

export function isSecureWebRTCContext(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.isSecureContext) return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export function detectConnectionType(): string {
  if (typeof navigator === 'undefined') return '未知网络';
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; type?: string };
  };
  const conn = nav.connection;
  if (!conn) return '标准网络';
  if (conn.type === 'cellular') return '蜂窝移动网络 (4G/5G)';
  if (conn.type === 'wifi') return 'Wi-Fi';
  if (conn.effectiveType === '4g') return '高速网络 (4G/5G/Wi-Fi)';
  if (conn.effectiveType === '3g') return '3G 网络';
  return '已连接';
}
