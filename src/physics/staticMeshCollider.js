/**
 * STATIC MESH COLLIDER DATA
 *
 * Triangle soup for static trimesh colliders, shared and simplified:
 *
 *  - Placements of the same asset (this map has 34 copies of a 13,000 triangle
 *    cabinet) produce identical collider geometry, so it is built once and
 *    reused; only the rigid-body transform differs per placement.
 *  - Dense meshes are vertex-clustered on a 2 cm grid. Imported props carry
 *    render detail (bevels, screws, book spines) that the player can never
 *    feel, and Rapier's trimesh cost grows with triangle count. Thin shells
 *    (< 2 cm) survive because clusters only merge vertices, they never drop
 *    a whole surface that has distinct neighbours on both sides.
 */

/** Meshes at or below this triangle count are used exactly as rendered. */
export const SIMPLIFY_MIN_TRIANGLES = 3000;
/** Grid cell size in world units: the largest position error the player could notice. */
export const SIMPLIFY_CELL = 0.02;
/** Keep the original when clustering would remove less than this share. */
const MIN_REDUCTION = 0.25;

const cache = new Map();

/** Merges per-mesh parts ({ vertices, indices }) into one soup. */
export function mergeParts(parts) {
  let vertexCount = 0;
  let indexCount = 0;
  for (const part of parts) {
    vertexCount += part.vertices.length;
    indexCount += part.indices.length;
  }
  const vertices = new Float32Array(vertexCount);
  const indices = new Uint32Array(indexCount);
  let vertexOffset = 0;
  let indexOffset = 0;
  for (const part of parts) {
    const base = vertexOffset / 3;
    vertices.set(part.vertices, vertexOffset);
    for (let i = 0; i < part.indices.length; i += 1) indices[indexOffset + i] = base + part.indices[i];
    vertexOffset += part.vertices.length;
    indexOffset += part.indices.length;
  }
  return { vertices, indices, triangles: indices.length / 3 };
}

/**
 * Vertex clustering: vertices that fall into the same grid cell collapse to
 * their centroid; triangles that become degenerate or duplicate are dropped.
 */
export function simplifyTriangleSoup(soup, cell = SIMPLIFY_CELL) {
  const { vertices, indices } = soup;
  const cellOf = new Map();
  const sums = [];
  const remap = new Uint32Array(vertices.length / 3);
  for (let v = 0; v < remap.length; v += 1) {
    const x = vertices[v * 3];
    const y = vertices[v * 3 + 1];
    const z = vertices[v * 3 + 2];
    const key = `${Math.round(x / cell)},${Math.round(y / cell)},${Math.round(z / cell)}`;
    let id = cellOf.get(key);
    if (id === undefined) {
      id = sums.length;
      cellOf.set(key, id);
      sums.push([0, 0, 0, 0]);
    }
    const sum = sums[id];
    sum[0] += x;
    sum[1] += y;
    sum[2] += z;
    sum[3] += 1;
    remap[v] = id;
  }

  const seen = new Set();
  const kept = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = remap[indices[i]];
    const b = remap[indices[i + 1]];
    const c = remap[indices[i + 2]];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((p, q) => p - q).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(a, b, c);
  }

  const out = new Float32Array(sums.length * 3);
  sums.forEach((sum, id) => {
    out[id * 3] = sum[0] / sum[3];
    out[id * 3 + 1] = sum[1] / sum[3];
    out[id * 3 + 2] = sum[2] / sum[3];
  });
  return { vertices: out, indices: Uint32Array.from(kept), triangles: kept.length / 3 };
}

/** Simplifies only when it pays off; tiny or already-sparse meshes stay exact. */
export function prepareStaticSoup(soup) {
  if (soup.triangles <= SIMPLIFY_MIN_TRIANGLES) return soup;
  const simplified = simplifyTriangleSoup(soup);
  return simplified.triangles <= soup.triangles * (1 - MIN_REDUCTION) && simplified.triangles > 0
    ? simplified
    : soup;
}

/**
 * Cached soup for a placement whose collider lives in its own local frame
 * (the common case). `key` must describe the geometry, its local matrices and
 * the baked scale; `build` returns the merged soup when there is a miss.
 */
export function cachedStaticSoup(key, build) {
  let soup = cache.get(key);
  if (!soup) {
    soup = prepareStaticSoup(build());
    cache.set(key, soup);
  }
  return soup;
}

/** Drops cached colliders (a model was replaced or edited). */
export function clearStaticSoupCache() {
  cache.clear();
}
