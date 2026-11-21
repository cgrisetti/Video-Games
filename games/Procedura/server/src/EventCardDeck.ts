import { EventCardData, EventCardType } from '../../shared/protocol.js';

interface CardTemplate {
  kind: EventCardType;
  name: string;
  subtitle: string;
  description: string;
  accentColor: string;
}

const CARD_TEMPLATES: CardTemplate[] = [
  {
    kind: 'ambush',
    name: 'Ambush!',
    subtitle: 'Zombies!!! Gotcha Card',
    description: 'Summons 3 frenzied Goblins near your leading rival (or nearest frontier) to ambush them!',
    accentColor: '#d93829',
  },
  {
    kind: 'barricade',
    name: 'Chokepoint Barricade',
    subtitle: 'Tactical Obstruction',
    description: 'Erects an Ironwood Barricade at your position for 18s, blocking mobs and rival heroes.',
    accentColor: '#b87d3b',
  },
  {
    kind: 'second_wind',
    name: 'Second Wind',
    subtitle: 'Heroic Resurgence',
    description: 'Instantly restores 65% of your Max HP and grants a 5s protective Aegis Shield.',
    accentColor: '#3f9c4b',
  },
  {
    kind: 'greed',
    name: 'Greed’s Tithe',
    subtitle: 'Rival Disruption',
    description: 'Siphons unbanked Gold from a rival (+35 Gold total) and empowers weapon damage for 8s.',
    accentColor: '#e6a82e',
  },
  {
    kind: 'haste_banner',
    name: 'Banner of Haste',
    subtitle: 'Expedition Surge',
    description: 'Grants +40% Movement Speed and accelerated attack cadence for 12 seconds.',
    accentColor: '#2ea89c',
  },
  {
    kind: 'thunder_scroll',
    name: 'Scroll of Thunder',
    subtitle: 'Arcane Cataclysm',
    description: 'Calls down chain lightning on all foes within 8.5 units for 95 Damage and a 2.2s Stun.',
    accentColor: '#9b51e0',
  },
];

export class EventCardDeck {
  private static cardCounter = 1;

  public static drawCard(): EventCardData {
    const tpl = CARD_TEMPLATES[(this.cardCounter - 1) % CARD_TEMPLATES.length];
    this.cardCounter++;
    return {
      id: `card_${this.cardCounter}_${Date.now()}`,
      kind: tpl.kind,
      name: tpl.name,
      subtitle: tpl.subtitle,
      description: tpl.description,
      accentColor: tpl.accentColor,
    };
  }
}
