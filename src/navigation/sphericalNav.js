import * as THREE from 'three';
import { greatCircleAngle, slerpDirection } from '../surface/sphereMath.js';

/**
 * Spherical navigation graph built on welded subdivided icosahedron vertices,
 * paired with A* search and obstacle-checked line-of-sight smoothing.
 */
export class SphericalNavigator {
  constructor(terrain, options = {}) {
    this.terrain = terrain;
    this.detail = options.detail ?? 13; // ~1,692 evenly spaced vertices around the sphere
    this.waterMargin = options.waterMargin ?? 0.065;
    this.obstacleMargin = options.obstacleMargin ?? 0.18;

    this.nodes = [];
    this.neighbors = [];
    this.walkable = [];

    this._buildGraph();
  }

  _buildGraph() {
    const geo = new THREE.IcosahedronGeometry(1, this.detail);
    const pos = geo.attributes.position;

    // Weld vertices by quantized coordinates so triangles share canonical graph nodes
    const keyToIndex = new Map();
    const rawToWelded = new Int32Array(pos.count);
    const v = new THREE.Vector3();

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      const key = `${Math.round(v.x * 10000)},${Math.round(v.y * 10000)},${Math.round(v.z * 10000)}`;
      let idx = keyToIndex.get(key);
      if (idx === undefined) {
        idx = this.nodes.length;
        keyToIndex.set(key, idx);
        this.nodes.push(v.clone());
        this.neighbors.push(new Set());
      }
      rawToWelded[i] = idx;
    }

    const triCount = pos.count / 3;
    for (let t = 0; t < triCount; t++) {
      const a = rawToWelded[t * 3];
      const b = rawToWelded[t * 3 + 1];
      const c = rawToWelded[t * 3 + 2];
      this.neighbors[a].add(b);
      this.neighbors[a].add(c);
      this.neighbors[b].add(a);
      this.neighbors[b].add(c);
      this.neighbors[c].add(a);
      this.neighbors[c].add(b);
    }

    geo.dispose();
    this.rebuildWalkability();
  }

  /**
   * Call after all landmarks & pads have been registered on TerrainField.
   */
  rebuildWalkability() {
    this.walkable = this.nodes.map((n) =>
      this.terrain.isWalkable(n, {
        waterMargin: this.waterMargin,
        obstacleMargin: this.obstacleMargin,
      })
    );

    // Precompute walkable adjacency lists with exact arc weights
    this.adj = this.nodes.map((_, i) => {
      if (!this.walkable[i]) return [];
      const list = [];
      for (const nb of this.neighbors[i]) {
        if (!this.walkable[nb]) continue;
        // Midpoint check ensures edge doesn't clip a narrow bay or corner of a footprint
        const mid = this.nodes[i].clone().add(this.nodes[nb]).normalize();
        if (
          this.terrain.isWalkable(mid, {
            waterMargin: this.waterMargin,
            obstacleMargin: this.obstacleMargin,
          })
        ) {
          list.push({
            index: nb,
            cost: greatCircleAngle(this.nodes[i], this.nodes[nb]),
          });
        }
      }
      return list;
    });
  }

  /**
   * Checks every sample along the spherical arc between dirA and dirB for obstacles/water.
   */
  isSegmentWalkable(dirA, dirB, options = {}) {
    const waterMargin = options.waterMargin ?? this.waterMargin;
    const obstacleMargin = options.obstacleMargin ?? this.obstacleMargin;
    const ignoreLandmarkId = options.ignoreLandmarkId ?? null;
    const ang = greatCircleAngle(dirA, dirB);
    const arcLen = ang * this.terrain.radius;
    const steps = Math.max(3, Math.ceil(arcLen / 0.16));

    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const p = slerpDirection(dirA, dirB, t);
      if (
        !this.terrain.isWalkable(p, {
          waterMargin,
          obstacleMargin,
          ignoreLandmarkId,
        })
      ) {
        return false;
      }
    }
    return true;
  }

  _findNearestWalkableNode(dir, maxAngle = 0.45) {
    let bestIdx = -1;
    let bestAng = maxAngle;
    for (let i = 0; i < this.nodes.length; i++) {
      if (!this.walkable[i]) continue;
      const ang = greatCircleAngle(dir, this.nodes[i]);
      if (ang < bestAng) {
        bestAng = ang;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  /**
   * Computes a collision-free spherical path from startDir to goalDir.
   * Returns an array of unit Vector3 waypoints, or null if unreachable.
   */
  findPath(startDir, goalDir, options = {}) {
    const start = startDir.clone().normalize();
    const goal = goalDir.clone().normalize();
    const waterMargin = options.waterMargin ?? this.waterMargin;
    const obstacleMargin = options.obstacleMargin ?? this.obstacleMargin;
    const ignoreLandmarkId = options.ignoreLandmarkId ?? null;

    // Validate destination itself
    if (
      !this.terrain.isWalkable(goal, {
        waterMargin,
        obstacleMargin: Math.max(0.06, obstacleMargin * 0.7),
        ignoreLandmarkId,
      })
    ) {
      return null;
    }

    // Fast path: direct great-circle walk if completely unobstructed
    const directAngle = greatCircleAngle(start, goal);
    if (directAngle < 0.004) {
      return [start, goal];
    }
    if (
      directAngle < 0.85 &&
      this.isSegmentWalkable(start, goal, { waterMargin, obstacleMargin, ignoreLandmarkId })
    ) {
      return [start, goal];
    }

    const startIdx = this._findNearestWalkableNode(start, 0.5);
    const goalIdx = this._findNearestWalkableNode(goal, 0.5);
    if (startIdx === -1 || goalIdx === -1) return null;

    // Standard A* on spherical graph
    const n = this.nodes.length;
    const gScore = new Float32Array(n).fill(Infinity);
    const fScore = new Float32Array(n).fill(Infinity);
    const cameFrom = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const inOpen = new Uint8Array(n);

    gScore[startIdx] = 0;
    fScore[startIdx] = greatCircleAngle(this.nodes[startIdx], this.nodes[goalIdx]);

    // Simple binary heap for snappy A*
    const openHeap = [startIdx];
    inOpen[startIdx] = 1;

    const pushHeap = (idx) => {
      openHeap.push(idx);
      let c = openHeap.length - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (fScore[openHeap[p]] <= fScore[openHeap[c]]) break;
        const tmp = openHeap[p];
        openHeap[p] = openHeap[c];
        openHeap[c] = tmp;
        c = p;
      }
    };

    const popHeap = () => {
      const top = openHeap[0];
      const last = openHeap.pop();
      if (openHeap.length > 0) {
        openHeap[0] = last;
        let i = 0;
        const len = openHeap.length;
        while (true) {
          const l = i * 2 + 1;
          const r = l + 1;
          let smallest = i;
          if (l < len && fScore[openHeap[l]] < fScore[openHeap[smallest]]) smallest = l;
          if (r < len && fScore[openHeap[r]] < fScore[openHeap[smallest]]) smallest = r;
          if (smallest === i) break;
          const tmp = openHeap[i];
          openHeap[i] = openHeap[smallest];
          openHeap[smallest] = tmp;
          i = smallest;
        }
      }
      return top;
    };

    let found = false;
    while (openHeap.length > 0) {
      const current = popHeap();
      if (closed[current]) continue;
      if (current === goalIdx) {
        found = true;
        break;
      }
      closed[current] = 1;

      const edges = this.adj[current];
      for (let i = 0; i < edges.length; i++) {
        const { index: nb, cost } = edges[i];
        if (closed[nb]) continue;
        const tentativeG = gScore[current] + cost;
        if (tentativeG < gScore[nb]) {
          cameFrom[nb] = current;
          gScore[nb] = tentativeG;
          fScore[nb] = tentativeG + greatCircleAngle(this.nodes[nb], this.nodes[goalIdx]);
          pushHeap(nb);
          inOpen[nb] = 1;
        }
      }
    }

    if (!found) return null;

    // Reconstruct raw path
    const raw = [];
    let cur = goalIdx;
    while (cur !== -1) {
      raw.push(this.nodes[cur].clone());
      cur = cameFrom[cur];
    }
    raw.reverse();

    // Prepend exact start and append exact goal if segments are safe
    const full = [start];
    for (const p of raw) full.push(p);
    full.push(goal);

    // Line-of-sight path simplification with segment-by-segment obstacle verification
    const simplified = [full[0]];
    let anchor = 0;
    while (anchor < full.length - 1) {
      let farthest = anchor + 1;
      for (let probe = full.length - 1; probe > anchor + 1; probe--) {
        if (
          this.isSegmentWalkable(full[anchor], full[probe], {
            waterMargin,
            obstacleMargin,
            ignoreLandmarkId,
          })
        ) {
          farthest = probe;
          break;
        }
      }
      simplified.push(full[farthest]);
      anchor = farthest;
    }

    return simplified;
  }
}
