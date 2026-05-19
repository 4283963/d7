export interface Player {
  id: string;
  name: string;
  socketId: string;
  roomId: string;
  isConnected: boolean;
  disconnectedAt: number | null;
  lastSeenFrame: number;
}

export interface Command {
  playerId: string;
  type: string;
  payload: any;
  clientFrame: number;
  timestamp: number;
}

export interface FrameData {
  frameNumber: number;
  commands: Command[];
  timestamp: number;
}

export interface StateSnapshot {
  frameNumber: number;
  timestamp: number;
  state: any;
}

export interface ReconnectData {
  snapshot: StateSnapshot;
  frames: FrameData[];
  currentFrame: number;
  playerId: string;
  playerIds: string[];
  frameInterval: number;
}

export interface Room {
  id: string;
  players: Map<string, Player>;
  commandBuffer: Command[];
  currentFrame: number;
  isRunning: boolean;
  frameInterval: NodeJS.Timeout | null;
  maxPlayers: number;
  frameHistory: FrameData[];
  maxFrameHistory: number;
  snapshots: StateSnapshot[];
  maxSnapshots: number;
  lastSnapshotFrame: number;
  snapshotInterval: number;
}

export interface JoinRoomMessage {
  roomId: string;
  playerName: string;
  reconnectPlayerId?: string;
  lastSeenFrame?: number;
}

export interface SendCommandMessage {
  roomId: string;
  command: Omit<Command, 'playerId' | 'timestamp'>;
}

export interface StateUpdateMessage {
  roomId: string;
  state: any;
  frameNumber: number;
}
