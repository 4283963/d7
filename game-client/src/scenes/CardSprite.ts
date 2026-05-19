import Phaser from 'phaser';
import { CardData, CardType, CardRarity } from '../game/CardData';

const CARD_WIDTH = 120;
const CARD_HEIGHT = 168;

const RARITY_COLORS: Record<CardRarity, number> = {
  [CardRarity.COMMON]: 0x9e9e9e,
  [CardRarity.RARE]: 0x2196f3,
  [CardRarity.EPIC]: 0x9c27b0,
  [CardRarity.LEGENDARY]: 0xff9800,
};

const TYPE_ICONS: Record<CardType, string> = {
  [CardType.ATTACK]: '⚔️',
  [CardType.DEFENSE]: '🛡️',
  [CardType.SPELL]: '✨',
  [CardType.HEAL]: '💚',
};

export class CardSprite extends Phaser.GameObjects.Container {
  private cardData: CardData;
  private background: Phaser.GameObjects.Rectangle;
  private border: Phaser.GameObjects.Rectangle;
  private nameText: Phaser.GameObjects.Text;
  private costText: Phaser.GameObjects.Text;
  private attackText: Phaser.GameObjects.Text;
  private defenseText: Phaser.GameObjects.Text;
  private typeIcon: Phaser.GameObjects.Text;
  private originalX: number = 0;
  private originalY: number = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, card: CardData) {
    super(scene, x, y);
    this.cardData = card;

    const borderColor = RARITY_COLORS[card.rarity] || 0x9e9e9e;
    this.border = scene.add.rectangle(0, 0, CARD_WIDTH + 4, CARD_HEIGHT + 4, borderColor);
    this.border.setStrokeStyle(2, borderColor);
    this.add(this.border);

    this.background = scene.add.rectangle(0, 0, CARD_WIDTH, CARD_HEIGHT, 0x2c3e50);
    this.background.setStrokeStyle(2, 0x34495e);
    this.add(this.background);

    this.costText = scene.add.text(-CARD_WIDTH / 2 + 12, -CARD_HEIGHT / 2 + 12, card.cost.toString(), {
      fontSize: '20px',
      fontFamily: 'Arial',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 2,
    });
    this.costText.setOrigin(0.5);
    this.add(this.costText);

    const costBg = scene.add.circle(-CARD_WIDTH / 2 + 12, -CARD_HEIGHT / 2 + 12, 14, 0x3498db);
    costBg.setStrokeStyle(2, 0x2980b9);
    this.addAt(costBg, 0);

    this.nameText = scene.add.text(0, -CARD_HEIGHT / 2 + 40, card.name, {
      fontSize: '16px',
      fontFamily: 'Arial',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 1,
    });
    this.nameText.setOrigin(0.5);
    this.add(this.nameText);

    this.typeIcon = scene.add.text(0, 0, TYPE_ICONS[card.type] || '❓', {
      fontSize: '36px',
    });
    this.typeIcon.setOrigin(0.5);
    this.add(this.typeIcon);

    this.attackText = scene.add.text(-CARD_WIDTH / 2 + 20, CARD_HEIGHT / 2 - 20, card.attack.toNumber().toString(), {
      fontSize: '20px',
      fontFamily: 'Arial',
      color: '#e74c3c',
      stroke: '#000000',
      strokeThickness: 2,
    });
    this.attackText.setOrigin(0.5);
    this.add(this.attackText);

    this.defenseText = scene.add.text(CARD_WIDTH / 2 - 20, CARD_HEIGHT / 2 - 20, card.defense.toNumber().toString(), {
      fontSize: '20px',
      fontFamily: 'Arial',
      color: '#2ecc71',
      stroke: '#000000',
      strokeThickness: 2,
    });
    this.defenseText.setOrigin(0.5);
    this.add(this.defenseText);

    this.setSize(CARD_WIDTH, CARD_HEIGHT);
    this.setInteractive({ useHandCursor: true });
  }

  getCardData(): CardData {
    return this.cardData;
  }

  setSelectable(selectable: boolean) {
    if (selectable) {
      this.setInteractive({ useHandCursor: true });
      this.on('pointerover', this.onPointerOver, this);
      this.on('pointerout', this.onPointerOut, this);
    } else {
      this.disableInteractive();
      this.off('pointerover', this.onPointerOver, this);
      this.off('pointerout', this.onPointerOut, this);
    }
  }

  private onPointerOver() {
    this.scene.tweens.add({
      targets: this,
      scale: 1.1,
      duration: 150,
      ease: 'Power2',
    });
    this.bringToTop(this);
  }

  private onPointerOut() {
    this.scene.tweens.add({
      targets: this,
      scale: 1,
      duration: 150,
      ease: 'Power2',
    });
  }

  enableDrag() {
    this.setInteractive({ draggable: true, useHandCursor: true });

    this.on('dragstart', (_pointer: Phaser.Input.Pointer) => {
      this.originalX = this.x;
      this.originalY = this.y;
      this.bringToTop(this);
      this.scene.tweens.add({
        targets: this,
        scale: 1.2,
        duration: 100,
      });
    });

    this.on('drag', (_pointer: Phaser.Input.Pointer, dragX: number, dragY: number) => {
      this.x = dragX;
      this.y = dragY;
    });

    this.on('dragend', (_pointer: Phaser.Input.Pointer) => {
      this.scene.tweens.add({
        targets: this,
        scale: 1,
        x: this.originalX,
        y: this.originalY,
        duration: 200,
        ease: 'Power2',
      });
    });
  }

  playAttackAnimation(targetX: number, targetY: number, onComplete: () => void) {
    this.scene.tweens.add({
      targets: this,
      x: targetX,
      y: targetY,
      duration: 300,
      ease: 'Power2',
      yoyo: true,
      hold: 100,
      onComplete: () => {
        onComplete();
      },
    });
  }

  playDamageAnimation(onComplete: () => void) {
    this.scene.tweens.add({
      targets: this,
      alpha: 0.5,
      duration: 100,
      yoyo: true,
      repeat: 3,
      onComplete: () => {
        onComplete();
      },
    });
  }

  playDeathAnimation(onComplete: () => void) {
    this.scene.tweens.add({
      targets: this,
      alpha: 0,
      scale: 0.5,
      angle: 90,
      duration: 500,
      ease: 'Power2',
      onComplete: () => {
        onComplete();
      },
    });
  }

  playPlayAnimation(targetX: number, targetY: number, onComplete: () => void) {
    this.scene.tweens.add({
      targets: this,
      x: targetX,
      y: targetY,
      scale: 0.9,
      duration: 300,
      ease: 'Back.out',
      onComplete: () => {
        onComplete();
      },
    });
  }
}
