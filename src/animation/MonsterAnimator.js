import * as THREE from 'three';

/**
 * MONSTER ANIMATOR
 *
 * One instance per monster. Owns the clip choice, the crossfades and the
 * foot-speed matching for that monster's own mixer (every placement is cloned
 * with SkeletonUtils, so skeletons and mixers are never shared), and falls back
 * to procedural bobbing/leaning when the model has no usable clip, so a monster
 * never stands in its bind pose.
 *
 * Roles resolve from the authored clip names first, then from the clip names
 * themselves (idle / walk / run / attack patterns), then from whatever clip the
 * model has: a lone "Run" clip serves walking, chasing and (slowed down) idling.
 */

const FADE = 0.2;
const PATTERNS = {
  idle: /idle|stand|breath|wait|rest/i,
  walk: /walk|crawl|creep|move|patrol/i,
  run: /run|chase|sprint|hunt/i,
  attack: /attack|catch|bite|kill|lunge|scream|strike|jump/i,
};
const MIN_TIME_SCALE = 0.25;
const MAX_TIME_SCALE = 2.5;
/** A walk clip standing in for idle plays this slowly. */
const IDLE_TIME_SCALE = 0.2;

const _axis = new THREE.Vector3();
const _lean = new THREE.Quaternion();
const _stood = new THREE.Box3();

function findClip(names, pattern, exclude = []) {
  return names.find((name) => pattern.test(name) && !exclude.includes(name)) ?? null;
}

/**
 * Keeps skinned meshes of a monster model out of frustum culling: their cached
 * bounding sphere comes from the bind pose, so a crawling pose can pop out of
 * view while still on screen. Safe to call repeatedly.
 */
export function prepareMonsterModel(root) {
  root?.traverse((object) => {
    if (object.isSkinnedMesh) object.frustumCulled = false;
  });
}

export class MonsterAnimator {
  /**
   * @param {object} placement the monster placement (root + clips)
   * @param {import('./AnimationSystem.js').AnimationSystem} animations
   * @param {object} monster normalized monster config
   * @param {number} facingOffsetRad model forward relative to travel, in the root's local space
   */
  constructor(placement, animations, monster, facingOffsetRad = 0) {
    this.placement = placement;
    this.monster = monster;
    this.root = placement.root;
    this.facing = -facingOffsetRad;
    this.visual = this.root.children.find((child) => !child.userData?.checkpoint && !child.isLight) ?? null;
    this.base = this.visual
      ? {
        position: this.visual.position.clone(),
        quaternion: this.visual.quaternion.clone(),
        scale: this.visual.scale.clone(),
      }
      : null;
    this.unit = 0.05 / Math.max(0.2, Math.abs(this.root.scale.y) || 1);

    const owner = animations?.ownerOf?.(placement) ?? placement;
    this.entry = animations?.ensureMixer?.(owner) ?? null;
    this.actions = this.entry?.actions ?? new Map();
    // Anything the editor started (preview, autoplay) is replaced by our own state.
    for (const action of this.actions.values()) action.stop();
    this.roles = this.resolveRoles([...this.actions.keys()]);

    this.current = null;
    this.currentName = null;
    this.timeScale = 1;
    this.phase = Math.random() * Math.PI * 2;
    this.time = 0;
    this.moveAmount = 0;
  }

  /** Maps idle / walk / run / attack to concrete clip names (or null). */
  resolveRoles(names) {
    const monster = this.monster;
    const pick = (value) => (value && names.includes(value) ? value : null);
    const idle = pick(monster.idleClip) ?? findClip(names, PATTERNS.idle);
    const attack = pick(monster.attackClip) ?? findClip(names, PATTERNS.attack);
    const taken = [idle, attack].filter(Boolean);
    const anyMove = names.find((name) => !taken.includes(name)) ?? null;
    const walk = pick(monster.walkClip) ?? findClip(names, PATTERNS.walk, taken)
      ?? findClip(names, PATTERNS.run, taken) ?? anyMove;
    const run = pick(monster.chaseClip) ?? findClip(names, PATTERNS.run, taken) ?? walk;
    return { idle, attack, walk, run };
  }

  /**
   * Foot height of the model while it plays its move clip, averaged over the
   * cycle (precise, skinned vertices). Lets the ground snap use the pose the
   * monster actually walks in instead of the bind pose. Null without a clip.
   */
  measureFeetY() {
    const name = this.roles.walk ?? this.roles.run;
    const action = name ? this.actions.get(name) : null;
    if (!action || !this.entry) return null;
    const mixer = this.entry.mixer;
    const duration = action.getClip().duration;
    const samples = 6;
    let sum = 0;
    action.reset().play();
    for (let index = 0; index < samples; index += 1) {
      mixer.setTime((index / samples) * duration);
      this.root.updateWorldMatrix(true, true);
      sum += _stood.setFromObject(this.root, true).min.y;
    }
    action.stop();
    mixer.setTime(0);
    this.root.updateWorldMatrix(true, true);
    return sum / samples;
  }

  /** Reference speed at which the role's clip plays at its authored cadence. */
  referenceSpeed(role) {
    const { speed, chaseSpeed } = this.monster;
    // A shared walk/run clip is authored for the faster pace; slower travel slows it.
    if (this.roles.walk && this.roles.walk === this.roles.run) return Math.max(speed, chaseSpeed);
    return role === 'run' ? chaseSpeed : speed;
  }

  crossfadeTo(name, once = false) {
    if (name === this.currentName) return;
    const next = name ? this.actions.get(name) ?? null : null;
    if (this.current) this.current.fadeOut(FADE);
    if (next) {
      next.reset();
      next.enabled = true;
      next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Number.POSITIVE_INFINITY);
      next.clampWhenFinished = once;
      next.fadeIn(FADE).play();
    }
    this.current = next;
    this.currentName = name;
  }

  /**
   * Advances the animation for one frame.
   * @param {number} dt seconds
   * @param {{ moving: boolean, speed: number, chasing: boolean, caught: boolean }} state
   *   `speed` is the real ground speed in m/s, used to match the clip cadence.
   */
  update(dt, { moving, speed, chasing, caught }) {
    this.time += dt;
    const { roles } = this;
    let name = null;
    let once = false;
    let targetScale = 1;

    if (caught && roles.attack) {
      name = roles.attack;
      once = true;
    } else if (moving) {
      const role = chasing ? 'run' : 'walk';
      name = roles[role];
      targetScale = THREE.MathUtils.clamp(
        (speed / Math.max(0.1, this.referenceSpeed(role))) * this.monster.clipSpeed,
        MIN_TIME_SCALE,
        MAX_TIME_SCALE,
      );
    } else if (roles.idle) {
      name = roles.idle;
    } else {
      // No idle clip: crawl the move clip very slowly instead of freezing in a pose.
      name = roles.walk ?? roles.run;
      targetScale = IDLE_TIME_SCALE;
    }

    this.crossfadeTo(name, once);
    this.timeScale += (targetScale - this.timeScale) * Math.min(1, dt * 10);
    if (this.current && !once) this.current.setEffectiveTimeScale(this.timeScale);
    else if (this.current) this.current.setEffectiveTimeScale(this.monster.clipSpeed);

    this.applyProcedural(dt, moving, speed, caught && !roles.attack, !this.current);
  }

  /**
   * Additive motion on the model node: a lean/bob while travelling when there is
   * no clip, breathing at rest, and a lunge when an attack has no clip.
   */
  applyProcedural(dt, moving, speed, lunge, noClip) {
    const visual = this.visual;
    if (!visual) return;
    const target = moving ? 1 : 0;
    this.moveAmount += (target - this.moveAmount) * Math.min(1, dt * 8);
    this.phase += dt * (moving ? 2.4 + speed * 2.2 : 1.4);
    const walking = noClip ? this.moveAmount : 0;
    const bob = Math.abs(Math.sin(this.phase)) * this.unit * 1.4 * walking;
    const sway = Math.sin(this.phase * 0.5) * 0.07 * walking;
    const breath = (1 - this.moveAmount) * Math.sin(this.time * 1.7) * 0.012;
    const pulse = lunge ? 0.5 + 0.5 * Math.sin(this.time * 16) : 0;

    // Forward lean around the axis perpendicular to the travel direction.
    const pitch = walking * 0.1 + (lunge ? 0.28 : 0);
    _axis.set(Math.cos(this.facing), 0, -Math.sin(this.facing));
    _lean.setFromAxisAngle(_axis, pitch).multiply(this.base.quaternion);
    visual.quaternion.copy(_lean);
    visual.rotateZ(sway);

    visual.position.copy(this.base.position);
    visual.position.y += bob + breath * this.unit * 8;
    const reach = pulse * this.unit * 6;
    visual.position.x += Math.sin(this.facing) * reach;
    visual.position.z += Math.cos(this.facing) * reach;
    visual.scale.set(
      this.base.scale.x,
      this.base.scale.y * (1 + breath),
      this.base.scale.z,
    );
  }

  /** Restores the authored pose of the model node and stops every action. */
  dispose() {
    for (const action of this.actions.values()) action.stop();
    if (this.visual && this.base) {
      this.visual.position.copy(this.base.position);
      this.visual.quaternion.copy(this.base.quaternion);
      this.visual.scale.copy(this.base.scale);
    }
    this.current = null;
    this.currentName = null;
  }
}
