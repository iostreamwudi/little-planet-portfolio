import * as THREE from 'three';
import { createSeededRandom } from '../surface/sphereMath.js';

/**
 * Deep midnight-purple starry cosmos, 3 orbiting textured mini-moons,
 * and stylized puffy white clouds drifting gently around the little planet.
 */
export function buildSkyEnvironment(seed = 1113, planetRadius = 10.4) {
  const group = new THREE.Group();
  group.name = 'sky-environment';

  const rand = createSeededRandom(seed + 7777);

  // 1. Crisp starry backdrop
  const starCount = 950;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const starPalette = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#dfd7ff'),
    new THREE.Color('#c7e9ff'),
    new THREE.Color('#ffe9cc'),
  ];

  for (let i = 0; i < starCount; i++) {
    const u = rand() * 2 - 1;
    const theta = rand() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const dist = 56 + rand() * 48;
    starPositions[i * 3] = Math.cos(theta) * s * dist;
    starPositions[i * 3 + 1] = u * dist;
    starPositions[i * 3 + 2] = Math.sin(theta) * s * dist;

    const c = starPalette[Math.floor(rand() * starPalette.length)];
    const bright = 0.55 + rand() * 0.45;
    starColors[i * 3] = c.r * bright;
    starColors[i * 3 + 1] = c.g * bright;
    starColors[i * 3 + 2] = c.b * bright;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const starMat = new THREE.PointsMaterial({
    size: 0.34,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    sizeAttenuation: true,
    depthWrite: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // 2. Three pastel matte orbiting moons (lavender-grey, mint, warm sand — matching reference!)
  const moonSpecs = [
    { color: '#b8b2d4', radius: 0.62, orbitR: planetRadius + 5.8, speed: 0.045, angle: 2.35, tilt: 0.42 },
    { color: '#b4d8cf', radius: 0.54, orbitR: planetRadius + 6.4, speed: -0.038, angle: 0.28, tilt: -0.22 },
    { color: '#d8c5b4', radius: 0.46, orbitR: planetRadius + 5.3, speed: 0.052, angle: 4.15, tilt: -0.58 },
  ];

  const moons = moonSpecs.map((spec) => {
    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      roughness: 0.88,
      metalness: 0.0,
    });
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(spec.radius, 3), mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    return { mesh, ...spec };
  });

  // 3. Stylized puffy white 3D clouds drifting lazily in outer orbit
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#f5f6fc',
    roughness: 0.92,
    metalness: 0.0,
  });

  function makeCloud(scale = 1.0) {
    const c = new THREE.Group();
    const puffs = [
      [0, 0, 0, 0.72],
      [-0.62, -0.08, 0.06, 0.54],
      [0.64, -0.06, -0.05, 0.52],
      [0.2, 0.28, 0.04, 0.48],
      [-0.26, 0.22, -0.04, 0.42],
    ];
    for (const [x, y, z, r] of puffs) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), cloudMat);
      m.position.set(x, y, z);
      c.add(m);
    }
    c.scale.setScalar(scale);
    return c;
  }

  const cloudSpecs = [
    { orbitR: planetRadius + 3.4, angle: 3.12, lat: 0.08, speed: 0.025, scale: 0.95 },
    { orbitR: planetRadius + 3.9, angle: 1.55, lat: -0.68, speed: 0.021, scale: 0.85 },
    { orbitR: planetRadius + 3.6, angle: 5.2, lat: 0.56, speed: 0.019, scale: 0.8 },
    { orbitR: planetRadius + 4.1, angle: 0.65, lat: -0.25, speed: 0.023, scale: 0.75 },
  ];

  const clouds = cloudSpecs.map((spec) => {
    const mesh = makeCloud(spec.scale);
    group.add(mesh);
    return { mesh, ...spec };
  });

  function positionOrbiters(time, reducedMotion = false) {
    const t = reducedMotion ? 0 : time;
    for (const m of moons) {
      const a = m.angle + t * m.speed;
      const x = Math.cos(a) * m.orbitR;
      const z = Math.sin(a) * m.orbitR;
      const y = Math.sin(a * 0.8 + m.tilt) * m.orbitR * 0.48;
      m.mesh.position.set(x, y, z);
      m.mesh.rotation.y = a * 0.6;
    }

    for (const c of clouds) {
      const a = c.angle + t * c.speed;
      const cosLat = Math.cos(c.lat);
      const x = Math.cos(a) * cosLat * c.orbitR;
      const y = Math.sin(c.lat) * c.orbitR;
      const z = Math.sin(a) * cosLat * c.orbitR;
      c.mesh.position.set(x, y, z);
      c.mesh.lookAt(0, 0, 0);
    }
  }

  positionOrbiters(0, false);

  return { group, update: positionOrbiters };
}
