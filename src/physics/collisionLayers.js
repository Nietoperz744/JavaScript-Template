/**
 * COLLISION LAYERS
 *
 * Rapier packs two 16-bit masks into one integer: the high half is the group a
 * collider belongs to, the low half is the groups it is allowed to touch. Every
 * collider in the world goes through this module so a new kind of object only
 * needs one entry here instead of scattered bit math.
 */
export const COLLISION_LAYER = {
  WORLD: 0x0001,
  PROP: 0x0002,
  PLAYER: 0x0004,
  MONSTER: 0x0008,
};

const EVERYTHING = COLLISION_LAYER.WORLD | COLLISION_LAYER.PROP | COLLISION_LAYER.PLAYER | COLLISION_LAYER.MONSTER;

function groups(membership, filter) {
  return ((membership << 16) | filter) >>> 0;
}

export const COLLISION_GROUPS = {
  /** Level geometry: static, unmoving, collides with players, props and monsters. */
  world: groups(COLLISION_LAYER.WORLD, COLLISION_LAYER.PLAYER | COLLISION_LAYER.PROP | COLLISION_LAYER.MONSTER),
  /** Simulated props: collide with everything, including each other. */
  prop: groups(COLLISION_LAYER.PROP, EVERYTHING),
  /** The player capsule: world and props, never other players. */
  player: groups(COLLISION_LAYER.PLAYER, COLLISION_LAYER.WORLD | COLLISION_LAYER.PROP),
  /**
   * A monster capsule: walks into walls and props but never the player, so it
   * can close the last step of a chase without shoving the camera around.
   */
  monster: groups(COLLISION_LAYER.MONSTER, COLLISION_LAYER.WORLD | COLLISION_LAYER.PROP),
};
