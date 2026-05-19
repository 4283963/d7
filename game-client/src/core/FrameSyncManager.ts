import { Command, FrameData } from './NetworkManager';

export interface GameState {
  frame: number;
}

export interface CommandHandler<T extends GameState> {
  (state: T, command: Command): void;
}

export interface StateSerializer<T extends GameState> {
  serialize(state: T): string;
  deserialize(data: string): T;
}

export interface StateInterpolator<T extends GameState> {
  (from: T, to: T, t: number): T;
}

export interface StateSnapshot<T extends GameState> {
  state: T;
  frame: number;
  timestamp: number;
}

export class FrameBuffer {
  private buffer: Map<number, FrameData> = new Map();
  private maxSize: number;
  private maxFrameGap: number = 30;

  constructor(maxSize: number = 60) {
    this.maxSize = maxSize;
  }

  add(frame: FrameData): boolean {
    if (this.buffer.has(frame.frameNumber)) {
      return false;
    }

    this.buffer.set(frame.frameNumber, frame);

    if (this.buffer.size > this.maxSize) {
      const sortedFrames = Array.from(this.buffer.keys()).sort((a, b) => a - b);
      const toRemove = sortedFrames.slice(0, this.buffer.size - this.maxSize);
      for (const f of toRemove) {
        this.buffer.delete(f);
      }
    }

    return true;
  }

  get(frameNumber: number): FrameData | undefined {
    return this.buffer.get(frameNumber);
  }

  has(frameNumber: number): boolean {
    return this.buffer.has(frameNumber);
  }

  remove(frameNumber: number): boolean {
    return this.buffer.delete(frameNumber);
  }

  getContinuousFrames(startFrame: number): FrameData[] {
    const result: FrameData[] = [];
    let current = startFrame;

    while (this.buffer.has(current)) {
      const frame = this.buffer.get(current)!;
      result.push(frame);
      this.buffer.delete(current);
      current++;
    }

    return result;
  }

  getNextExpectedFrame(lastProcessedFrame: number): number | null {
    const expected = lastProcessedFrame + 1;
    if (this.buffer.has(expected)) {
      return expected;
    }

    const availableFrames = Array.from(this.buffer.keys())
      .filter(f => f > lastProcessedFrame)
      .sort((a, b) => a - b);

    if (availableFrames.length === 0) return null;

    const firstAvailable = availableFrames[0];
    if (firstAvailable - lastProcessedFrame <= this.maxFrameGap) {
      return firstAvailable;
    }

    return null;
  }

  getMissingFrames(lastProcessedFrame: number): number[] {
    const availableFrames = Array.from(this.buffer.keys())
      .filter(f => f > lastProcessedFrame)
      .sort((a, b) => a - b);

    if (availableFrames.length === 0) return [];

    const missing: number[] = [];
    const maxFrame = availableFrames[availableFrames.length - 1];

    for (let f = lastProcessedFrame + 1; f < maxFrame; f++) {
      if (!this.buffer.has(f)) {
        missing.push(f);
      }
    }

    return missing;
  }

  clear() {
    this.buffer.clear();
  }

  size(): number {
    return this.buffer.size;
  }

  getOldestFrame(): number | null {
    const frames = Array.from(this.buffer.keys()).sort((a, b) => a - b);
    return frames.length > 0 ? frames[0] : null;
  }

  getNewestFrame(): number | null {
    const frames = Array.from(this.buffer.keys()).sort((a, b) => b - a);
    return frames.length > 0 ? frames[0] : null;
  }
}

export class SnapshotBuffer<T extends GameState> {
  private snapshots: StateSnapshot<T>[] = [];
  private maxSize: number;

  constructor(maxSize: number = 120) {
    this.maxSize = maxSize;
  }

  add(state: T, frame: number) {
    const snapshot: StateSnapshot<T> = {
      state,
      frame,
      timestamp: performance.now(),
    };

    this.snapshots.push(snapshot);

    if (this.snapshots.length > this.maxSize) {
      this.snapshots.shift();
    }
  }

  get(frame: number): StateSnapshot<T> | undefined {
    return this.snapshots.find(s => s.frame === frame);
  }

  getInterpolatedState(
    targetFrame: number,
    interpolator: StateInterpolator<T>,
    stateCloner: (state: T) => T
  ): T | null {
    if (this.snapshots.length === 0) return null;

    let fromIndex = -1;
    let toIndex = -1;

    for (let i = 0; i < this.snapshots.length; i++) {
      if (this.snapshots[i].frame <= targetFrame) {
        fromIndex = i;
      }
      if (this.snapshots[i].frame >= targetFrame && toIndex === -1) {
        toIndex = i;
      }
    }

    if (fromIndex === -1 && toIndex === -1) return null;

    if (fromIndex === -1) {
      return stateCloner(this.snapshots[toIndex].state);
    }

    if (toIndex === -1 || fromIndex === toIndex) {
      return stateCloner(this.snapshots[fromIndex].state);
    }

    const from = this.snapshots[fromIndex];
    const to = this.snapshots[toIndex];

    if (from.frame === to.frame) {
      return stateCloner(from.state);
    }

    const t = (targetFrame - from.frame) / (to.frame - from.frame);
    const clampedT = Math.max(0, Math.min(1, t));

    return interpolator(from.state, to.state, clampedT);
  }

  getLatest(): StateSnapshot<T> | null {
    return this.snapshots.length > 0 ? this.snapshots[this.snapshots.length - 1] : null;
  }

  getOldest(): StateSnapshot<T> | null {
    return this.snapshots.length > 0 ? this.snapshots[0] : null;
  }

  clear() {
    this.snapshots = [];
  }

  size(): number {
    return this.snapshots.length;
  }
}

export class FrameSyncManager<T extends GameState> {
  private authoritativeState: T;
  private predictedState: T;
  private frameBuffer: FrameBuffer;
  private pendingCommands: Map<number, Command[]> = new Map();
  private commandHandler: CommandHandler<T>;
  private stateCloner: (state: T) => T;
  private interpolator: StateInterpolator<T> | null = null;
  private snapshotBuffer: SnapshotBuffer<T>;

  private lastAuthoritativeFrame: number = -1;
  private currentPredictedFrame: number = 0;
  private maxPredictionFrames: number = 10;
  private serverFrameInterval: number = 60;
  private maxBufferSize: number = 60;

  private isJitterBuffering: boolean = false;
  private jitterBufferFrames: number = 3;
  private lastFrameTime: number = 0;
  private frameDeltaSmoothing: number[] = [];
  private smoothedFrameDelta: number = 60;

  private isCatchingUp: boolean = false;
  private catchUpTargetFrame: number = -1;
  private catchUpFramesPerTick: number = 10;
  private catchUpProgress: number = 0;

  private onStateUpdateCallback: ((state: T, isPrediction: boolean) => void) | null = null;
  private onDesyncCallback: ((frame: number, predicted: string, authoritative: string) => void) | null = null;
  private onFrameDropCallback: ((frame: number) => void) | null = null;
  private onInterpolatedUpdateCallback: ((state: T, interpolationAlpha: number) => void) | null = null;
  private onCatchUpStartCallback: ((targetFrame: number, currentFrame: number) => void) | null = null;
  private onCatchUpProgressCallback: ((processed: number, total: number) => void) | null = null;
  private onCatchUpCompleteCallback: ((finalFrame: number) => void) | null = null;

  constructor(
    initialState: T,
    commandHandler: CommandHandler<T>,
    stateCloner: (state: T) => T,
    maxBufferSize: number = 60
  ) {
    this.authoritativeState = stateCloner(initialState);
    this.predictedState = stateCloner(initialState);
    this.commandHandler = commandHandler;
    this.stateCloner = stateCloner;
    this.maxBufferSize = maxBufferSize;
    this.frameBuffer = new FrameBuffer(maxBufferSize);
    this.snapshotBuffer = new SnapshotBuffer<T>(maxBufferSize * 2);
    this.snapshotBuffer.add(stateCloner(initialState), 0);
  }

  setInterpolator(interpolator: StateInterpolator<T>) {
    this.interpolator = interpolator;
  }

  setJitterBufferFrames(frames: number) {
    this.jitterBufferFrames = Math.max(0, Math.min(10, frames));
  }

  setServerFrameInterval(interval: number) {
    this.serverFrameInterval = Math.max(16, interval);
  }

  setMaxPredictionFrames(max: number) {
    this.maxPredictionFrames = Math.max(1, max);
  }

  setCatchUpFramesPerTick(frames: number) {
    this.catchUpFramesPerTick = Math.max(1, frames);
  }

  startCatchUpFromSnapshot(snapshot: { frameNumber: number; state: any }, targetFrame: number) {
    const state = snapshot.state as T;
    this.authoritativeState = this.stateCloner(state);
    this.authoritativeState.frame = snapshot.frameNumber;
    this.predictedState = this.stateCloner(this.authoritativeState);
    this.lastAuthoritativeFrame = snapshot.frameNumber;
    this.currentPredictedFrame = snapshot.frameNumber;
    this.catchUpTargetFrame = targetFrame;
    this.isCatchingUp = true;
    this.catchUpProgress = 0;

    this.frameBuffer.clear();
    this.snapshotBuffer.clear();
    this.pendingCommands.clear();
    this.snapshotBuffer.add(this.stateCloner(this.authoritativeState), this.lastAuthoritativeFrame);

    if (this.onCatchUpStartCallback) {
      this.onCatchUpStartCallback(targetFrame, this.lastAuthoritativeFrame);
    }
  }

  setCatchUpFrames(frames: FrameData[]) {
    for (const frame of frames) {
      this.frameBuffer.add(frame);
    }
  }

  processCatchUp(): boolean {
    if (!this.isCatchingUp) return false;

    const totalToCatchUp = this.catchUpTargetFrame - this.lastAuthoritativeFrame;
    let processedThisTick = 0;

    while (
      processedThisTick < this.catchUpFramesPerTick &&
      this.lastAuthoritativeFrame < this.catchUpTargetFrame
    ) {
      const nextFrame = this.frameBuffer.getNextExpectedFrame(this.lastAuthoritativeFrame);
      if (nextFrame === null) break;

      const frame = this.frameBuffer.get(nextFrame);
      if (!frame) break;

      this.frameBuffer.remove(nextFrame);
      this.applyFrameToState(this.authoritativeState, frame);
      this.lastAuthoritativeFrame = nextFrame;

      this.snapshotBuffer.add(this.stateCloner(this.authoritativeState), this.lastAuthoritativeFrame);
      processedThisTick++;
      this.catchUpProgress++;
    }

    if (this.onCatchUpProgressCallback && totalToCatchUp > 0) {
      this.onCatchUpProgressCallback(this.catchUpProgress, totalToCatchUp);
    }

    if (this.lastAuthoritativeFrame >= this.catchUpTargetFrame) {
      this.isCatchingUp = false;
      this.predictedState = this.stateCloner(this.authoritativeState);
      this.currentPredictedFrame = this.lastAuthoritativeFrame;

      this.notifyStateUpdate(this.authoritativeState, false);

      if (this.onCatchUpCompleteCallback) {
        this.onCatchUpCompleteCallback(this.lastAuthoritativeFrame);
      }

      return true;
    }

    return false;
  }

  handleServerFrame(frame: FrameData) {
    if (frame.frameNumber < 0) return;

    if (frame.frameNumber <= this.lastAuthoritativeFrame) {
      return;
    }

    const added = this.frameBuffer.add(frame);
    if (!added) return;

    this.processFrameBuffer();
  }

  addPendingCommand(frame: number, ...commands: Command[]) {
    if (frame <= this.lastAuthoritativeFrame) return;

    if (!this.pendingCommands.has(frame)) {
      this.pendingCommands.set(frame, []);
    }
    this.pendingCommands.get(frame)!.push(...commands);
  }

  private processFrameBuffer() {
    const now = performance.now();
    if (this.lastFrameTime > 0) {
      const delta = now - this.lastFrameTime;
      this.frameDeltaSmoothing.push(delta);
      if (this.frameDeltaSmoothing.length > 10) {
        this.frameDeltaSmoothing.shift();
      }
      this.smoothedFrameDelta = this.frameDeltaSmoothing.reduce((a, b) => a + b, 0) / this.frameDeltaSmoothing.length;
    }
    this.lastFrameTime = now;

    const bufferedFrames = this.frameBuffer.size();
    const shouldProcess = !this.isJitterBuffering || bufferedFrames >= this.jitterBufferFrames;

    if (!shouldProcess) {
      return;
    }

    if (bufferedFrames > this.jitterBufferFrames * 2) {
      this.isJitterBuffering = false;
    }

    let nextFrame = this.frameBuffer.getNextExpectedFrame(this.lastAuthoritativeFrame);

    while (nextFrame !== null) {
      if (nextFrame !== this.lastAuthoritativeFrame + 1) {
        const missingCount = nextFrame - this.lastAuthoritativeFrame - 1;
        if (missingCount > 0) {
          for (let f = this.lastAuthoritativeFrame + 1; f < nextFrame; f++) {
            if (this.onFrameDropCallback) {
              this.onFrameDropCallback(f);
            }
          }
        }
      }

      const frame = this.frameBuffer.get(nextFrame);
      if (!frame) break;

      this.frameBuffer.remove(nextFrame);
      this.applyFrameToState(this.authoritativeState, frame);
      this.lastAuthoritativeFrame = nextFrame;

      this.snapshotBuffer.add(this.stateCloner(this.authoritativeState), this.lastAuthoritativeFrame);

      if (this.currentPredictedFrame > this.lastAuthoritativeFrame) {
        this.rollbackAndReplay();
      } else {
        this.predictedState = this.stateCloner(this.authoritativeState);
        this.currentPredictedFrame = this.lastAuthoritativeFrame;
        this.notifyStateUpdate(this.authoritativeState, false);
      }

      this.cleanupOldData();

      nextFrame = this.frameBuffer.getNextExpectedFrame(this.lastAuthoritativeFrame);
    }

    const remainingFrames = this.frameBuffer.size();
    if (remainingFrames === 0 && this.jitterBufferFrames > 0) {
      this.isJitterBuffering = true;
    }
  }

  private applyFrameToState(state: T, frame: FrameData) {
    for (const command of frame.commands) {
      try {
        this.commandHandler(state, command);
      } catch (e) {
        console.error(`Error applying command ${command.type} at frame ${frame.frameNumber}:`, e);
      }
    }
    state.frame = frame.frameNumber;
  }

  private rollbackAndReplay() {
    this.predictedState = this.stateCloner(this.authoritativeState);

    const startFrame = this.lastAuthoritativeFrame + 1;
    const endFrame = this.currentPredictedFrame;

    for (let f = startFrame; f <= endFrame; f++) {
      const commands = this.pendingCommands.get(f) || [];
      const frame: FrameData = {
        frameNumber: f,
        commands,
        timestamp: Date.now(),
      };
      this.applyFrameToState(this.predictedState, frame);
    }

    this.notifyStateUpdate(this.predictedState, true);
  }

  advancePredictionFrame(clientCommands: Command[]) {
    if (this.currentPredictedFrame - this.lastAuthoritativeFrame >= this.maxPredictionFrames) {
      return;
    }

    this.currentPredictedFrame++;

    if (clientCommands.length > 0) {
      this.addPendingCommand(this.currentPredictedFrame, ...clientCommands);

      for (const cmd of clientCommands) {
        try {
          this.commandHandler(this.predictedState, cmd);
        } catch (e) {
          console.error(`Error applying predicted command ${cmd.type}:`, e);
        }
      }
      this.predictedState.frame = this.currentPredictedFrame;
    }

    this.notifyStateUpdate(this.predictedState, true);
  }

  getInterpolatedState(renderFrameOffset: number = 0): T | null {
    if (!this.interpolator) {
      return this.stateCloner(this.predictedState);
    }

    const targetFrame = this.lastAuthoritativeFrame - this.jitterBufferFrames + renderFrameOffset;

    if (targetFrame < 0) {
      return this.stateCloner(this.authoritativeState);
    }

    return this.snapshotBuffer.getInterpolatedState(
      targetFrame,
      this.interpolator,
      this.stateCloner
    );
  }

  updateRender(deltaTime: number) {
    if (!this.interpolator || !this.onInterpolatedUpdateCallback) return;

    const renderFrame = this.lastAuthoritativeFrame - this.jitterBufferFrames;
    if (renderFrame < 0) return;

    const frameProgress = Math.min(1, deltaTime / this.smoothedFrameDelta);

    const interpolatedState = this.snapshotBuffer.getInterpolatedState(
      renderFrame + frameProgress,
      this.interpolator,
      this.stateCloner
    );

    if (interpolatedState) {
      this.onInterpolatedUpdateCallback(interpolatedState, frameProgress);
    }
  }

  private cleanupOldData() {
    const cleanupThreshold = this.lastAuthoritativeFrame - Math.max(this.maxBufferSize, 30);

    for (const frameNum of Array.from(this.pendingCommands.keys())) {
      if (frameNum <= cleanupThreshold) {
        this.pendingCommands.delete(frameNum);
      }
    }
  }

  private notifyStateUpdate(state: T, isPrediction: boolean) {
    if (this.onStateUpdateCallback) {
      this.onStateUpdateCallback(this.stateCloner(state), isPrediction);
    }
  }

  checkDesync(serializer: StateSerializer<T>): boolean {
    const predictedStr = serializer.serialize(this.predictedState);
    const authStr = serializer.serialize(this.authoritativeState);

    if (predictedStr !== authStr && this.currentPredictedFrame === this.lastAuthoritativeFrame) {
      if (this.onDesyncCallback) {
        this.onDesyncCallback(this.currentPredictedFrame, predictedStr, authStr);
      }
      this.predictedState = this.stateCloner(this.authoritativeState);
      this.currentPredictedFrame = this.lastAuthoritativeFrame;
      return true;
    }
    return false;
  }

  onStateUpdate(callback: (state: T, isPrediction: boolean) => void) {
    this.onStateUpdateCallback = callback;
  }

  onInterpolatedUpdate(callback: (state: T, alpha: number) => void) {
    this.onInterpolatedUpdateCallback = callback;
  }

  onDesync(callback: (frame: number, predicted: string, authoritative: string) => void) {
    this.onDesyncCallback = callback;
  }

  onFrameDrop(callback: (frame: number) => void) {
    this.onFrameDropCallback = callback;
  }

  onCatchUpStart(callback: (targetFrame: number, currentFrame: number) => void) {
    this.onCatchUpStartCallback = callback;
  }

  onCatchUpProgress(callback: (processed: number, total: number) => void) {
    this.onCatchUpProgressCallback = callback;
  }

  onCatchUpComplete(callback: (finalFrame: number) => void) {
    this.onCatchUpCompleteCallback = callback;
  }

  getAuthoritativeState(): T {
    return this.stateCloner(this.authoritativeState);
  }

  getPredictedState(): T {
    return this.stateCloner(this.predictedState);
  }

  getLastAuthoritativeFrame(): number {
    return this.lastAuthoritativeFrame;
  }

  getCurrentPredictedFrame(): number {
    return this.currentPredictedFrame;
  }

  getPredictionDelta(): number {
    return this.currentPredictedFrame - this.lastAuthoritativeFrame;
  }

  getBufferFrameCount(): number {
    return this.frameBuffer.size();
  }

  getSnapshotCount(): number {
    return this.snapshotBuffer.size();
  }

  getSmoothedFrameDelta(): number {
    return this.smoothedFrameDelta;
  }

  isBuffering(): boolean {
    return this.isJitterBuffering;
  }

  getJitterBufferTarget(): number {
    return this.jitterBufferFrames;
  }

  isCatchUpMode(): boolean {
    return this.isCatchingUp;
  }

  getCatchUpProgress(): { processed: number; total: number; percentage: number } {
    const total = this.catchUpTargetFrame - (this.catchUpTargetFrame - this.catchUpProgress);
    return {
      processed: this.catchUpProgress,
      total: total > 0 ? total : 0,
      percentage: total > 0 ? (this.catchUpProgress / total) * 100 : 0,
    };
  }

  reset(initialState: T) {
    this.authoritativeState = this.stateCloner(initialState);
    this.predictedState = this.stateCloner(initialState);
    this.frameBuffer.clear();
    this.snapshotBuffer.clear();
    this.snapshotBuffer.add(this.stateCloner(initialState), 0);
    this.pendingCommands.clear();
    this.lastAuthoritativeFrame = -1;
    this.currentPredictedFrame = 0;
    this.isJitterBuffering = false;
    this.frameDeltaSmoothing = [];
    this.smoothedFrameDelta = this.serverFrameInterval;
  }
}
