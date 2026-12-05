import * as THREE from 'three';

/**
 * MONSTER CONFIG
 *
 * A monster is any placed model that gets a `monster` config object. The values
 * here are authored in the Properties panel and read by the MonsterSystem at
 * play time. Animation clip names come from the model's own GLB/FBX clips, so a
 * custom walk cycle imported through the normal asset pipeline is all a model
 * needs to join a patrol route.
 *
 * Clip fields (walk/chase/idle/attack) are optional: `null` means "auto", the
 * animator then picks a clip by name and falls back to procedural motion.
 * Route fields: `routeMode` ('loop' | 'pingpong') and `waitTime` (seconds spent
 * standing at every checkpoint). Which checkpoints form the route is stored on
 * the checkpoints themselves (`routeMonsterId`), see monsterRoutes.js.
 */

export const MONSTER_DEFAULTS = {
  enabled: false,
  walkClip: null,
  chaseClip: null,
  idleClip: null,
  attackClip: null,
  routeMode: 'loop',
  waitTime: 0,
  clipSpeed: 1,
  speed: 1.7,
  chaseSpeed: 3.4,
  viewDistance: 16,
  fov: 90,
  buffer: 0.55,
  turnSpeed: 5,
  faceOffset: 0,
  preview: true,
};

/** How a monster walks its checkpoints: wrap around, or reverse at the ends. */
export const ROUTE_MODES = ['loop', 'pingpong'];

export function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  return THREE.MathUtils.clamp(Number.isFinite(number) ? number : fallback, min, max);
}

/**
 * Accepts old or partial data and always returns a complete monster config.
 * A clip that no longer exists on the model falls back to null.
 */
export function normalizeMonster(raw, clips = []) {
  const names = (clips ?? [])
    .map((clip) => (typeof clip === 'string' ? clip : clip?.name))
    .filter(Boolean);
  const base = { ...MONSTER_DEFAULTS };
  if (!raw || typeof raw !== 'object') return base;
  const monster = { ...base, ...raw };
  const validClip = (value) => (typeof value === 'string' && names.includes(value) ? value : null);
  monster.enabled = Boolean(monster.enabled);
  monster.walkClip = validClip(monster.walkClip);
  monster.chaseClip = validClip(monster.chaseClip);
  monster.idleClip = validClip(monster.idleClip);
  monster.attackClip = validClip(monster.attackClip);
  monster.routeMode = ROUTE_MODES.includes(monster.routeMode) ? monster.routeMode : base.routeMode;
  monster.waitTime = clampNumber(monster.waitTime, base.waitTime, 0, 60);
  monster.clipSpeed = clampNumber(monster.clipSpeed, base.clipSpeed, 0.25, 3);
  monster.speed = clampNumber(monster.speed, base.speed, 0.2, 12);
  monster.chaseSpeed = clampNumber(monster.chaseSpeed, base.chaseSpeed, 0.2, 16);
  monster.viewDistance = clampNumber(monster.viewDistance, base.viewDistance, 2, 200);
  monster.fov = clampNumber(monster.fov, base.fov, 20, 320);
  monster.buffer = clampNumber(monster.buffer, base.buffer, 0.2, 2.5);
  monster.turnSpeed = clampNumber(monster.turnSpeed, base.turnSpeed, 1, 14);
  monster.faceOffset = clampNumber(monster.faceOffset, base.faceOffset, -180, 180);
  monster.preview = monster.preview !== false;
  return monster;
}

export function describeMonster(raw, checkpointCount = 0) {
  const monster = normalizeMonster(raw);
  const route = checkpointCount
    ? `${checkpointCount} checkpoint${checkpointCount === 1 ? '' : 's'}`
    : 'no route';
  return `${route} · sees ${Math.round(monster.viewDistance)} · ${Math.round(monster.fov)}°`;
}
