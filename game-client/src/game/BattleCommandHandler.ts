import { Command } from '../core/NetworkManager';
import { BattleGameState, GamePhase, PlayerState } from './BattleGameState';
import { CardData } from './CardData';
import { Fixed64, F } from '../core/Fixed64';

export enum CommandType {
  START_GAME = 'start_game',
  DRAW_CARD = 'draw_card',
  PLAY_CARD = 'play_card',
  ATTACK = 'attack',
  END_TURN = 'end_turn',
  MULLIGAN_KEEP = 'mulligan_keep',
  MULLIGAN_REPLACE = 'mulligan_replace',
}

export interface PlayCardPayload {
  cardId: string;
  targetPlayerId?: string;
  targetCardId?: string;
}

export interface AttackPayload {
  attackerCardId: string;
  targetCardId?: string;
  targetPlayerId?: string;
}

export function handleBattleCommand(state: BattleGameState, command: Command) {
  if (state.winner) return;

  switch (command.type) {
    case CommandType.START_GAME:
      handleStartGame(state);
      break;
    case CommandType.DRAW_CARD:
      handleDrawCard(state, command.playerId);
      break;
    case CommandType.PLAY_CARD:
      handlePlayCard(state, command.playerId, command.payload);
      break;
    case CommandType.ATTACK:
      handleAttack(state, command.playerId, command.payload);
      break;
    case CommandType.END_TURN:
      handleEndTurn(state, command.playerId);
      break;
    case CommandType.MULLIGAN_KEEP:
      handleMulliganKeep(state, command.playerId);
      break;
    case CommandType.MULLIGAN_REPLACE:
      handleMulliganReplace(state, command.playerId, command.payload);
      break;
  }

  checkGameOver(state);
}

function handleStartGame(state: BattleGameState) {
  if (state.phase !== GamePhase.WAITING) return;

  for (const player of state.players.values()) {
    for (let i = 0; i < 3; i++) {
      drawCard(player);
    }
  }

  state.phase = GamePhase.MULLIGAN;
}

function handleDrawCard(state: BattleGameState, playerId: string) {
  const player = state.players.get(playerId);
  if (!player) return;

  if (state.phase === GamePhase.DRAW && playerId === state.currentTurnPlayerId) {
    drawCard(player);
    state.phase = GamePhase.MAIN;
  }
}

function drawCard(player: PlayerState): CardData | null {
  if (player.deck.length === 0) {
    player.health = player.health.sub(F(1));
    return null;
  }

  const card = player.deck.shift()!;
  if (player.hand.length < 10) {
    player.hand.push(card);
    return card;
  } else {
    player.graveyard.push(card);
    return null;
  }
}

function handlePlayCard(state: BattleGameState, playerId: string, payload: PlayCardPayload) {
  if (state.phase !== GamePhase.MAIN || playerId !== state.currentTurnPlayerId) return;

  const player = state.players.get(playerId);
  if (!player) return;

  const cardIndex = player.hand.findIndex(c => c.id === payload.cardId);
  if (cardIndex === -1) return;

  const card = player.hand[cardIndex];
  if (player.mana.lt(F(card.cost))) return;

  player.mana = player.mana.sub(F(card.cost));
  player.hand.splice(cardIndex, 1);

  if (card.type === 'spell' || card.type === 'heal') {
    applySpellEffect(state, playerId, card, payload);
    player.graveyard.push(card);
  } else {
    if (player.field.length < 5) {
      player.field.push(card);
    } else {
      player.graveyard.push(card);
    }
  }
}

function applySpellEffect(state: BattleGameState, casterId: string, card: CardData, payload: PlayCardPayload) {
  if (card.effect === 'spell_damage' && payload.targetPlayerId) {
    const target = state.players.get(payload.targetPlayerId);
    if (target) {
      target.health = target.health.sub(card.attack);
    }
  } else if (card.effect === 'heal_ally') {
    const caster = state.players.get(casterId);
    if (caster) {
      caster.health = caster.health.add(card.attack).min(caster.maxHealth);
    }
  } else if (card.effect === 'aoe_damage') {
    for (const [id, player] of state.players) {
      if (id !== casterId) {
        player.health = player.health.sub(F(2));
        for (const fieldCard of player.field) {
          fieldCard.defense = fieldCard.defense.sub(F(2));
        }
        player.field = player.field.filter(c => c.defense.gt(F(0)));
      }
    }
  }
}

function handleAttack(state: BattleGameState, attackerId: string, payload: AttackPayload) {
  if (state.phase !== GamePhase.MAIN || attackerId !== state.currentTurnPlayerId) return;

  const attacker = state.players.get(attackerId);
  if (!attacker) return;

  const attackerCard = attacker.field.find(c => c.id === payload.attackerCardId);
  if (!attackerCard) return;

  if (payload.targetCardId) {
    for (const [playerId, player] of state.players) {
      if (playerId === attackerId) continue;

      const targetCard = player.field.find(c => c.id === payload.targetCardId);
      if (targetCard) {
        targetCard.defense = targetCard.defense.sub(attackerCard.attack);
        attackerCard.defense = attackerCard.defense.sub(targetCard.attack);

        if (targetCard.defense.lte(F(0))) {
          const idx = player.field.indexOf(targetCard);
          player.field.splice(idx, 1);
          player.graveyard.push(targetCard);
        }
        if (attackerCard.defense.lte(F(0))) {
          const idx = attacker.field.indexOf(attackerCard);
          attacker.field.splice(idx, 1);
          attacker.graveyard.push(attackerCard);
        }
        break;
      }
    }
  } else if (payload.targetPlayerId) {
    const targetPlayer = state.players.get(payload.targetPlayerId);
    if (targetPlayer) {
      const hasTaunt = targetPlayer.field.some(c => c.effect === 'taunt');
      if (!hasTaunt) {
        targetPlayer.health = targetPlayer.health.sub(attackerCard.attack);
      }
    }
  }
}

function handleEndTurn(state: BattleGameState, playerId: string) {
  if (state.phase !== GamePhase.MAIN || playerId !== state.currentTurnPlayerId) return;

  const playerIds = Array.from(state.players.keys());
  const currentIndex = playerIds.indexOf(state.currentTurnPlayerId);
  const nextIndex = (currentIndex + 1) % playerIds.length;

  if (nextIndex === 0) {
    state.turnNumber++;
  }

  state.currentTurnPlayerId = playerIds[nextIndex];
  const nextPlayer = state.players.get(state.currentTurnPlayerId)!;

  nextPlayer.maxMana = nextPlayer.maxMana.add(F(1)).min(F(10));
  nextPlayer.mana = Fixed64.fromRaw(nextPlayer.maxMana.raw);

  state.phase = GamePhase.DRAW;
}

function handleMulliganKeep(state: BattleGameState, _playerId: string) {
  if (state.phase !== GamePhase.MULLIGAN) return;

  const allDone = Array.from(state.players.values()).every(p => p.hand.length > 0);

  if (allDone) {
    const firstPlayer = state.players.get(state.currentTurnPlayerId)!;
    firstPlayer.maxMana = F(1);
    firstPlayer.mana = F(1);
    state.phase = GamePhase.MAIN;
  }
}

function handleMulliganReplace(state: BattleGameState, playerId: string, payload: { cardIds: string[] }) {
  if (state.phase !== GamePhase.MULLIGAN) return;

  const player = state.players.get(playerId);
  if (!player) return;

  const replacedCards: CardData[] = [];
  for (const cardId of payload.cardIds) {
    const idx = player.hand.findIndex(c => c.id === cardId);
    if (idx !== -1) {
      const card = player.hand.splice(idx, 1)[0];
      replacedCards.push(card);
    }
  }

  for (let i = 0; i < replacedCards.length; i++) {
    drawCard(player);
  }

  player.deck.push(...replacedCards);
  shuffleArray(player.deck);
}

function shuffleArray<T>(array: T[]): void {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
}

function checkGameOver(state: BattleGameState) {
  const alivePlayers: string[] = [];
  for (const [id, player] of state.players) {
    if (player.health.gt(F(0))) {
      alivePlayers.push(id);
    }
  }

  if (alivePlayers.length === 1) {
    state.winner = alivePlayers[0];
    state.phase = GamePhase.GAME_OVER;
  }
}
