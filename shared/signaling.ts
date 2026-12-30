export type CallMode = 'video' | 'audio';
export type ClientPlatform = 'ios' | 'android' | 'desktop';

export interface PeerInfo {
  peerId: string;
  name: string;
  platform: ClientPlatform;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing?: boolean;
  callMode: CallMode;
}

export interface IceServerConfig {
  iceServers: RTCIceServer[];
  hasTurn: boolean;
}

export type ClientToServerMessage =
  | {
      type: 'join';
      roomId: string;
      name: string;
      platform: ClientPlatform;
      callMode: CallMode;
      audioEnabled: boolean;
      videoEnabled: boolean;
    }
  | {
      type: 'leave';
    }
  | {
      type: 'offer';
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'answer';
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'ice-candidate';
      candidate: RTCIceCandidateInit;
    }
  | {
      type: 'media-state';
      audioEnabled: boolean;
      videoEnabled: boolean;
      screenSharing?: boolean;
      callMode?: CallMode;
    }
  | {
      type: 'ping';
    };

export type ServerToClientMessage =
  | {
      type: 'joined';
      roomId: string;
      peerId: string;
      peers: PeerInfo[];
      shouldInitiate: boolean;
    }
  | {
      type: 'peer-joined';
      peer: PeerInfo;
    }
  | {
      type: 'peer-left';
      peerId: string;
      reason?: string;
    }
  | {
      type: 'offer';
      from: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'answer';
      from: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'ice-candidate';
      from: string;
      candidate: RTCIceCandidateInit;
    }
  | {
      type: 'media-state';
      from: string;
      audioEnabled: boolean;
      videoEnabled: boolean;
      screenSharing?: boolean;
      callMode?: CallMode;
    }
  | {
      type: 'error';
      code: 'INVALID_ROOM' | 'ROOM_FULL' | 'BAD_MESSAGE' | 'RATE_LIMITED' | 'NOT_IN_ROOM';
      message: string;
    }
  | {
      type: 'pong';
    };
