import { seededRandom } from '../utils/math';

export interface MapConfig {
  id: string;
  name: string;
  width: number;
  height: number;
  tiles: number[][];
  backgroundColor: string;
  floorColor: string;
  wallColor: string;
  wallHeight: number;
  wallDensity: number; // interior wall density (0..1) for seeded generation
}

// Tile types
export const TILE_EMPTY = 0;
export const TILE_WALL = 1;

/** Tiles kept wall-free in every direction around the map center (player spawn). */
const SPAWN_CLEAR_TILES = 3;

function createMap(width: number, height: number, wallDensity: number): number[][] {
  const tiles: number[][] = [];
  for (let y = 0; y < height; y++) {
    tiles[y] = [];
    for (let x = 0; x < width; x++) {
      tiles[y][x] = Math.random() < wallDensity ? TILE_WALL : TILE_EMPTY;
    }
  }
  // Border walls around the entire map
  for (let x = 0; x < width; x++) {
    tiles[0][x] = TILE_WALL;
    tiles[height - 1][x] = TILE_WALL;
  }
  for (let y = 0; y < height; y++) {
    tiles[y][0] = TILE_WALL;
    tiles[y][width - 1] = TILE_WALL;
  }
  return tiles;
}

/**
 * Flood-fill from the center to remove enclosed pockets.
 * Any empty tile not reachable from the center gets filled as a wall,
 * preventing zombies from spawning in unreachable areas.
 */
export function removeEnclosedPockets(tiles: number[][], width: number, height: number): void {
  const visited: boolean[][] = Array.from({ length: height }, () => Array(width).fill(false));
  const queue: [number, number][] = [];

  // Start flood-fill from the center tile
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);

  if (tiles[cy][cx] !== TILE_EMPTY) {
    // Center is a wall — find nearest empty tile via expanding search
    let found = false;
    for (let r = 1; r < Math.max(width, height) && !found; r++) {
      for (let dx = -r; dx <= r && !found; dx++) {
        for (let dy = -r; dy <= r && !found; dy++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height && tiles[ny][nx] === TILE_EMPTY) {
            queue.push([nx, ny]);
            visited[ny][nx] = true;
            found = true;
          }
        }
      }
    }
  } else {
    queue.push([cx, cy]);
    visited[cy][cx] = true;
  }

  // BFS to find all reachable empty tiles
  while (queue.length > 0) {
    const [x, y] = queue.shift()!;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx >= 0 && nx < width && ny >= 0 && ny < height && !visited[ny][nx] && tiles[ny][nx] === TILE_EMPTY) {
        visited[ny][nx] = true;
        queue.push([nx, ny]);
      }
    }
  }

  // Fill unreachable empty tiles as walls
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (tiles[y][x] === TILE_EMPTY && !visited[y][x]) {
        tiles[y][x] = TILE_WALL;
      }
    }
  }
}

/**
 * Regenerate a map's tiles using a seeded RNG, ensuring deterministic
 * results across server and all clients.
 */
export function regenerateTiles(map: MapConfig, seed: number): void {
  const rng = seededRandom(seed);
  const { width, height, wallDensity } = map;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      map.tiles[y][x] = rng() < wallDensity ? TILE_WALL : TILE_EMPTY;
    }
  }
  // Border walls
  for (let x = 0; x < width; x++) {
    map.tiles[0][x] = TILE_WALL;
    map.tiles[height - 1][x] = TILE_WALL;
  }
  for (let y = 0; y < height; y++) {
    map.tiles[y][0] = TILE_WALL;
    map.tiles[y][width - 1] = TILE_WALL;
  }

  // Players start around the center, so that area must never contain a wall.
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  for (let y = cy - SPAWN_CLEAR_TILES; y <= cy + SPAWN_CLEAR_TILES; y++) {
    for (let x = cx - SPAWN_CLEAR_TILES; x <= cx + SPAWN_CLEAR_TILES; x++) {
      map.tiles[y][x] = TILE_EMPTY;
    }
  }

  // Remove enclosed pockets after generation
  removeEnclosedPockets(map.tiles, width, height);
}

export const MAPS: MapConfig[] = [
  {
    id: 'graveyard',
    name: 'Graveyard',
    width: 60,
    height: 50,
    tiles: createMap(60, 50, 0.06),
    backgroundColor: '#1a1a2e',
    floorColor: '#2d2d1e',
    wallColor: '#5a5a4a',
    wallHeight: 6,
    wallDensity: 0.06,
  },
  {
    id: 'city_street',
    name: 'City Street',
    width: 70,
    height: 55,
    tiles: createMap(70, 55, 0.10),
    backgroundColor: '#1e1e2e',
    floorColor: '#333344',
    wallColor: '#555577',
    wallHeight: 8,
    wallDensity: 0.10,
  },
  {
    id: 'warehouse',
    name: 'Warehouse',
    width: 50,
    height: 50,
    tiles: createMap(50, 50, 0.14),
    backgroundColor: '#1a1a1a',
    floorColor: '#2a2a2a',
    wallColor: '#5a4a3a',
    wallHeight: 10,
    wallDensity: 0.14,
  },
  {
    id: 'helipad',
    name: 'Helipad',
    width: 65,
    height: 60,
    tiles: createMap(65, 60, 0.04),
    backgroundColor: '#1a2a1e',
    floorColor: '#2a3a2e',
    wallColor: '#4a5a4a',
    wallHeight: 4,
    wallDensity: 0.04,
  },
];
