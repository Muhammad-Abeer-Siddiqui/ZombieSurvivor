# Multiplayer Co-op Plan

> **Replaced.** There is no game server any more. Players' browsers connect directly to each other
> (trystero, WebRTC) and one of them, the host, runs the match. If the host leaves, the next player takes over.
>
> | File | Role |
> |------|------|
> | `shared/src/rooms/GameSimulation.ts` | The match: zombies, waves, damage, money. Runs in the host's browser |
> | `shared/src/rooms/snapshot.ts` | Packs the whole match into one message, sent 15 times a second |
> | `client/src/networking/NetworkManager.ts` | Rooms, joining, sending, replacing the host |
> | `client/src/networking/connection.ts` | Connection fix, quick channel, relay lookup, hidden-window timer |
> | `client/src/networking/config.ts` | Meeting-point relays, timeouts, version number |
> | `api/relay.mjs` | Vercel function giving the TURN relay (`RELAY_ADDRESS`, `RELAY_USERNAME`, `RELAY_PASSWORD`) |
>
> The rest of this file describes the old Colyseus design and is kept for history.

> **Status:** Phase 3 complete (core networking + rendering). Ready for Phase 4.
> **Approach:** Dedicated server with Colyseus (free, MIT-licensed)
> **Players:** 3-4 player co-op
> **Cost:** $0 — Client on Vercel free tier, server on Railway free tier

---

## Architecture

### Monorepo with npm workspaces

```
2d game/
├── package.json          # Root workspace: "workspaces": ["shared", "client", "server"]
├── shared/               # @zombie-survivor/shared — game logic, no browser APIs
│   ├── src/entities/     # Entity, Player, Zombie, Projectile, CoinPickup (no draw())
│   ├── src/systems/      # CollisionSystem, SpawnSystem, DifficultySystem
│   ├── src/data/         # maps.ts, weapons.ts, zombies.ts (unchanged)
│   ├── src/weapons/      # Weapon.ts (fire() accepts damageBonus param)
│   └── src/utils/        # math.ts, constants.ts (logic-only constants)
├── client/               # @zombie-survivor/client — Vite browser app
│   ├── src/Game.ts       # Refactored: receives network state + sends input
│   ├── src/networking/   # NetworkManager, InputCollector, Interpolator (NEW)
│   ├── src/entities/     # PlayerRenderer, ZombieRenderer, etc. (NEW — draw from state)
│   └── src/ui/           # Lobby.ts, RoomScreen.ts, PlayerListHUD (NEW); modified MainMenu, HUD
└── server/               # @zombie-survivor/server — Colyseus Node.js server
    └── src/rooms/        # GameRoom.ts (authoritative loop), GameRoomState.ts (Schema)
```

### Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| **Server-authoritative** | Server runs full simulation at 20Hz. Clients send input packets (~20 bytes). Prevents cheating, keeps all clients consistent. |
| **Client-side prediction** | Local input applied immediately for responsive feel. Server state reconciles. |
| **Renderer pattern** | `shared/` entities have no draw methods. Client has stateless renderer classes that draw from state data. |
| **Colyseus Schema sync** | Binary delta-compressed snapshots at 20Hz. Only changed fields transmitted. |
| **No database** | Game state lives in memory per room session. |

### Why Not P2P?

With 3-4 players:
- The host player would have zero latency while others lag — unfair
- Mesh networking for 4 peers is complex (NAT traversal, hole-punching)
- Host needs upload bandwidth for 3 other players
- A dropped host kills the whole game

A dedicated server (even a free-tier one) solves all of this.

---

## Implementation Phases

### Phase 1: Foundation — Monorepo + Shared Package (~4-6h)

Create monorepo structure and extract shared game logic.

| Step | What | Files |
|------|------|-------|
| 1.1 | Root package.json with npm workspaces | `package.json` |
| 1.2 | shared/ package setup | `shared/package.json`, `shared/tsconfig.json`, `shared/src/index.ts` |
| 1.3 | Extract math.ts to shared | `shared/src/utils/math.ts` |
| 1.4 | Split constants (logic vs canvas) | `shared/src/utils/constants.ts`, `client/src/utils/constants.ts` |
| 1.5 | Extract data files to shared | `shared/src/data/maps.ts`, `weapons.ts`, `zombies.ts` |
| 1.6 | Extract Entity to shared (remove draw) | `shared/src/entities/Entity.ts` |
| 1.7 | Extract Weapon to shared (add damageBonus) | `shared/src/weapons/Weapon.ts` |
| 1.8 | Extract Player to shared (updateFromInput) | `shared/src/entities/Player.ts` |
| 1.9 | Extract Zombie to shared (updateServer) | `shared/src/entities/Zombie.ts` |
| 1.10 | Extract Projectile to shared (add ownerId) | `shared/src/entities/Projectile.ts` |
| 1.11 | Extract CoinPickup to shared | `shared/src/entities/CoinPickup.ts` |
| 1.12 | Extract systems to shared | `shared/src/systems/*.ts` |
| 1.13 | Update vite.config.ts with alias | `client/vite.config.ts` |
| 1.14 | Update all client imports to @zombie-survivor/shared | All client files |
| 1.15 | **Verify: single-player still works** | `npm run dev` |

### Phase 2: Server — Colyseus Game Server (~4-6h)

| Step | What | Files |
|------|------|-------|
| 2.1 | Install server deps | `server/package.json` |
| 2.2 | Server entry point (HTTP + Colyseus) | `server/src/index.ts` |
| 2.3 | Colyseus Schema definitions | `server/src/rooms/GameRoomState.ts` |
| 2.4 | GameRoom onCreate — message handlers | `server/src/rooms/GameRoom.ts` |
| 2.5 | Player join/leave lifecycle | `server/src/rooms/GameRoom.ts` |
| 2.6 | Input queue per client | `server/src/rooms/GameRoom.ts` |
| 2.7 | Authoritative 20Hz game loop | `server/src/rooms/GameRoom.ts` |
| 2.8 | Zombie AI (nearest alive player) | `server/src/rooms/GameRoom.ts` |
| 2.9 | Per-player money, kills, weapons | `server/src/rooms/GameRoom.ts` |
| 2.10 | **Verify: server starts on :2567** | `npm run dev:server` |

### Phase 3: Client Networking ✅

| Step | What | Status |
|------|------|--------|
| 3.1 | Install colyseus.js | ✅ Done |
| 3.2 | NetworkManager (connection, input, state) | ✅ `client/src/networking/NetworkManager.ts` |
| 3.3 | InputCollector (keyboard→PlayerInput) | ✅ `client/src/networking/InputCollector.ts` |
| 3.4 | Interpolator | ⏭️ Postponed to Phase 5 (client prediction) |
| 3.5 | PlayerRenderer (multiplayer) | ✅ `client/src/networking/MultiplayerRenderer.ts` |
| 3.6 | ZombieRenderer (multiplayer) | ✅ `client/src/networking/MultiplayerRenderer.ts` |
| 3.7 | ProjectileRenderer, CoinPickupRenderer | ✅ `client/src/networking/MultiplayerRenderer.ts` |
| 3.8 | Game.ts multiplayer path | ✅ MultiplayerLobby + MultiplayerPlaying states |
| 3.9 | Verify: two tabs connect | 🔲 Manual test needed |

**Bug fixes applied during Phase 3:**
- Coins no longer pass through walls (coin wall collision resolution)
- Zombies no longer attack through corner walls (line-of-sight check via Liang-Barsky)
- Zombie damage now properly applied to targeted player on server (was `targetId: ''`)
- `assignIds()` now called in server game loop (entities were missing server IDs)

### Phase 4: UI & Lobby (~3-4h)

| Step | What | Files |
|------|------|-------|
| 4.1 | MainMenu: add "Multiplayer" option | `client/src/ui/MainMenu.ts` |
| 4.2 | Lobby screen (room list, name, join/create) | `client/src/ui/Lobby.ts` |
| 4.3 | RoomScreen (player list, ready, map pick) | `client/src/ui/RoomScreen.ts` |
| 4.4 | PlayerListHUD (in-game team panel) | `client/src/ui/PlayerListHUD.ts` |
| 4.5 | Wire state machine Menu→Lobby→Room→Playing | `client/src/Game.ts` |
| 4.6 | Update GameOverScreen for team stats | `client/src/ui/GameOverScreen.ts` |
| 4.7 | **Verify: full UI flow works** | Manual test |

### Phase 5: Multiplayer Gameplay (~3-4h)

| Step | What |
|------|------|
| 5.1 | Client-side prediction (local player) |
| 5.2 | Entity interpolation (remote players smooth) |
| 5.3 | Handle player disconnect mid-game |
| 5.4 | All players dead → game over |
| 5.5 | Per-player shop (send message, server validates) |
| 5.6 | **Verify: two players shoot zombies, shop works** |

### Phase 6: Deployment (~2-3h)

| Step | What |
|------|------|
| 6.1 | server/Dockerfile + Procfile for Railway |
| 6.2 | client/.env.production with VITE_SERVER_URL |
| 6.3 | Deploy server to Railway |
| 6.4 | Deploy client to Vercel (root = client/) |
| 6.5 | End-to-end test over internet |

---

## Critical Files

| File | Role |
|------|------|
| `shared/src/entities/Player.ts` | Most complex shared entity — `updateFromInput()` replaces `update(input, camera)` |
| `server/src/rooms/GameRoom.ts` | Authoritative game loop, input processing, zombie AI, collisions |
| `client/src/Game.ts` | Refactor from state owner to network receiver + input sender |
| `client/src/networking/NetworkManager.ts` | Colyseus connection bridge |
| `server/src/rooms/GameRoomState.ts` | Schema defines wire protocol — bandwidth critical |

---

## Verification Checklist

- [ ] `npm run dev:server` starts cleanly, health check at `localhost:2567/`
- [ ] `npm run dev` (client) works for single-player (unchanged code path)
- [ ] Open two browser tabs, both connect → see each other in lobby
- [ ] Start game → both players on map, zombies spawn, both shoot/kill
- [ ] One player dies → still watching, other player continues
- [ ] Both die → game over screen
- [ ] Shop works per-player (B key → buy → money deducted server-side)
- [ ] Deploy server to Railway, configure client env var, test over internet

---

## Potential Challenges

| Challenge | Mitigation |
|-----------|------------|
| Zombie AI desync | Server authoritative over zombies. Client renders only interpolated positions. |
| Projectile latency (50ms tick = 30px at 600px/s) | Client spawns visual-only projectile on fire. Server determines actual hit. Client corrects on mismatch. |
| Colyseus Schema nesting limits | Keep Schema flat (individual fields, arrays of simple objects). |
| Shop state per-player | Server tracks per-player money. Shop requests validated server-side. |
| Wave sync | Server authoritative over spawn system. All clients receive identical zombie data. |
