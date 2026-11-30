import * as THREE from 'three';
import {
  greatCircleAngle,
  greatCircleDistance,
  quaternionFromNormalAndForward,
  quaternionFromNormalAndHeading,
  slerpDirection,
} from '../surface/sphereMath.js';

/**
 * Stylized walking avatar with GLB head + articulated procedural body (shoulder/elbow/hip/knee Groups),
 * swappable outfit hats/props/colors, and physics spring bounce for clothing & outfit changes.
 */
export class AvatarController {
  constructor(terrain, config, headModelRoot = null) {
    this.terrain = terrain;
    this.config = config;
    this.speed = config.speed ?? 3.1;
    this.footOffset = config.footOffset ?? 0.0;
    this.bodyScale = config.bodyScale ?? 1.0;
    this.outfits = config.outfits || {};
    this.defaultOutfitId = config.defaultOutfitId ?? 'casual';
    this.currentOutfitId = this.defaultOutfitId;

    this.root = new THREE.Group();
    this.root.name = 'planet-avatar';

    // Articulated rig sits inside bodyScaleGroup so foot bottom sits strictly at local Y = 0
    this.bodyRoot = new THREE.Group();
    this.bodyRoot.scale.setScalar(this.bodyScale);
    this.root.add(this.bodyRoot);

    this._buildRig(headModelRoot);
    this.setOutfit(this.defaultOutfitId, false);

    // Spherical movement state
    this.direction = new THREE.Vector3(...(config.startDir ?? [0, 0.25, 1])).normalize();
    this.forwardTangent = new THREE.Vector3(1, 0, 0);
    this.path = [];
    this.pathIndex = 0;
    this.segmentProgress = 0;
    this.isMoving = false;
    this.targetLandmarkId = null;
    this.onArriveCallback = null;

    // Walk cycle & spring physics state (independent from UI transition durations)
    this.walkPhase = 0;
    this.currentSpeed = 0;
    this.squashSpring = { value: 1, velocity: 0, target: 1, stiffness: 260, damping: 16 };
    this.clothSpring = { value: 0, velocity: 0, target: 0, stiffness: 180, damping: 12 };

    // Position immediately on surface
    this._syncSurfaceTransform(true);
  }

  _buildRig(headModelRoot) {
    const skinMat = new THREE.MeshStandardMaterial({ color: '#ffddc2', roughness: 0.65, metalness: 0.0 });
    this.mats = {
      skin: skinMat,
      top: new THREE.MeshStandardMaterial({ color: '#6b7cff', roughness: 0.72, metalness: 0.02 }),
      bottom: new THREE.MeshStandardMaterial({ color: '#394165', roughness: 0.82, metalness: 0.02 }),
      shoe: new THREE.MeshStandardMaterial({ color: '#f4f2ee', roughness: 0.6, metalness: 0.02 }),
      accent: new THREE.MeshStandardMaterial({ color: '#ffb84d', roughness: 0.55, metalness: 0.08 }),
    };

    // Pelvis / hip root (controls vertical walk bob; feet bottom stay at Y = 0)
    this.pelvis = new THREE.Group();
    this.pelvis.position.set(0, 0.34, 0);
    this.bodyRoot.add(this.pelvis);

    // Torso
    const torsoGeo = new THREE.CapsuleGeometry(0.145, 0.16, 6, 12);
    this.torsoMesh = new THREE.Mesh(torsoGeo, this.mats.top);
    this.torsoMesh.position.set(0, 0.16, 0);
    this.torsoMesh.castShadow = true;
    this.torsoMesh.receiveShadow = true;
    this.pelvis.add(this.torsoMesh);

    // Collar / scarf ring
    const collarGeo = new THREE.TorusGeometry(0.115, 0.032, 8, 16);
    collarGeo.rotateX(Math.PI / 2);
    this.collarMesh = new THREE.Mesh(collarGeo, this.mats.accent);
    this.collarMesh.position.set(0, 0.31, 0);
    this.collarMesh.castShadow = true;
    this.pelvis.add(this.collarMesh);

    // Back accessory / cape mount (driven by cloth spring physics)
    this.backAccessoryGroup = new THREE.Group();
    this.backAccessoryGroup.position.set(0, 0.25, -0.14);
    this.pelvis.add(this.backAccessoryGroup);

    // Chest accessory mount
    this.chestAccessoryGroup = new THREE.Group();
    this.chestAccessoryGroup.position.set(0, 0.21, 0.14);
    this.pelvis.add(this.chestAccessoryGroup);

    // Neck + GLB head + swappable hat group
    this.neckGroup = new THREE.Group();
    this.neckGroup.position.set(0, 0.33, 0);
    this.pelvis.add(this.neckGroup);

    this.headMount = new THREE.Group();
    this.neckGroup.add(this.headMount);

    if (headModelRoot) {
      this.attachHeadModel(headModelRoot);
    } else {
      // Clean instant placeholder head until GLB finishes streaming in parallel
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), skinMat);
      head.position.set(0, 0.21, 0);
      head.castShadow = true;
      this.headMount.add(head);
    }

    this.hatGroup = new THREE.Group();
    this.hatGroup.position.set(0, 0.39, 0);
    this.neckGroup.add(this.hatGroup);

    // Articulated arms: Shoulder -> UpperArm -> Elbow -> Forearm + Hand
    this.leftShoulder = this._createArm(-1);
    this.rightShoulder = this._createArm(1);
    this.pelvis.add(this.leftShoulder.shoulder);
    this.pelvis.add(this.rightShoulder.shoulder);

    // Articulated legs: Hip -> Thigh -> Knee -> Shin + Shoe (foot bottom sits at Y = -0.34 => world Y = 0)
    this.leftHip = this._createLeg(-1);
    this.rightHip = this._createLeg(1);
    this.pelvis.add(this.leftHip.hip);
    this.pelvis.add(this.rightHip.hip);
  }

  _createArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.195, 0.26, 0);

    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), this.mats.top);
    joint.castShadow = true;
    shoulder.add(joint);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.044, 0.14, 10), this.mats.top);
    upper.position.set(0, -0.075, 0);
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.145, 0);
    shoulder.add(elbow);

    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.038, 0.12, 10), this.mats.top);
    fore.position.set(0, -0.06, 0);
    fore.castShadow = true;
    elbow.add(fore);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), this.mats.skin);
    hand.position.set(0, -0.13, 0);
    hand.castShadow = true;
    elbow.add(hand);

    return { shoulder, elbow };
  }

  _createLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.082, 0.01, 0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.05, 0.16, 10), this.mats.bottom);
    thigh.position.set(0, -0.08, 0);
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.165, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.049, 0.045, 0.125, 10), this.mats.bottom);
    shin.position.set(0, -0.062, 0);
    shin.castShadow = true;
    knee.add(shin);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.068, 0.155), this.mats.shoe);
    shoe.position.set(0, -0.141, 0.025);
    shoe.castShadow = true;
    knee.add(shoe);

    return { hip, knee };
  }

  _clearGroup(g) {
    while (g.children.length > 0) {
      const child = g.children[0];
      g.remove(child);
    }
  }

  /**
   * Attaches or replaces the loaded GLB head seamlessly without stalling initial planet render.
   */
  attachHeadModel(headModelRoot) {
    if (!headModelRoot || !this.headMount) return;
    this._clearGroup(this.headMount);
    const clone = headModelRoot.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const targetH = 0.42;
    const scale = size.y > 0.001 ? targetH / size.y : 1;
    clone.scale.multiplyScalar(scale);
    clone.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    clone.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    this.headMount.add(clone);
  }

  /**
   * Swaps outfit colors + hat/accessories without altering head proportion or footOffset.
   */
  setOutfit(outfitId, animatePop = true) {
    const outfit = this.outfits[outfitId] || this.outfits[this.defaultOutfitId];
    if (!outfit) return false;
    const changed = this.currentOutfitId !== outfitId;
    this.currentOutfitId = outfitId;

    this.mats.top.color.set(outfit.topColor ?? '#6b7cff');
    this.mats.bottom.color.set(outfit.bottomColor ?? '#394165');
    this.mats.shoe.color.set(outfit.shoeColor ?? '#f4f2ee');
    this.mats.accent.color.set(outfit.accentColor ?? '#ffb84d');

    this._clearGroup(this.hatGroup);
    this._clearGroup(this.backAccessoryGroup);
    this._clearGroup(this.chestAccessoryGroup);

    const hatMat = new THREE.MeshStandardMaterial({
      color: outfit.hatColor ?? outfit.accentColor ?? '#ffb84d',
      roughness: 0.55,
      metalness: 0.06,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: outfit.trimColor ?? '#ffffff',
      roughness: 0.45,
      metalness: 0.12,
    });

    // Modular hats & props per outfit style
    switch (outfit.hatType) {
      case 'beret': {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), hatMat);
        cap.scale.set(1.12, 0.42, 1.12);
        cap.position.set(0.02, 0.03, 0);
        cap.rotation.z = -0.14;
        cap.castShadow = true;
        this.hatGroup.add(cap);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.06, 8), trimMat);
        stem.position.set(0.03, 0.12, 0);
        this.hatGroup.add(stem);
        break;
      }
      case 'cap': {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.215, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hatMat);
        dome.position.set(0, -0.02, 0);
        dome.castShadow = true;
        this.hatGroup.add(dome);
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.022, 14, 1, false, -0.7, 1.4), trimMat);
        brim.position.set(0, 0.01, 0.1);
        brim.castShadow = true;
        this.hatGroup.add(brim);
        break;
      }
      case 'headphones': {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.026, 8, 20, Math.PI), hatMat);
        band.position.set(0, -0.14, 0);
        band.castShadow = true;
        this.hatGroup.add(band);
        for (const s of [-1, 1]) {
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.055, 12), trimMat);
          cup.rotation.z = Math.PI / 2;
          cup.position.set(s * 0.23, -0.16, 0);
          cup.castShadow = true;
          this.hatGroup.add(cup);
        }
        break;
      }
      case 'visor': {
        const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.235, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), trimMat);
        helmet.position.set(0, -0.04, 0);
        helmet.castShadow = true;
        this.hatGroup.add(helmet);
        const glass = new THREE.Mesh(
          new THREE.BoxGeometry(0.28, 0.1, 0.08),
          new THREE.MeshStandardMaterial({ color: '#6ee7ff', roughness: 0.18, metalness: 0.45 })
        );
        glass.position.set(0, -0.11, 0.18);
        this.hatGroup.add(glass);
        break;
      }
      case 'explorer': {
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.32, 0.028, 16), hatMat);
        brim.position.set(0, 0.02, 0);
        brim.castShadow = true;
        this.hatGroup.add(brim);
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.14, 14), hatMat);
        crown.position.set(0, 0.09, 0);
        crown.castShadow = true;
        this.hatGroup.add(crown);
        const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.203, 0.203, 0.036, 14), trimMat);
        ribbon.position.set(0, 0.045, 0);
        this.hatGroup.add(ribbon);
        break;
      }
      case 'wizard': {
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.025, 16), hatMat);
        brim.position.set(0, 0.01, 0);
        brim.castShadow = true;
        this.hatGroup.add(brim);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.36, 14), hatMat);
        cone.position.set(0, 0.19, -0.02);
        cone.rotation.x = -0.15;
        cone.castShadow = true;
        this.hatGroup.add(cone);
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), trimMat);
        star.position.set(0, 0.12, 0.15);
        this.hatGroup.add(star);
        break;
      }
      case 'chef': {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.1, 14), trimMat);
        band.position.set(0, 0.05, 0);
        this.hatGroup.add(band);
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), trimMat);
        puff.scale.set(1.05, 0.85, 1.05);
        puff.position.set(0, 0.17, 0);
        puff.castShadow = true;
        this.hatGroup.add(puff);
        break;
      }
      case 'crown': {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.09, 8), hatMat);
        ring.position.set(0, 0.05, 0);
        ring.castShadow = true;
        this.hatGroup.add(ring);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), trimMat);
          gem.position.set(Math.cos(a) * 0.13, 0.11, Math.sin(a) * 0.13);
          this.hatGroup.add(gem);
        }
        break;
      }
      case 'beanie': {
        const knit = new THREE.Mesh(new THREE.SphereGeometry(0.215, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hatMat);
        knit.position.set(0, -0.02, 0);
        knit.castShadow = true;
        this.hatGroup.add(knit);
        const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), trimMat);
        pom.position.set(0, 0.21, 0);
        this.hatGroup.add(pom);
        break;
      }
      default:
        break;
    }

    // Back accessory: cape or backpack
    if (outfit.backProp === 'cape') {
      const cape = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.025), hatMat);
      cape.position.set(0, -0.14, -0.02);
      cape.castShadow = true;
      this.backAccessoryGroup.add(cape);
    } else if (outfit.backProp === 'pack') {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.23, 0.11), hatMat);
      pack.position.set(0, -0.08, -0.04);
      pack.castShadow = true;
      this.backAccessoryGroup.add(pack);
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.09, 0.04), trimMat);
      pocket.position.set(0, -0.12, -0.1);
      this.backAccessoryGroup.add(pocket);
    }

    // Chest accessory: camera or badge
    if (outfit.chestProp === 'camera') {
      const cam = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.075, 0.06), trimMat);
      cam.castShadow = true;
      this.chestAccessoryGroup.add(cam);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.04, 10), hatMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, 0, 0.035);
      this.chestAccessoryGroup.add(lens);
    }

    if (animatePop && changed) {
      // Tactile spring pop on outfit change
      this.squashSpring.value = 1.24;
      this.squashSpring.velocity = 2.6;
      this.clothSpring.velocity = 6.5;
    }

    return changed;
  }

  /**
   * Replaces any active path immediately when the user clicks a new destination.
   */
  setPath(waypoints, { targetLandmarkId = null, onArrive = null } = {}) {
    if (!waypoints || waypoints.length < 2) {
      this.isMoving = false;
      this.path = [];
      return;
    }
    this.path = waypoints.map((w) => w.clone().normalize());
    this.pathIndex = 0;
    this.segmentProgress = 0;
    this.isMoving = true;
    this.targetLandmarkId = targetLandmarkId;
    this.onArriveCallback = onArrive;
  }

  getWorldDirection() {
    return this.direction.clone();
  }

  _stepSpring(spring, dt) {
    const force = (spring.target - spring.value) * spring.stiffness;
    spring.velocity += force * dt;
    spring.velocity *= Math.exp(-spring.damping * dt);
    spring.value += spring.velocity * dt;
  }

  _syncSurfaceTransform(initial = false) {
    const h = this.terrain.heightAt(this.direction);
    const r = this.terrain.radius + h + this.footOffset;
    this.root.position.copy(this.direction).multiplyScalar(r);

    if (initial) {
      this.root.quaternion.copy(quaternionFromNormalAndHeading(this.direction, 0.35));
    } else {
      const targetQ = quaternionFromNormalAndForward(this.direction, this.forwardTangent);
      this.root.quaternion.slerp(targetQ, 0.24);
    }
  }

  update(dt) {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    let movedThisFrame = false;

    if (this.isMoving && this.path.length >= 2) {
      let remainingDist = this.speed * clampedDt;

      while (remainingDist > 0 && this.pathIndex < this.path.length - 1) {
        const a = this.path[this.pathIndex];
        const b = this.path[this.pathIndex + 1];
        const segDist = greatCircleDistance(a, b, this.terrain.radius);

        if (segDist < 1e-4) {
          this.pathIndex++;
          this.segmentProgress = 0;
          continue;
        }

        const segRemaining = segDist * (1 - this.segmentProgress);
        if (remainingDist >= segRemaining) {
          remainingDist -= segRemaining;
          this.direction.copy(b);
          this.pathIndex++;
          this.segmentProgress = 0;
        } else {
          this.segmentProgress += remainingDist / segDist;
          const prev = this.direction.clone();
          this.direction.copy(slerpDirection(a, b, this.segmentProgress));
          const delta = this.direction.clone().sub(prev);
          if (delta.lengthSq() > 1e-9) {
            this.forwardTangent.copy(delta).normalize();
          }
          remainingDist = 0;
        }
        movedThisFrame = true;
      }

      if (this.pathIndex >= this.path.length - 1) {
        this.isMoving = false;
        const cb = this.onArriveCallback;
        this.onArriveCallback = null;
        if (cb) cb(this.targetLandmarkId);
      }
    }

    // Smooth linear speed for walk cycle sync
    const targetSpeed = movedThisFrame ? this.speed : 0;
    this.currentSpeed += (targetSpeed - this.currentSpeed) * Math.min(1, clampedDt * 12);
    const speedRatio = Math.min(1, this.currentSpeed / Math.max(0.1, this.speed));

    if (speedRatio > 0.02) {
      this.walkPhase += clampedDt * (4.8 + this.currentSpeed * 2.15);
    }

    // Swing shoulders, elbows, hips, knees proportional to travel speed
    const stride = Math.sin(this.walkPhase) * 0.68 * speedRatio;
    const kneeBendL = Math.max(0, -Math.cos(this.walkPhase)) * 0.55 * speedRatio;
    const kneeBendR = Math.max(0, Math.cos(this.walkPhase)) * 0.55 * speedRatio;

    this.leftHip.hip.rotation.x = stride;
    this.rightHip.hip.rotation.x = -stride;
    this.leftHip.knee.rotation.x = kneeBendL;
    this.rightHip.knee.rotation.x = kneeBendR;

    this.leftShoulder.shoulder.rotation.x = -stride * 0.85;
    this.rightShoulder.shoulder.rotation.x = stride * 0.85;
    this.leftShoulder.elbow.rotation.x = -0.18 - Math.max(0, stride) * 0.35;
    this.rightShoulder.elbow.rotation.x = -0.18 - Math.max(0, -stride) * 0.35;

    // Gentle idle breathing & walking vertical bob
    const walkBob = Math.abs(Math.sin(this.walkPhase)) * 0.045 * speedRatio;
    const idleBreath = Math.sin(performance.now() * 0.0026) * 0.008 * (1 - speedRatio);
    this.pelvis.position.y = 0.34 + walkBob + idleBreath;
    this.pelvis.rotation.z = Math.cos(this.walkPhase) * 0.045 * speedRatio;
    this.neckGroup.rotation.y = Math.sin(this.walkPhase * 0.5) * 0.06 * speedRatio;

    // Physics spring for outfit swap squash/stretch & cape/pack trailing inertia
    this._stepSpring(this.squashSpring, clampedDt);
    const sy = this.squashSpring.value;
    const sxz = 1 / Math.sqrt(Math.max(0.5, sy));
    this.bodyRoot.scale.set(this.bodyScale * sxz, this.bodyScale * sy, this.bodyScale * sxz);

    this.clothSpring.target = speedRatio * 0.32;
    this._stepSpring(this.clothSpring, clampedDt);
    this.backAccessoryGroup.rotation.x = this.clothSpring.value;

    this._syncSurfaceTransform(false);
    return movedThisFrame;
  }
}
