import * as THREE from 'three';
import { io, Socket } from 'socket.io-client';
import {
  CombatFloatingEvent,
  DeckThemeId,
  HERO_ROSTER,
  HeroId,
  OpenExitSlot,
  PlayerState,
  TILE_WORLD_SIZE,
  UPGRADE_COSTS,
  UpgradeType,
  WorldSnapshot,
} from '../../shared/protocol';
import { SoundEffects } from './audio/SoundEffects';
import { InputManager } from './input/InputManager';
import { DungeonScene } from './scene/DungeonScene';
import { DeckVoteOverlay } from './ui/DeckVoteOverlay';
import { TilePlacementOverlay } from './ui/TilePlacementOverlay';

class GameClient {
  private socket: Socket;
  private dungeonScene: DungeonScene;
  private inputManager: InputManager;
  private deckVoteOverlay: DeckVoteOverlay;
  private tilePlacementOverlay: TilePlacementOverlay;

  private localPlayerId: string | null = null;
  private latestSnapshot: WorldSnapshot | null = null;
  private lastBannerId: string | null = null;
  private lastCountdownInt = -1;
  private currentRoomCode = 'ABYS';

  // Input tracking
  private keysPressed: Set<string> = new Set();
  private mouseDownLeft = false;
  private mouseDownRight = false;
  private latestGamepadAim: { aimAngle: number; aimWorldX: number; aimWorldZ: number } | null =
    null;

  // UI Elements
  private lobbyOverlay = document.getElementById('lobby-overlay')!;
  private hudOverlay = document.getElementById('hud-overlay')!;
  private scoreboardOverlay = document.getElementById('scoreboard-overlay')!;
  private worldCountdownOverlay = document.getElementById('world-countdown-overlay')!;
  private worldCountdownDeck = document.getElementById('world-countdown-deck')!;
  private worldCountdownNumber = document.getElementById('world-countdown-number')!;
  private worldCountdownSub = document.getElementById('world-countdown-sub')!;
  private floatingLayer = document.getElementById('floating-combat-layer')!;

  private lobbyRoomCode = document.getElementById('lobby-room-code')!;
  private hudRoomCode = document.getElementById('hud-room-code')!;
  private postRoomCode = document.getElementById('post-room-code')!;
  private btnCopyRoomLink = document.getElementById('btn-copy-room-link') as HTMLButtonElement;
  private btnCreateRoom = document.getElementById('btn-create-room') as HTMLButtonElement;
  private joinRoomInput = document.getElementById('join-room-input') as HTMLInputElement;
  private btnJoinRoom = document.getElementById('btn-join-room') as HTMLButtonElement;

  private heroNameInput = document.getElementById('hero-name-input') as HTMLInputElement;
  private classCardsContainer = document.getElementById('class-cards-container')!;
  private heroSpotlightPanel = document.getElementById('hero-spotlight-panel')!;
  private partySlotsContainer = document.getElementById('party-slots-container')!;
  private partyCountLabel = document.getElementById('party-count-label')!;
  private connectionIndicator = document.getElementById('connection-indicator')!;
  private btnReadyToggle = document.getElementById('btn-ready-toggle') as HTMLButtonElement;
  private btnAddBot = document.getElementById('btn-add-bot') as HTMLButtonElement;
  private btnClearBots = document.getElementById('btn-clear-bots') as HTMLButtonElement;
  private btnReturnLobby = document.getElementById('btn-return-lobby') as HTMLButtonElement;
  private btnTriggerBoss = document.getElementById('btn-trigger-boss') as HTMLButtonElement;
  private btnTriggerZeppelin = document.getElementById('btn-trigger-zeppelin') as HTMLButtonElement;
  private btnPlayAgain = document.getElementById('btn-play-again') as HTMLButtonElement;
  private countdownBanner = document.getElementById('countdown-banner')!;

  // In-game HUD elements
  private hudTileName = document.getElementById('hud-tile-name')!;
  private hudCoords = document.getElementById('hud-coords')!;
  private hudTimer = document.getElementById('hud-timer')!;
  private hudPartyRoster = document.getElementById('hud-party-roster')!;
  private btnOpenChest = document.getElementById('btn-open-chest') as HTMLButtonElement;
  private legacyTileDraftPanel = document.getElementById('tile-draft-panel')!;

  // Telegraph & Boss / Zeppelin bars
  private bossBarContainer = document.getElementById('boss-bar-container')!;
  private bossNameLabel = document.getElementById('boss-name-label')!;
  private bossHpLabel = document.getElementById('boss-hp-label')!;
  private bossBarFill = document.getElementById('boss-bar-fill')!;
  private zeppelinBarContainer = document.getElementById('zeppelin-bar-container')!;
  private zeppelinTimerLabel = document.getElementById('zeppelin-timer-label')!;
  private zeppelinCompassLabel = document.getElementById('zeppelin-compass-label')!;
  private eventBannerBox = document.getElementById('event-banner-box')!;
  private eventBannerTitle = document.getElementById('event-banner-title')!;
  private eventBannerSub = document.getElementById('event-banner-sub')!;

  // Fountain Upgrade Shrine Panel
  private fountainUpgradePanel = document.getElementById('fountain-upgrade-panel')!;
  private upgDamageTier = document.getElementById('upg-damage-tier')!;
  private upgHpTier = document.getElementById('upg-hp-tier')!;
  private upgSpeedTier = document.getElementById('upg-speed-tier')!;
  private btnUpgDamage = document.getElementById('btn-upg-damage') as HTMLButtonElement;
  private btnUpgHp = document.getElementById('btn-upg-hp') as HTMLButtonElement;
  private btnUpgSpeed = document.getElementById('btn-upg-speed') as HTMLButtonElement;

  // Self Hero Vitals, Talent Banner, 4-Button Skillbar & Cards
  private hudSelfName = document.getElementById('hud-self-name')!;
  private hudSelfLevel = document.getElementById('hud-self-level')!;
  private hudSelfHpFill = document.getElementById('hud-self-hp-fill')!;
  private hudSelfXpFill = document.getElementById('hud-self-xp-fill')!;
  private hudSelfGold = document.getElementById('hud-self-gold')!;
  private hudSelfScore = document.getElementById('hud-self-score')!;
  private hudSelfDmg = document.getElementById('hud-self-dmg')!;
  private hudSelfBuffs = document.getElementById('hud-self-buffs')!;
  private talentBannerContainer = document.getElementById('talent-banner-container')!;
  private mobaSkillbarContainer = document.getElementById('moba-skillbar-container')!;
  private hudCardsDock = document.getElementById('hud-cards-dock')!;
  private superlativesContainer = document.getElementById('superlatives-container')!;
  private scoreboardTbody = document.getElementById('scoreboard-tbody')!;

  private selectedClass: HeroId = 'garrik';
  private isReady = false;
  private lastFrameTime = performance.now();

  constructor() {
    this.currentRoomCode = this.extractRoomCodeFromUrl();
    this.syncUrlToRoomCode(this.currentRoomCode);

    const container = document.getElementById('game-canvas-container')!;
    this.dungeonScene = new DungeonScene(container);
    this.inputManager = new InputManager();

    this.deckVoteOverlay = new DeckVoteOverlay({
      onVote: (deckId: DeckThemeId, lock: boolean) => {
        if (lock) SoundEffects.playChestOpen();
        this.socket.emit('cast_deck_vote', { deckId, lock });
      },
      onBackToLobby: () => {
        this.socket.emit('reset_lobby');
      },
    });

    this.tilePlacementOverlay = new TilePlacementOverlay({
      onSelectCard: (optionIndex: number) => {
        this.socket.emit('select_draft_option', { optionIndex });
      },
      onRotate: (delta: 1 | -1) => {
        this.socket.emit('rotate_draft', { delta });
      },
      onPlaceTile: (gridX: number, gridZ: number, rotation: number) => {
        SoundEffects.playTilePlaced();
        this.socket.emit('place_tile', { gridX, gridZ, rotation });
      },
      onAiAssistOrSkip: () => {
        SoundEffects.playTilePlaced();
        this.socket.emit('opening_draft_ai_assist');
      },
    });

    this.dungeonScene.onFrontierTileClicked = (slot: OpenExitSlot) => {
      const me = this.getLocalPlayer();
      if (!me || !me.pendingDraft) return;
      SoundEffects.playTilePlaced();
      this.socket.emit('place_tile', {
        gridX: slot.gridX,
        gridZ: slot.gridZ,
        rotation: me.pendingDraft.rotation,
      });
    };

    const serverUrl =
      window.location.port === '5173'
        ? `http://${window.location.hostname || 'localhost'}:3001`
        : window.location.origin;
    this.socket = io(serverUrl, {
      transports: ['websocket', 'polling'],
      query: { room: this.currentRoomCode },
    });

    this.initClassCards();
    this.bindUIEvents();
    this.bindInputEvents();
    this.bindSocketEvents();

    requestAnimationFrame((now) => this.animate(now));
  }

  private extractRoomCodeFromUrl(): string {
    const match = window.location.pathname.match(/\/room\/([A-Za-z0-9]{4})/);
    if (match && match[1]) {
      return match[1].toUpperCase();
    }
    const params = new URLSearchParams(window.location.search);
    const qRoom = params.get('room');
    if (qRoom && qRoom.trim().length > 0) {
      return qRoom.trim().toUpperCase().slice(0, 4);
    }
    return 'ABYS';
  }

  private syncUrlToRoomCode(code: string): void {
    this.currentRoomCode = code.toUpperCase();
    this.lobbyRoomCode.textContent = this.currentRoomCode;
    this.hudRoomCode.textContent = this.currentRoomCode;
    this.postRoomCode.textContent = this.currentRoomCode;

    const targetPath = `/room/${this.currentRoomCode}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState({}, '', targetPath);
    }
  }

  private generateRandomRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  }

  private getLocalPlayer(): PlayerState | undefined {
    if (!this.latestSnapshot || !this.localPlayerId) return undefined;
    return this.latestSnapshot.players.find((p) => p.id === this.localPlayerId);
  }

  private isPlacementOverlayActive(): boolean {
    return this.tilePlacementOverlay.isActive(this.latestSnapshot, this.localPlayerId);
  }

  private isCombatPhaseActive(): boolean {
    if (!this.latestSnapshot) return false;
    const p = this.latestSnapshot.phase;
    return p === 'playing' || p === 'miniboss' || p === 'extraction';
  }

  private getHeroSvgCrest(heroId: HeroId, color: string): string {
    if (heroId === 'garrik') {
      return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L4 5v6c0 5.5 3.8 10.7 8 12 4.2-1.3 8-6.5 8-12V5l-8-3z"/><path d="M12 8v8M9 11h6"/></svg>`;
    }
    if (heroId === 'vaelen') {
      return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2c.5 3.5-2 5.5-2 8.5a4 4 0 0 0 8 0c0-2.5-1.5-4.5-2.5-6 0 2-1.5 3-2.5 2.5"/><path d="M8.5 14.5A4.5 4.5 0 0 0 12 22a5 5 0 0 0 5-5c0-2-1-3.5-2-4.5"/></svg>`;
    }
    if (heroId === 'lyra') {
      return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20L20 4"/><path d="M14 4h6v6"/><path d="M5 11a10 10 0 0 0 8 8"/></svg>`;
    }
    return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9L4.9 19.1"/></svg>`;
  }

  private initClassCards(): void {
    this.classCardsContainer.innerHTML = '';
    const heroes: HeroId[] = ['garrik', 'vaelen', 'lyra', 'mirella'];
    const shortRoles: Record<HeroId, string> = {
      garrik: 'Vanguard',
      vaelen: 'Ash-Mage',
      lyra: 'Ranger',
      mirella: 'Frostbinder',
    };

    for (const heroId of heroes) {
      const meta = HERO_ROSTER[heroId];
      const card = document.createElement('div');
      card.className = `class-card ${heroId === this.selectedClass ? 'selected' : ''}`;
      card.dataset.classId = heroId;
      card.style.setProperty('--hero-accent', meta.accentColor);
      card.innerHTML = `
        <div class="hero-crest-icon" style="border-color: ${meta.accentColor}55; background: ${meta.accentColor}16;">
          ${this.getHeroSvgCrest(heroId, meta.accentColor)}
        </div>
        <div class="class-name">${meta.name}</div>
        <div class="class-role-tag" style="color: ${meta.accentColor};">${shortRoles[heroId]}</div>
      `;

      card.addEventListener('click', () => {
        this.selectedClass = heroId;
        this.updateClassCardSelection();
        this.socket.emit('lobby_update', { heroClass: heroId });
      });

      this.classCardsContainer.appendChild(card);
    }

    this.renderHeroSpotlight();
  }

  private renderHeroSpotlight(): void {
    const meta = HERO_ROSTER[this.selectedClass] || HERO_ROSTER.garrik;
    const hpPct = Math.round((meta.maxHp / 195) * 100);
    const spdPct = Math.round((meta.moveSpeed / 9.5) * 100);
    const dmgPct = Math.round((meta.baseDamage / 42) * 100);

    this.heroSpotlightPanel.style.borderColor = `${meta.accentColor}66`;
    this.heroSpotlightPanel.innerHTML = `
      <div class="spotlight-top">
        <div>
          <div style="display: flex; align-items: center; gap: 10px;">
            <h2 class="spotlight-hero-name">${meta.name}</h2>
            <span class="class-role-tag" style="color: ${meta.accentColor}; border: 1px solid ${meta.accentColor}55;">
              ${meta.role}
            </span>
          </div>
          <div class="spotlight-hero-title">${meta.epithet} &bull; ${meta.title}</div>
          <p class="spotlight-desc">${meta.description}</p>
        </div>

        <div class="spotlight-stats">
          <div class="stat-bar-row">
            <div class="stat-bar-meta"><span>Vitality</span><span>${meta.maxHp} HP</span></div>
            <div class="stat-bar-track"><div class="stat-bar-fill" style="width: ${hpPct}%; background: #e05246;"></div></div>
          </div>
          <div class="stat-bar-row">
            <div class="stat-bar-meta"><span>Mobility</span><span>${meta.moveSpeed}</span></div>
            <div class="stat-bar-track"><div class="stat-bar-fill" style="width: ${spdPct}%; background: #4ade80;"></div></div>
          </div>
          <div class="stat-bar-row">
            <div class="stat-bar-meta"><span>Power</span><span>${meta.baseDamage} Base</span></div>
            <div class="stat-bar-track"><div class="stat-bar-fill" style="width: ${dmgPct}%; background: #f59e0b;"></div></div>
          </div>
        </div>
      </div>

      <div class="spotlight-passive" style="border-left-color: ${meta.accentColor};">
        <strong style="color: #fde047;">Passive &bull; ${meta.passiveName}:</strong> ${meta.passiveDesc}
      </div>

      <div class="spotlight-kit-grid">
        <div class="kit-item">
          <div class="kit-item-header">
            <span class="kit-keycap">LMB / RT</span>
            <span class="kit-name">${meta.abilities.lmb.name}</span>
          </div>
          <div class="kit-desc">${meta.abilities.lmb.description}</div>
        </div>
        <div class="kit-item">
          <div class="kit-item-header">
            <span class="kit-keycap">Q / LB</span>
            <span class="kit-name">${meta.abilities.q.name}</span>
          </div>
          <div class="kit-desc">${meta.abilities.q.description}</div>
        </div>
        <div class="kit-item">
          <div class="kit-item-header">
            <span class="kit-keycap">${meta.id === 'garrik' ? 'W / E / RB' : 'E / RB'}</span>
            <span class="kit-name">${meta.abilities.e.name}</span>
          </div>
          <div class="kit-desc">${meta.abilities.e.description}</div>
        </div>
        <div class="kit-item" style="border-color: rgba(253, 224, 71, 0.32);">
          <div class="kit-item-header">
            <span class="kit-keycap" style="background: rgba(220, 38, 38, 0.25); border-color: #f87171; color: #fecaca;">${meta.id === 'garrik' ? 'R / LT • ULT' : 'R / LT • Lv.5'}</span>
            <span class="kit-name">${meta.abilities.r.name}</span>
          </div>
          <div class="kit-desc">${meta.abilities.r.description}</div>
        </div>
      </div>
    `;
  }

  private updateClassCardSelection(): void {
    const cards = this.classCardsContainer.querySelectorAll('.class-card');
    cards.forEach((el) => {
      const htmlEl = el as HTMLElement;
      htmlEl.classList.toggle('selected', htmlEl.dataset.classId === this.selectedClass);
    });
    this.renderHeroSpotlight();
  }

  private bindUIEvents(): void {
    this.btnCreateRoom.addEventListener('click', () => {
      const newCode = this.generateRandomRoomCode();
      this.syncUrlToRoomCode(newCode);
      this.socket.emit('join_room', { roomCode: newCode });
    });

    this.btnJoinRoom.addEventListener('click', () => {
      const code = this.joinRoomInput.value.trim().toUpperCase();
      if (code.length >= 2) {
        this.syncUrlToRoomCode(code);
        this.socket.emit('join_room', { roomCode: code });
      }
    });

    this.btnCopyRoomLink.addEventListener('click', () => {
      const url = `${window.location.origin}/room/${this.currentRoomCode}`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).catch(() => {});
      }
      this.btnCopyRoomLink.textContent = 'Copied Link!';
      setTimeout(() => {
        this.btnCopyRoomLink.textContent = 'Copy Link';
      }, 1800);
    });

    this.heroNameInput.addEventListener('input', () => {
      this.socket.emit('lobby_update', { name: this.heroNameInput.value });
    });

    this.btnReadyToggle.addEventListener('click', () => {
      this.isReady = !this.isReady;
      this.socket.emit('lobby_update', {
        name: this.heroNameInput.value || undefined,
        heroClass: this.selectedClass,
        ready: this.isReady,
      });
    });

    this.btnAddBot.addEventListener('click', () => {
      this.socket.emit('lobby_add_bot');
    });

    this.btnClearBots.addEventListener('click', () => {
      this.socket.emit('lobby_clear_bots');
    });

    this.btnReturnLobby.addEventListener('click', () => {
      this.socket.emit('reset_lobby');
    });

    this.btnPlayAgain.addEventListener('click', () => {
      this.socket.emit('reset_lobby');
    });

    this.btnTriggerBoss.addEventListener('click', () => {
      this.socket.emit('director_trigger', { kind: 'miniboss' });
    });

    this.btnTriggerZeppelin.addEventListener('click', () => {
      this.socket.emit('director_trigger', { kind: 'zeppelin' });
    });

    this.btnOpenChest.addEventListener('click', () => {
      SoundEffects.playChestOpen();
      this.socket.emit('open_chest');
    });

    const bindUpgrade = (btn: HTMLButtonElement, upgradeType: UpgradeType) => {
      btn.addEventListener('click', () => {
        SoundEffects.playChestOpen();
        this.socket.emit('buy_upgrade', { upgradeType });
      });
    };
    bindUpgrade(this.btnUpgDamage, 'damage');
    bindUpgrade(this.btnUpgHp, 'maxHp');
    bindUpgrade(this.btnUpgSpeed, 'speed');
  }

  private bindInputEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (
        document.activeElement === this.heroNameInput ||
        document.activeElement === this.joinRoomInput
      ) {
        return;
      }
      this.keysPressed.add(e.code);

      if (!this.latestSnapshot) return;

      // 1. Pre-Match Deck Vote keyboard shortcuts
      if (this.latestSnapshot.phase === 'deck_vote') {
        const nav = {
          moveDirX: (e.code === 'ArrowRight' || e.code === 'KeyD'
            ? 1
            : e.code === 'ArrowLeft' || e.code === 'KeyA'
              ? -1
              : 0) as -1 | 0 | 1,
          moveDirZ: 0 as const,
          rotateDelta: 0 as const,
          cycleCardDelta: 0 as const,
          confirm: e.code === 'Enter' || e.code === 'Space',
        };
        if (nav.moveDirX !== 0 || nav.confirm) {
          e.preventDefault();
          this.deckVoteOverlay.handleOverlayNav(nav, this.latestSnapshot, this.localPlayerId);
        }
        return;
      }

      // 2. Split-Screen Tile Placement (Opening Draft OR In-Game Invincible Frozen Placement)
      if (this.isPlacementOverlayActive()) {
        if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
          const idx = e.code === 'Digit1' ? 0 : e.code === 'Digit2' ? 1 : 2;
          this.socket.emit('select_draft_option', { optionIndex: idx });
          return;
        }
        const nav = {
          moveDirX: (e.code === 'ArrowRight' || e.code === 'KeyD'
            ? 1
            : e.code === 'ArrowLeft' || e.code === 'KeyA'
              ? -1
              : 0) as -1 | 0 | 1,
          moveDirZ: (e.code === 'ArrowDown' || e.code === 'KeyS'
            ? 1
            : e.code === 'ArrowUp' || e.code === 'KeyW'
              ? -1
              : 0) as -1 | 0 | 1,
          rotateDelta: (e.code === 'KeyT' || e.code === 'KeyE' || e.code === 'KeyR'
            ? 1
            : e.code === 'KeyQ'
              ? -1
              : 0) as -1 | 0 | 1,
          cycleCardDelta: 0 as const,
          confirm: e.code === 'Enter' || e.code === 'Space',
        };
        if (
          nav.moveDirX !== 0 ||
          nav.moveDirZ !== 0 ||
          nav.rotateDelta !== 0 ||
          nav.confirm
        ) {
          e.preventDefault();
          this.tilePlacementOverlay.handleOverlayNav(
            nav,
            this.latestSnapshot,
            this.localPlayerId
          );
        }
        return;
      }

      // 3. Active Gameplay Combat & Interact shortcuts
      if (!this.isCombatPhaseActive()) return;
      const me = this.getLocalPlayer();
      if (!me || me.isPlacingTile) return;

      if (e.code === 'KeyQ' || e.code === 'KeyE' || e.code === 'KeyR') {
        this.triggerAbilityKey(e.code);
      } else if (e.code === 'KeyF') {
        SoundEffects.playChestOpen();
        this.socket.emit('open_chest');
      } else if (e.code === 'Digit1' || e.code === 'Digit2') {
        if (me.pendingTalentLevel) {
          const branch = e.code === 'Digit1' ? 'A' : 'B';
          SoundEffects.playChestOpen();
          this.socket.emit('pick_talent', { branch });
        } else {
          const cardIdx = e.code === 'Digit1' ? 0 : 1;
          if (me.cards[cardIdx]) {
            SoundEffects.playCardCast();
            this.socket.emit('play_card', { cardId: me.cards[cardIdx].id });
          }
        }
      } else if (e.code === 'Digit3' || e.code === 'Digit4') {
        const cardIdx = e.code === 'Digit3' ? 0 : 1;
        if (me.cards[cardIdx]) {
          SoundEffects.playCardCast();
          this.socket.emit('play_card', { cardId: me.cards[cardIdx].id });
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysPressed.delete(e.code);
    });

    window.addEventListener('mousedown', (e) => {
      if (this.isPlacementOverlayActive() || !this.isCombatPhaseActive()) return;
      const target = e.target as HTMLElement;
      if (
        target &&
        target.closest(
          '.hud-card, .side-modal, .cards-dock, .lobby-frame, .talent-banner, .moba-action-row, .split-placement-shell'
        )
      ) {
        return;
      }
      const me = this.getLocalPlayer();
      if (!me || me.isPlacingTile) return;

      if (e.button === 0) {
        this.mouseDownLeft = true;
        SoundEffects.playAttack(me.heroClass);
      }
      if (e.button === 2) {
        this.mouseDownRight = true;
        this.triggerAbilityKey(me.heroClass === 'garrik' ? 'KeyW' : 'KeyQ');
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDownLeft = false;
      if (e.button === 2) this.mouseDownRight = false;
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());

    setInterval(() => this.pollAndSendInput(), 1000 / 30);
  }

  private triggerAbilityKey(key: 'KeyQ' | 'KeyW' | 'KeyE' | 'KeyR'): void {
    const me = this.getLocalPlayer();
    if (!me || me.isPlacingTile || !this.isCombatPhaseActive()) return;
    const aimRay = this.latestGamepadAim || this.dungeonScene.getAimRayForPlayer(me);
    if (key === 'KeyR' && me.heroClass === 'garrik' && me.cooldowns.r <= 0.05) {
      SoundEffects.playEarthquakeSlam();
    } else if ((key === 'KeyW' || key === 'KeyE' || key === 'KeyQ') && me.heroClass === 'garrik') {
      SoundEffects.playHeavySwing();
    } else {
      SoundEffects.playAttack(me.heroClass);
    }
    this.socket.emit('ability_trigger', {
      key,
      aimAngle: aimRay.aimAngle,
      aimWorldX: aimRay.aimWorldX,
      aimWorldZ: aimRay.aimWorldZ,
    });
  }

  private pollAndSendInput(): void {
    if (!this.latestSnapshot) return;
    const nowMs = performance.now();

    // 1. Gamepad polling for Pre-Match Deck Vote
    if (this.latestSnapshot.phase === 'deck_vote') {
      const nav = this.inputManager.pollOverlayActions(nowMs);
      this.deckVoteOverlay.handleOverlayNav(nav, this.latestSnapshot, this.localPlayerId);
      return;
    }

    // 2. Gamepad polling for Split-Screen Tile Placement (Opening Draft OR In-Game Frozen)
    if (this.isPlacementOverlayActive()) {
      const nav = this.inputManager.pollOverlayActions(nowMs);
      this.tilePlacementOverlay.handleOverlayNav(
        nav,
        this.latestSnapshot,
        this.localPlayerId
      );
      return;
    }

    if (!this.isCombatPhaseActive()) return;

    const localPlayer = this.getLocalPlayer();
    if (!localPlayer || localPlayer.isPlacingTile) return;

    let moveX = 0;
    let moveZ = 0;
    if (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp')) moveZ -= 1;
    if (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown')) moveZ += 1;
    if (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft')) moveX -= 1;
    if (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight')) moveX += 1;

    const gp = this.inputManager.pollCombatGamepad(localPlayer);
    const mouseAim = this.dungeonScene.getAimRayForPlayer(localPlayer);
    this.latestGamepadAim = gp.active && gp.hasAimStick
      ? { aimAngle: gp.aimAngle, aimWorldX: gp.aimWorldX, aimWorldZ: gp.aimWorldZ }
      : null;

    // Gamepad discrete triggers (Talents / Event Cards / Chest Interact)
    if (gp.justPressedInteract) {
      SoundEffects.playChestOpen();
      this.socket.emit('open_chest');
    }
    if (gp.justPressedDpadLeft) {
      if (localPlayer.pendingTalentLevel) {
        SoundEffects.playChestOpen();
        this.socket.emit('pick_talent', { branch: 'A' });
      } else if (localPlayer.cards[0]) {
        SoundEffects.playCardCast();
        this.socket.emit('play_card', { cardId: localPlayer.cards[0].id });
      }
    }
    if (gp.justPressedDpadRight) {
      if (localPlayer.pendingTalentLevel) {
        SoundEffects.playChestOpen();
        this.socket.emit('pick_talent', { branch: 'B' });
      } else if (localPlayer.cards[1]) {
        SoundEffects.playCardCast();
        this.socket.emit('play_card', { cardId: localPlayer.cards[1].id });
      }
    }

    const isGarrik = localPlayer.heroClass === 'garrik';
    const payload = this.inputManager.mergeCombatInput(
      moveX,
      moveZ,
      mouseAim,
      {
        primaryAttack: this.mouseDownLeft,
        abilityQ: this.keysPressed.has('KeyQ') || (!isGarrik && this.mouseDownRight),
        abilityW: isGarrik && this.mouseDownRight,
        abilityE:
          this.keysPressed.has('KeyE') ||
          this.keysPressed.has('ShiftLeft') ||
          this.keysPressed.has('ShiftRight'),
        abilityR: this.keysPressed.has('KeyR'),
        interact: this.keysPressed.has('KeyF'),
      },
      gp
    );

    this.socket.emit('player_input', payload);
  }

  private bindSocketEvents(): void {
    this.socket.on('connect', () => {
      this.connectionIndicator.textContent = `Connected • Room ${this.currentRoomCode}`;
      this.connectionIndicator.style.color = '#8ee094';
    });

    this.socket.on('disconnect', () => {
      this.connectionIndicator.textContent = 'Disconnected';
      this.connectionIndicator.style.color = '#e35d44';
    });

    this.socket.on(
      'welcome',
      (data: { playerId: string; roomCode: string; snapshot: WorldSnapshot }) => {
        this.localPlayerId = data.playerId;
        this.latestSnapshot = data.snapshot;
        if (data.roomCode) {
          this.syncUrlToRoomCode(data.roomCode);
        }

        const me = data.snapshot.players.find((p) => p.id === this.localPlayerId);
        if (me) {
          this.heroNameInput.value = me.name;
          this.selectedClass = me.heroClass;
          this.isReady = me.ready;
          this.updateClassCardSelection();
        }
        this.renderUI(data.snapshot);
      }
    );

    this.socket.on('world_snapshot', (snapshot: WorldSnapshot) => {
      this.latestSnapshot = snapshot;
      if (snapshot.roomCode && snapshot.roomCode !== this.currentRoomCode) {
        this.syncUrlToRoomCode(snapshot.roomCode);
      }
      const me = snapshot.players.find((p) => p.id === this.localPlayerId);
      if (me) {
        this.isReady = me.ready;
        if (
          document.activeElement !== this.heroNameInput &&
          this.heroNameInput.value !== me.name
        ) {
          this.heroNameInput.value = me.name;
        }
      }
      if (snapshot.floatingEvents && snapshot.floatingEvents.length > 0) {
        this.spawnFloatingEvents(snapshot.floatingEvents);
      }
      this.renderUI(snapshot);
    });
  }

  private spawnFloatingEvents(events: CombatFloatingEvent[]): void {
    for (const ev of events) {
      const vec = new THREE.Vector3(ev.x, 1.8, ev.z);
      vec.project(this.dungeonScene.camera);
      if (vec.z > 1) continue;
      const screenX = (vec.x * 0.5 + 0.5) * window.innerWidth;
      const screenY = (-(vec.y * 0.5) + 0.5) * window.innerHeight;

      const el = document.createElement('div');
      el.className = 'floating-text';
      el.style.left = `${screenX}px`;
      el.style.top = `${screenY}px`;
      el.style.color = ev.color;
      el.textContent = ev.text;
      this.floatingLayer.appendChild(el);

      setTimeout(() => {
        el.remove();
      }, 1150);
    }
  }

  private renderUI(snapshot: WorldSnapshot): void {
    const inLobby = snapshot.phase === 'lobby';
    const inDeckVote = snapshot.phase === 'deck_vote';
    const inOpeningDraft = snapshot.phase === 'opening_draft';
    const inCountdown = snapshot.phase === 'countdown';
    const isGameOver = snapshot.phase === 'gameover';
    const inActivePlay =
      snapshot.phase === 'playing' ||
      snapshot.phase === 'miniboss' ||
      snapshot.phase === 'extraction';

    this.lobbyOverlay.classList.toggle('hidden', !inLobby);
    this.hudOverlay.classList.toggle('hidden', !inActivePlay);
    this.scoreboardOverlay.classList.toggle('hidden', !isGameOver);
    this.worldCountdownOverlay.classList.toggle('hidden', !inCountdown);
    this.legacyTileDraftPanel.classList.add('hidden');

    this.deckVoteOverlay.sync(snapshot, this.localPlayerId);
    this.tilePlacementOverlay.sync(
      snapshot,
      this.localPlayerId,
      this.inputManager.getGamepadLabel()
    );

    if (inLobby) {
      this.lastCountdownInt = -1;
      this.renderLobbyUI(snapshot);
    } else if (inCountdown) {
      this.renderWorldCountdown(snapshot);
    } else if (isGameOver) {
      this.renderFinalScoreboard(snapshot);
    } else if (inActivePlay) {
      if (this.lastCountdownInt !== 0) {
        this.lastCountdownInt = 0;
        SoundEffects.playCountdownTick(true);
      }
      this.renderInGameHUD(snapshot);
    } else if (inDeckVote || inOpeningDraft) {
      this.lastCountdownInt = -1;
    }
  }

  private renderWorldCountdown(snapshot: WorldSnapshot): void {
    const countInt = Math.max(1, Math.min(5, Math.ceil(snapshot.countdownSeconds)));
    if (countInt !== this.lastCountdownInt) {
      this.lastCountdownInt = countInt;
      SoundEffects.playCountdownTick(false);
    }
    this.worldCountdownDeck.textContent = `${snapshot.lockedDeckName.toUpperCase()} • ${snapshot.tiles.length} OPENING TILES FORGED`;
    this.worldCountdownNumber.textContent = `${countInt}`;
    this.worldCountdownSub.textContent =
      countInt === 1
        ? 'RELEASING HEROES INTO THE LIVING MIST!'
        : 'PART THE MIST • COLLECT RESOURCES • SURVIVE TO EXTRACT';
  }

  private renderLobbyUI(snapshot: WorldSnapshot): void {
    this.partyCountLabel.textContent = `${snapshot.players.length} / 4 Heroes`;
    this.partySlotsContainer.innerHTML = '';

    for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
      const p = snapshot.players.find((pl) => pl.slotIndex === slotIdx);
      const slotEl = document.createElement('div');
      if (p) {
        const isMe = p.id === this.localPlayerId;
        const meta = HERO_ROSTER[p.heroClass] || HERO_ROSTER.garrik;
        slotEl.className = 'party-slot';
        slotEl.style.setProperty('--slot-accent', meta.accentColor);
        slotEl.innerHTML = `
          <div class="slot-player-info">
            <span class="slot-player-name">${this.escapeHtml(p.name)} ${isMe ? '<span style="color:#d4a857;font-size:0.74rem;">(You)</span>' : ''}</span>
            <span class="slot-player-class" style="color: ${meta.accentColor};">${meta.name} &bull; ${meta.role}</span>
          </div>
          <span class="slot-status-badge ${p.ready ? 'ready' : 'waiting'}">
            ${p.ready ? 'Ready' : 'Picking'}
          </span>
        `;
      } else {
        slotEl.className = 'party-slot empty';
        slotEl.style.setProperty('--slot-accent', 'rgba(140,106,56,0.35)');
        slotEl.innerHTML = `
          <div class="slot-player-info">
            <span class="slot-player-name">Open Party Slot ${slotIdx + 1}</span>
            <span class="slot-player-class">Auto-fills with AI Hero Bot on launch</span>
          </div>
          <span class="slot-status-badge waiting">Auto-Bot</span>
        `;
      }
      this.partySlotsContainer.appendChild(slotEl);
    }

    this.btnReadyToggle.classList.toggle('is-ready', this.isReady);
    this.btnReadyToggle.textContent = this.isReady
      ? 'Ready! (Click to Cancel)'
      : 'Ready & Vote on Deck';

    this.countdownBanner.classList.remove('active');
    this.countdownBanner.textContent = `Next: Pre-Match 36-Card Deck Vote → 60s Opening Draft → 5-to-1 World Launch • ${this.inputManager.getGamepadLabel()}`;
  }

  private renderInGameHUD(snapshot: WorldSnapshot): void {
    const mins = Math.floor(snapshot.matchElapsedSeconds / 60)
      .toString()
      .padStart(2, '0');
    const secs = (snapshot.matchElapsedSeconds % 60).toString().padStart(2, '0');
    this.hudTimer.textContent = `${mins}:${secs}`;

    const me = this.getLocalPlayer();
    if (me) {
      const curGridX = Math.round(me.x / TILE_WORLD_SIZE);
      const curGridZ = Math.round(me.z / TILE_WORLD_SIZE);
      const curTile = snapshot.tiles.find(
        (t) => t.gridX === curGridX && t.gridZ === curGridZ
      );

      this.hudTileName.textContent = curTile
        ? `${curTile.name} (${curGridX}, ${curGridZ})`
        : `Dungeon Frontier (${curGridX}, ${curGridZ})`;

      const uncollectedRes = (snapshot.resources || []).filter((r) => !r.collected).length;
      this.hudCoords.textContent = `${snapshot.lockedDeckName} (${snapshot.deckRemainingCount} left) • Tiles: ${snapshot.tiles.length}/${snapshot.maxMapTiles} • Resources: ${uncollectedRes} • Mobs: ${snapshot.enemies.length}`;

      const nearChest = snapshot.tiles.some((t) => {
        if (!t.chestId || t.chestOpened) return false;
        const cx = t.gridX * TILE_WORLD_SIZE + t.chestX;
        const cz = t.gridZ * TILE_WORLD_SIZE + t.chestZ;
        return Math.hypot(me.x - cx, me.z - cz) <= 5.8;
      });
      this.btnOpenChest.classList.toggle(
        'hidden',
        !nearChest || Boolean(me.pendingDraft) || me.isPlacingTile
      );

      const heroMeta = HERO_ROSTER[me.heroClass] || HERO_ROSTER.garrik;
      this.hudSelfName.textContent = me.isPlacingTile
        ? `${me.name} (INVINCIBLE STASIS — PLACING TILE)`
        : me.respawnTimer > 0
          ? `${me.name} (Respawning at Fountain in ${me.respawnTimer.toFixed(1)}s...)`
          : me.extracted
            ? `${me.name} (Extracted Aboard Zeppelin!)`
            : `${me.name} • ${heroMeta.title}`;

      this.hudSelfLevel.textContent = `Lv.${me.level} • ${me.xp} / ${me.xpToNext} XP`;
      this.hudSelfHpFill.style.width = `${Math.max(0, Math.min(100, (me.hp / me.maxHp) * 100))}%`;
      this.hudSelfXpFill.style.width = `${Math.max(0, Math.min(100, (me.xp / me.xpToNext) * 100))}%`;
      this.hudSelfGold.textContent = `${me.gold}`;
      this.hudSelfScore.textContent = `${me.score.totalScore}`;
      this.hudSelfDmg.textContent = `${me.attackDamage}`;

      const activeBuffLabels: string[] = [];
      if (me.isPlacingTile) activeBuffLabels.push('INVINCIBLE STASIS');
      if (me.heroClass === 'garrik') {
        activeBuffLabels.push(
          `Resilience ${me.armorStacks}/5 (+${me.armorStacks * 10}% Armor & Atk Spd)`
        );
      } else if (me.armorStacks > 0) {
        activeBuffLabels.push(`Bulwark (+${me.armorStacks * 10}% Armor)`);
      }
      if (me.activeBuffs.speed > 0)
        activeBuffLabels.push(`Haste (${me.activeBuffs.speed.toFixed(0)}s)`);
      if (me.activeBuffs.damage > 0)
        activeBuffLabels.push(`Might (${me.activeBuffs.damage.toFixed(0)}s)`);
      if (me.activeBuffs.shield > 0)
        activeBuffLabels.push(`Aegis (${me.activeBuffs.shield.toFixed(0)}s)`);
      if (me.activeBuffs.chilled > 0)
        activeBuffLabels.push(`Chilled (${me.activeBuffs.chilled.toFixed(0)}s)`);
      this.hudSelfBuffs.textContent =
        activeBuffLabels.length > 0 ? activeBuffLabels.join(' • ') : `Passive: ${heroMeta.passiveName}`;

      this.renderTalentBanner(me);
      this.renderMobaSkillbar(me);

      const nearFountain = Math.hypot(me.x, me.z) <= 13.0 && !me.isPlacingTile;
      this.fountainUpgradePanel.classList.toggle('hidden', !nearFountain);
      if (nearFountain) {
        this.renderFountainUpgradePanel(me);
      }

      this.renderEventCardsDock(me);
    }

    // Party Roster Pills
    this.hudPartyRoster.innerHTML = '';
    const sortedPlayers = [...snapshot.players].sort(
      (a, b) => b.score.totalScore - a.score.totalScore
    );
    for (const p of sortedPlayers) {
      const isMe = p.id === this.localPlayerId;
      const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
      const heroMeta = HERO_ROSTER[p.heroClass] || HERO_ROSTER.garrik;
      const pill = document.createElement('div');
      pill.className = `hud-player-pill ${isMe ? 'self' : ''}`;
      const statusText = p.extracted
        ? 'EXTRACTED'
        : p.isPlacingTile
          ? 'STASIS (TILE)'
          : p.respawnTimer > 0
            ? `Respawn ${p.respawnTimer.toFixed(0)}s`
            : `${p.gold}g`;

      pill.innerHTML = `
        <div class="hud-pill-top">
          <span>${this.escapeHtml(p.name)}</span>
          <span style="color: #fbbf24;">${p.score.totalScore} pts</span>
        </div>
        <div class="hud-pill-sub">
          <span style="color: ${heroMeta.accentColor};">Lv.${p.level} ${heroMeta.name}</span>
          <span style="color: ${p.isPlacingTile ? '#38bdf8' : 'inherit'};">${statusText}</span>
        </div>
        <div class="hud-hp-bar">
          <div class="hud-hp-fill" style="width: ${hpPct}%;"></div>
        </div>
      `;
      this.hudPartyRoster.appendChild(pill);
    }

    // Miniboss Shared Health Bar
    const mb = snapshot.miniboss;
    if (mb && mb.spawned && !mb.defeated) {
      this.bossBarContainer.classList.remove('hidden');
      this.bossNameLabel.textContent = `${mb.name} — ${mb.title}`;
      this.bossHpLabel.textContent = `${Math.max(0, mb.hp)} / ${mb.maxHp} HP`;
      this.bossBarFill.style.width = `${Math.max(0, Math.min(100, (mb.hp / mb.maxHp) * 100))}%`;
    } else {
      this.bossBarContainer.classList.add('hidden');
    }

    // Zeppelin Extraction Bar
    const zep = snapshot.zeppelin;
    if (zep && zep.arrived) {
      this.zeppelinBarContainer.classList.remove('hidden');
      const zMin = Math.floor(zep.countdownSeconds / 60)
        .toString()
        .padStart(2, '0');
      const zSec = Math.floor(zep.countdownSeconds % 60)
        .toString()
        .padStart(2, '0');
      this.zeppelinTimerLabel.textContent = `${zMin}:${zSec}`;

      if (me) {
        const dist = Math.hypot(zep.worldX - me.x, zep.worldZ - me.z);
        this.zeppelinCompassLabel.textContent = `Central Fountain (0, 0) • Distance: ${dist.toFixed(1)}m • Outer tiles collapsing in Abyssal Mist!`;
      }
    } else {
      this.zeppelinBarContainer.classList.add('hidden');
    }

    if (snapshot.banner && Date.now() - snapshot.banner.createdAt < 8500) {
      if (this.lastBannerId !== snapshot.banner.id) {
        this.lastBannerId = snapshot.banner.id;
        SoundEffects.playHornAnnouncement();
      }
      this.eventBannerBox.classList.remove('hidden');
      this.eventBannerTitle.textContent = snapshot.banner.title;
      this.eventBannerSub.textContent = snapshot.banner.subtitle;
    } else {
      this.eventBannerBox.classList.add('hidden');
    }
  }

  private renderTalentBanner(me: PlayerState): void {
    if (!me.pendingTalentLevel || me.isPlacingTile) {
      this.talentBannerContainer.classList.add('hidden');
      return;
    }

    const heroMeta = HERO_ROSTER[me.heroClass] || HERO_ROSTER.garrik;
    const pair = heroMeta.talents[me.pendingTalentLevel];
    if (!pair) {
      this.talentBannerContainer.classList.add('hidden');
      return;
    }

    this.talentBannerContainer.classList.remove('hidden');
    this.talentBannerContainer.innerHTML = '';

    pair.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'talent-choice-btn';
      btn.innerHTML = `
        <div style="display: flex; justify-content: space-between; font-size: 0.7rem; color: #fde047;">
          <span>Lv.${opt.tierLevel} ${opt.branchLabel}</span>
          <span class="key-badge">${idx + 1}</span>
        </div>
        <div style="font-weight: bold; font-size: 0.84rem; color: #fff4db; margin: 2px 0;">
          ${opt.name}
        </div>
        <div style="font-size: 0.71rem; color: var(--muted-text); line-height: 1.25;">
          ${opt.description}
        </div>
      `;
      btn.addEventListener('click', () => {
        SoundEffects.playChestOpen();
        this.socket.emit('pick_talent', { branch: opt.branch });
      });
      this.talentBannerContainer.appendChild(btn);
    });
  }

  private renderMobaSkillbar(me: PlayerState): void {
    const heroMeta = HERO_ROSTER[me.heroClass] || HERO_ROSTER.garrik;
    const isGarrik = me.heroClass === 'garrik';
    const slots: {
      label: string;
      name: string;
      cd: number;
      locked: boolean;
      triggerKey?: 'KeyQ' | 'KeyW' | 'KeyE' | 'KeyR';
    }[] = [
      {
        label: 'LMB / RT',
        name: heroMeta.abilities.lmb.name,
        cd: me.cooldowns.lmb,
        locked: false,
      },
      {
        label: isGarrik ? 'Q / LB' : 'Q / RMB',
        name: heroMeta.abilities.q.name,
        cd: me.cooldowns.q,
        locked: false,
        triggerKey: 'KeyQ',
      },
      {
        label: isGarrik ? 'W / E / RB' : 'E / RB',
        name: heroMeta.abilities.e.name,
        cd: me.cooldowns.e,
        locked: false,
        triggerKey: isGarrik ? 'KeyW' : 'KeyE',
      },
      {
        label: 'R / LT',
        name: heroMeta.abilities.r.name,
        cd: me.cooldowns.r,
        locked: !isGarrik && me.level < 5,
        triggerKey: 'KeyR',
      },
    ];

    this.mobaSkillbarContainer.innerHTML = '';
    for (const sl of slots) {
      const div = document.createElement('div');
      const isReady = !sl.locked && sl.cd <= 0.05;
      div.className = `ability-slot ${isReady ? 'ready' : ''} ${sl.locked ? 'locked' : ''}`;
      if (sl.triggerKey && !sl.locked) {
        div.style.cursor = 'pointer';
        div.addEventListener('click', () => {
          this.triggerAbilityKey(sl.triggerKey!);
        });
      }
      div.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <span class="ability-key">${sl.label}</span>
          <span class="ability-cd">${sl.locked ? 'Lv.5' : sl.cd > 0.05 ? `${sl.cd.toFixed(1)}s` : 'READY'}</span>
        </div>
        <div class="ability-name">${sl.name}</div>
      `;
      this.mobaSkillbarContainer.appendChild(div);
    }
  }

  private renderFountainUpgradePanel(me: PlayerState): void {
    const updateRow = (
      tier: number,
      type: UpgradeType,
      labelEl: HTMLElement,
      btnEl: HTMLButtonElement
    ) => {
      const costs = UPGRADE_COSTS[type];
      labelEl.textContent = `Tier ${tier} / ${costs.length}`;
      if (tier >= costs.length) {
        btnEl.textContent = 'MAXED';
        btnEl.disabled = true;
      } else {
        const cost = costs[tier];
        btnEl.textContent = `${cost} Gold`;
        btnEl.disabled = me.gold < cost;
      }
    };

    updateRow(me.upgrades.damageTier, 'damage', this.upgDamageTier, this.btnUpgDamage);
    updateRow(me.upgrades.maxHpTier, 'maxHp', this.upgHpTier, this.btnUpgHp);
    updateRow(me.upgrades.speedTier, 'speed', this.upgSpeedTier, this.btnUpgSpeed);
  }

  private renderEventCardsDock(me: PlayerState): void {
    this.hudCardsDock.innerHTML = '';
    for (let i = 0; i < me.cards.length; i++) {
      const card = me.cards[i];
      const cardEl = document.createElement('div');
      cardEl.className = 'event-card-item';
      cardEl.style.borderColor = card.accentColor;
      cardEl.innerHTML = `
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 0.8rem; font-weight: bold; color: #fff2d6;">${card.name}</span>
            <span class="key-badge">${i + 3}</span>
          </div>
          <div style="font-size: 0.65rem; color: var(--bronze-bright);">${card.subtitle}</div>
          <div style="font-size: 0.68rem; color: var(--muted-text); margin-top: 2px;">${card.description}</div>
        </div>
      `;
      cardEl.addEventListener('click', () => {
        SoundEffects.playCardCast();
        this.socket.emit('play_card', { cardId: card.id });
      });
      this.hudCardsDock.appendChild(cardEl);
    }
  }

  private renderFinalScoreboard(snapshot: WorldSnapshot): void {
    this.superlativesContainer.innerHTML = '';
    for (const sup of snapshot.superlatives || []) {
      const card = document.createElement('div');
      card.className = 'superlative-card';
      card.style.borderColor = sup.accentColor;
      card.innerHTML = `
        <div style="font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.12em; color: ${sup.accentColor};">
          ${sup.title}
        </div>
        <div style="font-size: 1.05rem; font-weight: bold; color: #fff2d6; margin: 4px 0;">
          ${this.escapeHtml(sup.heroName)}
        </div>
        <div style="font-size: 0.78rem; color: #fde047; font-weight: bold;">
          ${sup.valueText}
        </div>
        <div style="font-size: 0.68rem; color: var(--muted-text); margin-top: 2px;">
          ${sup.subtitle}
        </div>
      `;
      this.superlativesContainer.appendChild(card);
    }

    this.scoreboardTbody.innerHTML = '';
    const sorted = [...snapshot.players].sort(
      (a, b) => b.score.totalScore - a.score.totalScore
    );

    sorted.forEach((p, idx) => {
      const tr = document.createElement('tr');
      const isMe = p.id === this.localPlayerId;
      const meta = HERO_ROSTER[p.heroClass] || HERO_ROSTER.garrik;
      if (isMe) {
        tr.style.background = 'rgba(240, 156, 50, 0.14)';
      }
      tr.innerHTML = `
        <td><strong>#${idx + 1} ${this.escapeHtml(p.name)}</strong> ${isMe ? '(You)' : ''}</td>
        <td>${meta.name} (Lv.${p.level})</td>
        <td>${p.score.farmingScore} pts (${p.score.spawnerKills} Spawners / ${p.score.mobKills} Mobs)</td>
        <td>${p.score.bossHunterScore} pts (${p.score.minibossDamage} Dmg)</td>
        <td>${p.score.sabotageScore} pts (${p.score.sabotagePlays} Plays)</td>
        <td>${
          p.extracted
            ? `<span style="color: #4ade80; font-weight: bold;">+${p.score.extractionBonus} pts (#${p.extractionOrder})</span>`
            : '<span style="color: #f87171;">Left in Mist</span>'
        }</td>
        <td style="font-size: 1.05rem; font-weight: bold; color: #fde047;">${p.score.totalScore}</td>
      `;
      this.scoreboardTbody.appendChild(tr);
    });
  }

  private escapeHtml(str: string): string {
    return str.replace(/[&<>"']/g, (ch) => {
      const map: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return map[ch] || ch;
    });
  }

  private animate(now: number): void {
    const dt = Math.min(0.1, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    if (this.latestSnapshot) {
      this.dungeonScene.syncSnapshot(
        this.latestSnapshot,
        this.localPlayerId,
        dt,
        this.latestGamepadAim
      );
    }
    this.dungeonScene.render();

    requestAnimationFrame((t) => this.animate(t));
  }
}

new GameClient();
