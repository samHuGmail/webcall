export interface CustomIceSettings {
  turnUrls: string;
  username: string;
  credential: string;
}

const CUSTOM_ICE_PATTERN = /^(stuns?|turns?):[^\s]+$/i;

export function parseCustomIceServer(custom: CustomIceSettings | null): RTCIceServer | null {
  if (!custom) return null;
  const urls = custom.turnUrls
    .split(',')
    .map((item) => item.trim())
    .filter((item) => CUSTOM_ICE_PATTERN.test(item));
  if (urls.length === 0) return null;

  const server: RTCIceServer = { urls };
  const hasTurnUrl = urls.some((u) => /^turns?:/i.test(u));
  if (hasTurnUrl) {
    if (!custom.username.trim() || !custom.credential.trim()) {
      return null;
    }
    server.username = custom.username.trim();
    server.credential = custom.credential.trim();
  }
  return server;
}
