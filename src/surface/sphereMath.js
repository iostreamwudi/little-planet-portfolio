import * as THREE from 'three';

/**
 * Deterministic PRNG (Mulberry32) so terrain, vegetation, and stars never shift across frames or zooms.
 */
export function createSeededRandom(seed = 1113) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Smooth 3D value noise with deterministic hash for seamless spherical terrain.
 */
function hash3(ix, iy, iz, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed, 1274126177);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function valueNoise3D(x, y, z, seed = 1113) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);

  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const x00 = lerp(c000, c100, fx);
  const x10 = lerp(c010, c110, fx);
  const x01 = lerp(c001, c101, fx);
  const x11 = lerp(c011, c111, fx);

  const y0 = lerp(x00, x10, fy);
  const y1 = lerp(x01, x11, fy);

  return lerp(y0, y1, fz) * 2 - 1;
}

export function fbm3D(x, y, z, seed = 1113, octaves = 4, lacunarity = 2.05, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise3D(x * freq, y * freq, z * freq, seed + i * 97);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Orthonormal right-handed tangent basis at unit surface normal `normal`.
 * `up` = normal (+Y)
 * `north` = reference tangent (+Z when heading = 0)
 * `east` = up x north (+X when heading = 0)
 */
export function getTangentBasis(normal) {
  const up = normal.clone().normalize();
  const ref = Math.abs(up.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const north = ref.clone().addScaledVector(up, -ref.dot(up)).normalize();
  const east = new THREE.Vector3().crossVectors(up, north).normalize();
  return { east, north, up };
}

/**
 * Builds a right-handed Quaternion where:
 * - local +Y aligns with `normal` (sphere outward normal)
 * - local +Z aligns with `heading` (radians in local tangent plane)
 * Fixed in planet-local coordinates; never flips with camera movement.
 */
export function quaternionFromNormalAndHeading(normal, heading = 0) {
  const { east, north, up } = getTangentBasis(normal);
  const forward = north
    .clone()
    .multiplyScalar(Math.cos(heading))
    .addScaledVector(east, Math.sin(heading))
    .normalize();
  const right = new THREE.Vector3().crossVectors(up, forward).normalize();
  const m = new THREE.Matrix4().makeBasis(right, up, forward);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/**
 * Builds a right-handed Quaternion where local +Y = `normal` and local +Z points along `tangentForward`.
 */
export function quaternionFromNormalAndForward(normal, tangentForward) {
  const up = normal.clone().normalize();
  const forward = tangentForward.clone().addScaledVector(up, -tangentForward.dot(up));
  if (forward.lengthSq() < 1e-8) {
    return quaternionFromNormalAndHeading(up, 0);
  }
  forward.normalize();
  const right = new THREE.Vector3().crossVectors(up, forward).normalize();
  const m = new THREE.Matrix4().makeBasis(right, up, forward);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/**
 * Moves a unit direction `dir` along the sphere in tangent direction `tangentDir` by `arcDistance` (in world units on sphere of radius R).
 */
export function offsetDirectionOnSphere(dir, tangentDir, arcDistance, radius) {
  const up = dir.clone().normalize();
  const t = tangentDir.clone().addScaledVector(up, -tangentDir.dot(up));
  if (t.lengthSq() < 1e-8) return up;
  t.normalize();
  const angle = arcDistance / radius;
  return up
    .multiplyScalar(Math.cos(angle))
    .addScaledVector(t, Math.sin(angle))
    .normalize();
}

export function greatCircleAngle(dirA, dirB) {
  const d = Math.max(-1, Math.min(1, dirA.dot(dirB)));
  return Math.acos(d);
}

export function greatCircleDistance(dirA, dirB, radius) {
  return greatCircleAngle(dirA, dirB) * radius;
}

/**
 * Spherical linear interpolation between two unit direction vectors.
 */
export function slerpDirection(dirA, dirB, t) {
  const a = dirA.clone().normalize();
  const b = dirB.clone().normalize();
  const dot = Math.max(-1, Math.min(1, a.dot(b)));
  if (dot > 0.99995) {
    return a.lerp(b, t).normalize();
  }
  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);
  const wA = Math.sin((1 - t) * theta) / sinTheta;
  const wB = Math.sin(t * theta) / sinTheta;
  return a.multiplyScalar(wA).addScaledVector(b, wB).normalize();
}

/**
 * Generates the 12 vertices of a regular icosahedron, rotated deterministically
 * so landmarks distribute evenly across front and back hemispheres.
 */
export function getIcosahedronDirections(yawRad = 0.32, pitchRad = 0.24) {
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw = [
    [-1, phi, 0],
    [1, phi, 0],
    [-1, -phi, 0],
    [1, -phi, 0],
    [0, -1, phi],
    [0, 1, phi],
    [0, -1, -phi],
    [0, 1, -phi],
    [phi, 0, -1],
    [phi, 0, 1],
    [-phi, 0, -1],
    [-phi, 0, 1],
  ];
  const euler = new THREE.Euler(pitchRad, yawRad, 0.14, 'YXZ');
  const q = new THREE.Quaternion().setFromEuler(euler);
  return raw.map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize().applyQuaternion(q).normalize());
}
