import colyseus from 'colyseus';
import type { Client } from '@colyseus/core';

const { Room } = colyseus;
import {
  GameRoomState, PlayerSchema, ZombieSchema, CoinSchema, ProjectileSchema,
  Player, PlayerInput,
  Zombie, Projectile, CoinPickup,
  CollisionSystem, AABB,
  SpawnSystem, DifficultySystem,
  MAPS, MapConfig, regenerateTiles,
  TILE_SIZE, WAVE_DURATION,
  WEAPONS,
  SPEED_BOOST_COST, SPEED_BOOST_AMOUNT,
  DAMAGE_BOOST_COST, DAMAGE_BOOST_AMOUNT,
  MAX_HEALTH_BOOST_COST, MAX_HEALTH_BOOST_AMOUNT,
  HEALTH_REGEN_COST, HEALTH_REGEN_AMOUNT,
  SHIELD_COST, SHIELD_AMOUNT,
  vec2, Vec2,
} from '@zombie-survivor/shared';

export class GameRoom extends Room<GameRoomState> {
  maxClients = 4;

  // Internal server-only game state (shared entities)
  private serverPlayers = new Map<string, Player>();
  private serverZombies: Zombie[] = [];
  private serverProjectiles: Projectile[] = [];
  private serverCoins: CoinPickup[] = [];
  private walls: AABB[] = [];
  private mapConfig!: MapConfig;

  // Input queues per client
  private inputQueues = new Map<string, PlayerInput[]>();
  // Last processed input for each player (for shooting/reload state)
  private lastInputs = new Map<string, PlayerInput>();

  // Systems
  private spawnSystem = new SpawnSystem();
  private difficultySystem = new DifficultySystem();

  // Game timing
  private waveTimer: number = 0;
  private gameTime: number = 0;

  // ID counters for Schema sync
  private nextZombieId = 0;
  private nextCoinId = 0;
  private nextProjectileId = 0;

  // Shop items (server-side purchase validation)
  private shopItems: { id: string; cost: number; type: 'weapon' | 'upgrade' }[] = [];

  private buildShopItems(): void {
    const items: { id: string; cost: number; type: 'weapon' | 'upgrade' }[] = [];
    for (const [id, config] of Object.entries(WEAPONS)) {
      if (config.cost > 0) {
        items.push({ id, cost: config.cost, type: 'weapon' });
      }
    }
    items.push({ id: 'speed_boost', cost: SPEED_BOOST_COST, type: 'upgrade' });
    items.push({ id: 'damage_boost', cost: DAMAGE_BOOST_COST, type: 'upgrade' });
    items.push({ id: 'max_health', cost: MAX_HEALTH_BOOST_COST, type: 'upgrade' });
    items.push({ id: 'health_regen', cost: HEALTH_REGEN_COST, type: 'upgrade' });
    items.push({ id: 'shield', cost: SHIELD_COST, type: 'upgrade' });
    this.shopItems = items;
  }

  onCreate(_options: any): void {
    this.setState(new GameRoomState());
    this.state.status = 'waiting';
    this.buildShopItems();

    // ---- Message handlers ----

    this.onMessage('input', (client: Client, input: PlayerInput) => {
      const queue = this.inputQueues.get(client.sessionId);
      if (!queue) return;
      queue.push(input);
      this.lastInputs.set(client.sessionId, input);
      // Keep only last 10
      if (queue.length > 10) queue.splice(0, queue.length - 10);
    });

    this.onMessage('ready', (_client: Client) => {
      // Ready check handled in game loop
    });

    this.onMessage('selectMap', (client: Client, mapIndex: number) => {
      // Host selects map (Phase 4)
      if (mapIndex >= 0 && mapIndex < MAPS.length) {
        // Store for when game starts
        (this as any).__selectedMap = MAPS[mapIndex].name;
      }
    });

    this.onMessage('startGame', (_client: Client) => {
      // Force start (Phase 4: host only)
      this.startGame();
    });

    /** Tell one client whether their purchase was accepted (drives purchase audio). */
    const replyPurchase = (client: Client, ok: boolean, itemId: string, type: 'weapon' | 'upgrade' | 'unknown'): void => {
      client.send('shopResult', { ok, itemId, type });
    };

    // Shop purchase handler
    this.onMessage('shopPurchase', (client: Client, itemId: string) => {
      const player = this.serverPlayers.get(client.sessionId);
      if (!player || !player.alive) return replyPurchase(client, false, itemId, 'unknown');

      const item = this.shopItems.find(i => i.id === itemId);
      if (!item) return replyPurchase(client, false, itemId, 'unknown');

      if (player.money < item.cost) return replyPurchase(client, false, itemId, item.type);

      if (item.type === 'weapon') {
        if (!player.addWeapon(itemId as any)) return replyPurchase(client, false, itemId, item.type);
      } else {
        switch (itemId) {
          case 'speed_boost': player.speedBonus += SPEED_BOOST_AMOUNT; break;
          case 'damage_boost': player.damageBonus += DAMAGE_BOOST_AMOUNT; break;
          case 'max_health':
            player.maxHealth += MAX_HEALTH_BOOST_AMOUNT;
            player.health = player.maxHealth;
            break;
          case 'health_regen': player.healthRegen += HEALTH_REGEN_AMOUNT; break;
          case 'shield':
            player.shield += SHIELD_AMOUNT;
            player.maxShield += SHIELD_AMOUNT;
            break;
          default: return replyPurchase(client, false, itemId, 'unknown');
        }
      }
      player.money -= item.cost;
      replyPurchase(client, true, itemId, item.type);
      // Changes propagate via next syncState
      console.log(`[Shop] ${client.sessionId} purchased ${itemId} for $${item.cost}`);
    });

    // Game loop at 30Hz
    this.setSimulationInterval((dt) => this.gameLoop(dt), 1000 / 30);

    console.log('[GameRoom] Created');
  }

  onJoin(client: Client, options?: { playerName?: string; playerColor?: string }): void {
    console.log(`[GameRoom] ${client.sessionId} joined`);

    this.inputQueues.set(client.sessionId, []);

    // Place player near center (or map center if game already started)
    let spawnX: number, spawnY: number;
    if (this.mapConfig) {
      spawnX = (this.mapConfig.width / 2) * TILE_SIZE + (Math.random() - 0.5) * 64;
      spawnY = (this.mapConfig.height / 2) * TILE_SIZE + (Math.random() - 0.5) * 64;
    } else {
      spawnX = 25 * TILE_SIZE + (Math.random() - 0.5) * 64;
      spawnY = 25 * TILE_SIZE + (Math.random() - 0.5) * 64;
    }
    const player = new Player(spawnX, spawnY);
    this.serverPlayers.set(client.sessionId, player);

    const ps = new PlayerSchema();
    ps.x = spawnX;
    ps.y = spawnY;
    ps.name = options?.playerName || `Player ${this.serverPlayers.size}`;
    ps.color = options?.playerColor || '#e53935';
    this.state.players.set(client.sessionId, ps);
  }

  onLeave(client: Client, _consented: boolean): void {
    console.log(`[GameRoom] ${client.sessionId} left`);
    this.inputQueues.delete(client.sessionId);
    this.lastInputs.delete(client.sessionId);
    this.serverPlayers.delete(client.sessionId);
    this.state.players.delete(client.sessionId);

    if (this.serverPlayers.size === 0) {
      this.disconnect();
    }
  }

  onDispose(): void {
    console.log('[GameRoom] Disposed');
  }

  // ==================== Game Start ====================

  private startGame(): void {
    const mapName = (this as any).__selectedMap;
    const found = MAPS.find(m => m.name === mapName);
    this.mapConfig = found || MAPS[0];

    // Generate deterministic map tiles with a seed shared to all clients
    const mapSeed = Math.floor(Math.random() * 2147483647);
    regenerateTiles(this.mapConfig, mapSeed);

    this.walls = CollisionSystem.getWallRects(
      this.mapConfig.tiles, this.mapConfig.width, this.mapConfig.height,
    );
    // Keep spawns out of walls (and off the map edge).
    this.spawnSystem.setWalls(this.walls);

    this.state.status = 'playing';
    this.state.mapWidth = this.mapConfig.width;
    this.state.mapHeight = this.mapConfig.height;
    this.state.mapIndex = MAPS.indexOf(this.mapConfig);
    this.state.mapSeed = mapSeed;

    this.spawnSystem.reset();
    this.spawnSystem.setMapBounds(this.mapConfig.width, this.mapConfig.height);
    this.spawnSystem.waveCooldown = true;
    this.spawnSystem.waveCooldownTimer = 3;

    this.spawnSystem.onWaveStart = (wave: number) => {
      this.state.wave = wave;
      for (const player of this.serverPlayers.values()) {
        // Only update wave for alive players — dead players keep the wave they died on
        if (player.alive) {
          player.setWave(wave);
        }
      }
    };
    this.spawnSystem.onWaveComplete = () => {
      this.waveTimer = WAVE_DURATION;
    };

    this.state.wave = 0;
    this.gameTime = 0;
    this.waveTimer = 0;
    this.nextZombieId = 0;
    this.nextCoinId = 0;
    this.nextProjectileId = 0;

    // Scatter players
    let i = 0;
    for (const [sid, player] of this.serverPlayers) {
      const offset = 48;
      const angle = (i / this.serverPlayers.size) * Math.PI * 2;
      player.pos.x = (this.mapConfig.width / 2) * TILE_SIZE + Math.cos(angle) * offset;
      player.pos.y = (this.mapConfig.height / 2) * TILE_SIZE + Math.sin(angle) * offset;
      i++;
    }

    console.log(`[GameRoom] Game started on map: ${this.mapConfig.name}`);
  }

  // ==================== Authoritative Game Loop (20Hz) ====================

  private gameLoop(dt: number): void {
    const delta = dt / 1000; // ms → seconds

    // Game starts via startGame message (from lobby)
    if (this.state.status !== 'playing') return;

    this.gameTime += delta;

    // 1. Process queued inputs
    this.processInputs(delta);

    // 2. Handle shooting
    this.handleShooting();

    // 3. Update projectiles
    this.updateProjectiles(delta);

    // 4. Update zombies (AI targeting nearest player)
    this.updateZombies(delta);

    // 5. Spawn system & waves
    this.updateSpawning(delta);

    // 6. Collisions (entities vs walls, projectile hits) — pass delta for segment tracing
    this.processCollisions(delta);

    // 7. Coin pickups + magnet (must run after wall collision resolution)
    this.processCoins(delta);

    // 8. Cleanup dead entities
    this.cleanupDead();

    // 9. Check game over
    this.checkGameOver();

    // 10. Assign server-side IDs to new entities before sync
    this.assignIds();

    // 11. Sync internal state → Colyseus Schema
    this.syncState();
  }

  // ==================== Core Systems ====================

  private processInputs(dt: number): void {
    for (const [sessionId, player] of this.serverPlayers) {
      if (!player.alive) continue;

      const queue = this.inputQueues.get(sessionId);
      if (!queue || queue.length === 0) continue;

      // Take the most recent input (skip stale queued inputs)
      const input = queue.pop()!;
      queue.length = 0; // discard older inputs
      this.lastInputs.set(sessionId, input);

      // Walls are passed in so the authoritative move is swept, not
      // teleported-then-corrected — fast players can't cross a wall.
      player.updateFromInput(dt, input, this.walls);
    }
  }

  private handleShooting(): void {
    for (const [sessionId, player] of this.serverPlayers) {
      if (!player.alive) continue;

      const lastInput = this.lastInputs.get(sessionId);
      const isShooting = lastInput ? lastInput.shooting : false;

      const newProjectiles = player.tryShoot(isShooting, sessionId, lastInput?.predictedX, lastInput?.predictedY);
      if (newProjectiles.length > 0) {
        this.serverProjectiles.push(...newProjectiles);
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.serverProjectiles) {
      if (p.alive) p.update(dt);
    }
  }

  private updateZombies(dt: number): void {
    for (const z of this.serverZombies) {
      if (!z.alive) continue;

      const target = this.findNearestAlivePlayer(z.pos);
      if (target) {
        const damageEvents = z.updateServer(
          dt, target.pos, target.size,
          this.walls,
          this.mapConfig.tiles,
          this.walls,
          this.mapConfig.width,
          this.mapConfig.height,
        );
        for (const event of damageEvents) {
          // Check line-of-sight — don't let zombies attack through walls
          if (!CollisionSystem.hasLineOfSight(z.pos.x, z.pos.y, target.pos.x, target.pos.y, this.walls, false, false)) {
            continue;
          }
          // Apply damage to the target player directly (targetId is '' in the event)
          const victim = target;
          if (victim && victim.invincibleTimer <= 0) {
            victim.takeDamage(event.damage);
            if (victim.alive) {
              victim.knockbackX = event.knockbackX;
              victim.knockbackY = event.knockbackY;
            }
          }
        }
      }
    }
  }

  private updateSpawning(dt: number): void {
    const playerPositions: Vec2[] = [];
    for (const player of this.serverPlayers.values()) {
      if (player.alive) playerPositions.push(player.pos);
    }
    if (playerPositions.length === 0) return;

    // Difficulty scaling
    const currentWave = this.difficultySystem.currentWave || Math.max(1, this.state.wave);
    const waveConfig = this.difficultySystem.getWaveConfig(currentWave);

    this.spawnSystem.registerZombies(this.serverZombies);
    const newZombies = this.spawnSystem.update(dt, playerPositions, waveConfig);
    if (newZombies.length > 0) {
      this.serverZombies.push(...newZombies);
    }

    // Wave progression
    if (!this.spawnSystem.waveActive && !this.spawnSystem.waveCooldown) {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        const nextWave = Math.max(1, this.spawnSystem.waveNumber + 1);
        const nextConfig = this.difficultySystem.getWaveConfig(nextWave);
        this.spawnSystem.startNextWave(nextConfig.zombieCount);
        this.spawnSystem.spawnInterval = nextConfig.spawnInterval;
        this.state.wave = nextWave;
      }
    }
  }

  private processCollisions(dt: number): void {
    // Projectile vs walls (pass dt for segment-based corner-gap fix)
    CollisionSystem.processProjectileWallCollision(this.serverProjectiles, this.walls, dt);

    // Projectile vs zombies (get kill credits)
    const killedZombies = CollisionSystem.processProjectileHits(this.serverProjectiles, this.serverZombies);

    // Assign kill credits and coin drops
    for (const zombie of killedZombies) {
      // Find who killed this zombie by checking projectile owner
      let killerId: string | null = null;
      for (const proj of this.serverProjectiles) {
        if (proj.hitEntities.has(zombie.config.id + '_' + zombie.pos.x + '_' + zombie.pos.y)) {
          killerId = proj.ownerId;
          break;
        }
      }

      // Credit the killer, or fallback to nearest alive player
      const recipient = killerId && this.serverPlayers.has(killerId)
        ? this.serverPlayers.get(killerId)!
        : this.findNearestAlivePlayer(zombie.pos);

      if (recipient) {
        recipient.kills++;
        const coin = new CoinPickup(zombie.pos.x, zombie.pos.y, zombie.moneyValue);
        this.serverCoins.push(coin);
      }
    }

    // Player vs walls
    for (const player of this.serverPlayers.values()) {
      if (player.alive) CollisionSystem.resolveWallCollision(player, this.walls);
    }

    // Player vs player (push apart)
    const alivePlayers = Array.from(this.serverPlayers.values()).filter(p => p.alive);
    for (let i = 0; i < alivePlayers.length; i++) {
      for (let j = i + 1; j < alivePlayers.length; j++) {
        CollisionSystem.resolveEntityCollision(alivePlayers[i], alivePlayers[j]);
      }
    }

    // Zombie vs walls
    for (const z of this.serverZombies) {
      if (z.alive) CollisionSystem.resolveWallCollision(z, this.walls);
    }

    // Zombie vs zombie (repulsion)
    const aliveZombies = this.serverZombies.filter(z => z.alive);
    for (let i = 0; i < aliveZombies.length; i++) {
      for (let j = i + 1; j < aliveZombies.length; j++) {
        CollisionSystem.resolveEntityCollision(aliveZombies[i], aliveZombies[j]);
      }
    }
  }

  private processCoins(dt: number): void {
    for (const coin of this.serverCoins) {
      if (!coin.alive) continue;
      coin.update(dt);

      // Magnet effect pulls coin towards nearest alive player
      const nearest = this.findNearestAlivePlayer(coin.pos);
      if (nearest) {
        coin.applyMagnet(dt, nearest.pos);
        // Push coin out of walls so it doesn't pass through them
        CollisionSystem.resolveWallCollision(coin, this.walls);
        if (coin.canCollect(nearest.pos, nearest.size)) {
          nearest.addMoney(coin.value);
          coin.alive = false;
        }
      }
    }
  }

  private cleanupDead(): void {
    this.serverProjectiles = this.serverProjectiles.filter(p => p.alive);
    this.serverZombies = this.serverZombies.filter(z => z.alive);
    this.serverCoins = this.serverCoins.filter(c => c.alive);
  }

  private checkGameOver(): void {
    const aliveCount = Array.from(this.serverPlayers.values()).filter(p => p.alive).length;
    if (aliveCount === 0) {
      this.state.status = 'gameover';
      console.log('[GameRoom] Game over — all players dead');
      this.lock();
    }
  }

  // ==================== Schema Sync ====================

  private syncState(): void {
    // --- Players ---
    for (const [sessionId, player] of this.serverPlayers) {
      let ps = this.state.players.get(sessionId);
      if (!ps) {
        ps = new PlayerSchema();
        this.state.players.set(sessionId, ps);
      }
      ps.x = player.pos.x;
      ps.y = player.pos.y;
      ps.angle = player.angle;
      ps.health = player.health;
      ps.maxHealth = player.maxHealth;
      ps.shield = player.shield;
      ps.maxShield = player.maxShield;
      ps.money = player.money;
      ps.kills = player.kills;
      ps.wave = player.wave;
      ps.alive = player.alive;
      ps.sprintTimer = player.sprintTimer;
      const weapon = player.currentWeapon;
      ps.weaponReloading = weapon.isReloading;
      ps.weaponReloadTimer = weapon.reloadTimer;
      ps.weaponReloadDuration = weapon.config.reloadTime;
      ps.weaponName = weapon.config.name;
      ps.weaponAmmo = weapon.currentAmmo;
      ps.weaponMaxAmmo = weapon.config.magazineSize;
      ps.weaponCount = player.weapons.length;
      ps.weaponIndex = player.currentWeaponIndex;
    }
    // Remove stale player states
    for (const sid of this.state.players.keys()) {
      if (!this.serverPlayers.has(sid)) {
        this.state.players.delete(sid);
      }
    }

    // --- Zombies ---
    const aliveZombieIds = new Set<string>();
    for (const z of this.serverZombies) {
      if (!z.alive) continue;
      const id = z.config.id + '_' + (z as any).__serverId;
      aliveZombieIds.add(id);

      let zs = this.state.zombies.get(id);
      if (!zs) {
        zs = new ZombieSchema();
        this.state.zombies.set(id, zs);
      }
      zs.x = z.pos.x;
      zs.y = z.pos.y;
      zs.angle = z.angle;
      zs.health = z.health;
      zs.maxHealth = z.maxHealth;
      zs.speed = z.speed;
      zs.size = z.size;
      zs.damage = z.damage;
      zs.color = z.config.color;
      zs.alive = z.alive;
      zs.hitFlashTimer = z.hitFlashTimer;
      zs.spawnTimer = z.spawnTimer;
      zs.spawnDuration = z.spawnDuration;
    }
    // Remove stale zombies
    for (const id of this.state.zombies.keys()) {
      if (!aliveZombieIds.has(id)) {
        this.state.zombies.delete(id);
      }
    }

    // --- Projectiles ---
    const aliveProjIds = new Set<string>();
    for (const p of this.serverProjectiles) {
      if (!p.alive) continue;
      const id = (p as any).__serverId;
      aliveProjIds.add(id);

      let ps = this.state.projectiles.get(id);
      if (!ps) {
        ps = new ProjectileSchema();
        this.state.projectiles.set(id, ps);
      }
      ps.x = p.pos.x;
      ps.y = p.pos.y;
      ps.velX = p.velocity.x;
      ps.velY = p.velocity.y;
      ps.damage = p.damage;
      ps.ownerId = p.ownerId;
      ps.color = p.color;
      ps.size = p.size;
    }
    for (const id of this.state.projectiles.keys()) {
      if (!aliveProjIds.has(id)) {
        this.state.projectiles.delete(id);
      }
    }

    // --- Coins ---
    const aliveCoinIds = new Set<string>();
    for (const c of this.serverCoins) {
      if (!c.alive) continue;
      const id = (c as any).__serverId;
      aliveCoinIds.add(id);

      let cs = this.state.coins.get(id);
      if (!cs) {
        cs = new CoinSchema();
        this.state.coins.set(id, cs);
      }
      cs.x = c.pos.x;
      cs.y = c.pos.y;
      cs.value = c.value;
      cs.alive = c.alive;
    }
    for (const id of this.state.coins.keys()) {
      if (!aliveCoinIds.has(id)) {
        this.state.coins.delete(id);
      }
    }

    // Wave timer
    this.state.waveTimer = this.waveTimer;
  }

  // ==================== Helpers ====================

  private findNearestAlivePlayer(from: Vec2): Player | null {
    let nearest: Player | null = null;
    let minDist = Infinity;

    for (const player of this.serverPlayers.values()) {
      if (!player.alive) continue;
      const dx = player.pos.x - from.x;
      const dy = player.pos.y - from.y;
      const dist = dx * dx + dy * dy;
      if (dist < minDist) {
        minDist = dist;
        nearest = player;
      }
    }
    return nearest;
  }

  // Assign server-side IDs to new entities for Schema sync keying
  private assignIds(): void {
    for (const z of this.serverZombies) {
      if ((z as any).__serverId === undefined) {
        (z as any).__serverId = `z_${this.nextZombieId++}`;
      }
    }
    for (const p of this.serverProjectiles) {
      if ((p as any).__serverId === undefined) {
        (p as any).__serverId = `p_${this.nextProjectileId++}`;
      }
    }
    for (const c of this.serverCoins) {
      if ((c as any).__serverId === undefined) {
        (c as any).__serverId = `c_${this.nextCoinId++}`;
      }
    }
  }
}
