import Phaser from 'phaser';
import { GameManager, GameManagerStatus } from '../game/GameManager';
import { BattleGameState, GamePhase, RenderableState } from '../game/BattleGameState';
import { CardSprite } from './CardSprite';
import { CardData } from '../game/CardData';

const GAME_WIDTH = 1280;
const GAME_HEIGHT = 720;
const SMOOTH_LERP = 0.15;

export class BattleScene extends Phaser.Scene {
  private gameManager: GameManager;
  private playerId: string = '';
  private opponentId: string = '';
  private currentState: BattleGameState | null = null;

  private playerHandSprites: Map<string, CardSprite> = new Map();
  private playerFieldSprites: Map<string, CardSprite> = new Map();
  private opponentFieldSprites: Map<string, CardSprite> = new Map();

  private playerHealthText: Phaser.GameObjects.Text | null = null;
  private opponentHealthText: Phaser.GameObjects.Text | null = null;
  private playerManaText: Phaser.GameObjects.Text | null = null;
  private opponentManaText: Phaser.GameObjects.Text | null = null;
  private turnInfoText: Phaser.GameObjects.Text | null = null;
  private phaseInfoText: Phaser.GameObjects.Text | null = null;
  private endTurnButton: Phaser.GameObjects.Rectangle | null = null;

  private smoothPlayerHealth: number = 30;
  private smoothOpponentHealth: number = 30;
  private smoothPlayerMana: number = 0;
  private smoothOpponentMana: number = 0;

  private isPlayerTurn: boolean = false;
  private useInterpolatedRendering: boolean = true;

  private debugPanel: Phaser.GameObjects.Container | null = null;
  private debugText: Phaser.GameObjects.Text | null = null;
  private bufferingIndicator: Phaser.GameObjects.Text | null = null;

  private catchUpOverlay: Phaser.GameObjects.Container | null = null;
  private catchUpProgressBar: Phaser.GameObjects.Graphics | null = null;
  private catchUpProgressText: Phaser.GameObjects.Text | null = null;
  private catchUpStatusText: Phaser.GameObjects.Text | null = null;

  private statusIndicator: Phaser.GameObjects.Text | null = null;

  constructor(gameManager: GameManager) {
    super('BattleScene');
    this.gameManager = gameManager;
  }

  create() {
    this.playerId = this.gameManager.getPlayerId();
    const playerIds = this.gameManager.getPlayerIds();
    this.opponentId = playerIds.find(id => id !== this.playerId) || '';

    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x1a1a2e);

    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH - 40, GAME_HEIGHT - 40, 0x16213e)
      .setStrokeStyle(2, 0x0f3460);

    this.createUI();
    this.createDebugPanel();
    this.createBufferingIndicator();
    this.createCatchUpOverlay();
    this.createStatusIndicator();

    this.gameManager.onStateChange((state, isPrediction) => {
      this.updateState(state, isPrediction);
    });

    this.gameManager.onRenderUpdate((renderState) => {
      this.updateRenderState(renderState);
    });

    this.gameManager.onGameOver((winnerId) => {
      this.showGameOver(winnerId);
    });

    this.gameManager.onStatusChange((status) => {
      this.updateStatusIndicator(status);
      this.handleStatusChange(status);
    });

    this.gameManager.onCatchUpStart((targetFrame, currentFrame) => {
      this.showCatchUpOverlay(targetFrame, currentFrame);
    });

    this.gameManager.onCatchUpProgress((percentage, processed, total) => {
      this.updateCatchUpProgress(percentage, processed, total);
    });

    this.gameManager.onCatchUpComplete((finalFrame, duration) => {
      this.hideCatchUpOverlay(finalFrame, duration);
    });

    this.gameManager.onPlayerDisconnected((playerId, timeout) => {
      if (playerId === this.opponentId) {
        this.showStatusMessage(`Opponent disconnected. Reconnecting in ${(timeout / 1000).toFixed(0)}s...`, 0xffa500);
      }
    });

    this.gameManager.onPlayerReconnected((playerId, framesBehind) => {
      if (playerId === this.opponentId) {
        this.showStatusMessage(`Opponent reconnected! Catching up ${framesBehind} frames...`, 0x2ecc71);
      }
    });
  }

  private createUI() {
    this.opponentHealthText = this.add.text(GAME_WIDTH / 2, 60, '❤️ 30/30', {
      fontSize: '24px',
      fontFamily: 'Arial',
      color: '#ff6b6b',
      stroke: '#000000',
      strokeThickness: 2,
    }).setOrigin(0.5);

    this.opponentManaText = this.add.text(GAME_WIDTH / 2, 95, '💎 0/0', {
      fontSize: '18px',
      fontFamily: 'Arial',
      color: '#74b9ff',
      stroke: '#000000',
      strokeThickness: 2,
    }).setOrigin(0.5);

    this.playerHealthText = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT - 60, '❤️ 30/30', {
      fontSize: '24px',
      fontFamily: 'Arial',
      color: '#ff6b6b',
      stroke: '#000000',
      strokeThickness: 2,
    }).setOrigin(0.5);

    this.playerManaText = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT - 95, '💎 0/0', {
      fontSize: '18px',
      fontFamily: 'Arial',
      color: '#74b9ff',
      stroke: '#000000',
      strokeThickness: 2,
    }).setOrigin(0.5);

    this.turnInfoText = this.add.text(GAME_WIDTH - 150, 50, 'Turn: 0', {
      fontSize: '20px',
      fontFamily: 'Arial',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 2,
    });

    this.phaseInfoText = this.add.text(GAME_WIDTH - 150, 80, 'Phase: waiting', {
      fontSize: '16px',
      fontFamily: 'Arial',
      color: '#ffeaa7',
      stroke: '#000000',
      strokeThickness: 2,
    });

    this.createEndTurnButton();
    this.createInterpolationToggle();
  }

  private createEndTurnButton() {
    this.endTurnButton = this.add.rectangle(GAME_WIDTH - 100, GAME_HEIGHT - 150, 120, 50, 0x27ae60)
      .setStrokeStyle(2, 0x2ecc71)
      .setInteractive({ useHandCursor: true });

    this.add.text(GAME_WIDTH - 100, GAME_HEIGHT - 150, 'End Turn', {
      fontSize: '18px',
      fontFamily: 'Arial',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 1,
    }).setOrigin(0.5);

    this.endTurnButton.on('pointerover', () => {
      this.endTurnButton!.setFillStyle(0x2ecc71);
    });

    this.endTurnButton.on('pointerout', () => {
      this.endTurnButton!.setFillStyle(0x27ae60);
    });

    this.endTurnButton.on('pointerdown', () => {
      if (this.isPlayerTurn && this.currentState?.phase === GamePhase.MAIN) {
        this.gameManager.endTurn();
      }
    });
  }

  private createInterpolationToggle() {
    const toggleBg = this.add.rectangle(GAME_WIDTH - 100, GAME_HEIGHT - 220, 140, 35, 0x34495e)
      .setStrokeStyle(2, 0x2c3e50)
      .setInteractive({ useHandCursor: true });

    const toggleText = this.add.text(GAME_WIDTH - 100, GAME_HEIGHT - 220, 'Smoothing: ON', {
      fontSize: '14px',
      fontFamily: 'Arial',
      color: '#2ecc71',
      stroke: '#000000',
      strokeThickness: 1,
    }).setOrigin(0.5);

    toggleBg.on('pointerdown', () => {
      this.useInterpolatedRendering = !this.useInterpolatedRendering;
      this.gameManager.setUseInterpolation(this.useInterpolatedRendering);
      toggleText.setText(this.useInterpolatedRendering ? 'Smoothing: ON' : 'Smoothing: OFF');
      toggleText.setColor(this.useInterpolatedRendering ? '#2ecc71' : '#e74c3c');
    });
  }

  private createBufferingIndicator() {
    this.bufferingIndicator = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, '⏳ Buffering...', {
      fontSize: '32px',
      fontFamily: 'Arial',
      color: '#f39c12',
      stroke: '#000000',
      strokeThickness: 3,
    }).setOrigin(0.5);
    this.bufferingIndicator.setVisible(false);
  }

  private createCatchUpOverlay() {
    this.catchUpOverlay = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT / 2);

    const bg = this.add.rectangle(0, 0, 500, 200, 0x000000, 0.9)
      .setStrokeStyle(2, 0x3498db);
    this.catchUpOverlay.add(bg);

    this.catchUpStatusText = this.add.text(0, -60, '🔄 Catching up...', {
      fontSize: '28px',
      fontFamily: 'Arial',
      color: '#3498db',
      stroke: '#000000',
      strokeThickness: 2,
    }).setOrigin(0.5);
    this.catchUpOverlay.add(this.catchUpStatusText);

    this.catchUpProgressBar = this.add.graphics();
    this.catchUpOverlay.add(this.catchUpProgressBar);

    this.catchUpProgressText = this.add.text(0, 50, '0% (0/0 frames)', {
      fontSize: '18px',
      fontFamily: 'Arial',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 1,
    }).setOrigin(0.5);
    this.catchUpOverlay.add(this.catchUpProgressText);

    this.catchUpOverlay.setVisible(false);
    this.catchUpOverlay.setDepth(1000);
  }

  private createStatusIndicator() {
    this.statusIndicator = this.add.text(GAME_WIDTH / 2, 150, '', {
      fontSize: '20px',
      fontFamily: 'Arial',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 2,
    }).setOrigin(0.5);
    this.statusIndicator.setVisible(false);
    this.statusIndicator.setDepth(999);
  }

  private showCatchUpOverlay(targetFrame: number, currentFrame: number) {
    if (!this.catchUpOverlay || !this.catchUpStatusText) return;

    const framesBehind = targetFrame - currentFrame;
    this.catchUpStatusText.setText(`🔄 Catching up ${framesBehind} frames...`);
    this.catchUpOverlay.setVisible(true);
    this.updateCatchUpProgress(0, 0, framesBehind);
  }

  private updateCatchUpProgress(percentage: number, processed: number, total: number) {
    if (!this.catchUpProgressBar || !this.catchUpProgressText) return;

    this.catchUpProgressBar.clear();

    const barWidth = 400;
    const barHeight = 20;
    const barX = -barWidth / 2;
    const barY = -10;

    this.catchUpProgressBar.fillStyle(0x2c3e50);
    this.catchUpProgressBar.fillRect(barX, barY, barWidth, barHeight);

    const progress = Math.min(1, percentage / 100);
    this.catchUpProgressBar.fillStyle(0x3498db);
    this.catchUpProgressBar.fillRect(barX, barY, barWidth * progress, barHeight);

    this.catchUpProgressBar.lineStyle(2, 0xecf0f1);
    this.catchUpProgressBar.strokeRect(barX, barY, barWidth, barHeight);

    this.catchUpProgressText.setText(`${percentage.toFixed(1)}% (${processed}/${total} frames)`);
  }

  private hideCatchUpOverlay(finalFrame: number, duration: number) {
    if (!this.catchUpOverlay || !this.catchUpStatusText) return;

    this.catchUpStatusText.setText(`✅ Synced! Frame ${finalFrame} (${duration.toFixed(0)}ms)`);
    this.catchUpStatusText.setColor('#2ecc71');

    this.time.delayedCall(1000, () => {
      if (this.catchUpOverlay) {
        this.catchUpOverlay.setVisible(false);
      }
    });
  }

  private showStatusMessage(message: string, color: number) {
    if (!this.statusIndicator) return;

    this.statusIndicator.setText(message);
    this.statusIndicator.setColor(`#${color.toString(16).padStart(6, '0')}`);
    this.statusIndicator.setVisible(true);

    this.time.delayedCall(3000, () => {
      if (this.statusIndicator) {
        this.statusIndicator.setVisible(false);
      }
    });
  }

  private updateStatusIndicator(status: GameManagerStatus) {
    const statusMap: Record<GameManagerStatus, { text: string; color: number }> = {
      [GameManagerStatus.DISCONNECTED]: { text: '🔴 Disconnected', color: 0xe74c3c },
      [GameManagerStatus.CONNECTING]: { text: '🟡 Connecting...', color: 0xf39c12 },
      [GameManagerStatus.IN_LOBBY]: { text: '🟢 In Lobby', color: 0x2ecc71 },
      [GameManagerStatus.PLAYING]: { text: '🟢 Playing', color: 0x2ecc71 },
      [GameManagerStatus.CATCHING_UP]: { text: '🔄 Catching Up', color: 0x3498db },
      [GameManagerStatus.PAUSED]: { text: '⏸️ Paused', color: 0xe67e22 },
      [GameManagerStatus.GAME_OVER]: { text: '🏁 Game Over', color: 0x9b59b6 },
    };

    const info = statusMap[status];
    if (info && this.phaseInfoText) {
      this.phaseInfoText.setText(`Status: ${info.text}`);
      this.phaseInfoText.setColor(`#${info.color.toString(16).padStart(6, '0')}`);
    }
  }

  private handleStatusChange(status: GameManagerStatus) {
    if (status === GameManagerStatus.PAUSED) {
      if (this.endTurnButton) {
        this.endTurnButton.setFillStyle(0x7f8c8d);
        this.endTurnButton.disableInteractive();
      }
    } else if (status === GameManagerStatus.PLAYING && this.currentState) {
      if (this.endTurnButton) {
        const shouldBeInteractive = this.isPlayerTurn && this.currentState.phase === GamePhase.MAIN;
        if (shouldBeInteractive) {
          this.endTurnButton.setFillStyle(0x27ae60);
          this.endTurnButton.setInteractive({ useHandCursor: true });
        }
      }
    }
  }

  update(_time: number, delta: number) {
    this.updateSmoothValues(delta);
    this.updateBufferingIndicator();
  }

  private updateSmoothValues(_delta: number) {
    if (!this.currentState) return;

    const playerState = this.currentState.players.get(this.playerId);
    const opponentState = this.currentState.players.get(this.opponentId);

    if (playerState) {
      const targetHealth = playerState.health.toNumber();
      const targetMana = playerState.mana.toNumber();

      this.smoothPlayerHealth = Phaser.Math.Linear(this.smoothPlayerHealth, targetHealth, SMOOTH_LERP);
      this.smoothPlayerMana = Phaser.Math.Linear(this.smoothPlayerMana, targetMana, SMOOTH_LERP);

      this.playerHealthText!.setText(`❤️ ${this.smoothPlayerHealth.toFixed(1)}/${playerState.maxHealth.toNumber()}`);
      this.playerManaText!.setText(`💎 ${this.smoothPlayerMana.toFixed(1)}/${playerState.maxMana.toNumber()}`);
    }

    if (opponentState) {
      const targetHealth = opponentState.health.toNumber();
      const targetMana = opponentState.mana.toNumber();

      this.smoothOpponentHealth = Phaser.Math.Linear(this.smoothOpponentHealth, targetHealth, SMOOTH_LERP);
      this.smoothOpponentMana = Phaser.Math.Linear(this.smoothOpponentMana, targetMana, SMOOTH_LERP);

      this.opponentHealthText!.setText(`❤️ ${this.smoothOpponentHealth.toFixed(1)}/${opponentState.maxHealth.toNumber()}`);
      this.opponentManaText!.setText(`💎 ${this.smoothOpponentMana.toFixed(1)}/${opponentState.maxMana.toNumber()}`);
    }
  }

  private updateBufferingIndicator() {
    const stats = this.gameManager.getBufferStats();
    if (stats && this.bufferingIndicator) {
      if (stats.isBuffering) {
        this.bufferingIndicator.setVisible(true);
        this.bufferingIndicator.setText(`⏳ Buffering... (${stats.bufferedFrames}/${stats.jitterBufferTarget})`);
      } else {
        this.bufferingIndicator.setVisible(false);
      }
    }
  }

  private updateState(state: BattleGameState, _isPrediction: boolean) {
    this.currentState = state;
    this.isPlayerTurn = state.currentTurnPlayerId === this.playerId;

    const playerState = state.players.get(this.playerId);
    const opponentState = state.players.get(this.opponentId);

    if (playerState) {
      this.updateHand(playerState.hand);
      this.updateField(playerState.field, true);
    }

    if (opponentState) {
      this.updateField(opponentState.field, false);
    }

    this.turnInfoText!.setText(`Turn: ${state.turnNumber}`);

    const status = this.gameManager.getStatus();
    if (status === GameManagerStatus.PLAYING) {
      this.phaseInfoText!.setText(`Phase: ${state.phase}`);
      this.phaseInfoText!.setColor('#ffeaa7');
    }

    if (this.isPlayerTurn && state.phase === GamePhase.MAIN && status === GameManagerStatus.PLAYING) {
      this.endTurnButton!.setFillStyle(0x27ae60);
      this.endTurnButton!.setInteractive({ useHandCursor: true });
    } else {
      this.endTurnButton!.setFillStyle(0x7f8c8d);
      this.endTurnButton!.disableInteractive();
    }

    this.updateDebug(state);
  }

  private updateRenderState(_renderState: RenderableState) {
  }

  private updateHand(hand: CardData[]) {
    const currentCardIds = new Set(hand.map(c => c.id));

    for (const [id, sprite] of this.playerHandSprites) {
      if (!currentCardIds.has(id)) {
        sprite.destroy();
        this.playerHandSprites.delete(id);
      }
    }

    const cardSpacing = 130;
    const startX = GAME_WIDTH / 2 - ((hand.length - 1) * cardSpacing) / 2;
    const y = GAME_HEIGHT - 220;

    hand.forEach((card, index) => {
      const x = startX + index * cardSpacing;
      let sprite = this.playerHandSprites.get(card.id);

      if (!sprite) {
        sprite = new CardSprite(this, x, y, card);
        this.add.existing(sprite);
        this.playerHandSprites.set(card.id, sprite);

        sprite.on('pointerdown', () => {
          if (this.isPlayerTurn && this.currentState?.phase === GamePhase.MAIN) {
            const playerState = this.currentState.players.get(this.playerId);
            if (playerState && playerState.mana.toNumber() >= card.cost) {
              this.playCard(card.id);
            }
          }
        });
      } else {
        this.tweens.add({
          targets: sprite,
          x: x,
          y: y,
          duration: 200,
          ease: 'Power2',
        });
      }
    });
  }

  private updateField(field: CardData[], isLocal: boolean) {
    const sprites = isLocal ? this.playerFieldSprites : this.opponentFieldSprites;
    const currentCardIds = new Set(field.map(c => c.id));

    for (const [id, sprite] of sprites) {
      if (!currentCardIds.has(id)) {
        sprite.playDeathAnimation(() => sprite.destroy());
        sprites.delete(id);
      }
    }

    const cardSpacing = 110;
    const startX = GAME_WIDTH / 2 - ((field.length - 1) * cardSpacing) / 2;
    const y = isLocal ? GAME_HEIGHT - 400 : 250;

    field.forEach((card, index) => {
      const x = startX + index * cardSpacing;
      let sprite = sprites.get(card.id);

      if (!sprite) {
        sprite = new CardSprite(this, x, y, card);
        sprite.setScale(0.85);
        this.add.existing(sprite);
        sprites.set(card.id, sprite);

        if (isLocal) {
          sprite.on('pointerdown', () => {
            if (this.isPlayerTurn && this.currentState?.phase === GamePhase.MAIN) {
              this.attackWithCard(card.id);
            }
          });
        }
      } else {
        this.tweens.add({
          targets: sprite,
          x: x,
          y: y,
          duration: 200,
          ease: 'Power2',
        });
      }
    });
  }

  private playCard(cardId: string) {
    const card = this.playerHandSprites.get(cardId);
    if (!card) return;

    const playerState = this.currentState?.players.get(this.playerId);
    if (!playerState || playerState.field.length >= 5) return;

    const targetY = GAME_HEIGHT - 400;
    const targetX = GAME_WIDTH / 2;

    card.playPlayAnimation(targetX, targetY, () => {
      this.gameManager.playCard(cardId);
    });
  }

  private attackWithCard(cardId: string) {
    const opponentState = this.currentState?.players.get(this.opponentId);
    if (!opponentState) return;

    if (opponentState.field.length > 0) {
      const firstTarget = opponentState.field[0];
      this.gameManager.attack(cardId, firstTarget.id);

      const attacker = this.playerFieldSprites.get(cardId);
      const target = this.opponentFieldSprites.get(firstTarget.id);
      if (attacker && target) {
        attacker.playAttackAnimation(target.x, target.y, () => {
          target.playDamageAnimation(() => {});
        });
      }
    } else {
      this.gameManager.attack(cardId, undefined, this.opponentId);
    }
  }

  private updateDebug(state: BattleGameState) {
    if (!this.debugText) return;

    const latency = this.gameManager.getLatency();
    const frame = this.gameManager.getCurrentFrame();
    const stats = this.gameManager.getBufferStats();
    const status = this.gameManager.getStatus();

    const lines = [
      `Frame: ${frame}`,
      `Latency: ${latency}ms`,
      `State Frame: ${state.frame}`,
      `Phase: ${state.phase}`,
      `Status: ${status}`,
    ];

    if (stats) {
      lines.push(
        `Buffer: ${stats.bufferedFrames}/${stats.jitterBufferTarget}`,
        `Prediction: +${stats.predictionDelta}`,
        `Smooth Delta: ${stats.smoothedFrameDelta.toFixed(0)}ms`,
        `${stats.isBuffering ? 'BUFFERING' : 'STREAMING'}`
      );
    }

    if (this.gameManager.isCatchingUp()) {
      const progress = this.gameManager.getCatchUpProgress();
      lines.push(`CATCHUP: ${progress.percentage.toFixed(1)}%`);
    }

    this.debugText.setText(lines);
  }

  private showGameOver(winnerId: string) {
    const isWinner = winnerId === this.playerId;
    const text = isWinner ? '🎉 Victory!' : '💀 Defeat';

    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0.8);

    this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, text, {
      fontSize: '64px',
      fontFamily: 'Arial',
      color: isWinner ? '#ffd700' : '#ff0000',
      stroke: '#000000',
      strokeThickness: 4,
    }).setOrigin(0.5);

    this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 80, 'Refresh to play again', {
      fontSize: '24px',
      fontFamily: 'Arial',
      color: '#ffffff',
    }).setOrigin(0.5);
  }

  private createDebugPanel() {
    this.debugPanel = this.add.container(20, 20);

    const bg = this.add.rectangle(0, 0, 260, 200, 0x000000, 0.7).setOrigin(0);
    this.debugPanel.add(bg);

    this.debugText = this.add.text(10, 10, '', {
      fontSize: '12px',
      fontFamily: 'monospace',
      color: '#00ff00',
    }).setOrigin(0);
    this.debugPanel.add(this.debugText);

    this.debugPanel.setDepth(998);
  }
}
