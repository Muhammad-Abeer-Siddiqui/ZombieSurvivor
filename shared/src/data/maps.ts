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
}

// Tile types
export const TILE_EMPTY = 0;
export const TILE_WALL = 1;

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
  },
];
