import { HERO_ROSTER, HeroId } from '../../../shared/protocol';

export interface HeroPortraitTheme {
  id: HeroId;
  url: string;
  comedyFxClass:
    | 'fx-garrik'
    | 'fx-vaelen'
    | 'fx-lyra'
    | 'fx-mirella'
    | 'fx-bedpania'
    | 'fx-sneaksworth'
    | 'fx-barnaby'
    | 'fx-reginald';
  badgeTone:
    | 'crimson-brass'
    | 'ember-orange'
    | 'moss-emerald'
    | 'frost-blue'
    | 'triage-teal'
    | 'shadow-violet'
    | 'necrotic-emerald'
    | 'luggage-gold';
  shiverOnSelect: boolean;
}

const PORTRAIT_THEMES: Record<HeroId, HeroPortraitTheme> = {
  garrik: {
    id: 'garrik',
    url: HERO_ROSTER.garrik.portraitPath,
    comedyFxClass: 'fx-garrik',
    badgeTone: 'crimson-brass',
    shiverOnSelect: false,
  },
  vaelen: {
    id: 'vaelen',
    url: HERO_ROSTER.vaelen.portraitPath,
    comedyFxClass: 'fx-vaelen',
    badgeTone: 'ember-orange',
    shiverOnSelect: false,
  },
  lyra: {
    id: 'lyra',
    url: HERO_ROSTER.lyra.portraitPath,
    comedyFxClass: 'fx-lyra',
    badgeTone: 'moss-emerald',
    shiverOnSelect: false,
  },
  mirella: {
    id: 'mirella',
    url: HERO_ROSTER.mirella.portraitPath,
    comedyFxClass: 'fx-mirella',
    badgeTone: 'frost-blue',
    shiverOnSelect: true,
  },
  bedpania: {
    id: 'bedpania',
    url: HERO_ROSTER.bedpania.portraitPath,
    comedyFxClass: 'fx-bedpania',
    badgeTone: 'triage-teal',
    shiverOnSelect: false,
  },
  sneaksworth: {
    id: 'sneaksworth',
    url: HERO_ROSTER.sneaksworth.portraitPath,
    comedyFxClass: 'fx-sneaksworth',
    badgeTone: 'shadow-violet',
    shiverOnSelect: false,
  },
  barnaby: {
    id: 'barnaby',
    url: HERO_ROSTER.barnaby.portraitPath,
    comedyFxClass: 'fx-barnaby',
    badgeTone: 'necrotic-emerald',
    shiverOnSelect: false,
  },
  reginald: {
    id: 'reginald',
    url: HERO_ROSTER.reginald.portraitPath,
    comedyFxClass: 'fx-reginald',
    badgeTone: 'luggage-gold',
    shiverOnSelect: false,
  },
};

export const VICTORIAN_PORTRAIT_FRAME_CLASS = 'victorian-portrait-frame';

export function getVictorianFrameClass(extraClass?: string): string {
  return extraClass
    ? `${VICTORIAN_PORTRAIT_FRAME_CLASS} ${extraClass}`
    : VICTORIAN_PORTRAIT_FRAME_CLASS;
}

class HeroPortraitCache {
  private readonly images = new Map<HeroId, HTMLImageElement>();
  private readonly readyFlags = new Map<HeroId, boolean>();
  private preloadStarted = false;

  public preloadAll(): Promise<void> {
    if (typeof Image === 'undefined') {
      return Promise.resolve();
    }
    if (this.preloadStarted) {
      return Promise.resolve();
    }
    this.preloadStarted = true;

    const heroes: HeroId[] = [
      'garrik',
      'vaelen',
      'lyra',
      'mirella',
      'bedpania',
      'sneaksworth',
      'barnaby',
      'reginald',
    ];
    const landmarkUrls = [
      '/landmarks/moonwell_cloister.webp',
      '/landmarks/barrow_iron_kings.webp',
      '/landmarks/frostpeak_spire.webp',
      '/landmarks/sunken_empire.webp',
    ];
    for (const lUrl of landmarkUrls) {
      const lImg = new Image();
      lImg.decoding = 'async';
      lImg.src = lUrl;
    }
    const tasks = heroes.map((heroId) => {
      const url = this.getUrl(heroId);
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      this.images.set(heroId, img);
      this.readyFlags.set(heroId, false);

      return new Promise<void>((resolve) => {
        const markReady = () => {
          this.readyFlags.set(heroId, true);
          resolve();
        };
        if (img.complete && img.naturalWidth > 0) {
          markReady();
          return;
        }
        img.onload = () => {
          if (typeof img.decode === 'function') {
            img.decode().then(markReady).catch(markReady);
          } else {
            markReady();
          }
        };
        img.onerror = () => resolve();
      });
    });

    return Promise.all(tasks).then(() => undefined);
  }

  public getUrl(heroId: HeroId): string {
    return (HERO_ROSTER[heroId] || HERO_ROSTER.garrik).portraitPath;
  }

  public getTheme(heroId: HeroId): HeroPortraitTheme {
    return PORTRAIT_THEMES[heroId] || PORTRAIT_THEMES.garrik;
  }

  public isReady(heroId: HeroId): boolean {
    return this.readyFlags.get(heroId) ?? false;
  }

  public getCachedImage(heroId: HeroId): HTMLImageElement | undefined {
    return this.images.get(heroId);
  }
}

export const PortraitCache = new HeroPortraitCache();
