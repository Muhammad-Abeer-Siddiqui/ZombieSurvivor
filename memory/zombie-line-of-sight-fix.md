---
name: zombie-line-of-sight-fix
description: Zombies can no longer attack players through corner walls
metadata:
  type: feedback
---

Added line-of-sight check in zombie attack logic to prevent hitting through walls.

**Changes:**
1. `shared/src/systems/CollisionSystem.ts` — added `hasLineOfSight(x1,y1,x2,y2,walls)` using Liang-Barsky segment-vs-AABB intersection algorithm. Skips walls that contain an endpoint (allows slight entity-wall overlap from physics).
2. `server/src/rooms/GameRoom.ts` — `updateZombies()` now calls `CollisionSystem.hasLineOfSight(z.pos, target.pos, this.walls)` before applying damage. If a wall blocks line-of-sight, the damage event is skipped.

**Why:** Zombies stuck in corners could attack through walls because the attack distance check (`ZOMBIE_ATTACK_RANGE + targetSize + this.size`) didn't account for wall geometry.

**Related bug fix:** The server's zombie damage application was broken — event `targetId` was always `''`, so `this.serverPlayers.get('')` returned `undefined` and damage was never applied. Fixed by using the `target` variable directly in `updateZombies()`.
