import { Fixed64, F } from '../core/Fixed64';

export enum CardType {
  ATTACK = 'attack',
  DEFENSE = 'defense',
  SPELL = 'spell',
  HEAL = 'heal',
}

export enum CardRarity {
  COMMON = 'common',
  RARE = 'rare',
  EPIC = 'epic',
  LEGENDARY = 'legendary',
}

export interface CardData {
  id: string;
  templateId: string;
  name: string;
  type: CardType;
  rarity: CardRarity;
  cost: number;
  attack: Fixed64;
  defense: Fixed64;
  effect?: string;
  description: string;
}

export interface CardTemplate {
  id: string;
  name: string;
  type: CardType;
  rarity: CardRarity;
  cost: number;
  baseAttack: number;
  baseDefense: number;
  effect?: string;
  description: string;
}

export const CARD_TEMPLATES: CardTemplate[] = [
  {
    id: 'warrior',
    name: '战士',
    type: CardType.ATTACK,
    rarity: CardRarity.COMMON,
    cost: 2,
    baseAttack: 3,
    baseDefense: 2,
    description: '基础攻击单位',
  },
  {
    id: 'archer',
    name: '弓箭手',
    type: CardType.ATTACK,
    rarity: CardRarity.COMMON,
    cost: 2,
    baseAttack: 4,
    baseDefense: 1,
    description: '高攻低防单位',
  },
  {
    id: 'guardian',
    name: '守卫',
    type: CardType.DEFENSE,
    rarity: CardRarity.COMMON,
    cost: 3,
    baseAttack: 1,
    baseDefense: 5,
    description: '高防御单位',
  },
  {
    id: 'mage',
    name: '法师',
    type: CardType.SPELL,
    rarity: CardRarity.RARE,
    cost: 4,
    baseAttack: 5,
    baseDefense: 2,
    effect: 'spell_damage',
    description: '造成法术伤害',
  },
  {
    id: 'healer',
    name: '治疗师',
    type: CardType.HEAL,
    rarity: CardRarity.RARE,
    cost: 3,
    baseAttack: 1,
    baseDefense: 3,
    effect: 'heal_ally',
    description: '治疗友方单位',
  },
  {
    id: 'berserker',
    name: '狂战士',
    type: CardType.ATTACK,
    rarity: CardRarity.EPIC,
    cost: 5,
    baseAttack: 7,
    baseDefense: 3,
    effect: 'double_strike',
    description: '强力攻击单位',
  },
  {
    id: 'dragon',
    name: '巨龙',
    type: CardType.ATTACK,
    rarity: CardRarity.LEGENDARY,
    cost: 8,
    baseAttack: 10,
    baseDefense: 8,
    effect: 'aoe_damage',
    description: '传说级单位',
  },
  {
    id: 'shield_bearer',
    name: '持盾者',
    type: CardType.DEFENSE,
    rarity: CardRarity.EPIC,
    cost: 4,
    baseAttack: 2,
    baseDefense: 8,
    effect: 'taunt',
    description: '嘲讽单位',
  },
];

let cardInstanceIdCounter = 0;

export function createCardFromTemplate(templateId: string): CardData | null {
  const template = CARD_TEMPLATES.find(t => t.id === templateId);
  if (!template) return null;

  cardInstanceIdCounter++;
  return {
    id: `card_${cardInstanceIdCounter}_${Date.now()}`,
    templateId: template.id,
    name: template.name,
    type: template.type,
    rarity: template.rarity,
    cost: template.cost,
    attack: F(template.baseAttack),
    defense: F(template.baseDefense),
    effect: template.effect,
    description: template.description,
  };
}

export function generateRandomDeck(size: number = 20): CardData[] {
  const deck: CardData[] = [];
  for (let i = 0; i < size; i++) {
    const template = CARD_TEMPLATES[Math.floor(Math.random() * CARD_TEMPLATES.length)];
    const card = createCardFromTemplate(template.id);
    if (card) {
      deck.push(card);
    }
  }
  return deck;
}
