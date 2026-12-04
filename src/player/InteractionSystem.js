import * as THREE from 'three';

const REACH = 4.5;
const PROMPT_ID = 'interact-prompt';

/** Fired on `window` for every E press that lands on a world object. */
export const INTERACT_EVENT = 'world:interact';

/**
 * PLAY-MODE INTERACTION
 *
 * Looks down the crosshair for the closest placement within reach and offers it
 * with an "E" prompt. Nothing is interactable by default: a placement must have
 * its `interactable` property turned on in the Properties panel. The system
 * deliberately decides nothing about what the interaction means: each press
 * emits `world:interact` (and calls `onInteract`) with the placement, its root
 * and the key event, so doors, pickups, dialogue or any future event script can
 * subscribe without touching the player code.
 */
export class InteractionSystem {
  constructor({ camera, element, placements, isActive, onInteract = null, getNotice = null }) {
    this.camera = camera;
    this.element = element;
    this.placements = placements;
    this.isActive = isActive ?? (() => true);
    this.onInteract = onInteract;
    /** Another system's prompt, e.g. "Put down" while an object is carried. */
    this.getNotice = getNotice;
    this.raycaster = new THREE.Raycaster();
    this.raycaster.near = 0.05;
    this.raycaster.far = REACH;
    this.target = null;
    this.prompt = document.querySelector(`#${PROMPT_ID}`);
    this.promptLabel = this.prompt?.querySelector('span') ?? null;

    this.onKeyDown = (event) => {
      if (event.code !== 'KeyE' || event.repeat) return;
      if (!this.isActive() || !this.target) return;
      event.preventDefault();
      const placement = this.target;
      const detail = { placement, object: placement.root ?? null, originalEvent: event };
      window.dispatchEvent(new CustomEvent(INTERACT_EVENT, { detail }));
      this.onInteract?.(detail);
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  update() {
    if (!this.isActive() || document.pointerLockElement !== this.element) {
      this.setTarget(null);
      return;
    }
    this.raycaster.setFromCamera(_center, this.camera);
    const roots = [];
    for (const placement of this.placements) {
      if (!placement.root || placement.isLight || placement.isTrigger || placement.isEntryPoint || placement.isSoundEmitter) continue;
      if (!isVisible(placement.root)) continue;
      roots.push(placement.root);
    }
    let next = null;
    for (const hit of this.raycaster.intersectObjects(roots, true)) {
      const placement = placementOf(hit.object);
      if (!placement || placement.isLight || placement.isTrigger || placement.isEntryPoint || placement.isSoundEmitter) continue;
      // The first solid object blocks the crosshair, so scenery never becomes
      // an accidental target. Marking a Model interactable also covers its
      // parts, hence the walk up the parent chain.
      next = interactableTarget(placement);
      break;
    }
    this.setTarget(next);
  }

  setTarget(placement) {
    if (this.target === placement) {
      this.syncPrompt();
      return;
    }
    this.target = placement;
    this.syncPrompt();
  }

  /**
   * The prompt is one element shared by the crosshair target and any system
   * that owns a temporary action (carrying a prop). Only show it while the
   * mouse is captured, so it never lingers behind the pause overlay.
   */
  syncPrompt() {
    if (!this.prompt) return;
    const locked = document.pointerLockElement === this.element;
    const notice = this.getNotice?.() ?? null;
    this.prompt.hidden = !locked || (!notice && !this.target);
    const label = notice
      ?? (this.target?.beingCarried ? 'Put down' : this.target?.carryable ? 'Pick up' : 'Interact');
    if (this.promptLabel && this.promptLabel.textContent !== label) {
      this.promptLabel.textContent = label;
    }
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    this.setTarget(null);
  }
}

const _center = new THREE.Vector2(0, 0);

/** The nearest ancestor that is an authored placement (not an internal mesh). */
function placementOf(object) {
  let node = object;
  while (node) {
    if (node.userData?.editorPlacement) return node.userData.editorPlacement;
    node = node.parent;
  }
  return null;
}

/** The nearest placement in the chain that can be interacted with or picked up. */
function interactableTarget(placement) {
  let node = placement;
  while (node) {
    if (node.interactable || node.carryable) return node;
    node = node.parent;
  }
  return null;
}

function isVisible(object) {
  let node = object;
  while (node) {
    if (!node.visible) return false;
    node = node.parent;
  }
  return true;
}
