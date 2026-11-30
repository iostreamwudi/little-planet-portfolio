import './styles/main.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SITE_CONFIG } from './data/siteConfig.js';
import { TerrainField } from './terrain/terrainField.js';
import { buildRoadMeshes, buildTerrainMesh } from './terrain/terrainMesh.js';
import { buildWaterSystem } from './water/waterSystem.js';
import { SphericalNavigator } from './navigation/sphericalNav.js';
import {
  createLandmarksGroupProgressive,
  createModelLoader,
  loadGlbAsset,
  prepareLandmarkLayouts,
} from './landmarks/landmarkSystem.js';
import { buildVegetationSystem } from './vegetation/vegetationSystem.js';
import { AvatarController } from './avatar/avatarSystem.js';
import { PlanetCameraController } from './camera/cameraController.js';
import { buildSkyEnvironment } from './sky/skyEnvironment.js';
import { PortfolioUI } from './portfolio/portfolioUI.js';
import { greatCircleDistance, slerpDirection } from './surface/sphereMath.js';

async function bootstrap() {
  const ui = new PortfolioUI(SITE_CONFIG);
  const canvas = document.getElementById('planet-canvas');

  // 1. Renderer & sRGB / NeutralToneMapping setup (exact lighting baseline)
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  const maxDpr = SITE_CONFIG.lighting.maxPixelRatio ?? 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = SITE_CONFIG.lighting.exposure ?? 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Shadow map manual update optimization: only re-render shadow map when avatar moves or scene changes
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();

  // Soft studio RoomEnvironment PMREM so sRGB textures & toy materials preserve rich color without harsh blowout
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = SITE_CONFIG.lighting.envIntensity ?? 0.55;

  const camera = new THREE.PerspectiveCamera(
    SITE_CONFIG.lighting.fov ?? 36,
    window.innerWidth / window.innerHeight,
    0.2,
    240
  );

  // 2. Fixed lighting & shadow rig (no shadow flicker)
  const hemiLight = new THREE.HemisphereLight('#f2f6ff', '#5d4a7a', SITE_CONFIG.lighting.hemiIntensity ?? 0.95);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff6e8', SITE_CONFIG.lighting.keyIntensity ?? 2.35);
  keyLight.position.set(16, 20, 18);
  keyLight.castShadow = true;
  const shadowSize = SITE_CONFIG.lighting.shadowMapSize ?? 2048;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.camera.near = 6;
  keyLight.shadow.camera.far = 52;
  const frustum = 15.5;
  keyLight.shadow.camera.left = -frustum;
  keyLight.shadow.camera.right = frustum;
  keyLight.shadow.camera.top = frustum;
  keyLight.shadow.camera.bottom = -frustum;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.04;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#a7b4ff', SITE_CONFIG.lighting.rimIntensity ?? 0.55);
  rimLight.position.set(-18, -10, -16);
  scene.add(rimLight);

  // 3. Planet root group & sky environment
  const planetGroup = new THREE.Group();
  planetGroup.name = 'little-planet-root';
  scene.add(planetGroup);

  const sky = buildSkyEnvironment(SITE_CONFIG.terrain.seed, SITE_CONFIG.terrain.radius + 0.4);
  scene.add(sky.group);

  // 4. Unified TerrainField & Landmark Pads
  ui.setLoadingProgress(12, '正在塑造山丘、海湾与湖泊…');
  const terrain = new TerrainField(SITE_CONFIG.terrain);
  const landmarkLayouts = prepareLandmarkLayouts(terrain, SITE_CONFIG.landmarks);

  // 5. Spherical Navigation Graph & Organic Roads (routed via A* around water & buildings!)
  ui.setLoadingProgress(24, '正在铺设环岛小路与寻路网格…');
  const navigator = new SphericalNavigator(terrain, {
    // Keep the startup graph small enough for mobile Safari; paths are refined by A* smoothing.
    detail: 8,
    waterMargin: 0.065,
    obstacleMargin: 0.22,
  });

  const layoutById = new Map(landmarkLayouts.map((l) => [l.id, l]));
  const roadPaths = [];
  for (const [idA, idB] of SITE_CONFIG.roadConnections) {
    const a = layoutById.get(idA);
    const b = layoutById.get(idB);
    if (!a || !b) continue;
    const path = navigator.findPath(a.entranceDir, b.entranceDir, {
      waterMargin: 0.08,
      obstacleMargin: 0.25,
    });
    if (path && path.length >= 2) {
      roadPaths.push(path);
      terrain.registerRoadPath(path, 0.34);
    }
  }

  // 6. Terrain Mesh, Water, Roads & Instanced Vegetation
  const terrainMesh = buildTerrainMesh(terrain);
  planetGroup.add(terrainMesh);

  const water = buildWaterSystem(terrain);
  planetGroup.add(water.mesh);

  const roadGroup = buildRoadMeshes(terrain, roadPaths);
  planetGroup.add(roadGroup);

  ui.setLoadingProgress(38, '正在种植树林、灌木与花草…');
  const vegetation = buildVegetationSystem(terrain, landmarkLayouts, {
    treeCount: 165,
    bushCount: 135,
    rockCount: 85,
    flowerCount: 175,
  });
  planetGroup.add(vegetation.group);

  // Add cute floating lily pads in inland lakes
  const lilyGroup = buildLakeLilyPads(terrain);
  planetGroup.add(lilyGroup);

  // 7. Create all landmark anchors immediately & stream ALL Meshopt GLBs in parallel (instant planet reveal!)
  const loader = createModelLoader();
  const landmarksResult = createLandmarksGroupProgressive(terrain, landmarkLayouts, loader, {
    onOneLoaded: () => {
      renderer.shadowMap.needsUpdate = true;
    },
    onAllLoaded: () => {
      renderer.shadowMap.needsUpdate = true;
    },
    onError: (err) => {
      ui.showToast(err.message || '部分地标模型加载失败', 4000);
    },
  });
  planetGroup.add(landmarksResult.group);

  const landmarkMap = new Map(landmarksResult.entries.map((lm) => [lm.id, lm]));

  // 8. Avatar & Click Destination Marker (avatar appears immediately; GLB head attaches seamlessly in parallel)
  const avatar = new AvatarController(terrain, SITE_CONFIG.avatar, null);
  planetGroup.add(avatar.root);
  ui.setOutfitDisplay(SITE_CONFIG.avatar.outfits[avatar.currentOutfitId]);

  if (SITE_CONFIG.avatar.headModel) {
    loadGlbAsset(loader, SITE_CONFIG.avatar.headModel)
      .then((headScene) => {
        avatar.attachHeadModel(headScene);
        renderer.shadowMap.needsUpdate = true;
      })
      .catch((err) => console.error(err));
  }

  // Subtle ripple ring shown where user clicks on terrain
  const markerRing = buildClickMarker();
  planetGroup.add(markerRing.mesh);

  // 9. Camera Controller & Unified Interaction Wiring
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const sphereRayTarget = [terrainMesh];

  let hoveredLandmarkId = null;

  const camController = new PlanetCameraController(camera, canvas, planetGroup, {
    planetRadius: SITE_CONFIG.terrain.radius + 0.5,
    autoRotate: true,
    onAutoRotateChange: (enabled) => ui.setAutoRotateState(enabled),
    onClick: (clientX, clientY) => handleCanvasClick(clientX, clientY),
    onDrag: () => ui.markHintDone('drag'),
    onZoom: () => ui.markHintDone('zoom'),
  });

  // Wire UI buttons to camera & navigation
  ui.callbacks.onZoomIn = () => {
    camController.zoomBy(0.84);
    ui.setHeroVisibility(false);
  };
  ui.callbacks.onZoomOut = () => {
    camController.zoomBy(1.18);
  };
  ui.callbacks.onToggleAutoRotate = () => {
    camController.setAutoRotate(!camController.autoRotate);
  };
  ui.callbacks.onResetPanorama = () => {
    camController.resetToPanorama();
    ui.setHeroVisibility(true);
    ui.highlightIndexItem(null);
  };
  ui.callbacks.onFocusLandmark = (id) => {
    const lm = landmarkMap.get(id);
    if (!lm) return;
    ui.setHeroVisibility(false);
    camController.focusLandmark(lm, avatar.getWorldDirection());
  };
  ui.callbacks.onSelectFromIndex = (id) => {
    walkToLandmark(id, { openCard: true });
  };

  function walkToLandmark(landmarkId, { openCard = true } = {}) {
    const lm = landmarkMap.get(landmarkId);
    if (!lm) return;

    ui.markHintDone('landmark');
    ui.markLandmarkVisited(lm.id);
    ui.setHeroVisibility(false);
    ui.highlightIndexItem(lm.id);

    const path = navigator.findPath(avatar.getWorldDirection(), lm.entranceDir, {
      waterMargin: 0.055,
      obstacleMargin: 0.16,
      ignoreLandmarkId: lm.id,
    });

    if (path) {
      showMarkerAt(lm.entranceDir, '#b8dfca');
      avatar.setPath(path, {
        targetLandmarkId: lm.id,
        onArrive: () => {
          const outfit = SITE_CONFIG.avatar.outfits[lm.outfitId];
          if (avatar.setOutfit(lm.outfitId, true) && outfit) {
            ui.setOutfitDisplay(outfit);
            ui.showToast(`已换上「${outfit.name}」`);
          }
          renderer.shadowMap.needsUpdate = true;
        },
      });
    } else {
      ui.showToast('当前位置暂时无法直达该地标入口');
    }

    // Smoothly orient camera & open project detail panel
    camController.focusLandmark(lm, avatar.getWorldDirection());
    if (openCard) {
      ui.openPanel(lm);
    } else {
      ui.showFocusChip(lm);
    }
  }

  function handleCanvasClick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);

    // 1. Check landmark click first
    const lmHits = raycaster.intersectObjects(landmarksResult.interactiveMeshes, false);
    if (lmHits.length > 0) {
      const id = lmHits[0].object.userData.landmarkId;
      if (id) {
        walkToLandmark(id, { openCard: true });
        return;
      }
    }

    // 2. Otherwise check planet surface walk click
    const groundHits = raycaster.intersectObjects(sphereRayTarget, false);
    if (groundHits.length > 0) {
      const hitLocal = planetGroup.worldToLocal(groundHits[0].point.clone());
      const targetDir = hitLocal.normalize();

      if (terrain.isWater(targetDir, 0.055)) {
        ui.showToast('这里是海湾或湖泊，点陆地或小路试试看');
        return;
      }
      if (terrain.isInsideObstacle(targetDir, 0.12)) {
        ui.showToast('建筑内部不可通行，点击建筑可走到入口查看作品');
        return;
      }

      const path = navigator.findPath(avatar.getWorldDirection(), targetDir, {
        waterMargin: 0.055,
        obstacleMargin: 0.16,
      });

      if (!path) {
        ui.showToast('这片区域被水域阻隔，换个陆地位置试试');
        return;
      }

      ui.markHintDone('walk');
      ui.setHeroVisibility(false);
      showMarkerAt(targetDir, '#fff3c4');
      avatar.setPath(path, { targetLandmarkId: null });
    }
  }

  // Subtle restrained hover cursor & ring highlight on desktop
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || camController.isDragging) return;
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);

    const hits = raycaster.intersectObjects(landmarksResult.interactiveMeshes, false);
    const nextHover = hits.length > 0 ? hits[0].object.userData.landmarkId : null;
    if (nextHover !== hoveredLandmarkId) {
      if (hoveredLandmarkId && landmarkMap.has(hoveredLandmarkId)) {
        landmarkMap.get(hoveredLandmarkId).ringMat.opacity = 0.42;
      }
      hoveredLandmarkId = nextHover;
      if (hoveredLandmarkId && landmarkMap.has(hoveredLandmarkId)) {
        landmarkMap.get(hoveredLandmarkId).ringMat.opacity = 0.85;
        canvas.style.cursor = 'pointer';
      } else {
        canvas.style.cursor = 'grab';
      }
    }
  });

  function showMarkerAt(dir, colorHex) {
    const pos = terrain.surfacePosition(dir, 0.05);
    markerRing.trigger(pos, dir, colorHex);
  }

  // Proximity outfit switching with enter/leave hysteresis (no boundary flickering!)
  const enterDist = SITE_CONFIG.avatar.outfitEnterRadius ?? 2.05;
  const leaveDist = SITE_CONFIG.avatar.outfitLeaveRadius ?? 2.85;
  let activeProximityLandmarkId = null;

  function updateProximityOutfit() {
    const avatarDir = avatar.getWorldDirection();
    let nearest = null;
    let nearestDist = Infinity;

    for (const lm of landmarksResult.entries) {
      const d = greatCircleDistance(avatarDir, lm.dir, terrain.radius);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = lm;
      }
    }

    if (activeProximityLandmarkId) {
      const cur = landmarkMap.get(activeProximityLandmarkId);
      const curDist = cur ? greatCircleDistance(avatarDir, cur.dir, terrain.radius) : Infinity;
      if (curDist > leaveDist) {
        activeProximityLandmarkId = null;
        const defaultId = SITE_CONFIG.avatar.defaultOutfitId;
        if (avatar.setOutfit(defaultId, true)) {
          ui.setOutfitDisplay(SITE_CONFIG.avatar.outfits[defaultId]);
          renderer.shadowMap.needsUpdate = true;
        }
      }
    }

    if (!activeProximityLandmarkId && nearest && nearestDist <= enterDist) {
      activeProximityLandmarkId = nearest.id;
      const outfit = SITE_CONFIG.avatar.outfits[nearest.outfitId];
      if (avatar.setOutfit(nearest.outfitId, true) && outfit) {
        ui.setOutfitDisplay(outfit);
        ui.showToast(`靠近「${nearest.title}」，自动换装：${outfit.name}`);
        renderer.shadowMap.needsUpdate = true;
      }
    }
  }

  // Expose lightweight debug handle for automated verification & inspection
  window.__PLANET_APP__ = {
    config: SITE_CONFIG,
    terrain,
    avatar,
    camController,
    landmarks: landmarksResult.entries,
    oceanRatio: terrain.measureOceanRatio(2500),
    vegetationStats: vegetation.stats,
    walkToLandmark,
    resetPanorama: () => ui.callbacks.onResetPanorama(),
  };

  // Resize handling (desktop, 390px narrow mobile, orientation changes)
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(window.innerWidth, window.innerHeight);
    camController.onResize();
  });

  // Initial shadow bake & hide loading overlay
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  ui.finishLoading();

  // Helper to project a planet-local surface point + radial lift into 2D screen coords (front hemisphere only)
  const _projPos = new THREE.Vector3();
  const _camDir = new THREE.Vector3();
  const cueLandmark = landmarkMap.get(SITE_CONFIG.onboarding?.landmarkCueTargetId) || landmarksResult.entries[0];

  function projectSurfaceAnchor(unitDir, radialLift) {
    _camDir.copy(camera.position).normalize();
    // Hide smoothly when the anchor rotates around to the far side of the planet
    if (unitDir.dot(_camDir) < 0.22) {
      return { visible: false, x: 0, y: 0 };
    }
    const r = terrain.radius + terrain.heightAt(unitDir) + radialLift;
    _projPos.copy(unitDir).multiplyScalar(r);
    planetGroup.localToWorld(_projPos);
    _projPos.project(camera);
    const inFront = _projPos.z > -1 && _projPos.z < 1;
    return {
      visible: inFront,
      x: (_projPos.x * 0.5 + 0.5) * window.innerWidth,
      y: (-_projPos.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  // Main animation loop
  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = clock.getDelta();
    const elapsed = clock.elapsedTime;
    const reduced = camController.reducedMotion;

    const avatarMoved = avatar.update(dt);
    const anyPopping = landmarksResult.updatePopAnimations(dt);
    if (avatarMoved || anyPopping) {
      if (avatarMoved) updateProximityOutfit();
      renderer.shadowMap.needsUpdate = true;
    }

    water.update(elapsed, reduced);
    sky.update(elapsed, reduced);
    markerRing.update(dt);
    camController.update(dt);

    // Sync hero backdrop & right-side Orbital Guide visibility cleanly
    if (camController.mode === 'panorama') {
      ui.setOrbitalFocus(false);
      const isOverviewZoom = camController.targetDistance >= camController.computePanoramaDistance() * 0.88;
      if (!isOverviewZoom) {
        ui.setHeroVisibility(false);
      }
    } else {
      ui.setOrbitalFocus(true);
    }

    // Update 3D-projected Plan A+C onboarding anchors (avatar greeting bubble + first-stop landmark cue)
    const avatarScreen = projectSurfaceAnchor(avatar.getWorldDirection(), 1.32);
    const landmarkScreen = cueLandmark ? projectSurfaceAnchor(cueLandmark.dir, 2.35) : null;
    ui.updateSpatialGuidePositions({
      avatarScreen,
      landmarkScreen,
      isPanorama: camController.mode === 'panorama',
    });

    renderer.render(scene, camera);
  }

  animate();
}

function buildClickMarker() {
  const geo = new THREE.RingGeometry(0.16, 0.26, 28);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: '#fff3c4',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  let life = 0;
  const up = new THREE.Vector3(0, 1, 0);

  return {
    mesh,
    trigger(pos, normal, colorHex) {
      mesh.position.copy(pos);
      mesh.quaternion.setFromUnitVectors(up, normal);
      mat.color.set(colorHex || '#fff3c4');
      life = 1.0;
      mesh.visible = true;
    },
    update(dt) {
      if (life <= 0) return;
      life = Math.max(0, life - dt * 1.65);
      const t = 1 - life;
      mesh.scale.setScalar(0.75 + t * 1.15);
      mat.opacity = life * 0.85;
      if (life <= 0) mesh.visible = false;
    },
  };
}

function buildLakeLilyPads(terrain) {
  const group = new THREE.Group();
  group.name = 'lake-lily-pads';
  const padGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.025, 10, 1, false, 0.25, Math.PI * 1.85);
  const padMat = new THREE.MeshStandardMaterial({ color: '#61bd6d', roughness: 0.75 });
  const up = new THREE.Vector3(0, 1, 0);

  for (const lake of terrain.lakes) {
    const offsets = [
      [0, 0, 1.1],
      [0.05, 0.03, 0.85],
      [-0.05, 0.04, 0.92],
      [0.03, -0.05, 0.78],
      [-0.04, -0.04, 0.88],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oy, sc] = offsets[i];
      const d = lake.dir.clone().add(new THREE.Vector3(ox, oy, -ox * 0.5)).normalize();
      if (!terrain.isWater(d, 0.01)) continue;
      const m = new THREE.Mesh(padGeo, padMat);
      m.position.copy(d).multiplyScalar(terrain.radius + terrain.waterLevel + 0.016);
      m.quaternion.setFromUnitVectors(up, d);
      m.rotateY(i * 1.4);
      m.scale.setScalar(sc);
      group.add(m);
    }
  }
  return group;
}

bootstrap();
