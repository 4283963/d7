import { io, Socket } from 'socket.io-client';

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

export interface Player {
  id: string;
  name: string;
  socketId: string;
  roomId: string;
  isConnected?: boolean;
}

export interface JoinRoomResponse {
  success: boolean;
  playerId?: string;
  roomId?: string;
  players?: Player[];
  error?: string;
  isReconnect?: boolean;
}

export interface GameStartEvent {
  startFrame: number;
  frameInterval: number;
  playerIds: string[];
}

export enum ConnectionStatus {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  RECONNECTING = 'reconnecting',
  DISCONNECTING = 'disconnecting',
}

export class NetworkManager {
  private socket: Socket | null = null;
  private _playerId: string = '';
  private _roomId: string = '';
  private _isConnected: boolean = false;
  private _latency: number = 0;
  private serverUrl: string;
  private _connectionStatus: ConnectionStatus = ConnectionStatus.DISCONNECTED;
  private _lastSeenFrame: number = -1;

  private maxReconnectAttempts: number = 10;
  private reconnectAttempts: number = 0;
  private reconnectDelay: number = 1000;
  private autoReconnect: boolean = true;
  private reconnectTimeout: NodeJS.Timeout | null = null;

  private onFrameCallback: ((frame: FrameData) => void) | null = null;
  private onGameStartCallback: ((data: GameStartEvent) => void) | null = null;
  private onPlayerJoinedCallback: ((player: Player) => void) | null = null;
  private onPlayerLeftCallback: ((playerId: string) => void) | null = null;
  private onPlayerDisconnectedCallback: ((data: { playerId: string; timeout: number }) => void) | null = null;
  private onPlayerReconnectedCallback: ((data: { playerId: string; framesBehind: number }) => void) | null = null;
  private onReconnectDataCallback: ((data: ReconnectData) => void) | null = null;
  private onConnectionStatusChangeCallback: ((status: ConnectionStatus) => void) | null = null;
  private onGameResumedCallback: ((data: { currentFrame: number }) => void) | null = null;
  private onGamePausedCallback: ((data: { reason: string }) => void) | null = null;

  constructor(serverUrl: string = 'http://localhost:3001') {
    this.serverUrl = serverUrl;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.setConnectionStatus(ConnectionStatus.CONNECTING);

      this.socket = io(this.serverUrl, {
        transports: ['websocket', 'polling'],
        reconnection: false,
        forceNew: true,
      });

      this.socket.on('connect', () => {
        this._isConnected = true;
        this.reconnectAttempts = 0;
        this.setConnectionStatus(ConnectionStatus.CONNECTED);
        console.log('Connected to server');
        this.startLatencyMeasurement();
        resolve();
      });

      this.socket.on('disconnect', (reason: string) => {
        this._isConnected = false;
        console.log('Disconnected from server:', reason);

        if (this.autoReconnect && reason !== 'io client disconnect') {
          this.attemptReconnect();
        } else {
          this.setConnectionStatus(ConnectionStatus.DISCONNECTED);
        }
      });

      this.socket.on('connect_error', (error) => {
        console.error('Connection error:', error);
        this.setConnectionStatus(ConnectionStatus.DISCONNECTED);
        reject(error);
      });

      this.socket.on('frame', (frame: FrameData) => {
        this._lastSeenFrame = frame.frameNumber;
        if (this.onFrameCallback) {
          this.onFrameCallback(frame);
        }
      });

      this.socket.on('game-start', (data: GameStartEvent) => {
        if (this.onGameStartCallback) {
          this.onGameStartCallback(data);
        }
      });

      this.socket.on('player-joined', (data: { player: Player }) => {
        if (this.onPlayerJoinedCallback) {
          this.onPlayerJoinedCallback(data.player);
        }
      });

      this.socket.on('player-left', (data: { playerId: string }) => {
        if (this.onPlayerLeftCallback) {
          this.onPlayerLeftCallback(data.playerId);
        }
      });

      this.socket.on('player-disconnected', (data: { playerId: string; timeout: number }) => {
        if (this.onPlayerDisconnectedCallback) {
          this.onPlayerDisconnectedCallback(data);
        }
      });

      this.socket.on('player-reconnected', (data: { playerId: string; framesBehind: number }) => {
        if (this.onPlayerReconnectedCallback) {
          this.onPlayerReconnectedCallback(data);
        }
      });

      this.socket.on('reconnect-data', (data: ReconnectData) => {
        console.log('Received reconnect data, snapshot at frame', data.snapshot.frameNumber,
          'need to catch up', data.frames.length, 'frames');
        if (this.onReconnectDataCallback) {
          this.onReconnectDataCallback(data);
        }
      });

      this.socket.on('game-paused', (data: { reason: string }) => {
        console.log('Game paused:', data.reason);
        if (this.onGamePausedCallback) {
          this.onGamePausedCallback(data);
        }
      });

      this.socket.on('game-resumed', (data: { currentFrame: number }) => {
        console.log('Game resumed at frame', data.currentFrame);
        if (this.onGameResumedCallback) {
          this.onGameResumedCallback(data);
        }
      });
    });
  }

  private attemptReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('Max reconnect attempts reached');
      this.setConnectionStatus(ConnectionStatus.DISCONNECTED);
      return;
    }

    this.reconnectAttempts++;
    this.setConnectionStatus(ConnectionStatus.RECONNECTING);

    const delay = this.reconnectDelay * Math.pow(1.5, this.reconnectAttempts - 1);
    console.log(`Attempting reconnect ${this.reconnectAttempts}/${this.maxReconnectAttempts} in ${delay}ms`);

    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
    }

    this.reconnectTimeout = setTimeout(async () => {
      try {
        if (this.socket) {
          this.socket.disconnect();
        }
        await this.connect();
        if (this._roomId && this._playerId) {
          console.log('Reconnected, rejoining room', this._roomId, 'as', this._playerId);
          await this.reconnectToRoom();
        }
      } catch (e) {
        console.error('Reconnect failed:', e);
        this.attemptReconnect();
      }
    }, delay);
  }

  private async reconnectToRoom(): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.socket || !this._isConnected) {
        resolve(false);
        return;
      }

      this.socket.emit('join-room', {
        roomId: this._roomId,
        playerName: '',
        reconnectPlayerId: this._playerId,
        lastSeenFrame: this._lastSeenFrame,
      }, (response: JoinRoomResponse) => {
        if (response.success) {
          console.log('Successfully reconnected to room');
          resolve(true);
        } else {
          console.error('Failed to reconnect to room:', response.error);
          resolve(false);
        }
      });
    });
  }

  private setConnectionStatus(status: ConnectionStatus) {
    if (this._connectionStatus !== status) {
      this._connectionStatus = status;
      if (this.onConnectionStatusChangeCallback) {
        this.onConnectionStatusChangeCallback(status);
      }
    }
  }

  private startLatencyMeasurement() {
    const measure = () => {
      if (!this.socket || !this._isConnected) return;
      const start = Date.now();
      this.socket.emit('ping-server', {}, (_response: { serverTime: number }) => {
        this._latency = Date.now() - start;
      });
    };

    measure();
    setInterval(measure, 1000);
  }

  joinRoom(roomId: string, playerName: string): Promise<JoinRoomResponse> {
    return new Promise((resolve) => {
      if (!this.socket) {
        resolve({ success: false, error: 'Not connected' });
        return;
      }

      this.socket.emit('join-room', { roomId, playerName }, (response: JoinRoomResponse) => {
        if (response.success && response.playerId && response.roomId) {
          this._playerId = response.playerId;
          this._roomId = response.roomId;
          this._lastSeenFrame = -1;
        }
        resolve(response);
      });
    });
  }

  sendStateUpdate(state: any, frameNumber: number) {
    if (!this.socket || !this._isConnected) return;

    this.socket.emit('state-update', {
      roomId: this._roomId,
      state,
      frameNumber,
    });
  }

  sendCommand(type: string, payload: any, clientFrame: number) {
    if (!this.socket || !this._isConnected) return;

    this.socket.emit('send-command', {
      roomId: this._roomId,
      command: {
        type,
        payload,
        clientFrame,
      },
    });
  }

  leaveRoom() {
    if (!this.socket) return;
    this.socket.emit('leave-room', {
      roomId: this._roomId,
      playerId: this._playerId,
    });
    this._roomId = '';
    this._playerId = '';
  }

  onFrame(callback: (frame: FrameData) => void) {
    this.onFrameCallback = callback;
  }

  onGameStart(callback: (data: GameStartEvent) => void) {
    this.onGameStartCallback = callback;
  }

  onPlayerJoined(callback: (player: Player) => void) {
    this.onPlayerJoinedCallback = callback;
  }

  onPlayerLeft(callback: (playerId: string) => void) {
    this.onPlayerLeftCallback = callback;
  }

  onPlayerDisconnected(callback: (data: { playerId: string; timeout: number }) => void) {
    this.onPlayerDisconnectedCallback = callback;
  }

  onPlayerReconnected(callback: (data: { playerId: string; framesBehind: number }) => void) {
    this.onPlayerReconnectedCallback = callback;
  }

  onReconnectData(callback: (data: ReconnectData) => void) {
    this.onReconnectDataCallback = callback;
  }

  onConnectionStatusChange(callback: (status: ConnectionStatus) => void) {
    this.onConnectionStatusChangeCallback = callback;
  }

  onGameResumed(callback: (data: { currentFrame: number }) => void) {
    this.onGameResumedCallback = callback;
  }

  onGamePaused(callback: (data: { reason: string }) => void) {
    this.onGamePausedCallback = callback;
  }

  get playerId(): string {
    return this._playerId;
  }

  get roomId(): string {
    return this._roomId;
  }

  get isConnected(): boolean {
    return this._isConnected;
  }

  get latency(): number {
    return this._latency;
  }

  get connectionStatus(): ConnectionStatus {
    return this._connectionStatus;
  }

  get lastSeenFrame(): number {
    return this._lastSeenFrame;
  }

  setAutoReconnect(enabled: boolean) {
    this.autoReconnect = enabled;
  }

  setMaxReconnectAttempts(max: number) {
    this.maxReconnectAttempts = Math.max(0, max);
  }

  disconnect() {
    this.autoReconnect = false;
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this._isConnected = false;
    this.setConnectionStatus(ConnectionStatus.DISCONNECTED);
  }
}
