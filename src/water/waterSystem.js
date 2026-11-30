import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { smoothstep } from '../surface/sphereMath.js';

/**
 * Builds a lightweight, indexed spherical ocean & lake surface with shoreline foam tinting
 * and geometric clearance under dry land. Zero per-frame CPU vertex buffer uploads!
 */
export function buildWaterSystem(terrain, palette = {}) {
  const deepColor = new THREE.Color(palette.waterDeep ?? '#2b7fc2');
  const midColor = new THREE.Color(palette.waterMid ?? '#46b3d8');
  const foamColor = new THREE.Color(palette.waterFoam ?? '#d5f7f6');

  const rawGeo = new THREE.IcosahedronGeometry(1, 28);
  rawGeo.deleteAttribute('uv');
  rawGeo.deleteAttribute('normal');
  const geo = mergeVertices(rawGeo, 1e-4);
  rawGeo.dispose();

  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  const dir = new THREE.Vector3();
  const c = new THREE.Color();

  for (let i = 0; i < count; i++) {
    dir.fromBufferAttribute(pos, i).normalize();

    const landH = terrain.heightAt(dir);
    const depth = terrain.waterLevel - landH;

    // Tuck vertices cleanly below dry land so water never z-fights inland
    const r = depth < -0.02 ? terrain.radius + terrain.waterLevel - 0.14 : terrain.radius + terrain.waterLevel;
    pos.setXYZ(i, dir.x * r, dir.y * r, dir.z * r);

    // Depth-based color gradient: bright shoreline foam -> turquoise -> deep cerulean
    if (depth < 0.08) {
      const t = smoothstep(-0.02, 0.08, depth);
      c.copy(foamColor).lerp(midColor, t * 0.68);
    } else {
      const t = smoothstep(0.08, 0.45, depth);
      c.copy(midColor).lerp(deepColor, t);
    }

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.22,
    metalness: 0.08,
    transparent: true,
    opacity: 0.88,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'planet-water';
  mesh.receiveShadow = true;
  mesh.castShadow = false;

  // Lightweight GPU-only shimmer (subtle roughness pulse, zero per-frame vertex uploads!)
  function update(time, reducedMotion = false) {
    if (reducedMotion) return;
    mat.roughness = 0.22 + Math.sin(time * 1.1) * 0.025;
  }

  return { mesh, update };
}
