import type { CallMode, ClientPlatform } from '../../shared/signaling';

export interface CallRecord {
  id: string;
  roomId: string;
  peerName: string;
  peerPlatform: ClientPlatform | null;
  mode: CallMode;
  durationSec: number;
  timestamp: number;
  connected: boolean;
}

const HISTORY_KEY = 'linkcall_history_v1';
const NAME_KEY = 'linkcall_display_name_v1';
const MAX_RECORDS = 30;

export function loadDisplayName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function saveDisplayName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(NAME_KEY, name.slice(0, 24));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCallHistory(): CallRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_RECORDS);
  } catch {
    return [];
  }
}

export function appendCallHistory(record: Omit<CallRecord, 'id'>): CallRecord[] {
  const existing = loadCallHistory();
  const next: CallRecord[] = [
    {
      ...record,
      id: `${record.timestamp}-${Math.random().toString(36).slice(2, 7)}`,
    },
    ...existing,
  ].slice(0, MAX_RECORDS);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearCallHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore storage errors
  }
}
