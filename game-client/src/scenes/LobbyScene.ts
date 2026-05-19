import Phaser from 'phaser';
import { GameManager } from '../game/GameManager';

const GAME_WIDTH = 1280;
const GAME_HEIGHT = 720;

export class LobbyScene extends Phaser.Scene {
  private gameManager: GameManager;
  private roomIdInput: HTMLInputElement | null = null;
  private playerNameInput: HTMLInputElement | null = null;
  private statusText: Phaser.GameObjects.Text | null = null;
  private connecting: boolean = false;

  constructor(gameManager: GameManager) {
    super('LobbyScene');
    this.gameManager = gameManager;
  }

  create() {
    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x1a1a2e);

    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, 600, 500, 0x16213e)
      .setStrokeStyle(3, 0xe94560);

    this.add.text(GAME_WIDTH / 2, 150, '⚔️ Frame Sync Card Battle ⚔️', {
      fontSize: '36px',
      fontFamily: 'Arial',
      color: '#e94560',
      stroke: '#000000',
      strokeThickness: 3,
    }).setOrigin(0.5);

    this.add.text(GAME_WIDTH / 2 - 200, 230, 'Room ID:', {
      fontSize: '20px',
      fontFamily: 'Arial',
      color: '#ffffff',
    });

    this.roomIdInput = this.createInput(GAME_WIDTH / 2 + 50, 230, 200, 'room1');

    this.add.text(GAME_WIDTH / 2 - 200, 300, 'Player Name:', {
      fontSize: '20px',
      fontFamily: 'Arial',
      color: '#ffffff',
    });

    this.playerNameInput = this.createInput(GAME_WIDTH / 2 + 50, 300, 200, 'Player');

    this.statusText = this.add.text(GAME_WIDTH / 2, 400, '', {
      fontSize: '18px',
      fontFamily: 'Arial',
      color: '#ffeaa7',
    }).setOrigin(0.5);

    this.createJoinButton();

    this.add.text(GAME_WIDTH / 2, 520, 'Open two browsers to test multiplayer', {
      fontSize: '16px',
      fontFamily: 'Arial',
      color: '#95a5a6',
    }).setOrigin(0.5);

    this.add.text(GAME_WIDTH / 2, 550, 'Use same Room ID for both players', {
      fontSize: '14px',
      fontFamily: 'Arial',
      color: '#7f8c8d',
    }).setOrigin(0.5);
  }

  private createInput(x: number, y: number, width: number, defaultValue: string): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = defaultValue;
    input.style.position = 'absolute';
    input.style.left = `${x}px`;
    input.style.top = `${y}px`;
    input.style.width = `${width}px`;
    input.style.height = '35px';
    input.style.fontSize = '18px';
    input.style.padding = '5px 10px';
    input.style.border = '2px solid #e94560';
    input.style.borderRadius = '5px';
    input.style.backgroundColor = '#0f3460';
    input.style.color = '#ffffff';
    input.style.fontFamily = 'Arial';
    input.style.transform = 'translate(-50%, -50%)';
    this.game.canvas.parentElement!.appendChild(input);
    return input;
  }

  private createJoinButton() {
    const button = this.add.rectangle(GAME_WIDTH / 2, 460, 200, 60, 0xe94560)
      .setStrokeStyle(2, 0xff6b81)
      .setInteractive({ useHandCursor: true });

    this.add.text(GAME_WIDTH / 2, 460, 'Join Battle', {
      fontSize: '24px',
      fontFamily: 'Arial',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 1,
    }).setOrigin(0.5);

    button.on('pointerover', () => {
      button.setFillStyle(0xff6b81);
    });

    button.on('pointerout', () => {
      button.setFillStyle(0xe94560);
    });

    button.on('pointerdown', () => {
      this.joinGame();
    });
  }

  private async joinGame() {
    if (this.connecting) return;

    const roomId = this.roomIdInput?.value || 'room1';
    const playerName = this.playerNameInput?.value || 'Player';

    if (!roomId || !playerName) {
      this.statusText!.setText('Please enter Room ID and Player Name');
      this.statusText!.setColor('#ff6b6b');
      return;
    }

    this.connecting = true;
    this.statusText!.setText('Connecting to server...');
    this.statusText!.setColor('#ffeaa7');

    try {
      const connected = await this.gameManager.connect();
      if (!connected) {
        throw new Error('Failed to connect to server');
      }

      this.statusText!.setText('Joining room...');

      const joined = await this.gameManager.joinRoom(roomId, playerName);
      if (!joined) {
        throw new Error('Failed to join room');
      }

      this.statusText!.setText('Waiting for opponent...');
      this.statusText!.setColor('#2ecc71');

      this.gameManager.onGameStart(() => {
        this.cleanupInputs();
        this.scene.start('BattleScene');
      });

    } catch (e) {
      console.error('Join failed:', e);
      this.statusText!.setText(`Error: ${e instanceof Error ? e.message : 'Unknown error'}`);
      this.statusText!.setColor('#ff6b6b');
      this.connecting = false;
    }
  }

  private cleanupInputs() {
    if (this.roomIdInput) {
      this.roomIdInput.remove();
    }
    if (this.playerNameInput) {
      this.playerNameInput.remove();
    }
  }
}
