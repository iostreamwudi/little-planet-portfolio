import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createSeededRandom, fbm3D } from '../surface/sphereMath.js';

/**
 * Simple 3D spatial hash on the unit sphere for O(1) vegetation spacing queries.
 */
class SphereSpatialHash {
  constructor(cellSize = 0.08) {
    this.cellSize = cellSize;
    this.map = new Map();
  }

  _key(x, y, z) {
    return `${Math.floor(x / this.cellSize)},${Math.floor(y / this.cellSize)},${Math.floor(z / this.cellSize)}`;
  }

  hasNearby(dir, minChordDist) {
    const r = Math.ceil(minChordDist / this.cellSize);
    const cx = Math.floor(dir.x / this.cellSize);
    const cy = Math.floor(dir.y / this.cellSize);
    const cz = Math.floor(dir.z / this.cellSize);
    const minSq = minChordDist * minChordDist;

    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dz = -r; dz <= r; dz++) {
          const bucket = this.map.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            if (bucket[i].distanceToSquared(dir) < minSq) return true;
          }
        }
      }
    }
    return false;
  }

  insert(dir) {
    const k = this._key(dir.x, dir.y, dir.z);
    let bucket = this.map.get(k);
    if (!bucket) {
      bucket = [];
      this.map.set(k, bucket);
    }
    bucket.push(dir);
  }
}

function normalizeGeo(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  // Remove UVs if mismatched before merge
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

function buildRoundTreeGeos() {
  const trunk = normalizeGeo(new THREE.CylinderGeometry(0.06, 0.1, 0.56, 7));
  trunk.translate(0, 0.28, 0);

  const puff1 = normalizeGeo(new THREE.IcosahedronGeometry(0.32, 1));
  puff1.translate(0, 0.72, 0);

  const puff2 = normalizeGeo(new THREE.IcosahedronGeometry(0.24, 1));
  puff2.translate(0.17, 0.62, 0.11);

  const puff3 = normalizeGeo(new THREE.IcosahedronGeometry(0.22, 1));
  puff3.translate(-0.16, 0.64, -0.09);

  const canopy = mergeGeometries([puff1, puff2, puff3], false);
  return { trunk, canopy };
}

function buildPineTreeGeos() {
  const trunk = normalizeGeo(new THREE.CylinderGeometry(0.05, 0.085, 0.42, 7));
  trunk.translate(0, 0.21, 0);

  const c1 = normalizeGeo(new THREE.ConeGeometry(0.31, 0.52, 8));
  c1.translate(0, 0.54, 0);

  const c2 = normalizeGeo(new THREE.ConeGeometry(0.24, 0.46, 8));
  c2.translate(0, 0.84, 0);

  const c3 = normalizeGeo(new THREE.ConeGeometry(0.15, 0.34, 8));
  c3.translate(0, 1.09, 0);

  const canopy = mergeGeometries([c1, c2, c3], false);
  return { trunk, canopy };
}

function buildBushGeo() {
  const b1 = normalizeGeo(new THREE.IcosahedronGeometry(0.21, 1));
  b1.scale(1.15, 0.78, 1.05);
  b1.translate(0, 0.14, 0);

  const b2 = normalizeGeo(new THREE.IcosahedronGeometry(0.16, 1));
  b2.scale(1.0, 0.75, 1.0);
  b2.translate(0.14, 0.1, 0.07);

  const b3 = normalizeGeo(new THREE.IcosahedronGeometry(0.14, 1));
  b3.scale(1.0, 0.72, 1.0);
  b3.translate(-0.13, 0.09, -0.06);

  return mergeGeometries([b1, b2, b3], false);
}

function buildFernGeo() {
  const blades = [];
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const blade = normalizeGeo(new THREE.ConeGeometry(0.06, 0.28, 4));
    blade.rotateZ(0.65);
    blade.rotateY(angle);
    blade.translate(Math.cos(angle) * 0.09, 0.08, Math.sin(angle) * 0.09);
    blades.push(blade);
  }
  return mergeGeometries(blades, false);
}

function buildRockGeo() {
  const rock = normalizeGeo(new THREE.DodecahedronGeometry(0.17, 0));
  rock.scale(1.2, 0.72, 0.95);
  rock.translate(0, 0.08, 0);
  return rock;
}

function buildFlowerGeo() {
  const head = normalizeGeo(new THREE.IcosahedronGeometry(0.06, 0));
  head.scale(1.2, 0.65, 1.2);
  head.translate(0, 0.11, 0);
  return head;
}

/**
 * Generates organic, non-grid instanced vegetation (round trees, pines, bushes, ferns, rocks, flowers)
 * using deterministic seed + spatial hash + strict avoidance of water, roads, pads, and entrances.
 */
export function buildVegetationSystem(terrain, landmarks, config = {}) {
  const group = new THREE.Group();
  group.name = 'planet-vegetation';

  const rand = createSeededRandom((terrain.seed ?? 1113) + 9091);
  const treeHash = new SphereSpatialHash(0.07);
  const propHash = new SphereSpatialHash(0.045);

  // Precompute entrance exclusion zones so building doorways stay airy and unobstructed
  const entranceExclusions = landmarks.map((lm) => ({
    dir: lm.entranceDir,
    radiusAngle: (lm.entranceClearance ?? 1.15) / terrain.radius,
  }));

  const isNearEntrance = (dir) => {
    for (let i = 0; i < entranceExclusions.length; i++) {
      const ex = entranceExclusions[i];
      const ang = Math.acos(Math.max(-1, Math.min(1, dir.dot(ex.dir))));
      if (ang < ex.radiusAngle) return true;
    }
    return false;
  };

  const randomSphereDir = () => {
    const u = rand() * 2 - 1;
    const theta = rand() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    return new THREE.Vector3(Math.cos(theta) * s, u, Math.sin(theta) * s);
  };

  const roundTrees = [];
  const pineTrees = [];
  const bushes = [];
  const ferns = [];
  const rocks = [];
  const flowers = [];

  const targetTrees = config.treeCount ?? 155;
  const maxTreeAttempts = targetTrees * 14;

  // 1. Place mixed forest groves & sparse woodland (avoiding meadows, coasts, roads, pads, entrances)
  for (let a = 0; a < maxTreeAttempts && roundTrees.length + pineTrees.length < targetTrees; a++) {
    const dir = randomSphereDir();
    if (terrain.isWater(dir, 0.18)) continue;
    if (terrain.isInsideObstacle(dir, 0.58)) continue;
    if (isNearEntrance(dir)) continue;

    const roadDist = terrain.distanceToRoad(dir);
    if (roadDist < 0.72) continue;
    // Fewer tall trees right along road edges
    if (roadDist < 1.15 && rand() < 0.65) continue;

    // Multi-mask forest density: creates groves, sparse woods, and open sightline meadows
    const forestMask = fbm3D(dir.x * 2.2 + 7.1, dir.y * 2.2 - 3.3, dir.z * 2.2 + 2.4, terrain.seed + 1901, 3) * 0.5 + 0.5;
    const groveMask = fbm3D(dir.x * 4.6 - 1.5, dir.y * 4.6 + 5.1, dir.z * 4.6 - 4.2, terrain.seed + 2411, 2) * 0.5 + 0.5;
    const density = forestMask * 0.65 + groveMask * 0.35;

    if (density < 0.43) continue; // preserve open meadows so landmarks & avatar shine
    if (rand() > (density - 0.32) * 1.55) continue;

    const minSpacing = density > 0.62 ? 0.052 : 0.088; // tighter in groves, looser in open woodland
    if (treeHash.hasNearby(dir, minSpacing)) continue;
    treeHash.insert(dir);

    const h = terrain.heightAt(dir);
    const scale = 0.68 + rand() * 0.68;
    const yaw = rand() * Math.PI * 2;
    const tilt = (rand() - 0.5) * 0.08;

    // Mix species naturally within groves (slightly more pines on higher hills)
    const pineChance = h > 0.44 ? 0.58 : 0.36;
    const entry = { dir, h, scale, yaw, tilt, tint: rand() };
    if (rand() < pineChance) {
      pineTrees.push(entry);
    } else {
      roundTrees.push(entry);
    }
  }

  // 2. Bushes & ferns (clustered around woodland edges, hillsides, and soft road borders)
  const targetBushes = config.bushCount ?? 130;
  for (let a = 0; a < targetBushes * 10 && bushes.length < targetBushes; a++) {
    const dir = randomSphereDir();
    if (terrain.isWater(dir, 0.14)) continue;
    if (terrain.isInsideObstacle(dir, 0.36)) continue;
    if (isNearEntrance(dir)) continue;
    if (terrain.distanceToRoad(dir) < 0.46) continue;
    if (propHash.hasNearby(dir, 0.036)) continue;

    const mask = fbm3D(dir.x * 3.2 - 4.1, dir.y * 3.2 + 2.8, dir.z * 3.2 + 6.4, terrain.seed + 3109, 3) * 0.5 + 0.5;
    if (mask < 0.38) continue;

    propHash.insert(dir);
    const entry = { dir, h: terrain.heightAt(dir), scale: 0.65 + rand() * 0.72, yaw: rand() * Math.PI * 2, tint: rand() };
    if (rand() < 0.42) {
      ferns.push(entry);
    } else {
      bushes.push(entry);
    }
  }

  // 3. Coastal & highland smooth rocks
  const targetRocks = config.rockCount ?? 85;
  for (let a = 0; a < targetRocks * 10 && rocks.length < targetRocks; a++) {
    const dir = randomSphereDir();
    const h = terrain.heightAt(dir);
    if (h < terrain.waterLevel + 0.02) continue;
    if (terrain.isInsideObstacle(dir, 0.35)) continue;
    if (isNearEntrance(dir)) continue;
    if (terrain.distanceToRoad(dir) < 0.42) continue;
    if (propHash.hasNearby(dir, 0.04)) continue;

    // Prefer shoreline & hilltops for natural geology
    const coastal = h < terrain.waterLevel + 0.22;
    const highland = h > terrain.waterLevel + 0.48;
    if (!coastal && !highland && rand() > 0.25) continue;

    propHash.insert(dir);
    rocks.push({
      dir,
      h,
      scale: 0.65 + rand() * 0.95,
      yaw: rand() * Math.PI * 2,
      tint: rand(),
    });
  }

  // 4. Meadow wildflowers (soft pastel clusters)
  const targetFlowers = config.flowerCount ?? 170;
  for (let a = 0; a < targetFlowers * 8 && flowers.length < targetFlowers; a++) {
    const dir = randomSphereDir();
    if (terrain.isWater(dir, 0.16)) continue;
    if (terrain.isInsideObstacle(dir, 0.28)) continue;
    if (terrain.distanceToRoad(dir) < 0.38) continue;
    const meadow = fbm3D(dir.x * 5.0 + 2.2, dir.y * 5.0 - 6.1, dir.z * 5.0 + 1.3, terrain.seed + 4217, 2) * 0.5 + 0.5;
    if (meadow < 0.48) continue;

    flowers.push({
      dir,
      h: terrain.heightAt(dir),
      scale: 0.72 + rand() * 0.65,
      yaw: rand() * Math.PI * 2,
      tint: rand(),
    });
  }

  // Helper to instantiate oriented meshes on sphere surface
  const upAxis = new THREE.Vector3(0, 1, 0);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  function createInstancedLayer(geo, mat, items, paletteHexes, { castShadow = true, receiveShadow = true, sink = 0.03 } = {}) {
    if (items.length === 0) return null;
    const inst = new THREE.InstancedMesh(geo, mat, items.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;

    const paletteColors = paletteHexes.map((hex) => new THREE.Color(hex));

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.copy(it.dir).multiplyScalar(terrain.radius + it.h - sink);
      dummy.quaternion.setFromUnitVectors(upAxis, it.dir);
      dummy.rotateY(it.yaw);
      if (it.tilt) {
        dummy.rotateX(it.tilt);
        dummy.rotateZ(it.tilt * 0.7);
      }
      dummy.scale.setScalar(it.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      const pIdx = Math.min(paletteColors.length - 1, Math.floor(it.tint * paletteColors.length));
      const nextIdx = (pIdx + 1) % paletteColors.length;
      color.copy(paletteColors[pIdx]).lerp(paletteColors[nextIdx], (it.tint * 3.7) % 1);
      inst.setColorAt(i, color);
    }

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    return inst;
  }

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, metalness: 0.0 });
  const foliageMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0.0 });
  const rockMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.94, metalness: 0.02 });
  const flowerMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65, metalness: 0.0 });

  const roundGeo = buildRoundTreeGeos();
  const pineGeo = buildPineTreeGeos();

  const layers = [
    createInstancedLayer(roundGeo.trunk, trunkMat, roundTrees, ['#8b5e3c', '#7a5234', '#9a6b46'], { sink: 0.04 }),
    createInstancedLayer(
      roundGeo.canopy,
      foliageMat,
      roundTrees,
      ['#5ec168', '#7cd16e', '#9fe075', '#55b162', '#c8de72', '#f0a64d', '#f39cc2', '#70c96a'],
      { sink: 0.04 }
    ),
    createInstancedLayer(pineGeo.trunk, trunkMat, pineTrees, ['#7a5134', '#6d472d'], { sink: 0.04 }),
    createInstancedLayer(pineGeo.canopy, foliageMat, pineTrees, ['#398a63', '#499d6e', '#5cb077', '#2f7857'], { sink: 0.04 }),
    createInstancedLayer(buildBushGeo(), foliageMat, bushes, ['#63ba62', '#7cc96b', '#4fa65b', '#93cf72'], { sink: 0.03 }),
    createInstancedLayer(buildFernGeo(), foliageMat, ferns, ['#4ca358', '#67bc63', '#80cc6d'], { castShadow: false, sink: 0.02 }),
    createInstancedLayer(buildRockGeo(), rockMat, rocks, ['#a9b0b8', '#98a1ab', '#b9b5ab', '#8b949e'], { sink: 0.04 }),
    createInstancedLayer(buildFlowerGeo(), flowerMat, flowers, ['#ffd166', '#ff8fab', '#fff3b0', '#c8b6ff', '#ff9f68'], { castShadow: false, receiveShadow: false, sink: 0.01 }),
  ];

  for (const layer of layers) {
    if (layer) group.add(layer);
  }

  return {
    group,
    stats: {
      roundTrees: roundTrees.length,
      pineTrees: pineTrees.length,
      bushes: bushes.length,
      ferns: ferns.length,
      rocks: rocks.length,
      flowers: flowers.length,
    },
  };
}
