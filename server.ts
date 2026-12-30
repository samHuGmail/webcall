import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  CallMode,
  ClientPlatform,
  ClientToServerMessage,
  PeerInfo,
  ServerToClientMessage,
} from './shared/signaling.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

const ROOM_ID_PATTERN = /^[A-Za-z0-9]{4,12}$/;
const VALID_PLATFORMS = new Set<ClientPlatform>(['ios', 'android', 'desktop']);
const VALID_MODES = new Set<CallMode>(['video', 'audio']);
const ALLOWED_MOBILE_CONFIGS = new Set([
  'capacitor.config.ts',
  'AndroidManifest.xml',
  'Info.plist',
  'build-mobile.yml',
]);

interface ConnectedPeer extends PeerInfo {
  ws: WebSocket;
  roomId: string;
  isAlive: boolean;
  windowStart: number;
  msgCount: number;
}

const rooms = new Map<string, Map<string, ConnectedPeer>>();
const sockets = new Map<WebSocket, ConnectedPeer>();

function normalizeRoomId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();
  if (!ROOM_ID_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return '通话成员';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 24);
  return cleaned || '通话成员';
}

function toPeerInfo(peer: ConnectedPeer): PeerInfo {
  return {
    peerId: peer.peerId,
    name: peer.name,
    platform: peer.platform,
    audioEnabled: peer.audioEnabled,
    videoEnabled: peer.videoEnabled,
    screenSharing: peer.screenSharing,
    callMode: peer.callMode,
  };
}

function sendJson(ws: WebSocket, payload: ServerToClientMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(roomId: string, excludePeerId: string, payload: ServerToClientMessage) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const [id, peer] of room.entries()) {
    if (id !== excludePeerId) {
      sendJson(peer.ws, payload);
    }
  }
}

function removePeer(ws: WebSocket, reason = 'disconnected') {
  const peer = sockets.get(ws);
  if (!peer) return;
  sockets.delete(ws);

  const room = rooms.get(peer.roomId);
  if (!room) return;
  room.delete(peer.peerId);

  if (room.size === 0) {
    rooms.delete(peer.roomId);
  } else {
    broadcastToRoom(peer.roomId, peer.peerId, {
      type: 'peer-left',
      peerId: peer.peerId,
      reason,
    });
  }
}

function buildIceServers(): { iceServers: RTCIceServer[]; hasTurn: boolean } {
  const iceServers: RTCIceServer[] = [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
      ],
    },
    {
      urls: 'stun:stun.cloudflare.com:3478',
    },
    {
      urls: 'stun:global.stun.twilio.com:3478',
    },
  ];

  const turnUrlsRaw = process.env.TURN_URLS?.trim();
  const turnUsername = process.env.TURN_USERNAME?.trim();
  const turnCredential = process.env.TURN_CREDENTIAL?.trim();

  let hasTurn = false;
  if (turnUrlsRaw) {
    const urls = turnUrlsRaw
      .split(',')
      .map((u) => u.trim())
      .filter((u) => /^turns?:.+/.test(u));

    if (urls.length > 0 && turnUsername && turnCredential) {
      iceServers.push({
        urls,
        username: turnUsername,
        credential: turnCredential,
      });
      hasTurn = true;
    }
  }

  return { iceServers, hasTurn };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Health check endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      activeRooms: rooms.size,
      activePeers: sockets.size,
    });
  });

  // ICE (STUN + optional server-configured TURN) config endpoint
  app.get('/api/ice-servers', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildIceServers());
  });

  // Download native iOS/Android Capacitor wrapper config files safely
  const mobileDir = path.resolve(process.cwd(), 'mobile');
  app.get('/api/mobile-config/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!ALLOWED_MOBILE_CONFIGS.has(filename)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    const resolved = path.resolve(mobileDir, filename);
    if (!resolved.startsWith(mobileDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.sendFile(resolved);
  });

  const server = http.createServer(app);

  // Attach WebRTC signaling WebSocket server using manual /ws upgrade routing
  // so unrelated upgrade paths are never intercepted or aborted unexpectedly.
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 128 * 1024,
  });

  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let windowStart = Date.now();
    let msgCount = 0;
    let isAlive = true;

    ws.on('pong', () => {
      isAlive = true;
      const peer = sockets.get(ws);
      if (peer) peer.isAlive = true;
    });

    ws.on('message', (rawData) => {
      const now = Date.now();
      if (now - windowStart > 10_000) {
        windowStart = now;
        msgCount = 0;
      }
      msgCount += 1;
      if (msgCount > 150) {
        sendJson(ws, {
          type: 'error',
          code: 'RATE_LIMITED',
          message: '信令消息过于频繁，请稍后重试。',
        });
        return;
      }

      let message: ClientToServerMessage;
      try {
        message = JSON.parse(rawData.toString()) as ClientToServerMessage;
      } catch {
        sendJson(ws, {
          type: 'error',
          code: 'BAD_MESSAGE',
          message: '无效的信令消息格式。',
        });
        return;
      }

      if (!message || typeof message.type !== 'string') {
        sendJson(ws, {
          type: 'error',
          code: 'BAD_MESSAGE',
          message: '缺少信令类型。',
        });
        return;
      }

      if (message.type === 'ping') {
        isAlive = true;
        const peer = sockets.get(ws);
        if (peer) peer.isAlive = true;
        sendJson(ws, { type: 'pong' });
        return;
      }

      if (message.type === 'join') {
        const roomId = normalizeRoomId(message.roomId);
        if (!roomId) {
          sendJson(ws, {
            type: 'error',
            code: 'INVALID_ROOM',
            message: '房间号格式不正确（请输入 4–12 位数字或字母）。',
          });
          return;
        }

        // Cleanly leave any previous room before joining a new one
        removePeer(ws, 'switched-room');

        let room = rooms.get(roomId);
        if (!room) {
          room = new Map();
          rooms.set(roomId, room);
        }

        if (room.size >= 2) {
          sendJson(ws, {
            type: 'error',
            code: 'ROOM_FULL',
            message: '该房间已满（当前版本支持双人一对一高清音视频通话）。',
          });
          return;
        }

        const peerId = crypto.randomUUID();
        const name = sanitizeDisplayName(message.name);
        const platform: ClientPlatform = VALID_PLATFORMS.has(message.platform)
          ? message.platform
          : 'desktop';
        const callMode: CallMode = VALID_MODES.has(message.callMode) ? message.callMode : 'video';

        const existingPeers = Array.from(room.values()).map(toPeerInfo);
        const peer: ConnectedPeer = {
          ws,
          roomId,
          peerId,
          name,
          platform,
          callMode,
          audioEnabled: Boolean(message.audioEnabled),
          videoEnabled: callMode === 'video' ? Boolean(message.videoEnabled) : false,
          isAlive,
          windowStart,
          msgCount,
        };

        room.set(peerId, peer);
        sockets.set(ws, peer);

        // Deterministic initiator: second peer to join sends the initial SDP offer
        sendJson(ws, {
          type: 'joined',
          roomId,
          peerId,
          peers: existingPeers,
          shouldInitiate: existingPeers.length > 0,
        });

        broadcastToRoom(roomId, peerId, {
          type: 'peer-joined',
          peer: toPeerInfo(peer),
        });
        return;
      }

      if (message.type === 'leave') {
        removePeer(ws, 'hangup');
        return;
      }

      const peer = sockets.get(ws);
      if (!peer) {
        sendJson(ws, {
          type: 'error',
          code: 'NOT_IN_ROOM',
          message: '尚未加入通话房间。',
        });
        return;
      }

      if (message.type === 'offer') {
        if (!message.sdp || typeof message.sdp.sdp !== 'string' || message.sdp.type !== 'offer') {
          return;
        }
        broadcastToRoom(peer.roomId, peer.peerId, {
          type: 'offer',
          from: peer.peerId,
          sdp: message.sdp,
        });
        return;
      }

      if (message.type === 'answer') {
        if (!message.sdp || typeof message.sdp.sdp !== 'string' || message.sdp.type !== 'answer') {
          return;
        }
        broadcastToRoom(peer.roomId, peer.peerId, {
          type: 'answer',
          from: peer.peerId,
          sdp: message.sdp,
        });
        return;
      }

      if (message.type === 'ice-candidate') {
        if (!message.candidate || typeof message.candidate.candidate !== 'string') {
          return;
        }
        broadcastToRoom(peer.roomId, peer.peerId, {
          type: 'ice-candidate',
          from: peer.peerId,
          candidate: message.candidate,
        });
        return;
      }

      if (message.type === 'media-state') {
        peer.audioEnabled = Boolean(message.audioEnabled);
        peer.videoEnabled = Boolean(message.videoEnabled);
        peer.screenSharing = Boolean(message.screenSharing);
        if (message.callMode && VALID_MODES.has(message.callMode)) {
          peer.callMode = message.callMode;
        }
        broadcastToRoom(peer.roomId, peer.peerId, {
          type: 'media-state',
          from: peer.peerId,
          audioEnabled: peer.audioEnabled,
          videoEnabled: peer.videoEnabled,
          screenSharing: peer.screenSharing,
          callMode: peer.callMode,
        });
      }
    });

    ws.on('close', () => {
      removePeer(ws, 'closed');
    });

    ws.on('error', () => {
      removePeer(ws, 'error');
    });
  });

  // Periodic heartbeat to clear stale mobile/5G connections
  const heartbeatInterval = setInterval(() => {
    for (const [ws, peer] of sockets.entries()) {
      if (!peer.isAlive) {
        removePeer(ws, 'timeout');
        ws.terminate();
        continue;
      }
      peer.isAlive = false;
      try {
        ws.ping();
      } catch {
        removePeer(ws, 'timeout');
      }
    }
  }, 25_000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server,
          path: '/__vite_hmr',
        },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, HOST, () => {
    console.log(`LinkCall signaling server running on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
