import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {
  getTangentBasis,
  offsetDirectionOnSphere,
  quaternionFromNormalAndHeading,
} from '../surface/sphereMath.js';

/**
 * Shared GLTF loader configured with MeshoptDecoder so both standard
 * and Meshopt-compressed GLB files load reliably with exact error reporting.
 */
export function createModelLoader() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

export async function loadGlbAsset(loader, url) {
  try {
    const gltf = await loader.loadAsync(url);
    return gltf.scene;
  } catch (err) {
    const detail = err?.message || String(err);
    throw new Error(`模型加载失败 [${url}]: ${detail}`);
  }
}

/**
 * Computes deterministic landmark placements, registers flattened pads & footprints on TerrainField,
 * and ensures every entrance waiting point sits cleanly on dry walkable ground in front of the building.
 */
export function prepareLandmarkLayouts(terrain, landmarkConfigs) {
  const layouts = [];

  for (const cfg of landmarkConfigs) {
    const dir = new THREE.Vector3(...cfg.anchor).normalize();
    const { east, north } = getTangentBasis(dir);
    const heading = cfg.heading ?? 0;

    // Landmark's fixed front direction (+Z in local landmark coordinates)
    const front = north
      .clone()
      .multiplyScalar(Math.cos(heading))
      .addScaledVector(east, Math.sin(heading))
      .normalize();

    const entAngleOffset = cfg.entrance?.angleOffset ?? 0;
    const entDist = cfg.entrance?.distance ?? (cfg.footprint ?? 1.2) + 0.45;
    const right = new THREE.Vector3().crossVectors(dir, front).normalize();
    const entranceTangent = front
      .clone()
      .multiplyScalar(Math.cos(entAngleOffset))
      .addScaledVector(right, Math.sin(entAngleOffset))
      .normalize();

    const entranceDir = offsetDirectionOnSphere(dir, entranceTangent, entDist, terrain.radius);

    const padHeight = terrain.registerLandmarkPad({
      id: cfg.id,
      dir,
      padRadius: cfg.padRadius ?? 1.5,
      blendRadius: cfg.blendRadius ?? 2.35,
      footprintRadius: cfg.footprint ?? 1.2,
      entranceDir,
    });

    layouts.push({
      ...cfg,
      dir,
      front,
      heading,
      padHeight,
      entranceDir,
      entranceClearance: 1.15,
      surfacePos: dir.clone().multiplyScalar(terrain.radius + padHeight),
      entrancePos: entranceDir.clone().multiplyScalar(terrain.radius + terrain.heightAt(entranceDir)),
    });
  }

  for (const lm of layouts) {
    lm.surfacePos.copy(lm.dir).multiplyScalar(terrain.radius + terrain.heightAt(lm.dir));
    lm.entrancePos.copy(lm.entranceDir).multiplyScalar(terrain.radius + terrain.heightAt(lm.entranceDir));
  }

  return layouts;
}

/**
 * Normalizes a loaded GLB so its bottom-center rests strictly at (0,0,0),
 * scales uniformly to toy proportion, enables shadows, and preserves sRGB textures.
 */
function normalizeLandmarkModel(sceneRoot, targetScale = 1.0) {
  const wrapper = new THREE.Group();
  const model = sceneRoot.clone(true);

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const normScale = (2.35 / maxDim) * targetScale;

  model.scale.multiplyScalar(normScale);
  model.position.set(-center.x * normScale, -box.min.y * normScale, -center.z * normScale);

  model.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      if (child.material && child.material.map) {
        child.material.map.colorSpace = THREE.SRGBColorSpace;
      }
    }
  });

  wrapper.add(model);
  return wrapper;
}

/**
 * Creates all landmark anchor pedestals immediately (zero wait!), then streams ALL GLB models
 * in parallel with a gentle pop-in animation as each building arrives.
 */
export function createLandmarksGroupProgressive(terrain, layouts, loader, { onOneLoaded, onAllLoaded, onError } = {}) {
  const group = new THREE.Group();
  group.name = 'planet-landmarks';

  const interactiveMeshes = [];
  const entries = [];
  const popAnimations = [];

  for (const lm of layouts) {
    const anchorGroup = new THREE.Group();
    anchorGroup.name = `landmark-${lm.id}`;

    const h = terrain.heightAt(lm.dir);
    anchorGroup.position.copy(lm.dir).multiplyScalar(terrain.radius + h - 0.03);
    anchorGroup.quaternion.copy(quaternionFromNormalAndHeading(lm.dir, lm.heading));

    // Architectural pad ring is visible immediately so every site feels grounded before GLB pops in
    const ringGeo = new THREE.RingGeometry((lm.footprint ?? 1.2) * 0.98, (lm.footprint ?? 1.2) * 1.04, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#f2e8cc',
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.055;
    anchorGroup.add(ring);

    const lamp = new THREE.PointLight(lm.lampColor ?? '#ffd894', 1.15, 4.4, 2.0);
    lamp.position.set(0, 1.35, 0.45);
    anchorGroup.add(lamp);

    // Forgiving click collider available immediately (even while GLB is still streaming)
    const hitGeo = new THREE.CylinderGeometry((lm.footprint ?? 1.2) * 0.95, (lm.footprint ?? 1.2) * 1.05, 2.2, 12);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.y = 1.05;
    hitMesh.userData.landmarkId = lm.id;
    anchorGroup.add(hitMesh);
    interactiveMeshes.push(hitMesh);

    const modelHolder = new THREE.Group();
    anchorGroup.add(modelHolder);

    group.add(anchorGroup);
    entries.push({
      ...lm,
      group: anchorGroup,
      modelHolder,
      ring,
      ringMat,
      lamp,
      loaded: false,
    });
  }

  let loadedCount = 0;
  const total = entries.length;

  // Fire ALL GLB downloads concurrently via Promise.all
  const readyPromise = Promise.all(
    entries.map(async (entry) => {
      const rawScene = await loadGlbAsset(loader, entry.model);
      const normalized = normalizeLandmarkModel(rawScene, entry.scale ?? 1.0);
      normalized.scale.setScalar(0.01);
      normalized.traverse((c) => {
        if (c.isMesh) {
          c.userData.landmarkId = entry.id;
          interactiveMeshes.push(c);
        }
      });
      entry.modelHolder.add(normalized);
      entry.loaded = true;
      popAnimations.push({ obj: normalized, progress: 0 });

      loadedCount++;
      if (onOneLoaded) onOneLoaded(loadedCount, total, entry);
    })
  )
    .then(() => {
      if (onAllLoaded) onAllLoaded(entries);
    })
    .catch((err) => {
      console.error(err);
      if (onError) onError(err);
    });

  function updatePopAnimations(dt) {
    let anyActive = false;
    for (let i = popAnimations.length - 1; i >= 0; i--) {
      const anim = popAnimations[i];
      anim.progress = Math.min(1, anim.progress + dt * 4.2);
      // Smooth spring overshoot ease-out
      const t = anim.progress;
      const s = t >= 1 ? 1 : 1 - Math.pow(1 - t, 3) * Math.cos(t * Math.PI * 1.35);
      anim.obj.scale.setScalar(Math.max(0.01, s));
      anyActive = true;
      if (anim.progress >= 1) {
        anim.obj.scale.setScalar(1);
        popAnimations.splice(i, 1);
      }
    }
    return anyActive;
  }

  return { group, entries, interactiveMeshes, readyPromise, updatePopAnimations };
}
