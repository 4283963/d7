import Phaser from 'phaser';
import { GameManager } from './game/GameManager';
import { LobbyScene } from './scenes/LobbyScene';
import { BattleScene } from './scenes/BattleScene';

const SERVER_URL = 'http://localhost:3001';

const gameManager = new GameManager(SERVER_URL);

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  width: 1280,
  height: 720,
  parent: 'game-container',
  backgroundColor: '#1a1a2e',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [
    new LobbyScene(gameManager),
    new BattleScene(gameManager),
  ],
};

new Phaser.Game(config);

window.addEventListener('beforeunload', () => {
  gameManager.stop();
});
