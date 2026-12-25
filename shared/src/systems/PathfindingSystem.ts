import { Vec2, vec2 } from '../utils/math';
import { TILE_SIZE } from '../utils/constants';
import { TILE_EMPTY } from '../data/maps';
import { AABB, CollisionSystem } from './CollisionSystem';

/** A* pathfinding on a tile grid with path smoothing. */
export class PathfindingSystem {

  /**
   * Find a path from (startWX, startWY) to (endWX, endWY) in world coords.
   * Returns an array of waypoints in world coords (tile centers), or null if
   * no path exists.
   *
   * @param tiles 2D tile grid (tiles[y][x] — 0 = empty, 1+ = wall)
   * @param mapWidth width of the map in tiles
   * @param mapHeight height of the map in tiles
   * @param walls  AABB array of wall rects for line-of-sight checks
   */
  static findPath(
    tiles: number[][],
    mapWidth: number,
    mapHeight: number,
    startWX: number,
    startWY: number,
    endWX: number,
    endWY: number,
  ): Vec2[] | null {
    const startTX = Math.floor(startWX / TILE_SIZE);
    const startTY = Math.floor(startWY / TILE_SIZE);
    const endTX = Math.floor(endWX / TILE_SIZE);
    const endTY = Math.floor(endWY / TILE_SIZE);

    // Clamp to map bounds
    const sx = Math.max(0, Math.min(mapWidth - 1, startTX));
    const sy = Math.max(0, Math.min(mapHeight - 1, startTY));
    const ex = Math.max(0, Math.min(mapWidth - 1, endTX));
    const ey = Math.max(0, Math.min(mapHeight - 1, endTY));

    // If start or end is inside a wall, find nearest empty tile
    const startPos = PathfindingSystem.findNearestEmpty(tiles, mapWidth, mapHeight, sx, sy);
    const endPos = PathfindingSystem.findNearestEmpty(tiles, mapWidth, mapHeight, ex, ey);
    if (!startPos || !endPos) return null;

    // If start and end are the same, trivial path
    if (startPos[0] === endPos[0] && startPos[1] === endPos[1]) {
      return [
        vec2(startPos[0] * TILE_SIZE + TILE_SIZE / 2, startPos[1] * TILE_SIZE + TILE_SIZE / 2),
      ];
    }

    // A* on tile grid
    const gridPath = PathfindingSystem.aStar(tiles, mapWidth, mapHeight, startPos, endPos);
    if (!gridPath) return null;

    // Convert to world coordinates (tile centers)
    const worldPath: Vec2[] = gridPath.map(([tx, ty]) =>
      vec2(tx * TILE_SIZE + TILE_SIZE / 2, ty * TILE_SIZE + TILE_SIZE / 2),
    );

    return worldPath;
  }

  /**
   * Smooth a path by removing intermediate waypoints that have direct
   * line-of-sight, producing straighter movement.
   */
  static smoothPath(path: Vec2[], walls: AABB[]): Vec2[] {
    if (path.length <= 2) return [...path];

    const result: Vec2[] = [path[0]];
    let current = 0;

    for (let i = 1; i < path.length; i++) {
      // Try to skip from result[current] to path[i]
      if (!PathfindingSystem.hasLineOfSight(path[current], path[i], walls)) {
        // Can't skip — add the previous waypoint (if not already added)
        if (i - 1 > current) {
          result.push(path[i - 1]);
          current = i - 1;
        }
      }
    }

    // Add the final waypoint if not already there (compare by value)
    const last = path[path.length - 1];
    const lastResult = result[result.length - 1];
    if (lastResult.x !== last.x || lastResult.y !== last.y) {
      result.push(last);
    }

    return result;
  }

  /**
   * Check if two points have direct line-of-sight (no walls between them).
   * Uses the existing CollisionSystem method.
   */
  private static hasLineOfSight(a: Vec2, b: Vec2, walls: AABB[]): boolean {
    return CollisionSystem.hasLineOfSight(a.x, a.y, b.x, b.y, walls);
  }

  /**
   * A* search on the tile grid.
   * Returns array of [tx, ty] coords from start to end, or null.
   */
  private static aStar(
    tiles: number[][],
    mapWidth: number,
    mapHeight: number,
    start: [number, number],
    end: [number, number],
  ): [number, number][] | null {
    const [sx, sy] = start;
    const [ex, ey] = end;

    // Priority queue (simple array-based — fine for 3000 cell grids)
    const openSet: { x: number; y: number; f: number; g: number; parent: { x: number; y: number } | null }[] = [];

    // g(x) and parent tracking
    const gScore: number[][] = Array.from({ length: mapHeight }, () => Array(mapWidth).fill(Infinity));
    const parent: ({ x: number; y: number } | null)[][] = Array.from(
      { length: mapHeight }, () => Array(mapWidth).fill(null),
    );

    // 8-directional neighbors
    const neighbors = [
      [0, -1], [0, 1], [-1, 0], [1, 0],           // 4-directional
      [-1, -1], [1, -1], [-1, 1], [1, 1],           // diagonals
    ];
    const diagonalCost = Math.SQRT2;

    gScore[sy][sx] = 0;
    openSet.push({ x: sx, y: sy, f: PathfindingSystem.heuristic(sx, sy, ex, ey), g: 0, parent: null });

    // Limit iterations to prevent hangs on impossible paths
    const maxIterations = mapWidth * mapHeight * 2;
    let iterations = 0;

    while (openSet.length > 0 && iterations < maxIterations) {
      iterations++;

      // Find lowest f score in open set
      let bestIdx = 0;
      let bestF = openSet[0].f;
      for (let i = 1; i < openSet.length; i++) {
        if (openSet[i].f < bestF) {
          bestF = openSet[i].f;
          bestIdx = i;
        }
      }

      const current = openSet[bestIdx];

      // Reached goal
      if (current.x === ex && current.y === ey) {
        // Reconstruct path
        const path: [number, number][] = [];
        let node: { x: number; y: number } | null = current;
        while (node) {
          path.unshift([node.x, node.y]);
          const p: { x: number; y: number } | null = parent[node.y][node.x];
          node = p;
        }
        return path;
      }

      // Remove current from open set
      openSet.splice(bestIdx, 1);

      // Explore neighbors
      for (const [dx, dy] of neighbors) {
        const nx = current.x + dx;
        const ny = current.y + dy;

        // Bounds check
        if (nx < 0 || nx >= mapWidth || ny < 0 || ny >= mapHeight) continue;

        // Wall check
        if (tiles[ny][nx] !== TILE_EMPTY) continue;

        // Calculate movement cost
        const isDiagonal = dx !== 0 && dy !== 0;
        // A body can't squeeze diagonally past a wall corner, so don't route through one.
        if (isDiagonal && (tiles[current.y][nx] !== TILE_EMPTY || tiles[ny][current.x] !== TILE_EMPTY)) continue;
        const moveCost = isDiagonal ? diagonalCost : 1;
        const tentativeG = current.g + moveCost;

        if (tentativeG < gScore[ny][nx]) {
          gScore[ny][nx] = tentativeG;
          parent[ny][nx] = { x: current.x, y: current.y };
          const f = tentativeG + PathfindingSystem.heuristic(nx, ny, ex, ey);
          openSet.push({ x: nx, y: ny, f, g: tentativeG, parent: { x: current.x, y: current.y } });
        }
      }
    }

    // No path found
    return null;
  }

  /** Manhattan distance heuristic */
  private static heuristic(x1: number, y1: number, x2: number, y2: number): number {
    // Octile distance (accounts for diagonal movement)
    const dx = Math.abs(x1 - x2);
    const dy = Math.abs(y1 - y2);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  }

  /**
   * Find the nearest empty tile to (tx, ty) via expanding search.
   * Returns [tx, ty] or null if none found.
   */
  private static findNearestEmpty(
    tiles: number[][],
    mapWidth: number,
    mapHeight: number,
    tx: number,
    ty: number,
  ): [number, number] | null {
    if (tiles[ty][tx] === TILE_EMPTY) return [tx, ty];

    // Expanding diamond search
    const maxRadius = Math.max(mapWidth, mapHeight);
    for (let r = 1; r < maxRadius; r++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = tx + dx;
        if (nx < 0 || nx >= mapWidth) continue;

        // Top edge: (nx, ty - r)
        const topY = ty - r;
        if (topY >= 0 && topY < mapHeight && tiles[topY][nx] === TILE_EMPTY) {
          return [nx, topY];
        }

        // Bottom edge: (nx, ty + r)
        const botY = ty + r;
        if (botY >= 0 && botY < mapHeight && tiles[botY][nx] === TILE_EMPTY) {
          return [nx, botY];
        }

        // Left/right edges (skip corners already checked)
        if (dx > -r && dx < r) {
          const leftX = tx - r;
          if (leftX >= 0) {
            const leftY = ty + dx;
            if (leftY >= 0 && leftY < mapHeight && tiles[leftY][leftX] === TILE_EMPTY) {
              return [leftX, leftY];
            }
          }
          const rightX = tx + r;
          if (rightX < mapWidth) {
            const rightY = ty + dx;
            if (rightY >= 0 && rightY < mapHeight && tiles[rightY][rightX] === TILE_EMPTY) {
              return [rightX, rightY];
            }
          }
        }
      }
    }
    return null;
  }
}
