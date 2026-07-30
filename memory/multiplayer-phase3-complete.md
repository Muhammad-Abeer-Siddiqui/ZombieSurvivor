---
name: multiplayer-phase3-complete
description: Phase 3 client networking files, architecture, and design decisions
metadata:
  type: project
---

Phase 3 (Client Networking) is complete. The architecture connects a Colyseus.js browser client to the Node.js Colyseus server.

**Key files:**
- `client/src/networking/NetworkManager.ts` — wraps `colyseus.js` Client/Room: `joinOrCreate('game')`, sends `'input'` messages, exposes `onStateChange`/`onStatusChange` callbacks
- `client/src/networking/InputCollector.ts` — reads local Input + Camera each frame, builds a `PlayerInput` packet (move dir, aim angle, shooting/sprinting/reloading states)
- `client/src/networking/MultiplayerRenderer.ts` — draws from Colyseus Schema state types (`PlayerState`, `ZombieState`, `CoinState`, `ProjectileState`) directly, without wrapping in Entity instances

**Game.ts changes:**
- Two new states: `MultiplayerLobby` (connecting UI) and `MultiplayerPlaying` (receive state → render)
- `updateMultiplayerPlaying()`: sends input via NetworkManager, camera follows local player's server-state position
- `drawMultiplayerPlaying()`: renders map, then iterates server state maps for projectiles/zombies/coins/players
- `adaptPlayerState()` wraps `PlayerState` into a minimal shape for the shared HUD

**Connection flow:**
1. User selects "Multiplayer" from MainMenu → `connectMultiplayer()` called
2. NetworkManager calls `client.joinOrCreate('game', {name})`
3. Server auto-starts when it receives any input
4. `onStateChange` fires with `status === 'playing'` → map resolved by dimensions → state = `MultiplayerPlaying`
5. Game over: server sets `status === 'gameover'` → client shows GameOverScreen

**Bug fixes applied during Phase 3:**
- [[coin-wall-collision-fix]] — coins pulled by magnet now get `resolveWallCollision`
- [[zombie-line-of-sight-fix]] — zombies check `hasLineOfSight` before dealing damage through walls
- Server zombie damage: fixed `targetId` being empty string by using `target` variable directly
- `assignIds()` now called in server game loop (entities were missing server IDs)

**Phase 3.4 (Interpolator) postponed to Phase 5** — client-side prediction is needed first for interpolation to make sense.

**Testing:** Start server (`npm run dev:server`), start client (`npm run dev`), open two browser tabs to localhost:5173, select Multiplayer on both, see each other on map.

**Why:** Phase 3 MVP (no interpolator, no client-side prediction) means entities snap to server position each tick (50ms). This is playable but not smooth — Phase 5 will add prediction + interpolation.
