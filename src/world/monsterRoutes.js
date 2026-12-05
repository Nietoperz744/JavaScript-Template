/**
 * MONSTER ROUTES
 *
 * Pure data rules that decide which numbered checkpoints a monster walks.
 * Shared by the MonsterSystem (play), the route overlay and the editor panel so
 * they can never disagree.
 *
 * Data: a checkpoint placement may carry `routeMonsterId` (the id of a monster
 * placement). Checkpoints are ordered by `checkpointIndex` (ties keep placement
 * order).
 *
 * Rules for the route of monster M:
 *  1. DEDICATED  - checkpoints with `routeMonsterId === M.id`. If M has at least
 *                  one, that is its whole route.
 *  2. SHARED     - otherwise M walks the shared pool: checkpoints whose
 *                  `routeMonsterId` is empty, or points at a placement that no
 *                  longer exists. (Old maps have no assignments at all, so every
 *                  checkpoint is shared and every monster behaves as before.)
 *  3. A checkpoint assigned to an existing placement that is not an enabled
 *     monster (e.g. the monster switch was turned off) is dormant: it is in
 *     nobody's route until the owner becomes a monster again.
 */

import { CHECKPOINT_COLOR } from './checkpoints.js';

/** Distinct, readable colours for monster routes (editor only). */
export const ROUTE_COLORS = [
  0xff5d5d, 0x4cc9f0, 0x7bff6a, 0xd67cff, 0xffa83d, 0x35e0b4, 0xff7ac3, 0xe8e45a,
];

/** True for a placement the MonsterSystem treats as a live monster. */
export function isMonsterPlacement(placement) {
  return Boolean(placement?.root
    && placement.monster?.enabled
    && !placement.isCheckpoint
    && !placement.isSpawn
    && !placement.isTrigger
    && !placement.isFolder);
}

/** Stable colour for a monster id (same id, same colour, in every session). */
export function routeColorFor(monsterId) {
  const text = String(monsterId ?? '');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return ROUTE_COLORS[hash % ROUTE_COLORS.length];
}

/**
 * Splits all checkpoints into per-monster routes.
 * @param {object[]} placements every world placement
 * @returns {{ dedicated: Map<string, object[]>, shared: object[], routeFor: (monsterId: string) => object[],
 *   kindFor: (monsterId: string) => 'dedicated'|'shared'|'none', colorOf: (checkpoint: object) => number }}
 */
export function resolveRoutes(placements) {
  const byId = new Map();
  for (const placement of placements) if (placement?.id) byId.set(placement.id, placement);
  const checkpoints = placements
    .filter((placement) => placement?.isCheckpoint && placement.root)
    .map((placement, order) => ({ placement, order }))
    .sort((a, b) => ((a.placement.checkpointIndex ?? 1) - (b.placement.checkpointIndex ?? 1)) || (a.order - b.order))
    .map((entry) => entry.placement);

  const dedicated = new Map();
  const shared = [];
  for (const checkpoint of checkpoints) {
    const ownerId = checkpoint.routeMonsterId;
    const owner = ownerId ? byId.get(ownerId) : null;
    if (!owner) {
      shared.push(checkpoint);
    } else if (isMonsterPlacement(owner)) {
      if (!dedicated.has(ownerId)) dedicated.set(ownerId, []);
      dedicated.get(ownerId).push(checkpoint);
    }
  }
  const routeFor = (monsterId) => dedicated.get(monsterId) ?? shared;
  const kindFor = (monsterId) => {
    if (dedicated.has(monsterId)) return 'dedicated';
    return shared.length ? 'shared' : 'none';
  };
  /** Marker colour: the owner's route colour, neutral amber when shared. */
  const colorOf = (checkpoint) => (checkpoint.routeMonsterId && byId.has(checkpoint.routeMonsterId)
    ? routeColorFor(checkpoint.routeMonsterId)
    : CHECKPOINT_COLOR);
  return { dedicated, shared, routeFor, kindFor, colorOf };
}

/** Human label used by the editor dropdown: "#2 Robal". */
export function monsterLabel(placement, placements) {
  const number = Math.max(1, placements.filter(isMonsterPlacement).indexOf(placement) + 1);
  return `#${number} ${placement.name || placement.id}`;
}
