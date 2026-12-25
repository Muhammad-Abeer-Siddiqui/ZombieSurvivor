import {
  GameRoomState, PlayerSchema, ZombieSchema, CoinSchema, ProjectileSchema,
} from './GameRoomState';
import { Player, PlayerInput, sanitizePlayerInput } from '../entities/Player';
import { Zombie } from '../entities/Zombie';
import { Projectile } from '../entities/Projectile';
import { CoinPickup } from '../entities/CoinPickup';
import { CollisionSystem, AABB } from '../systems/CollisionSystem';
import { SpawnSystem } from '../systems/SpawnSystem';
import { DifficultySystem } from '../systems/DifficultySystem';
import { MAPS, MapConfig, regenerateTiles } from '../data/maps';
import { WEAPONS } from '../data/weapons';
import { ZOMBIE_TYPES } from '../data/zombies';
import { Vec2 } from '../utils/math';
import {
  TILE_SIZE, WAVE_DURATION, PLAYER_SPEED,
  SPEED_BOOST_COST, SPEED_BOOST_AMOUNT,
  DAMAGE_BOOST_COST, DAMAGE_BOOST_AMOUNT,
  MAX_HEALTH_BOOST_COST, MAX_HEALTH_BOOST_AMOUNT,
  HEALTH_REGEN_COST, HEALTH_REGEN_AMOUNT,
  SHIELD_COST, SHIELD_AMOUNT,
} from '../utils/constants';

export const MAX_ROOM_PLAYERS = 4;

/** Seconds a player's last input keeps applying when no new packet arrives. */
const INPUT_HOLD_TIME = 0.25;
/** How far a client may claim to be from its simulated position when shooting. */
const MAX_SHOT_OFFSET = 96;

export interface PurchaseResult {
  ok: boolean;
  itemId: string;
  type: 'weapon' | 'upgrade' | 'unknown';
}

const UPGRADES: Record<string, { cost: number; apply: (p: Player) => void }> = {
  speed_boost: { cost: SPEED_BOOST_COST, apply: p => { p.speedBonus += SPEED_BOOST_AMOUNT; } },
  damage_boost: { cost: DAMAGE_BOOST_COST, apply: p => { p.damageBonus += DAMAGE_BOOST_AMOUNT; } },
  max_health: {
    cost: MAX_HEALTH_BOOST_COST,
    apply: p => { p.maxHealth += MAX_HEALTH_BOOST_AMOUNT; p.health = p.maxHealth; },
  },
  health_regen: { cost: HEALTH_REGEN_COST, apply: p => { p.healthRegen += HEALTH_REGEN_AMOUNT; } },
  shield: { cost: SHIELD_COST, apply: p => { p.shield += SHIELD_AMOUNT; p.maxShield += SHIELD_AMOUNT; } },
};

interface Member {
  player: Player;
  /** Latest input; `age` is seconds since it arrived, 0 = not used by a tick yet */
  input: PlayerInput | null;
  age: number;
}

/**
 * The authoritative match: zombies, waves, damage, money. It used to be the
 * server's room; now it runs in the host player's browser. It knows nothing
 * about networking, and `state` is its only output.
 */
export class GameSimulation {
  readonly state: GameRoomState;

  private members = new Map<string, Member>();
  /** Players who dropped out, so a reconnect gets their money and guns back */
  private departed = new Map<string, { player: Player; info: PlayerSchema }>();
  private zombies: Zombie[] = [];
  private projectiles: Projectile[] = [];
  private coins: CoinPickup[] = [];
  private walls: AABB[] = [];
  private map!: MapConfig;
  private spawnSystem = new SpawnSystem();
  private difficultySystem = new DifficultySystem();

  constructor(state: GameRoomState = new GameRoomState()) {
    this.state = state;
    this.spawnSystem.onWaveStart = (wave) => {
      this.state.wave = wave;
      // Dead players keep the wave they died on
      for (const { player } of this.members.values()) if (player.alive) player.setWave(wave);
    };
    this.spawnSystem.onWaveComplete = () => { this.state.waveTimer = WAVE_DURATION; };
  }

  /** Continue a match from the last state seen, after its host disappeared */
  static takeOver(state: GameRoomState): GameSimulation {
    const sim = new GameSimulation(state);
    for (const [id, ps] of state.players) {
      sim.members.set(id, { player: restorePlayer(ps), input: null, age: 0 });
    }
    if (state.status === 'waiting') return sim;

    sim.loadMap();
    const s = sim.spawnSystem;
    s.waveNumber = state.wave;
    s.zombiesToSpawn = state.spawn.total;
    s.zombiesSpawnedThisWave = state.spawn.spawned;
    s.waveActive = state.spawn.active;
    s.waveCooldown = state.spawn.cooldown;
    s.waveCooldownTimer = state.spawn.cooldownTimer;
    const config = sim.difficultySystem.getWaveConfig(state.wave);
    s.spawnInterval = config.spawnInterval;

    for (const [id, zs] of state.zombies) {
      const z = new Zombie(
        zs.x, zs.y, ZOMBIE_TYPES[zs.type] ?? ZOMBIE_TYPES.basic,
        config.speedMultiplier, config.healthMultiplier, config.damageMultiplier,
      );
      z.netId = id;
      z.maxHealth = zs.maxHealth;
      z.health = zs.health;
      z.spawnTimer = zs.spawnTimer;
      sim.zombies.push(z);
    }
    for (const [id, cs] of state.coins) {
      const c = new CoinPickup(cs.x, cs.y, cs.value);
      c.netId = id;
      c.lifetime = cs.lifetime;
      sim.coins.push(c);
    }
    state.projectiles.clear(); // bullets live for a moment; not worth restoring
    return sim;
  }

  // ==================== Players ====================

  /** Returns false when the room is full */
  addPlayer(id: string, name: unknown, color: unknown): boolean {
    if (this.members.has(id)) return true;
    if (this.members.size >= MAX_ROOM_PLAYERS) return false;

    const back = this.departed.get(id);
    this.departed.delete(id);
    const map = this.state.status === 'waiting' ? MAPS[0] : this.map;
    const player = back?.player ?? new Player(
      (map.width / 2) * TILE_SIZE + (Math.random() - 0.5) * 64,
      (map.height / 2) * TILE_SIZE + (Math.random() - 0.5) * 64,
    );
    if (!back && this.state.status === 'playing') player.setWave(Math.max(1, this.state.wave));
    this.members.set(id, { player, input: null, age: 0 });

    const ps = back?.info ?? new PlayerSchema();
    ps.order = 1 + Math.max(-1, ...Array.from(this.state.players.values(), p => p.order));
    if (!back) {
      ps.name = String(name ?? '').trim().slice(0, 20) || `Player ${this.members.size}`;
      ps.color = /^#[0-9a-f]{6}$/i.test(String(color)) ? String(color) : '#e53935';
    }
    this.state.players.set(id, ps);
    writePlayer(player, ps);
    return true;
  }

  removePlayer(id: string): void {
    const member = this.members.get(id);
    const info = this.state.players.get(id);
    if (member && info) this.departed.set(id, { player: member.player, info });
    this.members.delete(id);
    this.state.players.delete(id);
  }

  setInput(id: string, raw: unknown): void {
    const input = sanitizePlayerInput(raw);
    const member = this.members.get(id);
    if (!input || !member) return;
    // Reload, weapon switch and a quick click are one-packet presses. If two
    // packets land in the same tick, carry them over so the newer packet can't
    // erase them.
    if (member.input && member.age === 0) {
      input.shooting = input.shooting || member.input.shooting;
      input.reloading = input.reloading || member.input.reloading;
      if (input.switchToSlot === -1) input.switchToSlot = member.input.switchToSlot;
    }
    member.input = input;
    member.age = 0;
  }

  purchase(id: string, itemId: string): PurchaseResult {
    const player = this.members.get(id)?.player;
    const weapon = Object.prototype.hasOwnProperty.call(WEAPONS, itemId) ? WEAPONS[itemId] : undefined;
    const upgrade = Object.prototype.hasOwnProperty.call(UPGRADES, itemId) ? UPGRADES[itemId] : undefined;
    const type = weapon ? 'weapon' : upgrade ? 'upgrade' : 'unknown';
    const cost = weapon?.cost ?? upgrade?.cost ?? 0;
    const refused: PurchaseResult = { ok: false, itemId, type };

    if (this.state.status !== 'playing' || !player?.alive || cost <= 0 || player.money < cost) return refused;
    if (weapon) {
      if (!player.addWeapon(itemId)) return refused;
    } else {
      upgrade!.apply(player);
    }
    player.money -= cost;
    return { ok: true, itemId, type };
  }

  // ==================== Match ====================

  /** Only a waiting room can start; otherwise a player could reset a live match */
  start(mapIndex: number = 0): void {
    if (this.state.status !== 'waiting' || this.members.size === 0) return;
    this.state.mapIndex = MAPS[mapIndex] ? mapIndex : 0;
    this.state.mapSeed = 1 + Math.floor(Math.random() * 2147483646);
    this.loadMap();

    this.spawnSystem.reset();
    this.state.wave = 0;
    this.state.waveTimer = 0;

    // Scatter players around the center
    let i = 0;
    for (const { player } of this.members.values()) {
      const angle = (i++ / this.members.size) * Math.PI * 2;
      player.pos.x = (this.map.width / 2) * TILE_SIZE + Math.cos(angle) * 48;
      player.pos.y = (this.map.height / 2) * TILE_SIZE + Math.sin(angle) * 48;
    }
    this.state.status = 'playing';
    this.writeState();
  }

  private loadMap(): void {
    const base = MAPS[this.state.mapIndex] ?? MAPS[0];
    // Own copy of the tiles, since MAPS is shared with the rest of the game
    this.map = { ...base, tiles: base.tiles.map(row => [...row]) };
    regenerateTiles(this.map, this.state.mapSeed);
    this.walls = CollisionSystem.getWallRects(this.map.tiles, this.map.width, this.map.height);
    this.state.mapWidth = this.map.width;
    this.state.mapHeight = this.map.height;
    this.spawnSystem.setWalls(this.walls);
    this.spawnSystem.setMapBounds(this.map.width, this.map.height);
  }

  /** Advance the match by `dt` seconds (meant for a fixed 1/30) */
  step(dt: number): void {
    if (this.state.status !== 'playing') return;
    this.updatePlayers(dt);
    for (const p of this.projectiles) p.update(dt);
    this.updateZombies(dt);
    this.updateSpawning(dt);
    this.updateCollisions(dt);
    this.updateCoins(dt);
    this.projectiles = this.projectiles.filter(p => p.alive);
    this.zombies = this.zombies.filter(z => z.alive);
    this.coins = this.coins.filter(c => c.alive);
    // An empty room isn't a lost match: everybody may just be reconnecting
    if (this.members.size > 0 && this.alivePlayers().length === 0) this.state.status = 'gameover';
    this.writeState();
  }

  private updatePlayers(dt: number): void {
    for (const [id, member] of this.members) {
      const { player } = member;
      if (!player.alive) continue;

      const input = member.input ?? sanitizePlayerInput({ aimAngle: player.angle })!;
      // Packets don't line up with ticks, so a held key keeps applying across
      // short gaps. After a longer gap (paused, lagging out) the player stops.
      if (member.age > INPUT_HOLD_TIME) {
        input.moveX = 0;
        input.moveY = 0;
        input.shooting = false;
        input.sprinting = false;
      }
      member.age += dt;

      // Runs every tick, input or not, so reloads, regen and invincibility keep
      // counting. Movement is swept, so fast players can't cross a wall.
      player.updateFromInput(dt, input, this.walls);
      input.reloading = false; // one-packet presses are used up by this tick
      input.switchToSlot = -1;

      if (!input.shooting) continue;
      // Fire from where the player sees themselves, unless that is too far from
      // the simulated position or on the other side of a wall.
      const { x, y } = player.pos;
      const trusted = Math.hypot(input.predictedX - x, input.predictedY - y) <= MAX_SHOT_OFFSET
        && CollisionSystem.hasLineOfSight(x, y, input.predictedX, input.predictedY, this.walls);
      this.projectiles.push(...player.tryShoot(
        true, id, trusted ? input.predictedX : x, trusted ? input.predictedY : y,
      ));
    }
  }

  private updateZombies(dt: number): void {
    for (const z of this.zombies) {
      const target = this.nearestPlayer(z.pos);
      if (!target) return;
      const hits = z.updateServer(
        dt, target.pos, target.size, this.walls,
        this.map.tiles, this.walls, this.map.width, this.map.height,
      );
      for (const hit of hits) {
        // Zombies can't attack through walls
        if (!CollisionSystem.hasLineOfSight(z.pos.x, z.pos.y, target.pos.x, target.pos.y, this.walls, false, false)) continue;
        if (target.invincibleTimer > 0) continue;
        target.takeDamage(hit.damage);
        if (target.alive) {
          target.knockbackX = hit.knockbackX;
          target.knockbackY = hit.knockbackY;
        }
      }
    }
  }

  private updateSpawning(dt: number): void {
    const positions = this.alivePlayers().map(p => p.pos);
    if (positions.length === 0) return;

    const spawner = this.spawnSystem;
    spawner.registerZombies(this.zombies);
    const config = this.difficultySystem.getWaveConfig(Math.max(1, this.state.wave));
    this.zombies.push(...spawner.update(dt, positions, config));

    if (!spawner.waveActive && !spawner.waveCooldown) {
      this.state.waveTimer -= dt;
      if (this.state.waveTimer <= 0) {
        const next = this.difficultySystem.getWaveConfig(spawner.waveNumber + 1);
        spawner.startNextWave(next.zombieCount);
        spawner.spawnInterval = next.spawnInterval;
      }
    }
  }

  private updateCollisions(dt: number): void {
    CollisionSystem.processProjectileWallCollision(this.projectiles, this.walls, dt);

    const killers = new Map<Zombie, string>();
    const killed = CollisionSystem.processProjectileHits(this.projectiles, this.zombies, (zombie, projectile) => {
      if (!zombie.alive) killers.set(zombie, projectile.ownerId);
    });
    for (const zombie of killed) {
      const killer = this.members.get(killers.get(zombie) ?? '')?.player ?? this.nearestPlayer(zombie.pos);
      if (killer) killer.kills++;
      this.coins.push(new CoinPickup(zombie.pos.x, zombie.pos.y, zombie.moneyValue));
    }

    const players = this.alivePlayers();
    pushApart(players);
    for (const p of players) CollisionSystem.resolveWallCollision(p, this.walls);
    const zombies = this.zombies.filter(z => z.alive);
    pushApart(zombies);
    for (const z of zombies) CollisionSystem.resolveWallCollision(z, this.walls);
  }

  private updateCoins(dt: number): void {
    for (const coin of this.coins) {
      coin.update(dt);
      const nearest = coin.alive ? this.nearestPlayer(coin.pos) : null;
      if (!nearest) continue;
      coin.applyMagnet(dt, nearest.pos);
      CollisionSystem.resolveWallCollision(coin, this.walls);
      if (coin.canCollect(nearest.pos, nearest.size)) {
        nearest.addMoney(coin.value);
        coin.alive = false;
      }
    }
  }

  // ==================== Output ====================

  private writeState(): void {
    const { state } = this;
    for (const [id, { player }] of this.members) writePlayer(player, state.players.get(id)!);

    this.writeEntities(this.zombies, state.zombies, () => new ZombieSchema(), (z, zs) => {
      zs.type = z.config.id;
      zs.x = z.pos.x;
      zs.y = z.pos.y;
      zs.angle = z.angle;
      zs.health = z.health;
      zs.maxHealth = z.maxHealth;
      zs.size = z.size;
      zs.color = z.config.color;
      zs.hitFlashTimer = z.hitFlashTimer;
      zs.spawnTimer = z.spawnTimer;
      zs.spawnDuration = z.spawnDuration;
    });
    this.writeEntities(this.projectiles, state.projectiles, () => new ProjectileSchema(), (p, ps) => {
      ps.x = p.pos.x;
      ps.y = p.pos.y;
      ps.velX = p.velocity.x;
      ps.velY = p.velocity.y;
      ps.ownerId = p.ownerId;
      ps.color = p.color;
      ps.size = p.size;
    });
    this.writeEntities(this.coins, state.coins, () => new CoinSchema(), (c, cs) => {
      cs.x = c.pos.x;
      cs.y = c.pos.y;
      cs.value = c.value;
      cs.lifetime = c.lifetime;
    });

    const s = this.spawnSystem;
    state.spawn = {
      total: s.zombiesToSpawn,
      spawned: s.zombiesSpawnedThisWave,
      active: s.waveActive,
      cooldown: s.waveCooldown,
      cooldownTimer: s.waveCooldownTimer,
    };
  }

  private writeEntities<E extends { netId: string }, S>(
    entities: E[], out: Map<string, S>, create: () => S, write: (e: E, s: S) => void,
  ): void {
    const present = new Set<string>();
    for (const e of entities) {
      if (!e.netId) e.netId = String(this.state.nextId++);
      present.add(e.netId);
      let s = out.get(e.netId);
      if (!s) out.set(e.netId, s = create());
      write(e, s);
    }
    for (const id of out.keys()) if (!present.has(id)) out.delete(id);
  }

  // ==================== Helpers ====================

  private alivePlayers(): Player[] {
    return Array.from(this.members.values(), m => m.player).filter(p => p.alive);
  }

  private nearestPlayer(from: Vec2): Player | null {
    let nearest: Player | null = null;
    let best = Infinity;
    for (const { player } of this.members.values()) {
      if (!player.alive) continue;
      const d = (player.pos.x - from.x) ** 2 + (player.pos.y - from.y) ** 2;
      if (d < best) {
        best = d;
        nearest = player;
      }
    }
    return nearest;
  }
}

function pushApart(entities: (Player | Zombie)[]): void {
  for (let i = 0; i < entities.length; i++) {
    for (let j = i + 1; j < entities.length; j++) {
      CollisionSystem.resolveEntityCollision(entities[i], entities[j]);
    }
  }
}

function writePlayer(player: Player, ps: PlayerSchema): void {
  const weapon = player.currentWeapon;
  ps.x = player.pos.x;
  ps.y = player.pos.y;
  ps.angle = player.angle;
  ps.health = player.health;
  ps.maxHealth = player.maxHealth;
  ps.shield = player.shield;
  ps.maxShield = player.maxShield;
  ps.money = player.money;
  ps.moneyEarned = player.totalMoneyEarned;
  ps.kills = player.kills;
  ps.wave = player.wave;
  ps.alive = player.alive;
  ps.sprintTimer = player.sprintTimer;
  ps.speed = player.speed;
  ps.damageBonus = player.damageBonus;
  ps.healthRegen = player.healthRegen;
  ps.weaponIds = player.weapons.map(w => w.config.id).join(',');
  ps.weaponIndex = player.currentWeaponIndex;
  ps.weaponName = weapon.config.name;
  ps.weaponAmmo = weapon.currentAmmo;
  ps.weaponMaxAmmo = weapon.config.magazineSize;
  ps.weaponReloading = weapon.isReloading;
  ps.weaponReloadTimer = weapon.reloadTimer;
  ps.weaponReloadDuration = weapon.config.reloadTime;
}

function restorePlayer(ps: PlayerSchema): Player {
  const player = new Player(ps.x, ps.y);
  for (const id of ps.weaponIds.split(',')) player.addWeapon(id); // no-op for the pistol
  player.currentWeaponIndex = ps.weaponIndex < player.weapons.length ? ps.weaponIndex : 0;
  const weapon = player.currentWeapon;
  weapon.currentAmmo = ps.weaponAmmo;
  weapon.isReloading = ps.weaponReloading;
  weapon.reloadTimer = ps.weaponReloadTimer;
  player.angle = ps.angle;
  player.health = ps.health;
  player.maxHealth = ps.maxHealth;
  player.shield = ps.shield;
  player.maxShield = ps.maxShield;
  player.money = ps.money;
  player.totalMoneyEarned = ps.moneyEarned;
  player.kills = ps.kills;
  player.wave = ps.wave;
  player.alive = ps.alive;
  player.sprintTimer = ps.sprintTimer;
  player.speedBonus = ps.speed - PLAYER_SPEED;
  player.damageBonus = ps.damageBonus;
  player.healthRegen = ps.healthRegen;
  return player;
}
