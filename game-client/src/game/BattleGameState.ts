import { Fixed64, F } from '../core/Fixed64';
import { CardData, generateRandomDeck } from './CardData';
import { StateInterpolator } from '../core/FrameSyncManager';

export enum GamePhase {
  WAITING = 'waiting',
  MULLIGAN = 'mulligan',
  DRAW = 'draw',
  MAIN = 'main',
  COMBAT = 'combat',
  END_TURN = 'end_turn',
  GAME_OVER = 'game_over',
}

export interface PlayerState {
  playerId: string;
  name: string;
  health: Fixed64;
  maxHealth: Fixed64;
  mana: Fixed64;
  maxMana: Fixed64;
  deck: CardData[];
  hand: CardData[];
  field: CardData[];
  graveyard: CardData[];
}

export interface BattleGameState {
  frame: number;
  phase: GamePhase;
  currentTurnPlayerId: string;
  turnNumber: number;
  players: Map<string, PlayerState>;
  winner: string | null;
  attackTarget?: { attackerId: string; targetId: string } | null;
}

export interface RenderableState {
  players: Map<string, RenderablePlayerState>;
  phase: GamePhase;
  turnNumber: number;
  currentTurnPlayerId: string;
  interpolationAlpha: number;
}

export interface RenderablePlayerState {
  playerId: string;
  name: string;
  health: number;
  maxHealth: number;
  mana: number;
  maxMana: number;
  hand: CardData[];
  field: RenderableCard[];
}

export interface RenderableCard {
  card: CardData;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
}

export function lerpFixed64(a: Fixed64, b: Fixed64, t: number): Fixed64 {
  const rawA = a.raw;
  const rawB = b.raw;
  const rawResult = rawA + Math.floor((rawB - rawA) * t);
  return Fixed64.fromRaw(rawResult);
}

export const interpolateBattleState: StateInterpolator<BattleGameState> = (from, to, t): BattleGameState => {
  const result = cloneBattleState(to);

  for (const [playerId, toPlayer] of to.players) {
    const fromPlayer = from.players.get(playerId);
    if (fromPlayer) {
      const resultPlayer = result.players.get(playerId)!;
      resultPlayer.health = lerpFixed64(fromPlayer.health, toPlayer.health, t);
      resultPlayer.mana = lerpFixed64(fromPlayer.mana, toPlayer.mana, t);
    }
  }

  return result;
};

export function createRenderableState(state: BattleGameState, alpha: number = 0): RenderableState {
  const players = new Map<string, RenderablePlayerState>();

  for (const [id, player] of state.players) {
    players.set(id, {
      playerId: id,
      name: player.name,
      health: player.health.toNumber(),
      maxHealth: player.maxHealth.toNumber(),
      mana: player.mana.toNumber(),
      maxMana: player.maxMana.toNumber(),
      hand: player.hand,
      field: player.field.map(card => ({
        card,
        x: 0,
        y: 0,
        targetX: 0,
        targetY: 0,
      })),
    });
  }

  return {
    players,
    phase: state.phase,
    turnNumber: state.turnNumber,
    currentTurnPlayerId: state.currentTurnPlayerId,
    interpolationAlpha: alpha,
  };
}

export function createInitialPlayerState(playerId: string, name: string): PlayerState {
  return {
    playerId,
    name,
    health: F(30),
    maxHealth: F(30),
    mana: F(0),
    maxMana: F(0),
    deck: generateRandomDeck(20),
    hand: [],
    field: [],
    graveyard: [],
  };
}

export function createInitialBattleState(playerIds: string[], playerNames: string[]): BattleGameState {
  const players = new Map<string, PlayerState>();
  playerIds.forEach((id, index) => {
    players.set(id, createInitialPlayerState(id, playerNames[index] || `Player${index + 1}`));
  });

  return {
    frame: 0,
    phase: GamePhase.WAITING,
    currentTurnPlayerId: playerIds[0] || '',
    turnNumber: 0,
    players,
    winner: null,
    attackTarget: null,
  };
}

export function cloneBattleState(state: BattleGameState): BattleGameState {
  const playersClone = new Map<string, PlayerState>();
  for (const [id, player] of state.players) {
    playersClone.set(id, {
      ...player,
      health: Fixed64.fromRaw(player.health.raw),
      maxHealth: Fixed64.fromRaw(player.maxHealth.raw),
      mana: Fixed64.fromRaw(player.mana.raw),
      maxMana: Fixed64.fromRaw(player.maxMana.raw),
      deck: player.deck.map(c => ({ ...c, attack: Fixed64.fromRaw(c.attack.raw), defense: Fixed64.fromRaw(c.defense.raw) })),
      hand: player.hand.map(c => ({ ...c, attack: Fixed64.fromRaw(c.attack.raw), defense: Fixed64.fromRaw(c.defense.raw) })),
      field: player.field.map(c => ({ ...c, attack: Fixed64.fromRaw(c.attack.raw), defense: Fixed64.fromRaw(c.defense.raw) })),
      graveyard: player.graveyard.map(c => ({ ...c, attack: Fixed64.fromRaw(c.attack.raw), defense: Fixed64.fromRaw(c.defense.raw) })),
    });
  }

  return {
    frame: state.frame,
    phase: state.phase,
    currentTurnPlayerId: state.currentTurnPlayerId,
    turnNumber: state.turnNumber,
    players: playersClone,
    winner: state.winner,
    attackTarget: state.attackTarget ? { ...state.attackTarget } : null,
  };
}

export function serializeBattleState(state: BattleGameState): string {
  const playersObj: Record<string, any> = {};
  for (const [id, player] of state.players) {
    playersObj[id] = {
      ...player,
      health: player.health.raw,
      maxHealth: player.maxHealth.raw,
      mana: player.mana.raw,
      maxMana: player.maxMana.raw,
      deck: player.deck.map(c => ({ ...c, attack: c.attack.raw, defense: c.defense.raw })),
      hand: player.hand.map(c => ({ ...c, attack: c.attack.raw, defense: c.defense.raw })),
      field: player.field.map(c => ({ ...c, attack: c.attack.raw, defense: c.defense.raw })),
      graveyard: player.graveyard.map(c => ({ ...c, attack: c.attack.raw, defense: c.defense.raw })),
    };
  }
  return JSON.stringify({
    frame: state.frame,
    phase: state.phase,
    currentTurnPlayerId: state.currentTurnPlayerId,
    turnNumber: state.turnNumber,
    players: playersObj,
    winner: state.winner,
  });
}

export function deserializeBattleState(jsonStr: string, playerIds: string[]): BattleGameState {
  const obj = JSON.parse(jsonStr);
  const players = new Map<string, PlayerState>();

  const pIds = playerIds && playerIds.length > 0 ? playerIds : Object.keys(obj.players || {});

  for (const id of pIds) {
    const p = obj.players[id];
    if (p) {
      players.set(id, {
        playerId: p.playerId,
        name: p.name,
        health: Fixed64.fromRaw(p.health),
        maxHealth: Fixed64.fromRaw(p.maxHealth),
        mana: Fixed64.fromRaw(p.mana),
        maxMana: Fixed64.fromRaw(p.maxMana),
        deck: (p.deck || []).map((c: any) => ({
          ...c,
          attack: Fixed64.fromRaw(c.attack),
          defense: Fixed64.fromRaw(c.defense),
        })),
        hand: (p.hand || []).map((c: any) => ({
          ...c,
          attack: Fixed64.fromRaw(c.attack),
          defense: Fixed64.fromRaw(c.defense),
        })),
        field: (p.field || []).map((c: any) => ({
          ...c,
          attack: Fixed64.fromRaw(c.attack),
          defense: Fixed64.fromRaw(c.defense),
        })),
        graveyard: (p.graveyard || []).map((c: any) => ({
          ...c,
          attack: Fixed64.fromRaw(c.attack),
          defense: Fixed64.fromRaw(c.defense),
        })),
      });
    }
  }

  return {
    frame: obj.frame || 0,
    phase: obj.phase || GamePhase.WAITING,
    currentTurnPlayerId: obj.currentTurnPlayerId || (playerIds[0] || ''),
    turnNumber: obj.turnNumber || 0,
    players,
    winner: obj.winner || null,
    attackTarget: obj.attackTarget || null,
  };
}
