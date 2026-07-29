# Zombie Survivor — Multiplayer Plan

## Architecture

```
2d game/
├── package.json              # Root: npm workspaces
├── shared/                   # @zombie-survivor/shared
│   └── src/
│       ├── index.ts          # Barrel exports
│       ├── entities/         # Entity, Player, Zombie, Projectile, CoinPickup (no draw)
│       ├── data/             # maps.ts, weapons.ts, zombies.ts
│       ├── weapons/          # Weapon.ts
│       ├── systems/          # CollisionSystem, SpawnSystem, DifficultySystem
│       └── utils/            # math.ts, constants.ts (logic-only)
├── client/                   # @zombie-survivor/client
│   ├── index.html
│   ├── vite.config.ts
│   └── src/
│       ├── Game.ts           # Single-player loop + multiplayer path (future)
│       ├── Input.ts          # WASD/mouse -> PlayerInput
│       ├── Camera.ts         # Zoom, follow, screen shake
│       ├── entities/         # Renderers (PlayerRenderer, etc.) + Particle
│       ├── ui/               # MainMenu, HUD, Shop, GameOverScreen, MapSelect, WaveAnnouncement
│       ├── systems/          # ParticleSystem
│       └── utils/            # constants.ts (re-exports shared + canvas/colors)
└── server/                   # @zombie-survivor/server
    └── src/
        ├── index.ts          # Express + Colyseus HTTP server
        └── rooms/
            ├── GameRoom.ts       # Authoritative game loop, input, AI
            └── GameRoomState.ts  # Colyseus Schema definitions
```

## Phases

### ✅ Phase 1: Monorepo Foundation
- **1.1** Root package.json with npm workspaces (shared, client, server)
- **1.2** Shared package: entities, data, systems, weapons, utils — no browser APIs
- **1.3** Client package: renderers, refactored imports, Vite alias
- **1.4** Server package skeleton: Express + Colyseus + Schema stubs
- **1.5** Build verification: tsc shared ✓, vite build client ✓

### 🔲 Phase 2: Colyseus Server (IN PROGRESS)
- **2.1** Full GameRoom: authoritative game loop at 20Hz
- **2.2** Input queue per client (keep last 10, consume most recent)
- **2.3** Player lifecycle: onJoin creates Player, onLeave removes
- **2.4** Zombie AI targeting nearest alive player
- **2.5** Projectile + collision processing server-side
- **2.6** Spawn system + wave management server-side
- **2.7** Per-player money/kills/weapons tracked server-side
- **2.8** Schema sync: convert shared entities → Colyseus Schema
- **2.9** Verification: `npm run dev:server` starts on :2567

### 🔲 Phase 3: Client Networking
- **3.1** Install colyseus.js in client
- **3.2** NetworkManager: connect, join room, send input, receive state
- **3.3** InputCollector: gather PlayerInput from local input each frame
- **3.4** Interpolator: snapshot buffer for smooth remote rendering
- **3.5** Refactor Game.ts: single-player path preserved, multiplayer path added
- **3.6** Verification: two browser tabs connect to local server, see each other

### 🔲 Phase 4: UI & Lobby
- **4.1** MainMenu: add "Multiplayer" option
- **4.2** Lobby screen: room list, name input, Join/Create
- **4.3** RoomScreen: player list, ready status, host map select
- **4.4** PlayerListHUD: in-game player health/status panel
- **4.5** Update state machine: Menu → Lobby → Room → Playing
- **4.6** GameOverScreen: team stats
- **4.7** Verification: flow through all screens, start game with players

### 🔲 Phase 5: Multiplayer Gameplay
- **5.1** Client-side prediction for local player movement/aim
- **5.2** Entity interpolation for smooth remote rendering
- **5.3** Handle player disconnection mid-game
- **5.4** All players dead → game over
- **5.5** Shop requests sent as messages, validated server-side
- **5.6** Verification: two players shoot zombies together, shop works

### 🔲 Phase 6: Deployment
- **6.1** server/Dockerfile + Procfile for Railway
- **6.2** client/.env.production with VITE_SERVER_URL
- **6.3** Deploy server → Railway
- **6.4** Deploy client → Vercel
- **6.5** End-to-end test over internet

## Fixed Bugs
- Diagonal movement double-normalization: Input.getMovementDir() already normalizes (~0.7071), but Player.applyMovement had extra diagFactor (0.7071). Removed diagFactor. ✅
