// Shared constants — game logic only, no canvas/color values

export const TILE_SIZE = 32;

// Player
export const PLAYER_SPEED = 200;
export const PLAYER_MAX_HEALTH = 100;
export const PLAYER_SIZE = 16;
export const PLAYER_INVINCIBLE_TIME = 0.5;

// Zombies
export const ZOMBIE_BASE_SPEED = 80;
export const ZOMBIE_BASE_HEALTH = 50;
export const ZOMBIE_DAMAGE = 10;
export const ZOMBIE_ATTACK_RANGE = 20;
export const ZOMBIE_ATTACK_COOLDOWN = 1;
export const ZOMBIE_MONEY_BASE = 10;
export const ZOMBIE_ESCAPE_SPEED_MULTIPLIER = 1.5;

// Waves
export const WAVE_DURATION = 5;
export const WAVE_BASE_COUNT = 10;
export const WAVE_COUNT_MULTIPLIER = 10;
export const WAVE_HEALTH_SCALE = 0.15;
export const WAVE_SPEED_CAP = 1.5;
export const SPAWN_MARGIN = 50;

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
export const PROJECTILE_LIFETIME = 2;

// Shop
export const SPEED_BOOST_COST = 150;
export const SPEED_BOOST_AMOUNT = 30;
export const DAMAGE_BOOST_COST = 200;
export const DAMAGE_BOOST_AMOUNT = 0.2;
export const MAX_HEALTH_BOOST_COST = 250;
export const MAX_HEALTH_BOOST_AMOUNT = 25;
export const HEALTH_REGEN_COST = 300;
export const HEALTH_REGEN_AMOUNT = 2;
export const SHIELD_COST = 400;
export const SHIELD_AMOUNT = 50;
