import { NetworkManager, Command, FrameData, ConnectionStatus, ReconnectData } from '../core/NetworkManager';
import { FrameSyncManager } from '../core/FrameSyncManager';
import { BattleGameState, createInitialBattleState, cloneBattleState, serializeBattleState, deserializeBattleState, GamePhase, interpolateBattleState, createRenderableState, RenderableState } from './BattleGameState';
import { handleBattleCommand, CommandType } from './BattleCommandHandler';

export enum GameManagerStatus {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  IN_LOBBY = 'in_lobby',
  PLAYING = 'playing',
  CATCHING_UP = 'catching_up',
  PAUSED = 'paused',
  GAME_OVER = 'game_over',
}

export class GameManager {
  private network: NetworkManager;
  private frameSync: FrameSyncManager<BattleGameState> | null = null;
  private playerId: string = '';
  private playerIds: string[] = [];
  private playerNames: string[] = [];
  private currentState: BattleGameState | null = null;
  private clientFrame: number = 0;
  private frameInterval: number = 60;
  private lastFrameTime: number = 0;
  private accumulatedTime: number = 0;
  private isRunning: boolean = false;
  private useInterpolation: boolean = true;
  private jitterBufferFrames: number = 2;
  private status: GameManagerStatus = GameManagerStatus.DISCONNECTED;
  private catchUpStartTime: number = 0;
  private lastStateSnapshotFrame: number = 0;
  private snapshotSendInterval: number = 300;

  private onStateChangeCallback: ((state: BattleGameState, isPrediction: boolean) => void) | null = null;
  private onRenderUpdateCallback: ((state: RenderableState) => void) | null = null;
  private onGameStartCallback: (() => void) | null = null;
  private onGameOverCallback: ((winnerId: string) => void) | null = null;
  private onStatusChangeCallback: ((status: GameManagerStatus) => void) | null = null;
  private onCatchUpStartCallback: ((targetFrame: number, currentFrame: number) => void) | null = null;
  private onCatchUpProgressCallback: ((percentage: number, processed: number, total: number) => void) | null = null;
  private onCatchUpCompleteCallback: ((finalFrame: number, duration: number) => void) | null = null;
  private onPlayerDisconnectedCallback: ((playerId: string, timeout: number) => void) | null = null;
  private onPlayerReconnectedCallback: ((playerId: string, framesBehind: number) => void) | null = null;

  constructor(serverUrl: string = 'http://localhost:3001') {
    this.network = new NetworkManager(serverUrl);
    this.setupNetworkHandlers();
  }

  private setupNetworkHandlers() {
    this.network.onFrame((frame: FrameData) => {
      if (this.frameSync && this.status !== GameManagerStatus.CATCHING_UP) {
        this.frameSync.handleServerFrame(frame);
      }
    });

    this.network.onGameStart((data) => {
      this.frameInterval = data.frameInterval;
      this.playerIds = data.playerIds;
      this.startGame();
    });

    this.network.onPlayerJoined((player) => {
      console.log('Player joined:', player);
    });

    this.network.onPlayerLeft((playerId) => {
      console.log('Player left:', playerId);
      if (this.onPlayerDisconnectedCallback) {
        this.onPlayerDisconnectedCallback(playerId, 0);
      }
    });

    this.network.onPlayerDisconnected((data) => {
      console.log('Player disconnected:', data.playerId, 'timeout:', data.timeout);
      if (this.onPlayerDisconnectedCallback) {
        this.onPlayerDisconnectedCallback(data.playerId, data.timeout);
      }
    });

    this.network.onPlayerReconnected((data) => {
      console.log('Player reconnected:', data.playerId, 'frames behind:', data.framesBehind);
      if (this.onPlayerReconnectedCallback) {
        this.onPlayerReconnectedCallback(data.playerId, data.framesBehind);
      }
    });

    this.network.onReconnectData((data: ReconnectData) => {
      this.handleReconnectData(data);
    });

    this.network.onConnectionStatusChange((status) => {
      console.log('Network status:', status);
      if (status === ConnectionStatus.RECONNECTING) {
        this.setStatus(GameManagerStatus.PAUSED);
      }
    });

    this.network.onGamePaused((data) => {
      console.log('Game paused:', data.reason);
      this.setStatus(GameManagerStatus.PAUSED);
    });

    this.network.onGameResumed((data) => {
      console.log('Game resumed at frame:', data.currentFrame);
      if (this.status === GameManagerStatus.PAUSED) {
        this.setStatus(GameManagerStatus.PLAYING);
      }
    });
  }

  private setStatus(newStatus: GameManagerStatus) {
    if (this.status !== newStatus) {
      this.status = newStatus;
      if (this.onStatusChangeCallback) {
        this.onStatusChangeCallback(newStatus);
      }
    }
  }

  private handleReconnectData(data: ReconnectData) {
    console.log('Handling reconnect data...');
    console.log('Snapshot at frame:', data.snapshot.frameNumber);
    console.log('Frames to catch up:', data.frames.length);
    console.log('Server current frame:', data.currentFrame);

    if (!this.currentState) {
      console.warn('No current state, creating initial state for catch-up');
      const names = data.playerIds.map(id => `Player${id.slice(0, 4)}`);
      this.currentState = createInitialBattleState(data.playerIds, names);
    }

    if (!this.frameSync) {
      this.frameSync = new FrameSyncManager<BattleGameState>(
        this.currentState,
        handleBattleCommand,
        cloneBattleState,
        120
      );

      this.frameSync.setServerFrameInterval(this.frameInterval);
      this.frameSync.setJitterBufferFrames(this.jitterBufferFrames);
      this.frameSync.setInterpolator(interpolateBattleState);

      this.setupFrameSyncCallbacks();
    }

    const state = deserializeBattleState(
      JSON.stringify(data.snapshot.state),
      data.playerIds
    );

    this.frameSync.startCatchUpFromSnapshot(
      { frameNumber: data.snapshot.frameNumber, state },
      data.currentFrame
    );

    this.frameSync.setCatchUpFrames(data.frames);
    this.frameSync.setCatchUpFramesPerTick(20);

    this.catchUpStartTime = performance.now();
    this.setStatus(GameManagerStatus.CATCHING_UP);

    if (this.onCatchUpStartCallback) {
      this.onCatchUpStartCallback(data.currentFrame, data.snapshot.frameNumber);
    }
  }

  async connect(): Promise<boolean> {
    try {
      await this.network.connect();
      return true;
    } catch (e) {
      console.error('Failed to connect:', e);
      return false;
    }
  }

  async joinRoom(roomId: string, playerName: string): Promise<boolean> {
    const response = await this.network.joinRoom(roomId, playerName);
    if (response.success && response.playerId) {
      this.playerId = response.playerId;
      if (response.players) {
        this.playerNames = response.players.map(p => p.name);
      }
      return true;
    }
    return false;
  }

  private startGame() {
    const names = this.playerIds.map((_id, idx) => this.playerNames[idx] || `Player${idx + 1}`);
    const initialState = createInitialBattleState(this.playerIds, names);
    this.currentState = initialState;
    this.clientFrame = 0;

    this.frameSync = new FrameSyncManager<BattleGameState>(
      initialState,
      handleBattleCommand,
      cloneBattleState,
      120
    );

    this.frameSync.setServerFrameInterval(this.frameInterval);
    this.frameSync.setJitterBufferFrames(this.jitterBufferFrames);
    this.frameSync.setInterpolator(interpolateBattleState);
    this.frameSync.setCatchUpFramesPerTick(20);

    this.setupFrameSyncCallbacks();

    this.isRunning = true;
    this.lastFrameTime = performance.now();
    this.setStatus(GameManagerStatus.PLAYING);

    if (this.playerId === this.playerIds[0]) {
      setTimeout(() => {
        this.sendCommand(CommandType.START_GAME, {});
      }, 500);
    }

    if (this.onGameStartCallback) {
      this.onGameStartCallback();
    }

    this.gameLoop();
  }

  private setupFrameSyncCallbacks() {
    if (!this.frameSync) return;

    this.frameSync.onStateUpdate((state, isPrediction) => {
      this.currentState = state;
      if (this.onStateChangeCallback) {
        this.onStateChangeCallback(state, isPrediction);
      }

      if (state.frame > this.lastStateSnapshotFrame + this.snapshotSendInterval) {
        const stateStr = serializeBattleState(state);
        this.network.sendStateUpdate(JSON.parse(stateStr), state.frame);
        this.lastStateSnapshotFrame = state.frame;
      }

      if (state.phase === GamePhase.GAME_OVER && state.winner && this.onGameOverCallback) {
        this.setStatus(GameManagerStatus.GAME_OVER);
        this.onGameOverCallback(state.winner);
      }
    });

    this.frameSync.onInterpolatedUpdate((state, alpha) => {
      if (this.onRenderUpdateCallback && this.status === GameManagerStatus.PLAYING) {
        const renderState = createRenderableState(state, alpha);
        this.onRenderUpdateCallback(renderState);
      }
    });

    this.frameSync.onDesync((frame, _predicted, _auth) => {
      console.warn(`Desync detected at frame ${frame}`);
    });

    this.frameSync.onFrameDrop((frame) => {
      console.warn(`Frame dropped: ${frame}`);
    });

    this.frameSync.onCatchUpProgress((processed, total) => {
      const percentage = total > 0 ? (processed / total) * 100 : 0;
      console.log(`Catch-up progress: ${percentage.toFixed(1)}% (${processed}/${total})`);
      if (this.onCatchUpProgressCallback) {
        this.onCatchUpProgressCallback(percentage, processed, total);
      }
    });

    this.frameSync.onCatchUpComplete((finalFrame) => {
      const duration = performance.now() - this.catchUpStartTime;
      console.log(`Catch-up complete! Final frame: ${finalFrame}, duration: ${duration.toFixed(0)}ms`);
      this.clientFrame = finalFrame;
      this.setStatus(GameManagerStatus.PLAYING);
      if (this.onCatchUpCompleteCallback) {
        this.onCatchUpCompleteCallback(finalFrame, duration);
      }
    });
  }

  private gameLoop() {
    if (!this.isRunning) return;

    const now = performance.now();
    const deltaTime = now - this.lastFrameTime;
    this.lastFrameTime = now;
    this.accumulatedTime += deltaTime;

    if (this.status === GameManagerStatus.CATCHING_UP && this.frameSync) {
      this.frameSync.processCatchUp();
    } else {
      while (this.accumulatedTime >= this.frameInterval) {
        this.tick();
        this.accumulatedTime -= this.frameInterval;
      }
    }

    if (this.frameSync && this.useInterpolation && this.status === GameManagerStatus.PLAYING) {
      this.frameSync.updateRender(deltaTime);
    }

    requestAnimationFrame(() => this.gameLoop());
  }

  private tick() {
    this.clientFrame++;

    if (this.frameSync && this.currentState) {
      if (this.currentState.phase === GamePhase.DRAW &&
          this.currentState.currentTurnPlayerId === this.playerId) {
        this.sendCommand(CommandType.DRAW_CARD, {});
      }

      this.frameSync.advancePredictionFrame([]);

      this.frameSync.checkDesync({
        serialize: serializeBattleState,
        deserialize: () => this.currentState!,
      });
    }
  }

  sendCommand(type: string, payload: any) {
    if (!this.network.isConnected) return;

    const command: Command = {
      playerId: this.playerId,
      type,
      payload,
      clientFrame: this.clientFrame,
      timestamp: Date.now(),
    };

    this.network.sendCommand(type, payload, this.clientFrame);

    if (this.frameSync) {
      this.frameSync.addPendingCommand(this.clientFrame + 1, command);
    }
  }

  playCard(cardId: string, targetPlayerId?: string, targetCardId?: string) {
    this.sendCommand(CommandType.PLAY_CARD, {
      cardId,
      targetPlayerId,
      targetCardId,
    });
  }

  attack(attackerCardId: string, targetCardId?: string, targetPlayerId?: string) {
    this.sendCommand(CommandType.ATTACK, {
      attackerCardId,
      targetCardId,
      targetPlayerId,
    });
  }

  endTurn() {
    this.sendCommand(CommandType.END_TURN, {});
  }

  mulliganKeep() {
    this.sendCommand(CommandType.MULLIGAN_KEEP, {});
  }

  mulliganReplace(cardIds: string[]) {
    this.sendCommand(CommandType.MULLIGAN_REPLACE, { cardIds });
  }

  onStateChange(callback: (state: BattleGameState, isPrediction: boolean) => void) {
    this.onStateChangeCallback = callback;
  }

  onRenderUpdate(callback: (state: RenderableState) => void) {
    this.onRenderUpdateCallback = callback;
  }

  onGameStart(callback: () => void) {
    this.onGameStartCallback = callback;
  }

  onGameOver(callback: (winnerId: string) => void) {
    this.onGameOverCallback = callback;
  }

  onStatusChange(callback: (status: GameManagerStatus) => void) {
    this.onStatusChangeCallback = callback;
  }

  onCatchUpStart(callback: (targetFrame: number, currentFrame: number) => void) {
    this.onCatchUpStartCallback = callback;
  }

  onCatchUpProgress(callback: (percentage: number, processed: number, total: number) => void) {
    this.onCatchUpProgressCallback = callback;
  }

  onCatchUpComplete(callback: (finalFrame: number, duration: number) => void) {
    this.onCatchUpCompleteCallback = callback;
  }

  onPlayerDisconnected(callback: (playerId: string, timeout: number) => void) {
    this.onPlayerDisconnectedCallback = callback;
  }

  onPlayerReconnected(callback: (playerId: string, framesBehind: number) => void) {
    this.onPlayerReconnectedCallback = callback;
  }

  getState(): BattleGameState | null {
    return this.currentState;
  }

  getInterpolatedState(): BattleGameState | null {
    if (!this.frameSync) return null;
    return this.frameSync.getInterpolatedState();
  }

  getPlayerId(): string {
    return this.playerId;
  }

  getPlayerIds(): string[] {
    return this.playerIds;
  }

  getLatency(): number {
    return this.network.latency;
  }

  getCurrentFrame(): number {
    return this.clientFrame;
  }

  getBufferStats() {
    if (!this.frameSync) return null;
    return {
      bufferedFrames: this.frameSync.getBufferFrameCount(),
      snapshotCount: this.frameSync.getSnapshotCount(),
      predictionDelta: this.frameSync.getPredictionDelta(),
      isBuffering: this.frameSync.isBuffering(),
      smoothedFrameDelta: this.frameSync.getSmoothedFrameDelta(),
      jitterBufferTarget: this.frameSync.getJitterBufferTarget(),
    };
  }

  getStatus(): GameManagerStatus {
    return this.status;
  }

  isCatchingUp(): boolean {
    return this.status === GameManagerStatus.CATCHING_UP;
  }

  getCatchUpProgress() {
    if (!this.frameSync) return { percentage: 0, processed: 0, total: 0 };
    const progress = this.frameSync.getCatchUpProgress();
    return {
      percentage: progress.percentage,
      processed: progress.processed,
      total: progress.total,
    };
  }

  setJitterBufferFrames(frames: number) {
    this.jitterBufferFrames = Math.max(0, Math.min(10, frames));
    if (this.frameSync) {
      this.frameSync.setJitterBufferFrames(this.jitterBufferFrames);
    }
  }

  setUseInterpolation(enabled: boolean) {
    this.useInterpolation = enabled;
  }

  stop() {
    this.isRunning = false;
    this.network.leaveRoom();
    this.network.disconnect();
  }
}
