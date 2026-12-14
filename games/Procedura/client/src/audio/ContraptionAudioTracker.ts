/**
 * Tracks Wave B interactive tile-feature `(phase, flags, timer, hp)` transitions from
 * server snapshots / `tiles_sync` updates and triggers distance-attenuated diegetic
 * contraption SFX so off-screen tiles stay quiet while nearby contraptions feel punchy.
 */
import type {
  PlayerState,
  TileFeaturePhase,
  TileFeatureState,
  WorldSnapshot,
} from '../../../shared/protocol';
import { TILE_FEATURE_CONFIG } from '../../../shared/tileFeatures';
import { SoundEffects } from './SoundEffects';

export interface ContraptionSfxSink {
  playTollBoomClang(volumeScale?: number): void;
  playContraptionBellDing(volumeScale?: number): void;
  playBoilerKettleWhistle(volumeScale?: number): void;
  playSteamVentHiss(volumeScale?: number): void;
  playChuteLaunchWhoosh(volumeScale?: number): void;
  playBarricadeSmash(volumeScale?: number): void;
  playWeathervaneCreak(volumeScale?: number): void;
  playContraptionHighlightSting(volumeScale?: number): void;
}

interface TrackedFeatureSnapshot {
  phase: TileFeaturePhase;
  flags: number;
  timer: number;
  hp: number;
  warnedThisCycle: boolean;
}

/** Full volume inside 14u, linear rolloff to silent beyond 38u (off-screen tiles stay quiet). */
export const CONTRAPTION_AUDIO_FULL_DIST = 14;
export const CONTRAPTION_AUDIO_MAX_DIST = 38;

export function computeContraptionAttenuation(
  fx: number,
  fz: number,
  listener: { x: number; z: number } | null
): number {
  if (!listener) return 0;
  const dist = Math.hypot(fx - listener.x, fz - listener.z);
  if (dist >= CONTRAPTION_AUDIO_MAX_DIST) return 0;
  if (dist <= CONTRAPTION_AUDIO_FULL_DIST) return 1;
  return 1 - (dist - CONTRAPTION_AUDIO_FULL_DIST) / (CONTRAPTION_AUDIO_MAX_DIST - CONTRAPTION_AUDIO_FULL_DIST);
}

function hasEnemyHeroNear(
  players: readonly PlayerState[] | undefined,
  localPlayer: PlayerState | null,
  x: number,
  z: number,
  radius: number
): boolean {
  if (!players || !localPlayer) return false;
  const r2 = radius * radius;
  for (const p of players) {
    if (p.id === localPlayer.id) continue;
    if (p.team === localPlayer.team) continue;
    if (p.respawnTimer > 0 || p.extracted) continue;
    const dx = p.x - x;
    const dz = p.z - z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

function resolveActiveFeatureCoords(f: TileFeatureState): [number, number] {
  if (f.kind === 'rhythmic_hazard') {
    const hasFx =
      Number.isFinite(f.fxX) &&
      Number.isFinite(f.fxZ) &&
      (f.fxX !== 0 || f.fxZ !== 0 || Boolean((f.flags ?? 0) & 1) || (f.x === 0 && f.z === 0));
    return hasFx ? [f.fxX, f.fxZ] : [f.x, f.z];
  }
  return [f.x, f.z];
}

export class ContraptionAudioTracker {
  private readonly prev = new Map<string, TrackedFeatureSnapshot>();

  constructor(private readonly sfx: ContraptionSfxSink = SoundEffects) {}

  public reset(): void {
    this.prev.clear();
  }

  public sync(
    snapshot: Pick<WorldSnapshot, 'tileFeatures' | 'players'>,
    localPlayer: PlayerState | null
  ): void {
    const features = snapshot.tileFeatures;
    if (!features || features.length === 0) {
      if (this.prev.size > 0) this.prev.clear();
      return;
    }

    const activeIds = new Set<string>();
    const listener = localPlayer ? { x: localPlayer.x, z: localPlayer.z } : null;

    for (const f of features) {
      activeIds.add(f.id);
      const flags = f.flags ?? 0;
      const timer = f.timer ?? 0;
      const hp = f.hp ?? 0;
      const before = this.prev.get(f.id);

      // First observation of a feature establishes baseline without firing stale audio
      if (!before) {
        this.prev.set(f.id, {
          phase: f.phase,
          flags,
          timer,
          hp,
          warnedThisCycle: f.phase !== 'active' && (flags & 2) !== 0,
        });
        continue;
      }

      const [audioX, audioZ] = resolveActiveFeatureCoords(f);
      const atten = computeContraptionAttenuation(audioX, audioZ, listener);
      const nextWarned = this.handleFeatureTransition(
        f,
        before,
        flags,
        hp,
        atten,
        snapshot.players,
        localPlayer
      );

      before.phase = f.phase;
      before.flags = flags;
      before.timer = timer;
      before.hp = hp;
      before.warnedThisCycle = nextWarned;
    }

    for (const id of this.prev.keys()) {
      if (!activeIds.has(id)) {
        this.prev.delete(id);
      }
    }
  }

  private handleFeatureTransition(
    f: TileFeatureState,
    before: TrackedFeatureSnapshot,
    flags: number,
    hp: number,
    atten: number,
    players: readonly PlayerState[] | undefined,
    localPlayer: PlayerState | null
  ): boolean {
    let warned = before.warnedThisCycle;
    const phaseChanged = f.phase !== before.phase;
    const flagsChanged = flags !== before.flags;

    switch (f.kind) {
      case 'choke_switch': {
        const activated = (phaseChanged && f.phase === 'active') || (flagsChanged && (flags & 1) !== (before.flags & 1));
        if (activated && atten > 0) {
          this.sfx.playTollBoomClang(atten);
          const checkX = Number.isFinite(f.fxX) && f.fxX !== 0 ? f.fxX : f.x;
          const checkZ = Number.isFinite(f.fxZ) && f.fxZ !== 0 ? f.fxZ : f.z;
          const hitRadius = Math.max(f.radius, TILE_FEATURE_CONFIG.chokeSwitchHitRadius) + 3.5;
          if (
            f.phase === 'active' &&
            hasEnemyHeroNear(players, localPlayer, checkX, checkZ, hitRadius)
          ) {
            this.sfx.playContraptionHighlightSting(atten);
          }
        }
        break;
      }

      case 'scout_bell': {
        if (phaseChanged && f.phase === 'active' && atten > 0) {
          this.sfx.playContraptionBellDing(atten);
          const revealR = Math.max(f.radius, TILE_FEATURE_CONFIG.scoutBellRevealRadius);
          if (hasEnemyHeroNear(players, localPlayer, f.x, f.z, revealR)) {
            this.sfx.playContraptionHighlightSting(atten);
          }
        }
        break;
      }

      case 'bargain_kiosk': {
        if (phaseChanged && before.phase === 'ready' && (f.phase === 'active' || f.phase === 'spent') && atten > 0) {
          this.sfx.playContraptionBellDing(atten);
        }
        break;
      }

      case 'rhythmic_hazard': {
        const isWarning = f.phase !== 'active' && (flags & 2) !== 0;
        if (phaseChanged && f.phase === 'active') {
          if (atten > 0) this.sfx.playSteamVentHiss(atten);
          warned = false;
        } else if (isWarning) {
          if (!warned) {
            if (atten > 0) this.sfx.playBoilerKettleWhistle(atten);
            warned = true;
          }
        } else {
          warned = false;
        }
        break;
      }

      case 'steam_vent': {
        if (phaseChanged && f.phase === 'active' && atten > 0) {
          this.sfx.playSteamVentHiss(atten);
        }
        break;
      }

      case 'terrain_gizmo': {
        const launched =
          phaseChanged &&
          (f.phase === 'active' || (before.phase === 'ready' && f.phase === 'spent'));
        if (launched && atten > 0) {
          this.sfx.playChuteLaunchWhoosh(atten);
        }
        break;
      }

      case 'destructible_barricade': {
        const smashed =
          (phaseChanged && f.phase === 'spent' && before.phase !== 'spent') ||
          (before.hp > 0 && hp <= 0);
        if (smashed && atten > 0) {
          this.sfx.playBarricadeSmash(atten);
        }
        break;
      }

      case 'directional_vane': {
        const flipped =
          flagsChanged ||
          (phaseChanged && before.phase === 'ready' && (f.phase === 'active' || f.phase === 'spent'));
        if (flipped && atten > 0) {
          this.sfx.playWeathervaneCreak(atten);
        }
        break;
      }

      default:
        break;
    }

    return warned;
  }
}
