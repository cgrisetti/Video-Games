/**
 * Headless 4-bot pacing sim (patch 0.5.0 duo PvE). Prints each hero's level, gold and deaths at
 * set match times, plus where XP came from and what was killed before 2:30.
 * Run: npx tsx server/src/__sim/pacing.sim.ts <seed> [heroClass]
 */
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
const io = { to: () => ({ emit: () => undefined }) } as unknown as Server;
const sock = (id: string) => ({ id, join: () => undefined }) as unknown as Socket;
const seed = Number(process.argv[2] ?? 1);
let s0 = seed * 9301 + 49297;
Math.random = () => ((s0 = (s0 * 9301 + 49297) % 233280) / 233280);
const room = new GameRoom(io, 'SIM' + seed);
room.addPlayer(sock('h1'));
room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: (process.argv[3] as any) ?? 'garrik', ready: true });
room.handleDevFastForward({ targetElapsedSec: 0 });
const r = room as any;
clearInterval(r.tickInterval);
for (const p of r.players.values()) p.state.isBot = true;
const xpBy: Record<string, number> = {};
const goldTrack: Record<string, number> = {};
const farm: Record<string, number> = {};
const origFarm = r.awardSharedFarm.bind(r);
const origDE = r.damageEnemy.bind(r);
let lastKind = '';
r.damageEnemy = (en: any, amt: number, att: any, crit?: boolean) => { lastKind = `${en.kind}|T${en.tier}|${en.isPatrol ? 'patrol' : en.spawnerId ? 'spawner' : en.guardChestTileId ? 'chest' : en.championTileId ? 'champ' : 'other'}`; return origDE(en, amt, att, crit); };
r.awardSharedFarm = (k: any, x: number, z: number, xp: number, g: number, lh: any, full: boolean, src: string) => {
  const key = src.startsWith('spawner') ? 'SPAWNER' : lastKind;
  if (r.matchElapsedSeconds < 150) farm[key] = (farm[key] ?? 0) + 1;
  return origFarm(k, x, z, xp, g, lh, full, src);
};
const origGrant = r.grantXp.bind(r);
r.grantXp = (st: any, amt: number) => {
  const line = (new Error().stack ?? '').split('\n')[2].trim().replace(/.*GameRoom\.ts:(\d+).*/, '$1').replace(/.*\((.*)\)/, '$1');
  const fn = (new Error().stack ?? '').split('\n')[2].trim().split(' ')[1];
  const k = fn + ':' + line;
  if (r.matchElapsedSeconds < 150) xpBy[k] = (xpBy[k] ?? 0) + amt;
  return origGrant(st, amt);
};
const marks = [60, 150, 300, 420, 510, 630, 720];
let mi = 0;
const deaths: Record<string, number> = {};
const prevResp: Record<string, number> = {};
for (let t = 0; t < 7300 && r.phase !== 'finished' && r.phase !== 'game_over'; t++) {
  r.update(0.1);
  for (const p of r.players.values()) {
    const s = p.state;
    if (s.respawnTimer > 0 && !(prevResp[s.id] > 0)) deaths[s.id] = (deaths[s.id] ?? 0) + 1;
    prevResp[s.id] = s.respawnTimer;
  }
  if (mi < marks.length && r.matchElapsedSeconds >= marks[mi]) {
    const row = Array.from(r.players.values()).map((p: any) => `${p.state.heroClass[0]}${p.state.team[0]} L${p.state.level} ${p.state.gold}g d${deaths[p.state.id] ?? 0} hp${Math.round(p.state.hp)}/${p.state.maxHp}`);
    console.log(`t=${marks[mi]} enemies=${r.enemies.size} tiles=${r.tiles.size} | ${row.join(' | ')}`);
    mi++;
  }
}
console.log('XP sources before 2:30 (all 4 heroes):', Object.entries(xpBy).sort((a,b)=>b[1]-a[1]).slice(0,12));
console.log('kills before 2:30:', Object.entries(farm).sort((a,b)=>b[1]-a[1]));
console.log('end phase', r.phase, 'elapsed', Math.round(r.matchElapsedSeconds), 'winner', r.winnerTeam);
