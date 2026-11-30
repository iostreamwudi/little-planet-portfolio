import * as THREE from 'three';
import { fbm3D, greatCircleAngle, smoothstep } from '../surface/sphereMath.js';

/**
 * Unified terrain, water, pad-flattening, and walkability field.
 * All systems (terrain mesh, water shoreline, roads, landmarks, vegetation, avatar, A* nav)
 * query this single instance so elevation and obstacle rules stay 100% consistent.
 */
export class TerrainField {
  constructor(config) {
    this.radius = config.radius ?? 10;
    this.seed = config.seed ?? 1113;
    this.relief = config.relief ?? 0.72;
    this.waterLevel = config.waterLevel ?? 0.0;
    this.shoreMargin = config.shoreMargin ?? 0.04;

    // Continuous bay/ocean basins + small scenic lakes placed away from landmark anchors
    this.oceanBasins = (config.oceanBasins || []).map((b) => ({
      dir: new THREE.Vector3(...b.dir).normalize(),
      angle: b.angle,
      depth: b.depth,
      softness: b.softness ?? 0.18,
    }));

    this.lakes = (config.lakes || []).map((l) => ({
      dir: new THREE.Vector3(...l.dir).normalize(),
      angle: l.angle,
      depth: l.depth,
      softness: l.softness ?? 0.08,
    }));

    // Flattened landmark pads and obstacle footprints registered during world setup
    this.pads = [];
    this.obstacles = [];
    this.roadSegments = [];
  }

  /**
   * Raw organic elevation before landmark pad flattening.
   */
  baseHeightAt(dir) {
    const nx = dir.x;
    const ny = dir.y;
    const nz = dir.z;

    // Gentle rolling hills via low-frequency 3D fBm
    const low = fbm3D(nx * 1.45 + 3.1, ny * 1.45 - 1.7, nz * 1.45 + 5.3, this.seed, 4, 2.05, 0.5);
    const ridge = fbm3D(nx * 2.8 - 4.2, ny * 2.8 + 2.4, nz * 2.8 - 1.9, this.seed + 311, 3, 2.0, 0.45);

    // Base land elevation comfortably above sea level so continents feel lush and sculpted
    let h = 0.24 + low * this.relief * 0.78 + ridge * this.relief * 0.24;

    // Carve continuous ocean / bay regions with soft organic coastline modulation
    const coastWarp = fbm3D(nx * 3.1 + 9.2, ny * 3.1 + 1.3, nz * 3.1 - 6.7, this.seed + 701, 3, 2.0, 0.5) * 0.11;

    for (let i = 0; i < this.oceanBasins.length; i++) {
      const basin = this.oceanBasins[i];
      const ang = greatCircleAngle(dir, basin.dir) + coastWarp;
      const influence = 1 - smoothstep(basin.angle - basin.softness, basin.angle + basin.softness, ang);
      h -= influence * basin.depth;
    }

    for (let i = 0; i < this.lakes.length; i++) {
      const lake = this.lakes[i];
      const ang = greatCircleAngle(dir, lake.dir) + coastWarp * 0.45;
      const influence = 1 - smoothstep(lake.angle - lake.softness, lake.angle + lake.softness, ang);
      h -= influence * lake.depth;
    }

    return h;
  }

  /**
   * Registers a flattened pad for a landmark so its foundation rests flush on terrain
   * with a smooth transition into surrounding hills and paths.
   */
  registerLandmarkPad({ id, dir, padRadius, blendRadius, targetHeight = null, footprintRadius, entranceDir }) {
    const unitDir = dir.clone().normalize();
    const rawH = this.baseHeightAt(unitDir);
    // Keep landmark pad cleanly above shoreline
    const finalH = targetHeight !== null ? targetHeight : Math.max(0.26, rawH);

    this.pads.push({
      id,
      dir: unitDir,
      padAngle: padRadius / this.radius,
      blendAngle: blendRadius / this.radius,
      height: finalH,
    });

    this.obstacles.push({
      id,
      dir: unitDir,
      footprintAngle: footprintRadius / this.radius,
      entranceDir: entranceDir ? entranceDir.clone().normalize() : null,
    });

    return finalH;
  }

  registerRoadPath(directions, halfWidth = 0.34) {
    if (!directions || directions.length < 2) return;
    const widthAngle = halfWidth / this.radius;
    for (let i = 0; i < directions.length - 1; i++) {
      this.roadSegments.push({
        a: directions[i].clone().normalize(),
        b: directions[i + 1].clone().normalize(),
        widthAngle,
      });
    }
  }

  /**
   * Authoritative surface elevation h(n) called by terrain, landmarks, roads, vegetation, and avatar.
   */
  heightAt(dir) {
    let h = this.baseHeightAt(dir);

    for (let i = 0; i < this.pads.length; i++) {
      const pad = this.pads[i];
      const ang = greatCircleAngle(dir, pad.dir);
      if (ang < pad.blendAngle) {
        const t = 1 - smoothstep(pad.padAngle, pad.blendAngle, ang);
        h = h * (1 - t) + pad.height * t;
      }
    }

    return h;
  }

  surfacePosition(dir, extraRadius = 0) {
    const n = dir.clone().normalize();
    return n.multiplyScalar(this.radius + this.heightAt(n) + extraRadius);
  }

  /**
   * Returns 1 when underwater, 0 on dry land; optional margin expands exclusion near shoreline.
   */
  waterMask(dir, margin = 0) {
    return this.heightAt(dir) <= this.waterLevel + margin ? 1 : 0;
  }

  isWater(dir, margin = this.shoreMargin) {
    return this.heightAt(dir) <= this.waterLevel + margin;
  }

  /**
   * Checks whether `dir` intersects any landmark footprint (excluding optional `ignoreLandmarkId`).
   */
  isInsideObstacle(dir, extraMargin = 0, ignoreLandmarkId = null) {
    const extraAngle = extraMargin / this.radius;
    for (let i = 0; i < this.obstacles.length; i++) {
      const obs = this.obstacles[i];
      if (ignoreLandmarkId && obs.id === ignoreLandmarkId) continue;
      const ang = greatCircleAngle(dir, obs.dir);
      if (ang < obs.footprintAngle + extraAngle) {
        return true;
      }
    }
    return false;
  }

  /**
   * Unified walkability check used by click validation, direct path checking, and spherical A*.
   */
  isWalkable(dir, options = {}) {
    const { waterMargin = 0.055, obstacleMargin = 0.16, ignoreLandmarkId = null } = options;
    if (this.isWater(dir, waterMargin)) return false;
    if (this.isInsideObstacle(dir, obstacleMargin, ignoreLandmarkId)) return false;
    return true;
  }

  /**
   * Shortest angular distance from `dir` to any registered road segment (for vegetation clearance & path tinting).
   */
  distanceToRoad(dir) {
    let minAng = Infinity;
    const tmp = new THREE.Vector3();
    for (let i = 0; i < this.roadSegments.length; i++) {
      const seg = this.roadSegments[i];
      const ab = tmp.copy(seg.b).sub(seg.a);
      const lenSq = ab.lengthSq();
      let closest;
      if (lenSq < 1e-9) {
        closest = seg.a;
      } else {
        const t = Math.max(0, Math.min(1, dir.clone().sub(seg.a).dot(ab) / lenSq));
        closest = seg.a.clone().lerp(seg.b, t).normalize();
      }
      const ang = greatCircleAngle(dir, closest);
      if (ang < minAng) minAng = ang;
    }
    return minAng * this.radius;
  }

  /**
   * Estimates ocean coverage fraction using deterministic Fibonacci sphere sampling.
   */
  measureOceanRatio(samples = 2000) {
    let waterCount = 0;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const v = new THREE.Vector3();
    for (let i = 0; i < samples; i++) {
      const y = 1 - (i / (samples - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;
      v.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
      if (this.waterMask(v, 0) === 1) waterCount++;
    }
    return waterCount / samples;
  }
}
