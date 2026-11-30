import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3D, smoothstep } from '../surface/sphereMath.js';

/**
 * Builds the displaced planet terrain mesh and curved surface roads
 * using the unified TerrainField heightAt(n) function.
 */
export function buildTerrainMesh(terrain, palette = {}) {
  const colors = {
    deepBed: new THREE.Color(palette.deepBed ?? '#3b7d8c'),
    shallowBed: new THREE.Color(palette.shallowBed ?? '#79c2b8'),
    sand: new THREE.Color(palette.sand ?? '#ebd8b0'),
    grassLow: new THREE.Color(palette.grassLow ?? '#79c96b'),
    grassMid: new THREE.Color(palette.grassMid ?? '#95d674'),
    grassHigh: new THREE.Color(palette.grassHigh ?? '#b5dd84'),
    grassWarm: new THREE.Color(palette.grassWarm ?? '#a8d169'),
    plaza: new THREE.Color(palette.plaza ?? '#d9cfb6'),
  };

  // Indexed geodesic sphere (detail 34 welded => ~11.5k vertices, smooth hills with 10x lower GPU/CPU load)
  const rawGeo = new THREE.IcosahedronGeometry(1, 34);
  rawGeo.deleteAttribute('uv');
  rawGeo.deleteAttribute('normal');
  const geo = mergeVertices(rawGeo, 1e-4);
  rawGeo.dispose();
  const pos = geo.attributes.position;
  const vertCount = pos.count;
  const colorArr = new Float32Array(vertCount * 3);

  const dir = new THREE.Vector3();
  const c = new THREE.Color();
  const tmpColor = new THREE.Color();

  for (let i = 0; i < vertCount; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    const h = terrain.heightAt(dir);
    const r = terrain.radius + h;
    pos.setXYZ(i, dir.x * r, dir.y * r, dir.z * r);

    // Subtle organic meadow variation (fixed seed)
    const patch = fbm3D(dir.x * 3.8 + 1.2, dir.y * 3.8 - 2.4, dir.z * 3.8 + 4.1, terrain.seed + 503, 3) * 0.5 + 0.5;

    if (h < terrain.waterLevel - 0.16) {
      const t = smoothstep(terrain.waterLevel - 0.58, terrain.waterLevel - 0.16, h);
      c.copy(colors.deepBed).lerp(colors.shallowBed, t);
    } else if (h < terrain.waterLevel + 0.085) {
      const t = smoothstep(terrain.waterLevel - 0.16, terrain.waterLevel + 0.085, h);
      c.copy(colors.shallowBed).lerp(colors.sand, t);
    } else if (h < terrain.waterLevel + 0.21) {
      const t = smoothstep(terrain.waterLevel + 0.085, terrain.waterLevel + 0.21, h);
      tmpColor.copy(colors.grassLow).lerp(colors.grassWarm, patch * 0.45);
      c.copy(colors.sand).lerp(tmpColor, t);
    } else {
      const t = smoothstep(terrain.waterLevel + 0.21, terrain.waterLevel + 0.72, h);
      c.copy(colors.grassLow).lerp(colors.grassMid, Math.min(1, t * 1.25));
      if (t > 0.55) {
        c.lerp(colors.grassHigh, smoothstep(0.55, 1.0, t) * 0.65);
      }
      c.lerp(colors.grassWarm, (patch - 0.5) * 0.22);
    }

    // Soft stone-warm tint right under landmark pads so buildings feel grounded
    for (let p = 0; p < terrain.pads.length; p++) {
      const pad = terrain.pads[p];
      const ang = Math.acos(Math.max(-1, Math.min(1, dir.dot(pad.dir))));
      if (ang < pad.padAngle * 1.12) {
        const pt = 1 - smoothstep(pad.padAngle * 0.68, pad.padAngle * 1.12, ang);
        c.lerp(colors.plaza, pt * 0.62);
      }
    }

    colorArr[i * 3] = c.r;
    colorArr[i * 3 + 1] = c.g;
    colorArr[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'planet-terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

/**
 * Builds curved surface-hugging path ribbons that follow terrain.heightAt(n)
 * with clean radial separation to avoid z-fighting.
 */
export function buildRoadMeshes(terrain, roadPaths, options = {}) {
  const group = new THREE.Group();
  group.name = 'planet-roads';

  const halfWidth = options.halfWidth ?? 0.26;
  const lift = options.lift ?? 0.032;
  const edgeLift = options.edgeLift ?? 0.008;

  const roadMat = new THREE.MeshStandardMaterial({
    color: options.color ?? '#e5d4b1',
    roughness: 0.94,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const borderMat = new THREE.MeshStandardMaterial({
    color: options.borderColor ?? '#ccb792',
    roughness: 0.96,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  for (let p = 0; p < roadPaths.length; p++) {
    const rawPts = roadPaths[p];
    if (!rawPts || rawPts.length < 2) continue;

    // Resample densely along great-circle arcs so road hugs hills seamlessly
    const samples = [];
    for (let i = 0; i < rawPts.length - 1; i++) {
      const a = rawPts[i];
      const b = rawPts[i + 1];
      const ang = Math.acos(Math.max(-1, Math.min(1, a.dot(b))));
      const steps = Math.max(2, Math.ceil((ang * terrain.radius) / 0.22));
      for (let s = 0; s < steps; s++) {
        if (i > 0 && s === 0) continue;
        const t = s / steps;
        samples.push(a.clone().lerp(b, t).normalize());
      }
    }
    samples.push(rawPts[rawPts.length - 1].clone().normalize());

    // Build 4-column ribbon (outer-left, inner-left, inner-right, outer-right) for soft beveled road edge
    const cols = 4;
    const offsets = [-halfWidth * 1.18, -halfWidth * 0.78, halfWidth * 0.78, halfWidth * 1.18];
    const lifts = [edgeLift, lift, lift, edgeLift];

    const positions = [];
    const indices = [];

    for (let i = 0; i < samples.length; i++) {
      const cur = samples[i];
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      const tangent = next.clone().sub(prev);
      tangent.addScaledVector(cur, -tangent.dot(cur));
      if (tangent.lengthSq() < 1e-8) {
        tangent.set(1, 0, 0).addScaledVector(cur, -cur.x);
      }
      tangent.normalize();
      const side = new THREE.Vector3().crossVectors(cur, tangent).normalize();

      for (let c = 0; c < cols; c++) {
        const angOff = offsets[c] / terrain.radius;
        const d = cur
          .clone()
          .multiplyScalar(Math.cos(angOff))
          .addScaledVector(side, Math.sin(angOff))
          .normalize();
        const h = terrain.heightAt(d);
        const r = terrain.radius + h + lifts[c];
        positions.push(d.x * r, d.y * r, d.z * r);
      }

      if (i < samples.length - 1) {
        const row0 = i * cols;
        const row1 = (i + 1) * cols;
        for (let c = 0; c < cols - 1; c++) {
          indices.push(row0 + c, row1 + c, row1 + c + 1);
          indices.push(row0 + c, row1 + c + 1, row0 + c + 1);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, roadMat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);

    // Add cute rounded stepping stones subtly along the center for tactile toy charm
    const stoneGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.024, 7);
    const stoneCount = Math.floor(samples.length / 4);
    if (stoneCount > 0) {
      const inst = new THREE.InstancedMesh(stoneGeo, borderMat, stoneCount);
      inst.receiveShadow = true;
      const dummy = new THREE.Object3D();
      const up = new THREE.Vector3(0, 1, 0);
      for (let k = 0; k < stoneCount; k++) {
        const idx = Math.min(samples.length - 1, k * 4 + 2);
        const n = samples[idx];
        const h = terrain.heightAt(n);
        dummy.position.copy(n).multiplyScalar(terrain.radius + h + lift + 0.005);
        dummy.quaternion.setFromUnitVectors(up, n);
        dummy.rotateY((k * 1.73) % (Math.PI * 2));
        const s = 0.78 + ((k * 37) % 10) * 0.035;
        dummy.scale.set(s, 1, s * 0.85);
        dummy.updateMatrix();
        inst.setMatrixAt(k, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }
  }

  return group;
}
