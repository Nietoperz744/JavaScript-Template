import * as THREE from 'three';
import { CHECKPOINT_COLOR, setCheckpointColor } from './checkpoints.js';
import { isMonsterPlacement, resolveRoutes, routeColorFor } from './monsterRoutes.js';

const REFRESH_SECONDS = 0.1;
const LINE_LIFT = 0.14;

const _point = new THREE.Vector3();

/**
 * ROUTE OVERLAY (editor only)
 *
 * Draws one polyline per monster route in that monster's colour, tints the
 * checkpoint markers/numbers to match, and hides everything in play. The lines
 * are plain `Line` objects with a no-op raycast and no collider, so they can
 * never be picked, block a sound ray or a monster's line of sight.
 */
export class RouteOverlay {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'Monster Routes';
    scene?.add(this.group);
    /** line key -> { line, signature } */
    this.lines = new Map();
    this.timer = 0;
  }

  /**
   * @param {object[]} placements world placements
   * @param {boolean} playing the overlay is hidden while playing
   * @param {number} dt seconds
   */
  update(placements, playing, dt) {
    this.group.visible = !playing;
    if (playing) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = REFRESH_SECONDS;

    const routes = resolveRoutes(placements);
    for (const checkpoint of routes.shared) setCheckpointColor(checkpoint.root, CHECKPOINT_COLOR, checkpoint.checkpointIndex);
    const alive = new Set();
    for (const monster of placements.filter(isMonsterPlacement)) {
      const route = routes.dedicated.get(monster.id);
      if (!route) continue;
      const color = routeColorFor(monster.id);
      for (const checkpoint of route) setCheckpointColor(checkpoint.root, color, checkpoint.checkpointIndex);
      alive.add(this.drawRoute(`monster:${monster.id}`, route, color, monster.monster.routeMode !== 'pingpong'));
    }
    // Dormant checkpoints (owner is not a monster) keep their owner colour but get no line.
    for (const placement of placements) {
      if (!placement.isCheckpoint || !placement.routeMonsterId || routes.shared.includes(placement)) continue;
      setCheckpointColor(placement.root, routes.colorOf(placement), placement.checkpointIndex);
    }
    if (routes.shared.length) {
      const user = placements.find((placement) => isMonsterPlacement(placement) && routes.kindFor(placement.id) === 'shared');
      alive.add(this.drawRoute('shared', routes.shared, CHECKPOINT_COLOR, user?.monster.routeMode !== 'pingpong'));
    }
    for (const [key, entry] of [...this.lines]) {
      if (alive.has(key)) continue;
      this.disposeLine(entry);
      this.lines.delete(key);
    }
  }

  /** Creates or updates the polyline for one route; returns its key. */
  drawRoute(key, checkpoints, color, closed) {
    const points = checkpoints.length >= 2 ? checkpoints : [];
    let signature = `${color}|${closed}`;
    for (const checkpoint of points) {
      checkpoint.root.updateWorldMatrix(true, false);
      checkpoint.root.getWorldPosition(_point);
      signature += `|${_point.x.toFixed(2)},${_point.y.toFixed(2)},${_point.z.toFixed(2)}`;
    }
    let entry = this.lines.get(key);
    if (entry?.signature === signature) return key;
    if (!entry) {
      const line = new THREE.Line(
        new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85, depthTest: false }),
      );
      line.name = `Route ${key}`;
      line.renderOrder = 7;
      line.frustumCulled = false;
      line.raycast = () => {};
      this.group.add(line);
      entry = { line, signature: '' };
      this.lines.set(key, entry);
    }
    const vertices = points.map((checkpoint) => {
      checkpoint.root.getWorldPosition(_point);
      return new THREE.Vector3(_point.x, _point.y + LINE_LIFT, _point.z);
    });
    if (closed && vertices.length > 2) vertices.push(vertices[0].clone());
    entry.line.geometry.dispose();
    entry.line.geometry = new THREE.BufferGeometry().setFromPoints(vertices);
    entry.line.material.color.setHex(color);
    entry.signature = signature;
    return key;
  }

  disposeLine(entry) {
    entry.line.removeFromParent();
    entry.line.geometry.dispose();
    entry.line.material.dispose();
  }

  dispose() {
    for (const entry of this.lines.values()) this.disposeLine(entry);
    this.lines.clear();
    this.group.removeFromParent();
  }
}
