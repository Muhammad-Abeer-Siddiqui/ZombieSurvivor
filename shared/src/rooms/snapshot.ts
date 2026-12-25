import {
  GameRoomState, PlayerSchema, ZombieSchema, CoinSchema, ProjectileSchema, RoomStatus,
} from './GameRoomState';
import { WEAPONS } from '../data/weapons';
import { ZOMBIE_TYPES } from '../data/zombies';
import { MAPS } from '../data/maps';
import { PROJECTILE_SIZE } from '../utils/constants';

/**
 * One snapshot is the complete match, packed into short arrays. Sending all of
 * it every time means a lost message costs nothing (the next one replaces it),
 * a newcomer needs no special catch-up, and any player can become host.
 */
export type Snapshot = { m: number[]; p: unknown[][]; z: unknown[][]; c: number[][]; b: number[][] };

const STATUSES: RoomStatus[] = ['waiting', 'playing', 'gameover'];
const ZOMBIE_IDS = Object.keys(ZOMBIE_TYPES);
const WEAPON_IDS = Object.keys(WEAPONS);
/** More than the game can produce; a bigger message is not one of ours. */
const MAX_ENTITIES = 1000;

const r0 = Math.round;
const r2 = (v: number): number => Math.round(v * 100) / 100;

export function encodeSnapshot(s: GameRoomState): Snapshot {
  const ids = Array.from(s.players.keys());
  return {
    m: [
      STATUSES.indexOf(s.status), s.mapIndex, s.mapSeed, s.wave, r2(s.waveTimer), s.nextId,
      s.spawn.total, s.spawn.spawned, +s.spawn.active, +s.spawn.cooldown, r2(s.spawn.cooldownTimer),
    ],
    p: Array.from(s.players, ([id, p]) => [
      id, p.name, p.color, p.weaponIds.split(',').map(w => WEAPON_IDS.indexOf(w)),
      p.order, r2(p.x), r2(p.y), r2(p.angle), r2(p.health), p.maxHealth, r2(p.shield), p.maxShield,
      p.money, p.moneyEarned, p.kills, p.wave, +p.alive, r2(p.sprintTimer), p.speed, r2(p.damageBonus),
      p.healthRegen, p.weaponIndex, p.weaponAmmo, +p.weaponReloading, r2(p.weaponReloadTimer),
    ]),
    z: Array.from(s.zombies, ([id, z]) => [
      +id, ZOMBIE_IDS.indexOf(z.type), r0(z.x), r0(z.y), r2(z.angle), r0(z.health), z.maxHealth,
      r2(Math.max(0, z.hitFlashTimer)), r2(z.spawnTimer),
    ]),
    c: Array.from(s.coins, ([id, c]) => [+id, r0(c.x), r0(c.y), c.value, r2(c.lifetime)]),
    b: Array.from(s.projectiles, ([id, b]) => [
      +id, r0(b.x), r0(b.y), r0(b.velX), r0(b.velY), ids.indexOf(b.ownerId),
      WEAPON_IDS.findIndex(w => WEAPONS[w].color === b.color),
    ]),
  };
}

const num = (v: unknown, min = -1e12, max = 1e12): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : 0;
const rows = (v: unknown): unknown[][] =>
  Array.isArray(v) ? v.slice(0, MAX_ENTITIES).filter(Array.isArray) : [];

/** Bring `s` in line with a snapshot. Returns false if it isn't one. */
export function applySnapshot(s: GameRoomState, raw: unknown): boolean {
  const snap = raw as Partial<Snapshot> | null;
  if (typeof snap !== 'object' || snap === null || !Array.isArray(snap.m)) return false;

  const m = snap.m.map(v => num(v));
  const map = MAPS[m[1]] ? m[1] : 0;
  s.status = STATUSES[m[0]] ?? 'waiting';
  s.mapIndex = map;
  s.mapWidth = MAPS[map].width;
  s.mapHeight = MAPS[map].height;
  s.mapSeed = m[2] ?? 0;
  s.wave = m[3] ?? 0;
  s.waveTimer = m[4] ?? 0;
  s.nextId = m[5] ?? 0;
  s.spawn = {
    total: m[6] ?? 0, spawned: m[7] ?? 0, active: !!m[8], cooldown: !!m[9], cooldownTimer: m[10] ?? 0,
  };

  const playerIds: string[] = [];
  merge(s.players, rows(snap.p).slice(0, 8), () => new PlayerSchema(), (p, v) => {
    playerIds.push(String(v[0]));
    p.name = String(v[1]).slice(0, 20);
    p.color = /^#[0-9a-f]{6}$/i.test(String(v[2])) ? String(v[2]) : '#e53935';
    const weapons = (Array.isArray(v[3]) ? v[3] : []).map(i => WEAPON_IDS[num(i)]).filter(Boolean).slice(0, 2);
    p.weaponIds = weapons.join(',') || 'pistol';
    const n = v.map(x => num(x));
    [p.order, p.x, p.y, p.angle, p.health, p.maxHealth, p.shield, p.maxShield] = n.slice(4, 12);
    [p.money, p.moneyEarned, p.kills, p.wave] = n.slice(12, 16);
    p.alive = !!n[16];
    [p.sprintTimer, p.speed, p.damageBonus, p.healthRegen, p.weaponIndex, p.weaponAmmo] = n.slice(17, 23);
    p.weaponReloading = !!n[23];
    p.weaponReloadTimer = n[24] ?? 0;
    const held = WEAPONS[weapons[p.weaponIndex] ?? 'pistol'];
    p.weaponName = held.name;
    p.weaponMaxAmmo = held.magazineSize;
    p.weaponReloadDuration = held.reloadTime;
  });

  merge(s.zombies, rows(snap.z), () => new ZombieSchema(), (z, v) => {
    const n = v.map(x => num(x));
    const config = ZOMBIE_TYPES[ZOMBIE_IDS[n[1]] ?? 'basic'];
    z.type = config.id;
    z.size = config.size;
    z.color = config.color;
    [z.x, z.y, z.angle, z.health, z.maxHealth, z.hitFlashTimer, z.spawnTimer] = n.slice(2, 9);
  });
  merge(s.coins, rows(snap.c), () => new CoinSchema(), (c, v) => {
    [c.x, c.y, c.value, c.lifetime] = v.slice(1, 5).map(x => num(x));
  });
  merge(s.projectiles, rows(snap.b), () => new ProjectileSchema(), (b, v) => {
    const n = v.map(x => num(x));
    [b.x, b.y, b.velX, b.velY] = n.slice(1, 5);
    b.ownerId = playerIds[n[5]] ?? '';
    b.color = WEAPONS[WEAPON_IDS[n[6]] ?? 'pistol'].color;
    b.size = PROJECTILE_SIZE;
  });
  return true;
}

/** Update, add and remove map entries so they match the rows (keyed by column 0) */
function merge<T>(map: Map<string, T>, list: unknown[][], create: () => T, read: (t: T, row: unknown[]) => void): void {
  const present = new Set<string>();
  for (const row of list) {
    const id = String(row[0]);
    present.add(id);
    let entry = map.get(id);
    if (!entry) map.set(id, entry = create());
    read(entry, row);
  }
  for (const id of map.keys()) if (!present.has(id)) map.delete(id);
}
