import { Server as SocketIOServer, Socket } from 'socket.io';
import { createServer } from 'http';
import express from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import { Room, Player, Command, FrameData, StateSnapshot, JoinRoomMessage, SendCommandMessage, StateUpdateMessage } from './types';

const PORT = process.env.PORT || 3001;
const FRAME_INTERVAL = 60;
const MAX_PLAYERS_PER_ROOM = 2;
const DISCONNECT_TIMEOUT = 5000;
const SNAPSHOT_INTERVAL_FRAMES = 300;
const MAX_FRAME_HISTORY = 600;
const MAX_SNAPSHOTS = 10;

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const rooms = new Map<string, Room>();
const socketToPlayerMap = new Map<string, { roomId: string; playerId: string }>();

function createRoom(roomId?: string): Room {
  const id = roomId || uuidv4();
  const room: Room = {
    id,
    players: new Map(),
    commandBuffer: [],
    currentFrame: 0,
    isRunning: false,
    frameInterval: null,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    frameHistory: [],
    maxFrameHistory: MAX_FRAME_HISTORY,
    snapshots: [],
    maxSnapshots: MAX_SNAPSHOTS,
    lastSnapshotFrame: 0,
    snapshotInterval: SNAPSHOT_INTERVAL_FRAMES,
  };
  rooms.set(id, room);
  console.log(`Room ${id} created`);
  return room;
}

function getOrCreateRoom(roomId: string): Room {
  let room = rooms.get(roomId);
  if (!room) {
    room = createRoom(roomId);
  }
  return room;
}

function saveSnapshot(room: Room, state: any) {
  const snapshot: StateSnapshot = {
    frameNumber: room.currentFrame,
    timestamp: Date.now(),
    state,
  };

  room.snapshots.push(snapshot);

  if (room.snapshots.length > room.maxSnapshots) {
    room.snapshots.shift();
  }

  room.lastSnapshotFrame = room.currentFrame;
}

function getLatestSnapshot(room: Room): StateSnapshot | null {
  if (room.snapshots.length === 0) return null;
  return room.snapshots[room.snapshots.length - 1];
}

function getFramesSince(room: Room, sinceFrame: number): FrameData[] {
  return room.frameHistory.filter(f => f.frameNumber > sinceFrame);
}

function broadcastFrame(room: Room) {
  const frameData: FrameData = {
    frameNumber: room.currentFrame,
    commands: [...room.commandBuffer],
    timestamp: Date.now(),
  };

  io.to(room.id).emit('frame', frameData);

  room.frameHistory.push(frameData);
  if (room.frameHistory.length > room.maxFrameHistory) {
    room.frameHistory.shift();
  }

  room.commandBuffer = [];
  room.currentFrame++;
}

function startGameLoop(room: Room) {
  if (room.isRunning) return;

  room.isRunning = true;
  room.currentFrame = 0;
  room.commandBuffer = [];
  room.frameHistory = [];
  room.snapshots = [];

  console.log(`Game loop started for room ${room.id}`);

  io.to(room.id).emit('game-start', {
    startFrame: 0,
    frameInterval: FRAME_INTERVAL,
    playerIds: Array.from(room.players.keys()),
  });

  room.frameInterval = setInterval(() => {
    broadcastFrame(room);
  }, FRAME_INTERVAL);
}

function stopGameLoop(room: Room) {
  if (room.frameInterval) {
    clearInterval(room.frameInterval);
    room.frameInterval = null;
  }
  room.isRunning = false;
  console.log(`Game loop stopped for room ${room.id}`);
}

function handlePlayerDisconnect(socket: Socket, room: Room, playerId: string) {
  const player = room.players.get(playerId);
  if (!player) return;

  player.isConnected = false;
  player.disconnectedAt = Date.now();

  console.log(`Player ${playerId} (${player.name}) disconnected from room ${room.id}`);

  io.to(room.id).emit('player-disconnected', {
    playerId,
    timestamp: Date.now(),
    timeout: DISCONNECT_TIMEOUT,
  });

  setTimeout(() => {
    const p = room.players.get(playerId);
    if (p && !p.isConnected && p.disconnectedAt && Date.now() - p.disconnectedAt >= DISCONNECT_TIMEOUT) {
      room.players.delete(playerId);
      socket.leave(room.id);

      console.log(`Player ${playerId} removed from room ${room.id} (timeout)`);

      io.to(room.id).emit('player-left', { playerId });

      if (room.players.size === 0) {
        stopGameLoop(room);
        rooms.delete(room.id);
        console.log(`Room ${room.id} destroyed (empty)`);
      } else if (room.isRunning) {
        io.to(room.id).emit('game-paused', { reason: 'player-disconnected' });
        stopGameLoop(room);
      }
    }
  }, DISCONNECT_TIMEOUT);
}

function handlePlayerReconnect(socket: Socket, room: Room, player: Player, lastSeenFrame: number): boolean {
  player.isConnected = true;
  player.disconnectedAt = null;
  player.socketId = socket.id;
  player.lastSeenFrame = lastSeenFrame;

  socket.join(room.id);
  socketToPlayerMap.set(socket.id, { roomId: room.id, playerId: player.id });

  console.log(`Player ${player.id} (${player.name}) reconnected to room ${room.id}`);

  const snapshot = getLatestSnapshot(room);
  if (!snapshot) {
    console.warn(`No snapshot available for room ${room.id}`);
    return false;
  }

  const frames = getFramesSince(room, snapshot.frameNumber);

  const reconnectData = {
    snapshot,
    frames,
    currentFrame: room.currentFrame,
    playerId: player.id,
    playerIds: Array.from(room.players.keys()),
    frameInterval: FRAME_INTERVAL,
  };

  socket.emit('reconnect-data', reconnectData);

  io.to(room.id).emit('player-reconnected', {
    playerId: player.id,
    name: player.name,
    lastSeenFrame,
    currentFrame: room.currentFrame,
    framesBehind: room.currentFrame - lastSeenFrame,
  });

  const allConnected = Array.from(room.players.values()).every(p => p.isConnected);
  if (allConnected && !room.isRunning) {
    console.log(`All players reconnected, resuming game in room ${room.id}`);
    io.to(room.id).emit('game-resumed', { currentFrame: room.currentFrame });
    startGameLoop(room);
  }

  return true;
}

function getPlayerFromSocket(socket: Socket): { room: Room; player: Player } | null {
  const mapping = socketToPlayerMap.get(socket.id);
  if (!mapping) return null;

  const room = rooms.get(mapping.roomId);
  if (!room) return null;

  const player = room.players.get(mapping.playerId);
  if (!player) return null;

  return { room, player };
}

io.on('connection', (socket: Socket) => {
  console.log(`Client connected: ${socket.id}`);

  socket.on('join-room', (message: JoinRoomMessage, callback?: (response: any) => void) => {
    const { roomId, playerName, reconnectPlayerId, lastSeenFrame = -1 } = message;
    const room = getOrCreateRoom(roomId);

    if (reconnectPlayerId) {
      const existingPlayer = room.players.get(reconnectPlayerId);
      if (existingPlayer) {
        const success = handlePlayerReconnect(socket, room, existingPlayer, lastSeenFrame);
        if (callback) {
          callback({
            success,
            playerId: reconnectPlayerId,
            roomId: room.id,
            isReconnect: true,
            players: Array.from(room.players.values()),
          });
        }
        return;
      }
    }

    if (room.players.size >= room.maxPlayers) {
      if (callback) callback({ success: false, error: 'Room is full' });
      return;
    }

    const playerId = reconnectPlayerId || uuidv4();

    const player: Player = {
      id: playerId,
      name: playerName,
      socketId: socket.id,
      roomId: room.id,
      isConnected: true,
      disconnectedAt: null,
      lastSeenFrame: 0,
    };

    room.players.set(playerId, player);
    socket.join(room.id);
    socketToPlayerMap.set(socket.id, { roomId: room.id, playerId });

    console.log(`Player ${playerName} (${playerId}) joined room ${room.id}`);

    if (callback) {
      callback({
        success: true,
        playerId,
        roomId: room.id,
        players: Array.from(room.players.values()),
        isReconnect: false,
      });
    }

    io.to(room.id).emit('player-joined', { player });

    if (room.players.size === room.maxPlayers && !room.isRunning) {
      setTimeout(() => startGameLoop(room), 1000);
    }
  });

  socket.on('send-command', (message: SendCommandMessage) => {
    const { roomId, command } = message;
    const room = rooms.get(roomId);

    if (!room || !room.isRunning) return;

    const player = Array.from(room.players.values()).find(p => p.socketId === socket.id);
    if (!player) return;

    const fullCommand: Command = {
      ...command,
      playerId: player.id,
      timestamp: Date.now(),
    };

    room.commandBuffer.push(fullCommand);
  });

  socket.on('state-update', (message: StateUpdateMessage) => {
    const { roomId, state, frameNumber } = message;
    const room = rooms.get(roomId);

    if (!room || !room.isRunning) return;

    const player = Array.from(room.players.values()).find(p => p.socketId === socket.id);
    if (!player) return;

    if (frameNumber >= room.lastSnapshotFrame + room.snapshotInterval) {
      saveSnapshot(room, state);
      console.log(`Snapshot saved for room ${room.id} at frame ${frameNumber}`);
    }
  });

  socket.on('request-snapshot', (data: { roomId: string }, callback) => {
    const room = rooms.get(data.roomId);
    if (!room) {
      callback({ success: false, error: 'Room not found' });
      return;
    }

    const snapshot = getLatestSnapshot(room);
    if (!snapshot) {
      callback({ success: false, error: 'No snapshot available' });
      return;
    }

    callback({
      success: true,
      snapshot,
      currentFrame: room.currentFrame,
    });
  });

  socket.on('leave-room', (data: { roomId: string; playerId: string }) => {
    const room = rooms.get(data.roomId);
    if (room) {
      handlePlayerDisconnect(socket, room, data.playerId);
    }
  });

  socket.on('disconnect', () => {
    console.log(`Client disconnected: ${socket.id}`);

    const mapping = socketToPlayerMap.get(socket.id);
    if (mapping) {
      const room = rooms.get(mapping.roomId);
      if (room) {
        handlePlayerDisconnect(socket, room, mapping.playerId);
      }
      socketToPlayerMap.delete(socket.id);
    }
  });

  socket.on('ping-server', (_, callback) => {
    callback({ serverTime: Date.now() });
  });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    activeRooms: rooms.size,
    frameInterval: FRAME_INTERVAL,
    disconnectTimeout: DISCONNECT_TIMEOUT,
    snapshotInterval: SNAPSHOT_INTERVAL_FRAMES,
  });
});

app.get('/rooms', (req, res) => {
  const roomInfo = Array.from(rooms.values()).map(room => ({
    id: room.id,
    playerCount: room.players.size,
    maxPlayers: room.maxPlayers,
    isRunning: room.isRunning,
    currentFrame: room.currentFrame,
    snapshotCount: room.snapshots.length,
    frameHistoryCount: room.frameHistory.length,
    players: Array.from(room.players.values()).map(p => ({
      id: p.id,
      name: p.name,
      isConnected: p.isConnected,
      lastSeenFrame: p.lastSeenFrame,
    })),
  }));
  res.json(roomInfo);
});

httpServer.listen(PORT, () => {
  console.log(`Frame sync server running on port ${PORT}`);
  console.log(`Frame interval: ${FRAME_INTERVAL}ms (${Math.round(1000 / FRAME_INTERVAL)} FPS)`);
  console.log(`Disconnect timeout: ${DISCONNECT_TIMEOUT}ms`);
  console.log(`Snapshot interval: every ${SNAPSHOT_INTERVAL_FRAMES} frames`);
});
