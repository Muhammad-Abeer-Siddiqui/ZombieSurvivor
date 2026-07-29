import { Input } from './Input';
import { Camera } from './Camera';
import {
  Player, PlayerInput,
  Projectile, Zombie, CoinPickup,
  CollisionSystem, AABB,
  SpawnSystem, DifficultySystem,
  MAPS, MapConfig,
  angleBetween,
  TILE_SIZE, WAVE_DURATION,
} from '@zombie-survivor/shared';
import { ParticleSystem } from './systems/ParticleSystem';
import { HUD } from './ui/HUD';
import { Shop } from './ui/Shop';
import { MainMenu } from './ui/MainMenu';
import { GameOverScreen } from './ui/GameOverScreen';
import { MapSelect } from './ui/MapSelect';
import { WaveAnnouncement } from './ui/WaveAnnouncement';
import { PlayerRenderer } from './entities/PlayerRenderer';
import { ZombieRenderer } from './entities/ZombieRenderer';
import { ProjectileRenderer } from './entities/ProjectileRenderer';
import { CoinPickupRenderer } from './entities/CoinPickupRenderer';
import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS } from './utils/constants';

enum GameState {
  Menu,
  Playing,
  Paused,
  Shop,
  MapSelect,
  GameOver,
}

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private input: Input;
  private camera: Camera;
  private player!: Player;
  private projectiles: Projectile[] = [];
  private zombies: Zombie[] = [];
  private coinPickups: CoinPickup[] = [];
  private particleSystem: ParticleSystem;

  // Renderers
  private playerRenderer: PlayerRenderer;
  private zombieRenderer: ZombieRenderer;
  private projectileRenderer: ProjectileRenderer;
  private coinPickupRenderer: CoinPickupRenderer;

  // Floating text effects
  private floatingTexts: { text: string; x: number; y: number; timer: number; color: string }[] = [];

  // Wall hits
  private wallHits: Map<string, number> = new Map();
  private spawnSystem: SpawnSystem;
  private difficultySystem: DifficultySystem;

  // UI
  private hud: HUD;
  private shop: Shop;
  private mainMenu: MainMenu;
  private gameOverScreen: GameOverScreen;
  private mapSelect: MapSelect;
  private waveAnnouncement: WaveAnnouncement;

  // Map
  private currentMap!: MapConfig;
  private walls: AABB[] = [];

  // State
  private state: GameState = GameState.Menu;
  private waveTimer: number = 0;
  private gameTime: number = 0;
  private lastTime: number = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.input = new Input(canvas);
    this.camera = new Camera();
    this.particleSystem = new ParticleSystem();
    this.spawnSystem = new SpawnSystem();
    this.difficultySystem = new DifficultySystem();

    // Renderers
    this.playerRenderer = new PlayerRenderer();
    this.zombieRenderer = new ZombieRenderer();
    this.projectileRenderer = new ProjectileRenderer();
    this.coinPickupRenderer = new CoinPickupRenderer();

    this.hud = new HUD();
    this.shop = new Shop();
    this.mainMenu = new MainMenu();
    this.gameOverScreen = new GameOverScreen();
    this.mapSelect = new MapSelect();
    this.waveAnnouncement = new WaveAnnouncement();

    // Spawn system callbacks
    this.spawnSystem.onWaveStart = (wave: number) => {
      this.player.setWave(wave);
      this.waveAnnouncement.show(wave);
      this.difficultySystem.currentWave = wave;
    };
    this.spawnSystem.onWaveComplete = () => {
      this.waveTimer = WAVE_DURATION;
    };
  }

  start(): void {
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private loop = (now: number): void => {
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    this.input.update();
    this.update(dt);
    this.draw();

    requestAnimationFrame(this.loop);
  };

  private update(dt: number): void {
    this.camera.update(dt);

    switch (this.state) {
      case GameState.Menu: this.updateMenu(); break;
      case GameState.Playing: this.updatePlaying(dt); break;
      case GameState.Paused: this.updatePaused(); break;
      case GameState.MapSelect: this.updateMapSelect(); break;
      case GameState.GameOver: this.updateGameOver(); break;
    }
  }

  private draw(): void {
    const { ctx } = this;
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    switch (this.state) {
      case GameState.Menu: this.mainMenu.draw(ctx); break;
      case GameState.Playing: this.drawPlaying(); break;
      case GameState.Paused: this.drawPlaying(); this.drawPauseOverlay(); break;
      case GameState.MapSelect: this.mapSelect.draw(ctx); break;
      case GameState.GameOver: this.drawPlaying(); this.gameOverScreen.draw(ctx, this.player); break;
    }
  }

  // ============ Menu ============

  private updateMenu(): void {
    const result = this.mainMenu.handleInput((key) => this.input.isPressed(key));
    if (result === 'start') {
      this.mapSelect.reset();
      this.state = GameState.MapSelect;
    }
  }

  // ============ Map Select ============

  private updateMapSelect(): void {
    const selected = this.mapSelect.handleInput((key) => this.input.isPressed(key));
    if (selected) this.initGame(selected);
    if (this.input.isPressed('Escape')) this.state = GameState.Menu;
  }

  // ============ Paused ============

  private updatePaused(): void {
    if (this.input.isPressed('Escape') || this.input.isPressed('KeyP')) {
      this.state = GameState.Playing;
    }
  }

  private drawPauseOverlay(): void {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.fillStyle = COLORS.uiText;
    ctx.font = 'bold 48px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 20);
    ctx.fillStyle = '#888';
    ctx.font = '16px monospace';
    ctx.fillText('Press ESC or P to resume', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 30);
  }

  // ============ Game Over ============

  private updateGameOver(): void {
    const result = this.gameOverScreen.handleInput((key) => this.input.isPressed(key));
    if (result === 'restart') { this.mapSelect.reset(); this.state = GameState.MapSelect; }
    else if (result === 'menu') { this.state = GameState.Menu; }
  }

  // ============ Playing ============

  private updatePlaying(dt: number): void {
    this.gameTime += dt;
    const shopWasActive = this.shop.active;

    // Shop input
    if (this.shop.active) {
      const result = this.shop.handleInput((key) => this.input.isPressed(key), this.player);
      if (result.closed) this.shop.active = false;
    }

    // Open shop
    if (!this.shop.active && this.input.isPressed('KeyB')) {
      this.shop.active = true;
      this.shop.selectedIndex = 0;
      this.shop.buildItems();
    }

    // Pause
    if (!shopWasActive && !this.shop.active && (this.input.isPressed('Escape') || this.input.isPressed('KeyP'))) {
      this.state = GameState.Paused;
      return;
    }

    // Zoom
    const wheel = this.input.consumeWheelDelta();
    if (wheel !== 0) this.camera.handleScroll(wheel);

    // Player update
    if (!this.shop.active) {
      const moveDir = this.input.getMovementDir();
      const worldMouse = this.camera.screenToWorld(this.input.mousePos.x, this.input.mousePos.y);
      const aimAngle = angleBetween(this.player.pos, worldMouse);
      const playerInput: PlayerInput = {
        moveX: moveDir.x,
        moveY: moveDir.y,
        aimAngle,
        shooting: this.input.mouseDown,
        sprinting: this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight'),
        reloading: this.input.isPressed('KeyR'),
        switchToSlot: this.input.isPressed('Digit1') ? 0 : this.input.isPressed('Digit2') ? 1 : -1,
        sequence: 0,
      };
      this.player.updateFromInput(dt, playerInput);

      // Speed lines
      if (moveDir.x !== 0 || moveDir.y !== 0) {
        this.particleSystem.emit(
          this.player.pos.x - moveDir.x * this.player.size * 1.5,
          this.player.pos.y - moveDir.y * this.player.size * 1.5,
          this.player.isSprinting ? 4 : 1,
          {
            color: this.player.isSprinting ? '#80deea' : '#4fc3f7',
            speed: this.player.isSprinting ? 25 : 10,
            size: this.player.isSprinting ? 4 : 2,
            lifetime: this.player.isSprinting ? 0.5 : 0.3,
            spread: this.player.isSprinting ? 0.5 : 0.3,
          },
        );
      }

      // Shooting
      const newProjectiles = this.player.tryShoot(this.input.mouseDown);
      if (newProjectiles.length > 0) {
        this.projectiles.push(...newProjectiles);
        this.particleSystem.muzzleFlash(
          this.player.pos.x + Math.cos(this.player.angle) * this.player.size * 1.5,
          this.player.pos.y + Math.sin(this.player.angle) * this.player.size * 1.5,
          this.player.angle,
        );
      }
    }

    // Camera
    this.camera.follow(this.player.pos, dt);

    // Update projectiles
    for (const p of this.projectiles) {
      p.update(dt);
      if (p.alive) {
        this.particleSystem.emit(p.pos.x, p.pos.y, 1, {
          color: p.color, speed: 5, size: 1.5, lifetime: 0.15,
        });
      }
    }

    // Update zombies
    for (const z of this.zombies) {
      if (z.alive) {
        const damageEvents = z.updateServer(dt, this.player.pos, this.player.size, this.walls);
        for (const event of damageEvents) {
          if (this.player.invincibleTimer <= 0) {
            this.player.takeDamage(event.damage);
            if (this.player.alive) {
              this.player.knockbackX = event.knockbackX;
              this.player.knockbackY = event.knockbackY;
              this.camera.shake(8, 0.2);
            }
          }
        }
      }
    }

    // Spawn system
    this.spawnSystem.registerZombies(this.zombies);
    const currentWave = this.difficultySystem.currentWave || 1;
    const waveConfig = this.difficultySystem.getWaveConfig(currentWave);
    const newZombies = this.spawnSystem.update(
      dt, [this.player.pos], waveConfig.availableTypes,
      waveConfig.healthMultiplier, waveConfig.speedMultiplier,
    );
    if (newZombies.length > 0) this.zombies.push(...newZombies);

    // Wave timer
    if (!this.spawnSystem.waveActive && !this.spawnSystem.waveCooldown) {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) this.startNewWave();
    }

    // Projectile vs wall
    const hitWalls = CollisionSystem.processProjectileWallCollision(this.projectiles, this.walls);
    for (const w of hitWalls) {
      const key = `${Math.floor(w.x / TILE_SIZE)},${Math.floor(w.y / TILE_SIZE)}`;
      this.wallHits.set(key, (this.wallHits.get(key) || 0) + 1);
    }

    // Projectile vs zombie
    const killed = CollisionSystem.processProjectileHits(this.projectiles, this.zombies);
    for (const z of killed) {
      this.player.kills++;
      this.coinPickups.push(new CoinPickup(z.pos.x, z.pos.y, z.moneyValue));
      this.particleSystem.bloodSplat(z.pos.x, z.pos.y, 1.5);
      this.particleSystem.bloodDecal(z.pos.x, z.pos.y, 1.5);
      this.particleSystem.deathExplosion(z.pos.x, z.pos.y, z.config.color);
      this.camera.shake(2, 0.1);
    }

    // Wall collisions
    CollisionSystem.resolveWallCollision(this.player, this.walls);
    for (const z of this.zombies) {
      if (z.alive) CollisionSystem.resolveWallCollision(z, this.walls);
    }

    // Zombie vs zombie
    const aliveZombies = this.zombies.filter(z => z.alive);
    for (let i = 0; i < aliveZombies.length; i++) {
      for (let j = i + 1; j < aliveZombies.length; j++) {
        CollisionSystem.resolveEntityCollision(aliveZombies[i], aliveZombies[j]);
      }
    }

    // Cleanup
    this.projectiles = this.projectiles.filter(p => p.alive);
    this.zombies = this.zombies.filter(z => z.alive);
    this.coinPickups = this.coinPickups.filter(c => c.alive);

    // Coin pickup collection
    for (const coin of this.coinPickups) {
      if (coin.alive) {
        coin.update(dt);
        coin.applyMagnet(dt, this.player.pos);
        if (coin.canCollect(this.player.pos, this.player.size)) {
          this.player.addMoney(coin.value);
          coin.alive = false;
          this.floatingTexts.push({
            text: `+${coin.value}`,
            x: coin.pos.x, y: coin.pos.y,
            timer: 1.2, color: '#ffd54f',
          });
        }
      }
    }

    // Floating text
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= 40 * dt;
      ft.timer -= dt;
      if (ft.timer <= 0) this.floatingTexts.splice(i, 1);
    }

    // Particles
    this.particleSystem.update(dt);
    this.waveAnnouncement.update(dt);

    // Player death
    if (!this.player.alive) this.state = GameState.GameOver;
  }

  // ============ Game Init ============

  private initGame(map: MapConfig): void {
    this.currentMap = map;
    this.walls = CollisionSystem.getWallRects(map.tiles, map.width, map.height);

    const spawnX = (map.width / 2) * TILE_SIZE;
    const spawnY = (map.height / 2) * TILE_SIZE;
    this.player = new Player(spawnX, spawnY);

    this.projectiles = [];
    this.zombies = [];
    this.coinPickups = [];
    this.floatingTexts = [];
    this.wallHits = new Map();
    this.particleSystem.clear();
    this.spawnSystem.reset();
    this.spawnSystem.setMapBounds(map.width, map.height);
    this.difficultySystem.reset();
    this.gameTime = 0;
    this.waveTimer = 0;

    this.camera.pos = { x: spawnX, y: spawnY };
    this.camera.setZoom(1);

    this.spawnSystem.waveCooldown = true;
    this.spawnSystem.waveCooldownTimer = 2;

    this.state = GameState.Playing;
  }

  private startNewWave(): void {
    const wave = this.difficultySystem.currentWave + 1;
    const waveConfig = this.difficultySystem.getWaveConfig(wave);
    this.spawnSystem.startNextWave(waveConfig.zombieCount);
    this.spawnSystem.spawnInterval = waveConfig.spawnInterval;
  }

  // ============ Drawing ============

  private drawPlaying(): void {
    const { ctx } = this;

    ctx.save();
    ctx.translate(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.pos.x, -this.camera.pos.y);

    this.drawMap();

    // Render entities
    for (const p of this.projectiles) { if (p.alive) this.projectileRenderer.draw(ctx, p); }
    for (const z of this.zombies) { if (z.alive) this.zombieRenderer.draw(ctx, z); }

    this.particleSystem.draw(ctx);

    for (const c of this.coinPickups) { if (c.alive) this.coinPickupRenderer.draw(ctx, c); }
    if (this.player.alive) this.playerRenderer.draw(ctx, this.player);

    // Floating text
    for (const ft of this.floatingTexts) {
      const alpha = Math.min(1, ft.timer * 2);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#000';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // HUD
    this.hud.draw(ctx, this.player, this.waveAnnouncement.isActive());
    this.waveAnnouncement.draw(ctx);

    if (this.shop.active) {
      this.shop.draw(ctx, this.player, (cost) => this.shop.canAfford(cost, this.player));
    }
  }

  private drawMap(): void {
    const { ctx } = this;
    const bounds = this.camera.getVisibleBounds();

    const startTileX = Math.max(0, Math.floor(bounds.left / TILE_SIZE));
    const startTileY = Math.max(0, Math.floor(bounds.top / TILE_SIZE));
    const endTileX = Math.min(this.currentMap.width, Math.ceil(bounds.right / TILE_SIZE) + 1);
    const endTileY = Math.min(this.currentMap.height, Math.ceil(bounds.bottom / TILE_SIZE) + 1);

    // Floor
    ctx.fillStyle = this.currentMap.floorColor;
    ctx.fillRect(bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top);

    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 1;
    for (let tx = startTileX; tx < endTileX; tx++) {
      ctx.beginPath(); ctx.moveTo(tx * TILE_SIZE, bounds.top); ctx.lineTo(tx * TILE_SIZE, bounds.bottom); ctx.stroke();
    }
    for (let ty = startTileY; ty < endTileY; ty++) {
      ctx.beginPath(); ctx.moveTo(bounds.left, ty * TILE_SIZE); ctx.lineTo(bounds.right, ty * TILE_SIZE); ctx.stroke();
    }

    // Walls
    for (let ty = startTileY; ty < endTileY; ty++) {
      for (let tx = startTileX; tx < endTileX; tx++) {
        const tile = this.currentMap.tiles[ty]?.[tx];
        if (tile && tile !== 0) {
          const wx = tx * TILE_SIZE;
          const wy = ty * TILE_SIZE;

          ctx.fillStyle = this.currentMap.wallColor;
          ctx.fillRect(wx, wy, TILE_SIZE, TILE_SIZE);

          ctx.fillStyle = 'rgba(255,255,255,0.1)';
          ctx.fillRect(wx, wy, TILE_SIZE, 3);
          ctx.fillStyle = 'rgba(0,0,0,0.2)';
          ctx.fillRect(wx, wy + TILE_SIZE - 3, TILE_SIZE, 3);
          ctx.strokeStyle = 'rgba(0,0,0,0.3)';
          ctx.lineWidth = 1;
          ctx.strokeRect(wx, wy, TILE_SIZE, TILE_SIZE);

          // Wall cracks
          const hitCount = this.wallHits.get(`${tx},${ty}`) || 0;
          if (hitCount > 0) {
            ctx.strokeStyle = 'rgba(0,0,0,0.5)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            if (hitCount >= 3) {
              ctx.moveTo(wx + 2, wy + 2); ctx.lineTo(wx + TILE_SIZE / 2, wy + TILE_SIZE * 0.25); ctx.lineTo(wx + TILE_SIZE - 2, wy + 2);
              ctx.moveTo(wx + TILE_SIZE - 2, wy + TILE_SIZE - 2); ctx.lineTo(wx + TILE_SIZE * 0.7, wy + TILE_SIZE / 2); ctx.lineTo(wx + TILE_SIZE - 2, wy + TILE_SIZE * 0.3);
              ctx.moveTo(wx + 2, wy + TILE_SIZE - 2); ctx.lineTo(wx + TILE_SIZE * 0.3, wy + TILE_SIZE / 2); ctx.lineTo(wx + 2, wy + TILE_SIZE * 0.3);
              ctx.moveTo(wx + TILE_SIZE / 2, wy + TILE_SIZE * 0.25); ctx.lineTo(wx + TILE_SIZE / 2, wy + TILE_SIZE * 0.75);
            } else if (hitCount >= 2) {
              ctx.moveTo(wx + 4, wy + 4); ctx.lineTo(wx + TILE_SIZE / 2, wy + TILE_SIZE * 0.3); ctx.lineTo(wx + TILE_SIZE - 4, wy + TILE_SIZE - 4);
              ctx.moveTo(wx + TILE_SIZE - 8, wy + 8); ctx.lineTo(wx + TILE_SIZE * 0.6, wy + TILE_SIZE / 2);
            } else {
              ctx.moveTo(wx + 6, wy + 6); ctx.lineTo(wx + TILE_SIZE / 2, wy + TILE_SIZE * 0.3); ctx.lineTo(wx + TILE_SIZE - 6, wy + TILE_SIZE - 6);
            }
            ctx.stroke();
          }
        }
      }
    }
  }
}
