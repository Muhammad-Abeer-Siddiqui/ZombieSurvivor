---
name: coin-wall-collision-fix
description: Coins pulled by magnet no longer pass through walls
metadata:
  type: feedback
---

Added `CollisionSystem.resolveWallCollision(coin, this.walls)` in `GameRoom.processCoins()` right after `coin.applyMagnet()`. The coin is an Entity (size=5), so `resolveWallCollision` pushes it out of any wall AABB it overlaps.

**Why:** The coin magnet pulled coins through walls to the player, letting them collect coins on the other side of walls.

**How to apply:** This is server-side only. Client coins don't have wall collision — in single-player mode, coins use the old code path (magnet draw + collection check without wall collision).
