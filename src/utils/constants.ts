// Canvas
export const CANVAS_WIDTH = 1024;
export const CANVAS_HEIGHT = 768;
export const TILE_SIZE = 32;

// Colors
export const COLORS = {
  bg: '#1a1a2e',
  floor: '#2a2a3e',
  wall: '#4a4a6e',
  player: '#4fc3f7',
  playerOutline: '#0288d1',
  zombieBasic: '#66bb6a',
  zombieRunner: '#ffa726',
  zombieTank: '#ef5350',
  projectile: '#ffd54f',
  blood: '#c62828',
  uiPanel: 'rgba(0,0,0,0.8)',
  uiText: '#ffffff',
  uiAccent: '#ffd54f',
  uiHealth: '#ef5350',
  uiMoney: '#ffd54f',
  uiButton: '#333355',
  uiButtonHover: '#444477',
  uiBorder: '#555577',
};

// Player
export const PLAYER_SPEED = 200; // pixels per second
export const PLAYER_MAX_HEALTH = 100;
export const PLAYER_SIZE = 16;
export const PLAYER_INVINCIBLE_TIME = 0.5; // seconds after hit

// Zombies
export const ZOMBIE_BASE_SPEED = 80;
export const ZOMBIE_BASE_HEALTH = 50;
export const ZOMBIE_DAMAGE = 10;
export const ZOMBIE_ATTACK_RANGE = 20;
export const ZOMBIE_ATTACK_COOLDOWN = 1; // seconds
export const ZOMBIE_MONEY_BASE = 10;

// Waves
export const WAVE_DURATION = 5; // seconds between waves (reduced from 30)
export const WAVE_BASE_COUNT = 10;
export const WAVE_COUNT_MULTIPLIER = 10;
export const WAVE_HEALTH_SCALE = 0.15;
export const WAVE_SPEED_CAP = 1.5;
export const SPAWN_MARGIN = 50; // pixels outside viewport

// Weapons
export const PISTOL_DAMAGE = 25;
export const PISTOL_FIRE_RATE = 4;
export const PISTOL_SPEED = 600;
export const PISTOL_SPREAD = 0.05;
export const PISTOL_COST = 0;

export const SHOTGUN_DAMAGE = 15;
export const SHOTGUN_FIRE_RATE = 1.5;
export const SHOTGUN_SPEED = 500;
export const SHOTGUN_SPREAD = 0.3;
export const SHOTGUN_PELLETS = 5;
export const SHOTGUN_COST = 200;

export const RIFLE_DAMAGE = 60;
export const RIFLE_FIRE_RATE = 1.5;
export const RIFLE_SPEED = 800;
export const RIFLE_SPREAD = 0.02;
export const RIFLE_PIERCE = true;
export const RIFLE_COST = 500;

export const SMG_DAMAGE = 12;
export const SMG_FIRE_RATE = 10;
export const SMG_SPEED = 550;
export const SMG_SPREAD = 0.15;
export const SMG_COST = 350;

// Projectiles
export const PROJECTILE_SIZE = 4;
export const PROJECTILE_LIFETIME = 2; // seconds

// Shop
export const SPEED_BOOST_COST = 150;
export const SPEED_BOOST_AMOUNT = 30;
export const DAMAGE_BOOST_COST = 200;
export const DAMAGE_BOOST_AMOUNT = 0.2;
export const MAX_HEALTH_BOOST_COST = 250;
export const MAX_HEALTH_BOOST_AMOUNT = 25;
export const HEALTH_REGEN_COST = 300;
export const HEALTH_REGEN_AMOUNT = 2; // per second
export const SHIELD_COST = 400;
export const SHIELD_AMOUNT = 50;
