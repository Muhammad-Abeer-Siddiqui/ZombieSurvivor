import { Input } from './Input';
import { Camera } from './Camera';
import {
  Player, PlayerInput, Vec2,
  Projectile, Zombie, CoinPickup,
  CollisionSystem, AABB,
  SpawnSystem, DifficultySystem,
  GrenadeSystem, GrenadeTrajectory, ExplosionEvent, applyExplosionDamage, throwSpeedForDistance,
  GRENADE_RADIUS,
  MAPS, MapConfig, regenerateTiles,
  GameRoomState,
  angleBetween,
  PLAYER_SIZE,
  TILE_SIZE, WAVE_DURATION,
} from '@zombie-survivor/shared';
import { ParticleSystem } from './systems/ParticleSystem';
import { HUD } from './ui/HUD';
import { Shop } from './ui/Shop';
import { MainMenu } from './ui/MainMenu';
import { GameOverScreen } from './ui/GameOverScreen';
import { MapSelect } from './ui/MapSelect';
import { AudioSettingsPanel } from './ui/AudioSettingsPanel';
import { AudioManager } from './audio/AudioManager';
import { WaveAnnouncement } from './ui/WaveAnnouncement';
import { TouchUI } from './ui/TouchUI';
import { GAME_BUTTONS, SHOP_BUTTONS, PAUSE_BUTTONS } from './input/touchLayout';
import { PlayerRenderer } from './entities/PlayerRenderer';
import { ZombieRenderer } from './entities/ZombieRenderer';
import { ProjectileRenderer } from './entities/ProjectileRenderer';
import { CoinPickupRenderer } from './entities/CoinPickupRenderer';
import { GrenadeRenderer } from './entities/GrenadeRenderer';
import { ExplosionRenderer, ExplosionView } from './entities/ExplosionRenderer';
import { NetworkManager } from './networking/NetworkManager';
import { InputCollector } from './networking/InputCollector';
import { MultiplayerRenderer, ZombieView } from './networking/MultiplayerRenderer';
import { Interpolator } from './networking/Interpolator';
import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS, PLAYER_COLORS } from './utils/constants';

enum GameState {
  Menu,
  MultiplayerMenu, // Create/Join room, name, color
  Playing,
  Paused,
  Shop,
  MapSelect,
  GameOver,
  MultiplayerLobby,
  MultiplayerPlaying,
  AudioSettings,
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
  private mpParticleSystem: ParticleSystem;
  /** Track zombie positions/colors between frames for death-particle detection in MP */
  private prevMpZombieKeys: Set<string> = new Set();
  private mpZombieData: Map<string, { x: number; y: number; color: string }> = new Map();

  // Renderers
  private playerRenderer: PlayerRenderer;
  private zombieRenderer: ZombieRenderer;
  private projectileRenderer: ProjectileRenderer;
  private coinPickupRenderer: CoinPickupRenderer;

  // Grenades (single-player only until multiplayer sync lands)
  private grenadeSystem: GrenadeSystem = new GrenadeSystem();
  private grenadeRenderer: GrenadeRenderer = new GrenadeRenderer();
  private explosionRenderer: ExplosionRenderer = new ExplosionRenderer();
  /** True while G is held and a throw is being aimed. */
  private grenadeAiming: boolean = false;
  private grenadeTrajectory: GrenadeTrajectory | null = null;
  private explosions: ExplosionView[] = [];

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
  private touchUI: TouchUI;
  private audioSettingsPanel: AudioSettingsPanel;

  // ================= Audio =================
  private audio: AudioManager;
  /** Last music scene we handed to the audio manager, so state changes only switch once */
  private lastMusicState: GameState | null = null;
  /** Single-player weapon audio edge detection */
  private lastWeaponIndex: number = -1;
  private lastReloading: boolean = false;
  private footstepTimer: number = 0;
  private ambientTimer: number = 4;
  /** Multiplayer audio edge detection (schema is 30Hz, so compare snapshots) */
  private mpLastHealth: number = -1;
  private mpLastAlive: boolean = true;
  private mpLastAmmo: number = -1;
  private mpLastWeaponIndex: number = -1;
  private mpLastReloading: boolean = false;
  private mpEmptyTimer: number = 0;
  private mpSeenProjectiles: Set<string> = new Set();
  private mpPrevZombieHealth: Map<string, number> = new Map();
  private mpPrevCoinPos: Map<string, { x: number; y: number }> = new Map();

  // Multiplayer
  private networkManager: NetworkManager;
  private inputCollector: InputCollector;
  private multiplayerRenderer: MultiplayerRenderer;
  private mpState: GameRoomState | null = null;
  private mySessionId: string = '';
  private connectionMessage: string = '';
  private mpConnecting: boolean = false;
  private coinBobPhases: Map<string, number> = new Map();
  private mpInputTimer: number = 0;
  private readonly MP_INPUT_INTERVAL = 1 / 30;
  // Remote entity interpolation — render players/zombies slightly behind the
  // server so 30Hz snapshots turn into smooth movement at any frame rate.
  private interpolator: Interpolator = new Interpolator();
  private mpTime: number = 0;
  private readonly MP_INTERP_DELAY = 0.1;
  // Client-side prediction: separate from Schema to avoid rubberbanding
  private mpPredictedX: number = 0;
  private mpPredictedY: number = 0;
  private mpPredictedAngle: number = 0;
  private mpLastWave: number = 0;
  /** Seconds since the local player last pressed a movement key */
  private mpIdleTime: number = 0;
  private mpLastWeaponName: string = '';

  // Room system state
  private mpMenuMode: 'create' | 'join' = 'create';
  private mpPlayerName: string = '';
  private mpPlayerColor: string = PLAYER_COLORS[0];
  private mpRoomCode: string = '';
  private mpActiveTextField: 'none' | 'name' | 'code' = 'none';
  private mpSelectedColorIndex: number = 0;
  private mpMenuCursor: number = 0;
  /** Timestamp of the last "link copied" feedback in the lobby */
  private inviteCopiedAt: number = 0;

  // Map
  private currentMap!: MapConfig;
  private walls: AABB[] = [];

  // State
  private state: GameState = GameState.Menu;
  /** Where the game was before pausing (Playing or MultiplayerPlaying) so resume returns correctly */
  private prePauseState: GameState = GameState.Playing;
  /** Screen the audio settings panel returns to (main menu, or the pause overlay) */
  private audioSettingsReturnState: GameState = GameState.Menu;

  /** Pause-overlay menu rows — shared by drawing and hit-testing */
  private static readonly PAUSE_MENU = [
    { action: 'resume', label: 'RESUME', y: 330 },
    { action: 'audio', label: 'AUDIO SETTINGS', y: 396 },
    { action: 'quit', label: 'QUIT TO MENU', y: 462 },
  ] as const;
  private waveTimer: number = 0;
  private gameTime: number = 0;
  private lastTime: number = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.input = new Input(canvas);
    this.camera = new Camera();
    this.particleSystem = new ParticleSystem();
    this.mpParticleSystem = new ParticleSystem();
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
    this.touchUI = new TouchUI();

    // Audio — created up front so settings load immediately; the AudioContext
    // itself is only unlocked by the player's first click/keypress.
    this.audio = new AudioManager();
    this.audioSettingsPanel = new AudioSettingsPanel();
    this.audio.setMusicScene('menu');

    // Multiplayer
    this.networkManager = new NetworkManager();
    this.inputCollector = new InputCollector();
    this.multiplayerRenderer = new MultiplayerRenderer();

    // Network callbacks
    this.networkManager.onStateChange = (state: GameRoomState) => {
      this.mpState = state;

      // Transition lobby → playing when server starts game
      if (state.status === 'playing' && this.state === GameState.MultiplayerLobby) {
        this.enterMultiplayerMatch(state);
      }

      // Game over in multiplayer
      if (state.status === 'gameover' && this.state === GameState.MultiplayerPlaying) {
        this.state = GameState.GameOver;
      }

      // Wave change announcement
      if (this.state === GameState.MultiplayerPlaying && state.wave > this.mpLastWave) {
        this.mpLastWave = state.wave;
        this.waveAnnouncement.show(state.wave);
        this.audio.play('waveStart');
      }
    };

    // Server-confirmed shop purchase — the only source of truth in multiplayer
    this.networkManager.onShopResult = (result) => {
      if (result.ok) {
        this.audio.play(result.type === 'upgrade' ? 'purchaseUpgrade' : 'purchase');
      } else {
        this.audio.play('denied');
      }
    };

    this.networkManager.onStatusChange = (status) => {
      if (status.connected) {
        this.connectionMessage = 'Connected! Press ENTER to start...';
      } else if (status.error) {
        this.connectionMessage = `Connection failed: ${status.error}`;
      } else {
        // Leaving on purpose removes this listener, so the connection was lost
        if (this.inMultiplayerRoom()) {
          this.leaveMultiplayer();
          this.mpMenuMode = 'create';
          this.state = GameState.MultiplayerMenu;
        }
        this.connectionMessage = 'Failed: lost connection to the room';
      }
    };

    // Spawn system callbacks
    this.spawnSystem.onWaveStart = (wave: number) => {
      this.player.setWave(wave);
      this.waveAnnouncement.show(wave);
      this.difficultySystem.currentWave = wave;
      this.audio.play('waveStart');
    };
    this.spawnSystem.onWaveComplete = () => {
      this.waveTimer = WAVE_DURATION;
    };

    // Support invite links: /?room=ABC123 opens the join screen pre-filled
    this.applyInviteFromUrl();
  }

  /** Switch from the lobby into a running match, using the server's map */
  private enterMultiplayerMatch(state: GameRoomState): void {
    const map = MAPS[state.mapIndex] || this.findMapForState(state);
    this.currentMap = map;
    // Regenerate tiles using the server's seed so all clients see the same map
    if (state.mapSeed && state.mapSeed !== 0) {
      regenerateTiles(map, state.mapSeed);
    }
    this.walls = CollisionSystem.getWallRects(map.tiles, map.width, map.height);
    this.mySessionId = this.networkManager.sessionId;
    this.camera.pos = { x: state.mapWidth * 16, y: state.mapHeight * 16 };
    this.camera.setZoom(1);
    this.mpLastWave = 0;
    // Reset particle system for new game
    this.mpParticleSystem.clear();
    this.prevMpZombieKeys.clear();
    this.mpZombieData.clear();
    this.interpolator.clear();
    this.mpTime = 0;
    this.state = GameState.MultiplayerPlaying;
    // Reset client-side prediction for the new game
    this.mpPredictedX = 0;
    this.mpPredictedY = 0;
    this.mpPredictedAngle = 0;

    // Grenades are single-player only in this phase — keep them out of the
    // multiplayer shop so nobody can buy an item the server will reject.
    this.shop.grenadesAllowed = false;
    this.shop.buildItems();

    // Reset multiplayer audio edge-detection
    this.mpLastHealth = -1;
    this.mpLastAlive = true;
    this.mpLastAmmo = -1;
    this.mpLastWeaponIndex = -1;
    this.mpLastReloading = false;
    this.mpEmptyTimer = 0;
    this.mpSeenProjectiles.clear();
    this.mpPrevZombieHealth.clear();
    this.mpPrevCoinPos.clear();
    this.footstepTimer = 0;
    this.inputCollector.reset();
    this.mpIdleTime = 0;
    this.mpLastWeaponName = '';
    this.shop.active = false;
  }

  /** Disconnect and drop every trace of the match, whichever screen it ends from */
  private leaveMultiplayer(): void {
    this.networkManager.dispose();
    this.mpState = null;
    this.mpLastWave = 0;
    this.mpConnecting = false;
    this.connectionMessage = '';
    this.shop.active = false;
    this.interpolator.clear();
    this.setInviteRoomInUrl(null);
  }

  /** True while on any screen that belongs to a live room */
  private inMultiplayerRoom(): boolean {
    if (this.state === GameState.MultiplayerLobby || this.state === GameState.MultiplayerPlaying) return true;
    const paused = this.state === GameState.Paused ||
      (this.state === GameState.AudioSettings && this.audioSettingsReturnState === GameState.Paused);
    return paused && this.prePauseState === GameState.MultiplayerPlaying;
  }

  start(): void {
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private loop = (now: number): void => {
    try {
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;

      this.input.update();
      this.update(dt);
      this.draw();
    } catch (e) {
      console.error('Game loop error:', e);
      // Display error on canvas so user can see it
      this.ctx.fillStyle = '#000';
      this.ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      this.ctx.fillStyle = '#f00';
      this.ctx.font = '14px monospace';
      this.ctx.textAlign = 'left';
      this.ctx.fillText(`Error: ${e}`, 10, 20);
      if (e instanceof Error && e.stack) {
        this.ctx.fillText(e.stack.split('\n')[1], 10, 40);
      }
    }

    requestAnimationFrame(this.loop);
  };

  private update(dt: number): void {
    this.camera.update(dt);
    this.updateTouchContext();
    this.syncMusicScene();

    switch (this.state) {
      case GameState.Menu: this.updateMenu(); break;
      case GameState.MultiplayerMenu: this.updateMultiplayerMenu(); break;
      case GameState.Playing: this.updatePlaying(dt); break;
      case GameState.Paused: this.updatePaused(); break;
      case GameState.MapSelect: this.updateMapSelect(); break;
      case GameState.GameOver: this.updateGameOver(dt); break;
      case GameState.MultiplayerLobby: this.updateMultiplayerLobby(); break;
      case GameState.MultiplayerPlaying: this.updateMultiplayerPlaying(dt); break;
      case GameState.AudioSettings: this.updateAudioSettings(); break;
    }
  }

  /** Keep background music in step with the current screen (runs once per state change) */
  private syncMusicScene(): void {
    if (this.state === this.lastMusicState) return;
    this.lastMusicState = this.state;
    switch (this.state) {
      case GameState.Playing:
      case GameState.MultiplayerPlaying:
        this.audio.setMusicScene('game');
        break;
      case GameState.GameOver:
        this.audio.setMusicScene('gameover');
        break;
      case GameState.Paused:
        this.audio.pauseMusic();
        break;
      case GameState.AudioSettings:
        // Opened from the pause overlay: keep the game's music paused, don't
        // jump to menu music behind a frozen match.
        if (this.audioSettingsReturnState === GameState.Paused) this.audio.pauseMusic();
        else this.audio.setMusicScene('menu');
        break;
      default:
        this.audio.setMusicScene('menu');
        break;
    }
  }

  /** Which on-screen touch buttons are active per state + the weapon slot for the GUN toggle */
  private updateTouchContext(): void {
    switch (this.state) {
      case GameState.Playing:
      case GameState.MultiplayerPlaying: {
        const inShop = this.shop.active;
        this.input.setTouchButtons(inShop ? SHOP_BUTTONS : GAME_BUTTONS);
        // While shopping every touch is a tap (buy rows, close footer), so
        // disable the joystick/aim zones so taps aren't swallowed.
        this.input.setGameplayTouch(!inShop);
        if (this.state === GameState.Playing && this.player) {
          this.input.setWeaponSlot(this.player.currentWeaponIndex);
        } else {
          const lp = this.mpState?.players.get(this.mySessionId);
          if (lp) this.input.setWeaponSlot(lp.weaponIndex);
        }
        break;
      }
      case GameState.Paused:
        this.input.setTouchButtons(PAUSE_BUTTONS);
        this.input.setGameplayTouch(false);
        break;
      default:
        this.input.setTouchButtons([]);
        this.input.setGameplayTouch(false);
    }
  }

  private draw(): void {
    const { ctx } = this;
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    switch (this.state) {
      case GameState.Menu: this.mainMenu.draw(ctx); break;
      case GameState.MultiplayerMenu: this.drawMultiplayerMenu(); break;
      case GameState.Playing: this.drawPlaying(); break;
      case GameState.Paused:
        if (this.prePauseState === GameState.MultiplayerPlaying) {
          this.drawMultiplayerPlaying();
        } else {
          this.drawPlaying();
        }
        this.drawPauseOverlay();
        break;
      case GameState.MapSelect: this.mapSelect.draw(ctx); break;
      case GameState.GameOver:
        if (this.mpState) {
          this.drawMultiplayerGameOver();
        } else {
          this.drawPlaying(); this.gameOverScreen.draw(ctx, this.player);
        }
        break;
      case GameState.MultiplayerLobby: this.drawMultiplayerLobby(); break;
      case GameState.MultiplayerPlaying: this.drawMultiplayerPlaying(); break;
      case GameState.AudioSettings: this.audioSettingsPanel.draw(ctx, this.audio); break;
    }

    // Mobile touch overlay — drawn last so buttons sit above everything
    if (this.input.touchActive &&
        (this.state === GameState.Playing ||
         this.state === GameState.Paused ||
         this.state === GameState.MultiplayerPlaying)) {
      this.touchUI.draw(ctx, this.input);
    }
  }

  // ============ Menu ============

  private updateMenu(): void {
    const previousOption = this.mainMenu.selectedOption;
    const result = this.mainMenu.handleInput(
      (key) => this.input.isPressed(key),
      this.input.justClicked,
      this.input.mousePos,
    );
    if (this.mainMenu.selectedOption !== previousOption) this.audio.play('uiSelect');

    if (result === 'start') {
      this.audio.play('uiClick');
      // Fresh layouts every run, with the spawn area and unreachable pockets fixed up
      for (const map of MAPS) regenerateTiles(map, Math.floor(Math.random() * 2147483647));
      this.mapSelect.reset();
      this.state = GameState.MapSelect;
    } else if (result === 'audio') {
      this.openAudioSettings(GameState.Menu);
    } else if (result === 'multiplayer') {
      this.audio.play('uiClick');
      // Reset room UI state
      this.connectionMessage = '';
      this.mpMenuMode = 'create';
      this.mpPlayerName = '';
      this.mpPlayerColor = PLAYER_COLORS[0];
      this.mpRoomCode = '';
      this.mpMenuCursor = 0;
      this.mpActiveTextField = 'none';
      this.mpSelectedColorIndex = 0;
      this.state = GameState.MultiplayerMenu;
    }
  }

  // ============ Map Select ============

  private updateMapSelect(): void {
    const selected = this.mapSelect.handleInput(
      (key) => this.input.isPressed(key),
      this.input.justClicked,
      this.input.mousePos,
    );
    if (selected) {
      this.audio.play('uiClick');
      this.initGame(selected);
    }
    if (this.input.isPressed('Escape')) {
      this.audio.play('uiClose');
      this.state = GameState.Menu;
    }
  }

  // ============ Audio settings ============

  /** Open the audio settings panel over the current screen and remember where to return */
  private openAudioSettings(returnState: GameState): void {
    this.audio.play('uiOpen');
    this.audioSettingsReturnState = returnState;
    this.audioSettingsPanel.open();
    this.state = GameState.AudioSettings;
  }

  private updateAudioSettings(): void {
    if (this.audioSettingsPanel.update(this.input, this.audio)) {
      this.state = this.audioSettingsReturnState;
    }
  }

  // ============ Paused ============

  private updatePaused(): void {
    if (this.input.isPressed('Escape') || this.input.isPressed('KeyP')) {
      this.audio.play('resume');
      this.state = this.prePauseState;
      return;
    }
    if (this.input.isPressed('KeyQ')) {
      this.pauseMenuAction('quit');
      return;
    }
    // Escape no longer has to be the only way to reach the sound settings.
    if (this.input.isPressed('KeyA')) {
      this.openAudioSettings(GameState.Paused);
      return;
    }

    // Clickable rows (touch uses the on-screen buttons drawn by TouchUI)
    if (this.input.justClicked && !this.input.touchActive) {
      const mx = this.input.mousePos.x;
      const my = this.input.mousePos.y;
      if (mx >= CANVAS_WIDTH / 2 - 150 && mx <= CANVAS_WIDTH / 2 + 150) {
        for (const row of Game.PAUSE_MENU) {
          if (my >= row.y && my <= row.y + 52) {
            this.pauseMenuAction(row.action);
            return;
          }
        }
      }
    }
  }

  private pauseMenuAction(action: 'resume' | 'audio' | 'quit'): void {
    if (action === 'resume') {
      this.audio.play('resume');
      this.state = this.prePauseState;
      return;
    }
    if (action === 'audio') {
      this.openAudioSettings(GameState.Paused);
      return;
    }
    this.audio.play('uiClick');
    // Quitting a multiplayer match also disconnects from the room
    if (this.prePauseState === GameState.MultiplayerPlaying) this.leaveMultiplayer();
    this.state = GameState.Menu;
  }

  private drawPauseOverlay(): void {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.fillStyle = COLORS.uiText;
    ctx.font = 'bold 48px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', CANVAS_WIDTH / 2, 280);

    if (this.input.touchActive) {
      // TouchUI draws the tappable versions of these rows
      return;
    }

    const hovered = this.input.mousePos.y;
    for (const row of Game.PAUSE_MENU) {
      const isHover = hovered >= row.y && hovered <= row.y + 52;
      ctx.fillStyle = isHover ? COLORS.uiButtonHover : COLORS.uiButton;
      ctx.fillRect(CANVAS_WIDTH / 2 - 150, row.y, 300, 52);
      ctx.strokeStyle = isHover ? COLORS.uiAccent : COLORS.uiBorder;
      ctx.lineWidth = isHover ? 2 : 1;
      ctx.strokeRect(CANVAS_WIDTH / 2 - 150, row.y, 300, 52);
      ctx.fillStyle = isHover ? COLORS.uiAccent : COLORS.uiText;
      ctx.font = 'bold 18px monospace';
      ctx.fillText(row.label, CANVAS_WIDTH / 2, row.y + 33);
    }

    ctx.fillStyle = '#888';
    ctx.font = '16px monospace';
    ctx.fillText('ESC / P resume  |  A audio settings  |  Q quit to menu', CANVAS_WIDTH / 2, 560);
  }

  // ============ Game Over ============

  private updateGameOver(dt: number): void {
    // Multiplayer game over — button or keyboard to exit
    if (this.mpState) {
      // Check click on the button
      const cx = CANVAS_WIDTH / 2;
      const btnY = CANVAS_HEIGHT - 100;
      if (this.input.justClicked) {
        const mx = this.input.mousePos.x;
        const my = this.input.mousePos.y;
        if (mx >= cx - 140 && mx <= cx + 140 && my >= btnY && my <= btnY + 50) {
          this.audio.play('uiClick');
          this.leaveMultiplayer();
          this.state = GameState.Menu;
          return;
        }
      }
      return;
    }
    // A grenade thrown just before dying still cooks off on the game-over
    // screen instead of freezing mid-air.
    this.updateGrenades(dt);

    const result = this.gameOverScreen.handleInput(
      this.input.justClicked,
      this.input.mousePos,
    );
    if (result === 'menu') {
      this.audio.play('uiClick');
      this.state = GameState.Menu;
    }
  }

  // ============ Multiplayer Room Menu ============

  /** Build the URL a player can share to join this room. */
  private getInviteUrl(roomId: string): string {
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('room', roomId);
    url.hash = '';
    return url.toString();
  }

  /** Keep the address bar in sync so the normal browser copy button also works. */
  private setInviteRoomInUrl(roomId: string | null): void {
    try {
      const url = new URL(window.location.href);
      if (roomId) {
        url.searchParams.set('room', roomId);
      } else {
        url.searchParams.delete('room');
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // replaceState can fail in sandboxed contexts; the link button still works
    }
  }

  /** Pre-fill the join form when the page is opened from an invite link. */
  private applyInviteFromUrl(): void {
    const invitedRoom = new URLSearchParams(window.location.search).get('room');
    if (!invitedRoom) return;

    this.mpRoomCode = invitedRoom.trim();
    this.mpMenuMode = 'join';
    this.state = GameState.MultiplayerMenu;
    this.connectionMessage = 'Invite link loaded — enter your name, then JOIN ROOM';
  }

  private copyInviteLink(): void {
    const roomId = this.networkManager.connectionStatus.roomId;
    if (!roomId) return;

    const link = this.getInviteUrl(roomId);
    const done = (): void => { this.inviteCopiedAt = performance.now(); };

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link)
        .then(done)
        .catch(() => { this.copyInviteFallback(link); done(); });
    } else {
      this.copyInviteFallback(link);
      done();
    }
  }

  /** Clipboard API needs a secure context (https/localhost); LAN http needs this. */
  private copyInviteFallback(text: string): void {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
    } catch {
      // Nothing else we can do; the URL is visible in the address bar
    }
    textarea.remove();
  }

  private connectMultiplayer(): void {
    if (this.mpConnecting) return; // a second click would open a second room
    if (this.mpMenuMode === 'join' && !this.mpRoomCode.trim()) {
      this.connectionMessage = 'Enter a room code first';
      return;
    }
    this.mpConnecting = true;
    this.connectionMessage = '';

    if (this.mpMenuMode === 'create') {
      this.networkManager.createRoom({
        playerName: this.mpPlayerName || 'Player',
        playerColor: this.mpPlayerColor,
      }).then(() => {
        // The player backed out while we were connecting
        if (this.state !== GameState.MultiplayerMenu) return this.leaveMultiplayer();
        this.mpConnecting = false;
        this.mySessionId = this.networkManager.sessionId;
        this.state = GameState.MultiplayerLobby;
        this.inviteCopiedAt = 0;
        this.setInviteRoomInUrl(this.networkManager.connectionStatus.roomId || null);
      }).catch((err) => {
        console.error('Failed to create room:', err);
        this.connectionMessage = `Failed to create room: ${NetworkManager.describeError(err)}`;
        this.mpConnecting = false;
      });
    } else {
      this.networkManager.joinRoomById(this.mpRoomCode.trim(), {
        playerName: this.mpPlayerName || 'Player',
        playerColor: this.mpPlayerColor,
      }).then(() => {
        // The player backed out while we were connecting
        if (this.state !== GameState.MultiplayerMenu) return this.leaveMultiplayer();
        this.mpConnecting = false;
        this.mySessionId = this.networkManager.sessionId;
        this.state = GameState.MultiplayerLobby;
        this.inviteCopiedAt = 0;
        this.setInviteRoomInUrl(this.networkManager.connectionStatus.roomId || null);
      }).catch((err) => {
        console.error('Failed to join room:', err);
        this.connectionMessage = `Failed to join: ${NetworkManager.describeError(err)}`;
        this.mpConnecting = false;
      });
    }
  }

  private updateMultiplayerMenu(): void {
    const cx = CANVAS_WIDTH / 2;

    if (this.input.isPressed('Escape') && !this.input.textMode) {
      this.audio.play('uiClose');
      this.input.stopTextCapture();
      if (this.mpConnecting) this.leaveMultiplayer(); // stop looking for the room
      this.state = GameState.Menu;
      return;
    }
    if (this.input.isPressed('Escape')) {
      this.input.stopTextCapture();
      return;
    }

    // Tab switching by clicking
    const tabW = 140, tabH = 40, tabY = 130;
    const createTabX = cx - tabW - 10;
    const joinTabX = cx + 10;

    // Update text buffers while in text mode
    if (this.input.textMode) {
      if (this.mpActiveTextField === 'name') {
        this.mpPlayerName = this.input.textBuffer;
      } else if (this.mpActiveTextField === 'code') {
        this.mpRoomCode = this.input.textBuffer;
      }
    }

    // Mouse click handling
    if (this.input.justClicked) {
      const mx = this.input.mousePos.x;
      const my = this.input.mousePos.y;

      // Tab clicks
      if (my >= tabY && my <= tabY + tabH) {
        if (mx >= createTabX && mx <= createTabX + tabW) {
          this.audio.play('uiClick');
          this.mpMenuMode = 'create';
          this.mpActiveTextField = 'none';
          this.input.stopTextCapture();
          return;
        }
        if (mx >= joinTabX && mx <= joinTabX + tabW) {
          this.audio.play('uiClick');
          this.mpMenuMode = 'join';
          this.mpActiveTextField = 'none';
          this.input.stopTextCapture();
          return;
        }
      }

      // Name field click
      if (mx >= cx - 120 && mx <= cx + 120 && my >= 210 && my <= 244) {
        this.mpActiveTextField = 'name';
        this.input.startTextCapture(this.mpPlayerName);
        return;
      }

      // Code field click (join mode only)
      if (this.mpMenuMode === 'join' && mx >= cx - 120 && mx <= cx + 120 && my >= 260 && my <= 294) {
        this.mpActiveTextField = 'code';
        this.input.startTextCapture(this.mpRoomCode);
        return;
      }

      // Color swatch clicks
      const swatchY = this.mpMenuMode === 'join' ? 340 : 290;
      const swatchStartX = cx - ((PLAYER_COLORS.length * 36) / 2);
      for (let i = 0; i < PLAYER_COLORS.length; i++) {
        const sx = swatchStartX + i * 36;
        if (mx >= sx && mx <= sx + 30 && my >= swatchY && my <= swatchY + 30) {
          this.mpSelectedColorIndex = i;
          this.mpPlayerColor = PLAYER_COLORS[i];
          return;
        }
      }

      // Button click
      const btnY = this.mpMenuMode === 'join' ? 430 : 370;
      if (mx >= cx - 130 && mx <= cx + 130 && my >= btnY && my <= btnY + 50) {
        this.audio.play('uiClick');
        this.input.stopTextCapture();
        this.connectMultiplayer();
        return;
      }
    }

    // ENTER also triggers the button
    if (this.input.isPressed('Enter')) {
      this.input.stopTextCapture();
      this.connectMultiplayer();
    }
  }

  private drawMultiplayerMenu(): void {
    const { ctx } = this;
    const cx = CANVAS_WIDTH / 2;
    const tabW = 140, tabH = 40;

    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Title
    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('MULTIPLAYER', cx, 80);

    // Tabs
    const tabY = 130;
    for (const mode of ['create', 'join'] as const) {
      const isActive = this.mpMenuMode === mode;
      const x = mode === 'create' ? cx - tabW - 10 : cx + 10;
      ctx.fillStyle = isActive ? COLORS.uiAccent : '#333';
      ctx.fillRect(x, tabY, tabW, tabH);
      ctx.strokeStyle = COLORS.uiBorder;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, tabY, tabW, tabH);
      ctx.fillStyle = isActive ? '#000' : '#888';
      ctx.font = 'bold 18px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(mode === 'create' ? 'CREATE' : 'JOIN', x + tabW / 2, tabY + 27);
    }

    // Name field
    const isNameActive = this.mpActiveTextField === 'name';
    ctx.fillStyle = '#888';
    ctx.font = '14px monospace';
    ctx.textAlign = 'right';
    ctx.fillText('Name:', cx - 130, 228);
    ctx.fillStyle = isNameActive ? '#222' : '#1a1a1a';
    ctx.fillRect(cx - 120, 210, 240, 34);
    ctx.strokeStyle = isNameActive ? COLORS.uiAccent : '#555';
    ctx.lineWidth = isNameActive ? 2 : 1;
    ctx.strokeRect(cx - 120, 210, 240, 34);
    ctx.fillStyle = '#fff';
    ctx.font = '16px monospace';
    ctx.textAlign = 'left';
    const nameText = this.mpPlayerName || (isNameActive ? '' : 'Player');
    ctx.fillText(nameText + (isNameActive && Math.floor(performance.now() / 500) % 2 === 0 ? '|' : ''), cx - 112, 233);

    // Code field (join mode only)
    if (this.mpMenuMode === 'join') {
      const isCodeActive = this.mpActiveTextField === 'code';
      ctx.fillStyle = '#888';
      ctx.font = '14px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('Code:', cx - 130, 278);
      ctx.fillStyle = isCodeActive ? '#222' : '#1a1a1a';
      ctx.fillRect(cx - 120, 260, 240, 34);
      ctx.strokeStyle = isCodeActive ? COLORS.uiAccent : '#555';
      ctx.lineWidth = isCodeActive ? 2 : 1;
      ctx.strokeRect(cx - 120, 260, 240, 34);
      ctx.fillStyle = '#fff';
      ctx.font = '16px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(this.mpRoomCode + (isCodeActive && Math.floor(performance.now() / 500) % 2 === 0 ? '|' : ''), cx - 112, 283);
    }

    // Color swatches
    const swatchY = this.mpMenuMode === 'join' ? 340 : 290;
    const swatchStartX = cx - ((PLAYER_COLORS.length * 36) / 2);
    ctx.fillStyle = '#888';
    ctx.font = '14px monospace';
    ctx.textAlign = 'right';
    ctx.fillText('Color:', swatchStartX - 6, swatchY + 20);
    for (let i = 0; i < PLAYER_COLORS.length; i++) {
      const sx = swatchStartX + i * 36;
      ctx.fillStyle = PLAYER_COLORS[i];
      ctx.beginPath();
      ctx.arc(sx + 15, swatchY + 15, 14, 0, Math.PI * 2);
      ctx.fill();
      if (i === this.mpSelectedColorIndex) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }

    // Button
    const btnY = this.mpMenuMode === 'join' ? 430 : 370;
    const btnLabel = this.mpMenuMode === 'create' ? 'CREATE ROOM' : 'JOIN ROOM';
    const canProceed = this.mpMenuMode === 'create' || this.mpRoomCode.trim().length > 0;
    ctx.fillStyle = canProceed ? '#4caf50' : '#333';
    ctx.fillRect(cx - 130, btnY, 260, 50);
    ctx.fillStyle = canProceed ? '#fff' : '#666';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(btnLabel, cx, btnY + 32);

    // Connection / invite message
    if (this.connectionMessage && !this.mpConnecting) {
      ctx.fillStyle = this.connectionMessage.startsWith('Failed') ? '#ef5350' : '#8bc34a';
      ctx.font = '12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(this.connectionMessage, cx, btnY + 80);
    }

    if (this.mpConnecting) {
      ctx.fillStyle = '#888';
      ctx.font = '16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(this.mpMenuMode === 'join' ? 'Looking for the room...' : 'Opening the room...', cx, btnY + 80);
    }

    ctx.fillStyle = '#666';
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Players connect directly, so they can see each other\'s IP address.', cx, CANVAS_HEIGHT - 90);

    ctx.fillStyle = '#555';
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Click fields to type  |  ENTER to confirm  |  ESC Back', cx, CANVAS_HEIGHT - 60);
  }

  // ============ Multiplayer Lobby ============

  private updateMultiplayerLobby(): void {
    if (this.input.isPressed('Escape')) {
      this.audio.play('uiClose');
      this.leaveMultiplayer();
      this.state = GameState.Menu;
      return;
    }

    // Joining a match already in progress: don't wait for the next state change
    if (this.mpState?.status === 'playing') {
      this.enterMultiplayerMatch(this.mpState);
      return;
    }

    // Copy invite link button
    if (this.input.justClicked) {
      const cx = CANVAS_WIDTH / 2;
      const mx = this.input.mousePos.x;
      const my = this.input.mousePos.y;
      if (mx >= cx - 130 && mx <= cx + 130 && my >= 202 && my <= 236) {
        this.audio.play('uiClick');
        this.copyInviteLink();
      }
    }

    // Click or ENTER on the START button
    if (this.mpState && this.mpState.players.size > 0) {
      const cx = CANVAS_WIDTH / 2;
      const btnY = CANVAS_HEIGHT - 200;

      // Mouse click on start button
      if (this.input.justClicked) {
        const mx = this.input.mousePos.x;
        const my = this.input.mousePos.y;
        if (mx >= cx - 130 && mx <= cx + 130 && my >= btnY && my <= btnY + 50) {
          this.audio.play('uiClick');
          this.networkManager.startGame();
          this.connectionMessage = 'Starting game...';
        }
      }

      // ENTER also triggers start
      if (this.input.isPressed('Enter')) {
        this.audio.play('uiClick');
        this.networkManager.startGame();
        this.connectionMessage = 'Starting game...';
      }
    }
  }

  private drawMultiplayerLobby(): void {
    const { ctx } = this;
    const cx = CANVAS_WIDTH / 2;

    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Room code display
    const roomId = this.networkManager.connectionStatus.roomId || '---';
    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ROOM CODE', cx, 100);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 52px monospace';
    ctx.fillText(roomId, cx, 165);
    ctx.fillStyle = '#666';
    ctx.font = '12px monospace';
    ctx.fillText('or send friends the invite link below', cx, 190);

    // Copy invite link button
    const copied = this.inviteCopiedAt > 0 && performance.now() - this.inviteCopiedAt < 1800;
    ctx.fillStyle = copied ? '#2e7d32' : '#1f4e79';
    ctx.fillRect(cx - 130, 202, 260, 34);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(copied ? 'LINK COPIED!' : 'COPY INVITE LINK', cx, 225);

    // Divider
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 200, 258);
    ctx.lineTo(cx + 200, 258);
    ctx.stroke();

    // Connected players
    ctx.fillStyle = '#888';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('Connected Players', cx, 290);

    if (this.mpState) {
      const players = Array.from(this.mpState.players.entries());
      const startY = 318;
      for (let i = 0; i < players.length; i++) {
        const [sid, ps] = players[i];
        const isLocal = sid === this.mySessionId;
        const y = startY + i * 40;

        // Color circle
        ctx.fillStyle = ps.color || '#888';
        ctx.beginPath();
        ctx.arc(cx - 100, y - 9, 10, 0, Math.PI * 2);
        ctx.fill();

        // Player name
        ctx.fillStyle = isLocal ? COLORS.uiAccent : '#ccc';
        ctx.font = '18px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`${ps.name}${isLocal ? ' (you)' : ''}`, cx - 78, y + 3);
      }
    }

    // START GAME button
    if (this.mpState && this.mpState.players.size > 0) {
      const btnY = CANVAS_HEIGHT - 200;
      ctx.textAlign = 'center';
      const isPlaying = this.mpState.status === 'playing';

      if (isPlaying) {
        ctx.fillStyle = '#4caf50';
        ctx.font = 'bold 22px monospace';
        ctx.fillText('Game starting...', cx, btnY + 32);
      } else {
        // Green start button
        ctx.fillStyle = '#4caf50';
        ctx.fillRect(cx - 130, btnY, 260, 50);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 20px monospace';
        ctx.fillText('START GAME', cx, btnY + 33);
      }
    }

    ctx.fillStyle = '#555';
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ESC: Leave room', cx, CANVAS_HEIGHT - 60);
  }

  private updateMultiplayerPlaying(dt: number): void {
    if (!this.mpState) return;

    // Checked here as well as on state changes, because the match can end while
    // the pause menu is open and the server sends nothing after that.
    if (this.mpState.status === 'gameover') {
      this.shop.active = false;
      this.state = GameState.GameOver;
      return;
    }

    // Mobile pause button → pause overlay (Escape would disconnect in MP)
    if (this.input.isPressed('TouchPause')) {
      this.audio.play('pause');
      this.prePauseState = GameState.MultiplayerPlaying;
      this.state = GameState.Paused;
      return;
    }

    // Press Escape to disconnect and return to menu (with the shop open it
    // only closes the shop, further down)
    if (this.input.isPressed('Escape') && !this.shop.active) {
      this.audio.play('uiClose');
      this.leaveMultiplayer();
      this.state = GameState.Menu;
      return;
    }

    // Advance the interpolation clock and record this frame's server snapshots
    this.mpTime += dt;
    this.networkManager.advance(dt);
    this.recordInterpolationSnapshots();

    // Zoom via scroll
    const wheel = this.input.consumeWheelDelta();
    if (wheel !== 0) this.camera.handleScroll(wheel);

    // Find local player in state
    const localPlayer = this.mpState.players.get(this.mySessionId);

    // Health and life-state cues come from the authoritative snapshot, so they
    // fire once per real change instead of once per prediction frame.
    if (localPlayer) {
      if (this.mpLastHealth >= 0 && localPlayer.health < this.mpLastHealth) {
        this.audio.play('playerHurt');
      }
      this.mpLastHealth = localPlayer.health;
      if (this.mpLastAlive && !localPlayer.alive) {
        this.audio.play('playerDeath');
      }
      this.mpLastAlive = localPlayer.alive;
    }

    if (localPlayer && localPlayer.alive) {
      // Initialize predicted position from Schema on first frame
      if (this.mpPredictedX === 0 && this.mpPredictedY === 0) {
        this.mpPredictedX = localPlayer.x;
        this.mpPredictedY = localPlayer.y;
        this.mpPredictedAngle = localPlayer.angle;
      }

      // Gather input every frame
      const input = this.inputCollector.collect(
        this.input, this.camera,
        { x: this.mpPredictedX, y: this.mpPredictedY },
        this.shop.active,
      );

      // Client-side prediction: move locally EVERY frame for smooth feel
      // Use the SAME speed as the server to prevent desync
      let moveSpeed = localPlayer.speed;
      if (input.sprinting && localPlayer.sprintTimer > 0) {
        moveSpeed *= 1.6; // match server's sprintSpeedMultiplier
      }
      // Same swept wall solver the server uses, so prediction and the
      // authoritative position agree even at high speed upgrades.
      const predEntity = { pos: { x: this.mpPredictedX, y: this.mpPredictedY }, size: PLAYER_SIZE };
      CollisionSystem.moveWithCollision(
        predEntity,
        input.moveX * moveSpeed * dt,
        input.moveY * moveSpeed * dt,
        this.walls,
      );
      this.mpPredictedX = predEntity.pos.x;
      this.mpPredictedY = predEntity.pos.y;
      if (input.aimAngle !== undefined) {
        this.mpPredictedAngle = input.aimAngle;
      }

      // Player vs player repulsion — push local player away from others
      for (const [sid, ps] of this.mpState.players) {
        if (sid === this.mySessionId || !ps.alive) continue;
        const dx = this.mpPredictedX - ps.x;
        const dy = this.mpPredictedY - ps.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const minDist = PLAYER_SIZE * 2;
        if (dist < minDist && dist > 0) {
          const overlap = (minDist - dist) / 2;
          const nx = dx / dist;
          const ny = dy / dist;
          this.mpPredictedX += nx * overlap;
          this.mpPredictedY += ny * overlap;
        }
      }

      // Server reconciliation: only correct if something pushed us externally
      // (knockback, other player collision, etc.). Normal movement prediction
      // is always ahead of the server due to latency, so we ignore small drift.
      const driftX = localPlayer.x - this.mpPredictedX;
      const driftY = localPlayer.y - this.mpPredictedY;
      const drift = Math.sqrt(driftX * driftX + driftY * driftY);
      if (drift > TILE_SIZE * 3) {
        // Big difference — something external moved us (knockback, push, respawn)
        this.mpPredictedX = localPlayer.x;
        this.mpPredictedY = localPlayer.y;
        this.mpPredictedAngle = localPlayer.angle;
      }
      // Small drift is normal (server is behind due to latency) — ignore it
      // Also drift from knockback is handled: the schema gets the server position
      // with knockback applied, and we let the server push show through.
      else if (drift > TILE_SIZE * 1.5) {
        // Moderate drift — gentle nudge (10%) to prevent long-term desync
        this.mpPredictedX += driftX * 0.1;
        this.mpPredictedY += driftY * 0.1;
      }
      // Standing still there is no latency offset to preserve, so settle exactly
      // where the server (and everyone else) has us.
      this.mpIdleTime = input.moveX !== 0 || input.moveY !== 0 ? 0 : this.mpIdleTime + dt;
      if (this.mpIdleTime > 0.3) {
        const settle = Math.min(1, dt * 8);
        this.mpPredictedX += (localPlayer.x - this.mpPredictedX) * settle;
        this.mpPredictedY += (localPlayer.y - this.mpPredictedY) * settle;
      }

      // === Weapon audio (local player) ===
      // A shot is confirmed by the server decrementing the magazine, so the
      // sound matches the real fire rate and never plays for a rejected shot.
      if (this.mpLastWeaponIndex !== -1 && this.mpLastWeaponIndex !== localPlayer.weaponIndex) {
        this.audio.play('weaponSwitch');
      }
      this.mpLastWeaponIndex = localPlayer.weaponIndex;
      // Same weapon only: switching to a smaller magazine is not a shot
      if (this.mpLastWeaponName === localPlayer.weaponName && localPlayer.weaponAmmo < this.mpLastAmmo) {
        this.audio.weaponShotByName(localPlayer.weaponName);
        this.mpParticleSystem.muzzleFlash(
          this.mpPredictedX + Math.cos(this.mpPredictedAngle) * PLAYER_SIZE * 1.5,
          this.mpPredictedY + Math.sin(this.mpPredictedAngle) * PLAYER_SIZE * 1.5,
          this.mpPredictedAngle,
        );
      }
      this.mpLastWeaponName = localPlayer.weaponName;
      this.mpLastAmmo = localPlayer.weaponAmmo;
      if (localPlayer.weaponReloading !== this.mpLastReloading) {
        this.audio.play(localPlayer.weaponReloading ? 'reloadStart' : 'reloadEnd');
        this.mpLastReloading = localPlayer.weaponReloading;
      }
      this.mpEmptyTimer -= dt;
      if (input.shooting && localPlayer.weaponAmmo <= 0 && !localPlayer.weaponReloading && this.mpEmptyTimer <= 0) {
        this.mpEmptyTimer = 0.4;
        this.audio.play('empty');
      }

      // Throttle input sending to match server rate (send at 30Hz)
      this.mpInputTimer -= dt;
      if (this.mpInputTimer <= 0) {
        this.mpInputTimer = this.MP_INPUT_INTERVAL;
        this.networkManager.sendInput(input);
        this.inputCollector.markSent();
      }

      // Camera follows local player
      this.camera.follow({ x: this.mpPredictedX, y: this.mpPredictedY }, dt);

      // === Particle effects ===
      // Trail particles when moving
      const moveDir = { x: input.moveX, y: input.moveY };
      if (moveDir.x !== 0 || moveDir.y !== 0) {
        const isSprinting = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');
        this.mpParticleSystem.emit(
          this.mpPredictedX - moveDir.x * PLAYER_SIZE * 1.5,
          this.mpPredictedY - moveDir.y * PLAYER_SIZE * 1.5,
          isSprinting ? 4 : 1,
          {
            color: isSprinting ? '#80deea' : '#4fc3f7',
            speed: isSprinting ? 25 : 10,
            size: isSprinting ? 4 : 2,
            lifetime: isSprinting ? 0.5 : 0.3,
            spread: isSprinting ? 0.5 : 0.3,
          },
        );
      }

      this.updateFootsteps(
        dt, moveDir,
        this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight'),
      );
    } else {
      // Dead or spectator: follow first alive player
      let foundAlive = false;
      for (const [, ps] of this.mpState.players) {
        if (ps.alive) {
          this.camera.follow({ x: ps.x, y: ps.y }, dt);
          foundAlive = true;
          break;
        }
      }
      if (!foundAlive) {
        // Everyone dead — camera stays put
      }
    }

    // === Zombie death detection for blood particles ===
    const currentZombieKeys = new Set(this.mpState.zombies.keys());
    // Keys that were in previous frame but not in current = died this frame
    for (const key of this.prevMpZombieKeys) {
      if (!currentZombieKeys.has(key)) {
        const data = this.mpZombieData.get(key);
        if (data) {
          this.audio.play('zombieDeath');
          this.mpParticleSystem.bloodSplat(data.x, data.y, 1.5);
          this.mpParticleSystem.bloodDecal(data.x, data.y, 1.5);
          this.mpParticleSystem.deathExplosion(data.x, data.y, data.color);
        }
      }
    }
    // Store current zombie data for next frame's death detection, and compare
    // health against the previous snapshot for hit cues (any player's bullets).
    this.mpZombieData.clear();
    const nextZombieHealth = new Map<string, number>();
    for (const [key, zs] of this.mpState.zombies) {
      this.mpZombieData.set(key, { x: zs.x, y: zs.y, color: zs.color });
      nextZombieHealth.set(key, zs.health);
      const prevHealth = this.mpPrevZombieHealth.get(key);
      if (prevHealth !== undefined && zs.health < prevHealth) {
        this.audio.play('zombieHit');
      }
    }
    this.mpPrevZombieHealth = nextZombieHealth;
    this.prevMpZombieKeys = currentZombieKeys;

    // Update coin bob phases
    for (const key of this.mpState.coins.keys()) {
      const phase = this.coinBobPhases.get(key) || Math.random() * Math.PI * 2;
      this.coinBobPhases.set(key, phase + dt * 4);
    }
    // Clean up stale coin phases
    for (const key of this.coinBobPhases.keys()) {
      if (!this.mpState.coins.has(key)) {
        this.coinBobPhases.delete(key);
      }
    }

    // === Coin pickup audio ===
    // The schema never says who collected a coin, so treat a coin vanishing
    // right next to us as ours. Only that client hears the pickup.
    const nextCoinPos = new Map<string, { x: number; y: number }>();
    for (const [key, cs] of this.mpState.coins) {
      nextCoinPos.set(key, { x: cs.x, y: cs.y });
    }
    for (const [key, pos] of this.mpPrevCoinPos) {
      if (nextCoinPos.has(key)) continue;
      const dx = pos.x - this.mpPredictedX;
      const dy = pos.y - this.mpPredictedY;
      if (dx * dx + dy * dy < 60 * 60) this.audio.play('coin');
    }
    this.mpPrevCoinPos = nextCoinPos;

    // === Remote gunshots ===
    // Each weapon fires a uniquely coloured projectile, so a newly seen
    // projectile owned by another player is a gunshot we should hear.
    const nextProjectiles = new Set<string>();
    const newRemoteShots = new Map<string, { color: string; x: number; y: number }>();
    for (const [key, ps] of this.mpState.projectiles) {
      nextProjectiles.add(key);
      if (ps.ownerId && ps.ownerId !== this.mySessionId &&
          !this.mpSeenProjectiles.has(key) && !newRemoteShots.has(ps.ownerId)) {
        newRemoteShots.set(ps.ownerId, { color: ps.color, x: ps.x, y: ps.y });
      }
    }
    this.mpSeenProjectiles = nextProjectiles;
    for (const shot of newRemoteShots.values()) {
      const dx = shot.x - this.mpPredictedX;
      const dy = shot.y - this.mpPredictedY;
      this.audio.remoteShot(shot.color, Math.sqrt(dx * dx + dy * dy));
    }

    // Wave announcement timer
    this.waveAnnouncement.update(dt);

    // Shop (multiplayer) — only when alive
    // localPlayer from line 715 is already in scope
    const shopWasActive = this.shop.active;
    if (localPlayer && localPlayer.alive) {
      // Handle shop input first (it may close itself via Esc/B)
      if (this.shop.active) {
        const adaptedShopPlayer = this.adaptPlayerForShop(localPlayer);
        const result = this.shop.handleInput(
          (key) => this.input.isPressed(key),
          adaptedShopPlayer as any,
          this.input.justClicked,
          this.input.mousePos,
        );
        // Purchase cues come from the server's shopResult message, not from
        // this call — the client can't know whether it was accepted.
        if (result.closed) {
          this.shop.active = false;
          this.audio.play('uiClose');
        }
      }
      // Then check for open — guarded so the same KeyB press can't close + reopen
      if (!this.shop.active && this.input.isPressed('KeyB') && !shopWasActive) {
        this.shop.active = true;
        this.shop.selectedIndex = 0;
        this.shop.grenadesAllowed = false;
        this.shop.buildItems();
        this.audio.play('uiOpen');
        this.shop.onPurchaseItem = (itemId: string) => {
          this.networkManager.purchase(itemId);
        };
      }
    } else if (this.shop.active) {
      // Close shop when dead/spectating
      this.shop.active = false;
    }

    // Update particle system
    this.mpParticleSystem.update(dt);
  }

  /** Feed the latest schema positions into the interpolation buffers */
  private recordInterpolationSnapshots(): void {
    if (!this.mpState) return;

    const activeKeys = new Set<string>();

    for (const [sessionId, ps] of this.mpState.players) {
      // Local player is predicted every frame; dead players aren't drawn.
      if (sessionId === this.mySessionId || !ps.alive) continue;
      const key = `p:${sessionId}`;
      activeKeys.add(key);
      this.interpolator.push(key, ps.x, ps.y, ps.angle, this.mpTime);
    }

    for (const [zombieId, zs] of this.mpState.zombies) {
      const key = `z:${zombieId}`;
      activeKeys.add(key);
      this.interpolator.push(key, zs.x, zs.y, zs.angle, this.mpTime);
    }

    this.interpolator.retain(activeKeys);
  }

  /** Build the draw view for a zombie, using its interpolated transform */
  private interpolatedZombie(key: string, zs: ZombieView, renderTime: number): ZombieView {
    const transform = this.interpolator.sample(`z:${key}`, renderTime);
    if (!transform) return zs;
    return {
      x: transform.x,
      y: transform.y,
      angle: transform.angle,
      size: zs.size,
      color: zs.color,
      health: zs.health,
      maxHealth: zs.maxHealth,
      hitFlashTimer: zs.hitFlashTimer,
      spawnTimer: zs.spawnTimer,
      spawnDuration: zs.spawnDuration,
    };
  }

  private drawMultiplayerPlaying(): void {
    if (!this.mpState) return;
    const { ctx } = this;
    const renderTime = this.mpTime - this.MP_INTERP_DELAY;

    ctx.save();
    ctx.translate(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.pos.x, -this.camera.pos.y);

    // Draw map (uses this.currentMap set during state sync)
    this.drawMap();

    // Draw projectiles
    for (const [key, ps] of this.mpState.projectiles) {
      this.multiplayerRenderer.drawProjectile(ctx, ps);
    }

    // Draw zombies (interpolated)
    for (const [key, zs] of this.mpState.zombies) {
      this.multiplayerRenderer.drawZombie(ctx, this.interpolatedZombie(key, zs, renderTime));
    }

    // Draw coins
    for (const [key, cs] of this.mpState.coins) {
      const phase = this.coinBobPhases.get(key) || 0;
      this.multiplayerRenderer.drawCoin(ctx, cs, phase);
    }

    // Draw particles
    this.mpParticleSystem.draw(ctx);

    // Draw all players (skip dead ones). The local player is already predicted
    // every frame; remote players use their interpolated transform.
    for (const [sessionId, ps] of this.mpState.players) {
      if (!ps.alive) continue;
      const isLocal = sessionId === this.mySessionId;
      if (isLocal) {
        this.multiplayerRenderer.drawPlayer(ctx, {
          x: this.mpPredictedX, y: this.mpPredictedY, angle: this.mpPredictedAngle,
          scale: ps.scale, color: ps.color, name: ps.name,
        }, true);
        continue;
      }
      const transform = this.interpolator.sample(`p:${sessionId}`, renderTime);
      this.multiplayerRenderer.drawPlayer(
        ctx,
        transform
          ? { x: transform.x, y: transform.y, angle: transform.angle, scale: ps.scale, color: ps.color, name: ps.name }
          : ps,
        false,
      );
    }

    ctx.restore();

    // Wave announcement (renders above game but below HUD)
    this.waveAnnouncement.draw(ctx);

    // HUD — find local player for stats
    const localPlayer = this.mpState.players.get(this.mySessionId);
    if (localPlayer && localPlayer.alive) {
      this.hud.draw(ctx, this.adaptPlayerState(localPlayer), this.waveAnnouncement.isActive());
    } else {
      // Dead or spectating overlay
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = 'bold 28px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(localPlayer && !localPlayer.alive ? 'YOU DIED' : 'SPECTATING', CANVAS_WIDTH / 2, 50);

      // Show alive players count
      let aliveCount = 0;
      for (const [, ps] of this.mpState.players) { if (ps.alive) aliveCount++; }
      ctx.fillStyle = '#888';
      ctx.font = '16px monospace';
      ctx.fillText(`Alive: ${aliveCount}`, CANVAS_WIDTH / 2, 80);

      // If dead, show stats of dead player
      if (localPlayer) {
        ctx.fillStyle = '#ffd54f';
        ctx.font = '14px monospace';
        ctx.fillText(`Kills: ${localPlayer.kills}  Money: $${localPlayer.money}  Wave: ${localPlayer.wave}`, CANVAS_WIDTH / 2, 110);
      }
    }

    // Shop overlay (multiplayer)
    if (this.shop.active && localPlayer) {
      const shopPlayer = this.adaptPlayerForShop(localPlayer);
      this.shop.draw(ctx, shopPlayer as any, (cost: number) => shopPlayer.money >= cost);
    }
  }

  /** Draw the multiplayer game-over leaderboard */
  private drawMultiplayerGameOver(): void {
    if (!this.mpState) return;
    const { ctx } = this;

    // Dark overlay
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Title
    ctx.fillStyle = '#c62828';
    ctx.font = 'bold 48px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('GAME OVER', CANVAS_WIDTH / 2, 80);

    // Wave reached
    ctx.fillStyle = '#888';
    ctx.font = '20px monospace';
    ctx.fillText(`Wave Reached: ${this.mpState.wave}`, CANVAS_WIDTH / 2, 125);

    // Leaderboard header
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Player', 160, 180);
    ctx.textAlign = 'right';
    ctx.fillText('Kills', CANVAS_WIDTH - 380, 180);
    ctx.fillText('Wave', CANVAS_WIDTH - 240, 180);
    ctx.fillText('Money', CANVAS_WIDTH - 120, 180);

    // Leaderboard rows — sort players by kills descending
    const players = Array.from(this.mpState.players.entries())
      .map(([id, ps]) => ({ id, name: ps.name, kills: ps.kills, wave: ps.wave, money: ps.money }))
      .sort((a, b) => b.kills - a.kills || b.money - a.money);

    ctx.font = '16px monospace';
    const startY = 220;
    const spacing = 32;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const isLocal = p.id === this.mySessionId;
      ctx.fillStyle = isLocal ? '#4fc3f7' : '#ccc';
      ctx.textAlign = 'left';
      ctx.fillText(`#${i + 1} ${p.name}${isLocal ? ' (you)' : ''}`, 160, startY + i * spacing);
      ctx.textAlign = 'right';
      ctx.fillText(`${p.kills}`, CANVAS_WIDTH - 380, startY + i * spacing);
      ctx.fillText(`${p.wave}`, CANVAS_WIDTH - 240, startY + i * spacing);
      ctx.fillText(`$${p.money}`, CANVAS_WIDTH - 120, startY + i * spacing);
    }

    // RETURN TO MENU button
    const cx = CANVAS_WIDTH / 2;
    const btnY = CANVAS_HEIGHT - 100;
    ctx.fillStyle = '#ffd54f';
    ctx.fillRect(cx - 140, btnY, 280, 50);
    ctx.fillStyle = '#000';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('BACK TO MENU', cx, btnY + 33);
  }

  /** Wrap a PlayerSchema into a partial Player-like object for the HUD */
  private adaptPlayerState(ps: import('@zombie-survivor/shared').PlayerSchema): any {
    const weaponObj = {
      currentAmmo: ps.weaponAmmo,
      maxAmmo: ps.weaponMaxAmmo,
      isReloading: ps.weaponReloading,
      reloadTimer: ps.weaponReloadTimer,
      config: { name: ps.weaponName || 'Pistol', magazineSize: ps.weaponMaxAmmo || 15, reloadTime: ps.weaponReloadDuration || 1, ammo: 0 },
    };
    // One entry per owned slot; only the held weapon has live ammo data
    const weapons: any[] = ps.weaponIds.split(',').map((id, i) =>
      i === ps.weaponIndex ? weaponObj : { config: { id } });
    return {
      health: ps.health,
      maxHealth: ps.maxHealth,
      shield: ps.shield,
      maxShield: ps.maxShield,
      money: ps.money,
      kills: ps.kills,
      wave: ps.wave,
      alive: ps.alive,
      sprintTimer: ps.sprintTimer,
      sprintDuration: 1.5,
      weapons,
      currentWeaponIndex: ps.weaponIndex,
      currentWeapon: weaponObj,
      isSprinting: false,
      speed: 200,
    };
  }

  /** Wrap a PlayerSchema into a Player-like object for the Shop */
  private adaptPlayerForShop(ps: import('@zombie-survivor/shared').PlayerSchema): any {
    return {
      money: ps.money,
      weapons: ps.weaponIds.split(',').map(id => ({ config: { id } })),
    };
  }

  /** Find a MapConfig matching the server state dimensions */
  private findMapForState(state: GameRoomState): MapConfig | undefined {
    return MAPS.find(m => m.width === state.mapWidth && m.height === state.mapHeight);
  }

  // ============ Playing ============

  private updatePlaying(dt: number): void {
    this.gameTime += dt;
    const shopWasActive = this.shop.active;

    // Shop input
    if (this.shop.active) {
      const result = this.shop.handleInput(
        (key) => this.input.isPressed(key),
        this.player,
        this.input.justClicked,
        this.input.mousePos,
      );
      if (result.purchased) {
        this.audio.play(result.itemType === 'upgrade' ? 'purchaseUpgrade' : 'purchase');
      } else if (result.failed) {
        this.audio.play('denied');
      }
      if (result.closed) {
        this.shop.active = false;
        this.audio.play('uiClose');
      }
    }

    // Open shop — guarded so the same KeyB press can't close + reopen
    if (!this.shop.active && this.input.isPressed('KeyB') && !shopWasActive) {
      this.shop.active = true;
      this.shop.selectedIndex = 0;
      this.shop.grenadesAllowed = true;
      this.shop.onPurchaseItem = null;
      this.shop.buildItems();
      // Drop a readied grenade rather than throwing it when the shop closes.
      this.cancelGrenadeAim();
      this.audio.play('uiOpen');
    }

    // Pause (TouchPause comes from the mobile pause button)
    if (!shopWasActive && !this.shop.active &&
        (this.input.isPressed('Escape') || this.input.isPressed('KeyP') || this.input.isPressed('TouchPause'))) {
      this.audio.play('pause');
      this.cancelGrenadeAim();
      this.prePauseState = GameState.Playing;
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
      // Grenade power comes from how far the cursor is from the player, so the
      // same crosshair that aims the throw also sizes it.
      const aimDistance = Math.hypot(
        worldMouse.x - this.player.pos.x,
        worldMouse.y - this.player.pos.y,
      );
      // Held G aims a grenade and release throws it. Evaluated every frame so
      // the preview follows the crosshair exactly.
      this.updateGrenadeAim(aimAngle, aimDistance);
      const playerInput: PlayerInput = {
        moveX: moveDir.x,
        moveY: moveDir.y,
        aimAngle,
        shooting: this.input.mouseDown || this.input.justClicked,
        sprinting: this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight'),
        reloading: this.input.isPressed('KeyR'),
        switchToSlot: this.input.isPressed('Digit1') ? 0 : this.input.isPressed('Digit2') ? 1 : -1,
        sequence: 0,
        predictedX: this.player.pos.x,
        predictedY: this.player.pos.y,
      };
      this.player.updateFromInput(dt, playerInput, this.walls);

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

      // Shooting — sound only when a shot actually leaves the barrel, so
      // holding the button during cooldown / an empty mag stays quiet.
      const weaponBeforeShot = this.player.currentWeapon;
      const newProjectiles = this.player.tryShoot(playerInput.shooting);
      if (newProjectiles.length > 0) {
        this.audio.weaponShot(weaponBeforeShot.config.id);
        this.projectiles.push(...newProjectiles);
        this.particleSystem.muzzleFlash(
          this.player.pos.x + Math.cos(this.player.angle) * this.player.size * 1.5,
          this.player.pos.y + Math.sin(this.player.angle) * this.player.size * 1.5,
          this.player.angle,
        );
      } else if (this.input.mouseDown && weaponBeforeShot.currentAmmo <= 0 && !weaponBeforeShot.isReloading) {
        this.audio.play('empty');
      }

      this.updateWeaponAudioState();
      this.updateFootsteps(dt, moveDir, this.player.isSprinting);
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

    // Wall collisions — run BEFORE zombie update so both entities are outside walls at attack time
    CollisionSystem.resolveWallCollision(this.player, this.walls);
    for (const z of this.zombies) {
      if (z.alive) CollisionSystem.resolveWallCollision(z, this.walls);
    }

    // Update zombies
    for (const z of this.zombies) {
      if (z.alive) {
        const damageEvents = z.updateServer(dt, this.player.pos, this.player.size, this.walls,
          // Tiles let zombies walk around walls, as they do in multiplayer
          this.currentMap.tiles, this.walls, this.currentMap.width, this.currentMap.height,
        );
        for (const event of damageEvents) {
          // Extra LoS safety: don't apply damage if a wall is between zombie and player
          if (!CollisionSystem.hasLineOfSight(z.pos.x, z.pos.y, this.player.pos.x, this.player.pos.y, this.walls, false, false)) {
            continue;
          }
          if (this.player.invincibleTimer <= 0) {
            this.audio.play('zombieAttack');
            this.player.takeDamage(event.damage);
            this.audio.play('playerHurt');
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
    const newZombies = this.spawnSystem.update(dt, [this.player.pos], waveConfig);
    if (newZombies.length > 0) {
      this.zombies.push(...newZombies);
      this.audio.play('zombieSpawn');
    }

    // Wave timer
    if (!this.spawnSystem.waveActive && !this.spawnSystem.waveCooldown) {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) this.startNewWave();
    }

    // Projectile vs wall
    const hitWalls = CollisionSystem.processProjectileWallCollision(this.projectiles, this.walls, dt);
    for (const w of hitWalls) {
      const key = `${Math.floor(w.x / TILE_SIZE)},${Math.floor(w.y / TILE_SIZE)}`;
      this.wallHits.set(key, (this.wallHits.get(key) || 0) + 1);
    }

    // Projectile vs zombie — the callback fires for every connecting hit
    // (kills included, but those get the death cue instead of the hit cue).
    const killed = CollisionSystem.processProjectileHits(this.projectiles, this.zombies, (z) => {
      if (z.alive) this.audio.play('zombieHit');
    });
    for (const z of killed) {
      this.audio.play('zombieDeath');
      this.player.kills++;
      this.coinPickups.push(new CoinPickup(z.pos.x, z.pos.y, z.moneyValue));
      this.particleSystem.bloodSplat(z.pos.x, z.pos.y, 1.5);
      this.particleSystem.bloodDecal(z.pos.x, z.pos.y, 1.5);
      this.particleSystem.deathExplosion(z.pos.x, z.pos.y, z.config.color);
      this.camera.shake(2, 0.1);
    }

    // Grenades: physics, fuse and detonation. Runs after projectile hits so a
    // blast and a bullet killing the same zombie can't double-pay rewards.
    this.updateGrenades(dt);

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
        CollisionSystem.resolveWallCollision(coin, this.walls);
        if (coin.canCollect(this.player.pos, this.player.size)) {
          this.player.addMoney(coin.value);
          this.audio.play('coin');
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

    // Occasional distant groan so a quiet lull still feels infested
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 4 + Math.random() * 6;
      if (this.zombies.length > 0) this.audio.play('zombieGroan');
    }

    // Player death
    if (!this.player.alive) {
      this.audio.play('playerDeath');
      // A readied grenade is dropped with the player; one already thrown keeps
      // its fuse running in updateGameOver().
      this.cancelGrenadeAim();
      this.state = GameState.GameOver;
    }
  }

  // ============ Grenades ============

  /** Read input for the throw: hold to ready, release to throw. */
  private updateGrenadeAim(aimAngle: number, aimDistance: number): void {
    const holding = this.input.isDown('KeyG');
    const speed = throwSpeedForDistance(aimDistance);

    if (holding && !this.grenadeAiming) {
      if (this.player.grenades > 0) {
        this.grenadeAiming = true;
        this.audio.play('grenadePin');
        this.grenadeTrajectory = GrenadeSystem.previewTrajectory(
          this.player.pos.x, this.player.pos.y, aimAngle, this.walls, speed,
        );
      } else if (this.input.isPressed('KeyG')) {
        // Empty-handed: one cue per press, not per frame.
        this.audio.play('denied');
      }
      return;
    }

    if (!this.grenadeAiming) return;

    if (!holding) {
      this.throwGrenade(aimAngle, aimDistance);
      return;
    }

    // Still holding: keep the arc under the crosshair, at the power the cursor
    // currently asks for.
    this.grenadeTrajectory = GrenadeSystem.previewTrajectory(
      this.player.pos.x, this.player.pos.y, aimAngle, this.walls, speed,
    );
  }

  private throwGrenade(aimAngle: number, aimDistance: number): void {
    const hadGrenade = this.player.grenades > 0;
    this.grenadeAiming = false;
    this.grenadeTrajectory = null;

    if (!hadGrenade || !this.player.alive) {
      if (!hadGrenade) this.audio.play('denied');
      return;
    }

    this.player.grenades -= 1;
    this.grenadeSystem.throwGrenade(
      this.player.pos.x, this.player.pos.y, aimAngle, throwSpeedForDistance(aimDistance),
    );
    this.audio.play('grenadeThrow');
  }

  private cancelGrenadeAim(): void {
    this.grenadeAiming = false;
    this.grenadeTrajectory = null;
  }

  /** Physics + fuse for every grenade, then the blast resolution for any that went off. */
  private updateGrenades(dt: number): void {
    // Fuse keeps burning while a grenade is in the air, even if the run ended.
    for (const g of this.grenadeSystem.grenades) {
      if (Math.random() < 0.4) {
        this.particleSystem.emit(g.body.x, g.body.y - g.body.z, 1, {
          color: '#ffd54f', speed: 6, size: 1.5, lifetime: 0.22,
        });
      }
    }

    const events = this.grenadeSystem.update(dt, this.walls);
    for (const event of events) this.detonate(event);

    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const e = this.explosions[i];
      e.age += dt;
      if (e.age >= e.duration) this.explosions.splice(i, 1);
    }
  }

  /** Apply one detonation: damage, rewards, visuals, audio, shake. */
  private detonate(event: ExplosionEvent): void {
    const { x, y, radius } = event;

    this.audio.play('explosion');

    // Shake scales with distance so a blast across the map is felt faintly.
    const dx = x - this.player.pos.x;
    const dy = y - this.player.pos.y;
    const strength = Math.max(0.2, 1 - Math.hypot(dx, dy) / 900);
    this.camera.shake(14 * strength, 0.35 * strength + 0.1);

    this.explosions.push({ x, y, radius, age: 0, duration: 0.55 });

    // Fire, smoke and debris — counts kept modest so a horde stays smooth.
    this.particleSystem.emit(x, y, 30, { color: '#ffb74d', speed: 330, size: 6, lifetime: 0.45 });
    this.particleSystem.emit(x, y, 16, { color: '#ff7043', speed: 190, size: 9, lifetime: 0.7 });
    this.particleSystem.emit(x, y, 14, { color: '#616161', speed: 70, size: 15, lifetime: 1.4 });
    this.particleSystem.emit(x, y, 10, { color: '#4e342e', speed: 280, size: 3, lifetime: 0.8, gravity: true });

    // Damage every zombie in range exactly once, then use the normal kill path.
    const killed = applyExplosionDamage(this.zombies, x, y, radius);
    for (const z of killed) {
      this.player.kills++;
      this.coinPickups.push(new CoinPickup(z.pos.x, z.pos.y, z.moneyValue));
      this.particleSystem.bloodSplat(z.pos.x, z.pos.y, 1.2);
      this.particleSystem.deathExplosion(z.pos.x, z.pos.y, z.config.color);
    }
    if (killed.length > 0) this.audio.play('zombieDeath', { volume: 0.7 });
  }

  /** Weapon switch / reload cues, detected by comparing this frame to the last */
  private updateWeaponAudioState(): void {
    if (this.lastWeaponIndex !== -1 && this.lastWeaponIndex !== this.player.currentWeaponIndex) {
      this.audio.play('weaponSwitch');
    }
    this.lastWeaponIndex = this.player.currentWeaponIndex;

    const reloading = this.player.currentWeapon.isReloading;
    if (reloading !== this.lastReloading) {
      this.audio.play(reloading ? 'reloadStart' : 'reloadEnd');
      this.lastReloading = reloading;
    }
  }

  /** Footsteps only while actually walking; faster cadence when sprinting */
  private updateFootsteps(dt: number, dir: Vec2, sprinting: boolean): void {
    const moving = (dir.x !== 0 || dir.y !== 0) && !this.shop.active;
    if (!moving) {
      this.footstepTimer = 0;
      return;
    }
    this.footstepTimer -= dt;
    if (this.footstepTimer > 0) return;
    this.footstepTimer = sprinting ? 0.3 : 0.45;
    this.audio.play('footstep', { volume: 0.55 });
  }

  // ============ Game Init ============

  private initGame(map: MapConfig): void {
    this.currentMap = map;
    this.walls = CollisionSystem.getWallRects(map.tiles, map.width, map.height);
    // Spawner needs the geometry so zombies never appear inside a wall.
    this.spawnSystem.setWalls(this.walls);

    const spawnX = (map.width / 2) * TILE_SIZE;
    const spawnY = (map.height / 2) * TILE_SIZE;
    this.player = new Player(spawnX, spawnY);

    this.projectiles = [];
    this.zombies = [];
    this.coinPickups = [];
    this.floatingTexts = [];
    this.wallHits = new Map();
    this.particleSystem.clear();
    // Nothing may survive a restart: no live grenades, blasts or ready state.
    this.grenadeSystem.clear();
    this.cancelGrenadeAim();
    this.explosions = [];
    this.shop.active = false;
    this.shop.grenadesAllowed = true;
    this.shop.buildItems();
    this.spawnSystem.reset();
    this.spawnSystem.setMapBounds(map.width, map.height);
    this.difficultySystem.reset();
    this.gameTime = 0;
    this.waveTimer = 0;

    // Reset audio edge-detection for the new run
    this.lastWeaponIndex = -1;
    this.lastReloading = false;
    this.footstepTimer = 0;
    this.ambientTimer = 4;

    this.camera.pos = { x: spawnX, y: spawnY };
    this.camera.setZoom(1);

    this.spawnSystem.waveCooldown = true;
    this.spawnSystem.waveCooldownTimer = 2;

    this.state = GameState.Playing;
  }

  private startNewWave(): void {
    // Derived from the spawner's own wave counter (like the server does), not
    // from difficultySystem.currentWave — that field is also written by the
    // per-frame config lookup, which made the first wave resolve to 2.
    const wave = Math.max(1, this.spawnSystem.waveNumber + 1);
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

    // Aim preview lies on the floor, under the bodies.
    if (this.grenadeAiming && this.grenadeTrajectory) this.drawGrenadePreview();

    // Render entities
    for (const p of this.projectiles) { if (p.alive) this.projectileRenderer.draw(ctx, p); }
    for (const z of this.zombies) { if (z.alive) this.zombieRenderer.draw(ctx, z); }

    this.particleSystem.draw(ctx);

    for (const g of this.grenadeSystem.grenades) this.grenadeRenderer.draw(ctx, g);
    for (const e of this.explosions) this.explosionRenderer.draw(ctx, e);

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

    if (this.grenadeAiming) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(CANVAS_WIDTH / 2 - 150, CANVAS_HEIGHT - 96, 300, 26);
      ctx.fillStyle = '#ffd54f';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('GRENADE READY — RELEASE G', CANVAS_WIDTH / 2, CANVAS_HEIGHT - 78);
    }

    if (this.shop.active) {
      this.shop.draw(ctx, this.player, (cost) => this.shop.canAfford(cost, this.player));
    }
  }

  /**
   * Aim preview: dotted arc sampled from the real grenade physics, a landing
   * crosshair, the predicted blast radius and a ready ring around the player.
   */
  private drawGrenadePreview(): void {
    const traj = this.grenadeTrajectory;
    if (!traj) return;
    const { ctx } = this;
    const pts = traj.points;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const fade = 1 - (i / Math.max(1, pts.length)) * 0.6;
      ctx.globalAlpha = 0.8 * fade;
      ctx.fillStyle = i === pts.length - 1 ? '#fff9c4' : '#ffd54f';
      ctx.beginPath();
      ctx.arc(p.x, p.y - p.z * 0.55, i === pts.length - 1 ? 3.5 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Landing crosshair (first ground contact).
    ctx.strokeStyle = 'rgba(255,235,120,0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(traj.landing.x, traj.landing.y, 8, 0, Math.PI * 2);
    ctx.moveTo(traj.landing.x - 13, traj.landing.y);
    ctx.lineTo(traj.landing.x + 13, traj.landing.y);
    ctx.moveTo(traj.landing.x, traj.landing.y - 13);
    ctx.lineTo(traj.landing.x, traj.landing.y + 13);
    ctx.stroke();

    // Predicted blast footprint where the fuse will run out.
    ctx.save();
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = 'rgba(255,140,80,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(traj.end.x, traj.end.y, GRENADE_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Ready ring so "a grenade is in hand" reads even off-centre.
    ctx.strokeStyle = 'rgba(255,213,79,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.player.pos.x, this.player.pos.y, this.player.size + 6, 0, Math.PI * 2);
    ctx.stroke();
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
