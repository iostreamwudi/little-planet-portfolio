import * as THREE from 'three';
import { getTangentBasis } from '../surface/sphereMath.js';

/**
 * Interactive orbital & surface-tangent close-up camera controller:
 * - Drag rotates the planet smoothly without triggering clicks
 * - Wheel & two-finger pinch change zoom distance ONLY (and stop auto-rotate)
 * - Panorama view adapts to planet radius & viewport aspect (desktop & 390px mobile)
 * - Landmark close-up computes a 34°-40° oblique angle from the local surface tangent plane,
 *   offset horizontally/vertically so the portfolio card never hides the avatar or building.
 */
export class PlanetCameraController {
  constructor(camera, domElement, planetGroup, options = {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.planetGroup = planetGroup;

    this.planetRadius = options.planetRadius ?? 10.4;
    this.minDistance = options.minDistance ?? 15.2;
    this.maxDistance = options.maxDistance ?? 104.0;
    this.autoRotate = options.autoRotate ?? true;
    this.autoRotateSpeed = options.autoRotateSpeed ?? 0.075;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (this.reducedMotion) {
      this.autoRotate = false;
    }

    // Current & target spherical camera states (camera orbits origin while planet stays fixed in world,
    // which keeps lighting, directional shadows, and planet-local picking crisp and intuitive!)
    this.mode = 'panorama'; // 'panorama' | 'focus'
    this.distance = this.computePanoramaDistance();
    this.targetDistance = this.distance;

    // Camera orientation represented by a smooth quaternion (no gimbal lock at poles!)
    this.orbitQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.22, 0.35, 0, 'YXZ'));
    this.targetOrbitQuat = this.orbitQuat.clone();

    // Target lookAt offset (origin in panorama, surface-aligned point + screen offset in focus)
    this.lookAt = new THREE.Vector3(0, 0, 0);
    this.targetLookAt = new THREE.Vector3(0, 0, 0);

    // Direct camera position spring used in surface-tangent close-up mode
    this.focusCamPos = new THREE.Vector3(0, 0, this.distance);
    this.focusCamUp = new THREE.Vector3(0, 1, 0);

    // Pointer / touch gesture state
    this.activePointers = new Map();
    this.isDragging = false;
    this.dragMovedPx = 0;
    this.lastPointer = { x: 0, y: 0 };
    this.lastPinchDist = null;

    this.onAutoRotateChange = options.onAutoRotateChange ?? null;
    this.onClickCallback = options.onClick ?? null;
    this.onDragCallback = options.onDrag ?? null;
    this.onZoomCallback = options.onZoom ?? null;

    this._bindEvents();
    this._applyPanoramaCameraImmediate();
  }

  computePanoramaDistance() {
    const aspect = Math.max(0.45, this.camera.aspect || 1);
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const limitingFov = Math.min(vFov, hFov);
    // Keep comfortable breathing space around the planet + trees + landmarks (desktop & 390px mobile)
    const effectiveRadius = this.planetRadius * (aspect < 0.75 ? 1.28 : 1.24);
    const dist = effectiveRadius / Math.sin(limitingFov / 2);
    return THREE.MathUtils.clamp(dist, 24.5, 96.0);
  }

  setAutoRotate(enabled) {
    this.autoRotate = Boolean(enabled);
    if (this.onAutoRotateChange) this.onAutoRotateChange(this.autoRotate);
  }

  /**
   * Zooms in or out independently without rotating the planet.
   */
  zoomBy(deltaFactor) {
    if (this.autoRotate) {
      this.setAutoRotate(false);
    }
    if (this.onZoomCallback) {
      this.onZoomCallback();
    }
    this.targetDistance = THREE.MathUtils.clamp(
      this.targetDistance * deltaFactor,
      this.minDistance,
      this.maxDistance
    );
    if (this.mode === 'focus') {
      // Allow user zoom while focused by scaling offset from targetLookAt
      const offset = this.focusCamPos.clone().sub(this.targetLookAt);
      const curLen = offset.length();
      const newLen = THREE.MathUtils.clamp(curLen * deltaFactor, 4.6, 16.5);
      offset.setLength(newLen);
      this.focusCamPos.copy(this.targetLookAt).add(offset);
    }
  }

  /**
   * Returns smoothly to the full-planet overview.
   */
  resetToPanorama() {
    this.mode = 'panorama';
    this.targetLookAt.set(0, 0, 0);
    this.targetDistance = this.computePanoramaDistance();

    // Derive current orbit orientation from current camera position so transition is seamless
    const dir = this.camera.position.clone().normalize();
    const m = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(0, 0, 0), this.camera.up);
    this.orbitQuat.setFromRotationMatrix(m);
    this.targetOrbitQuat.copy(this.orbitQuat);
  }

  /**
   * Moves to a comfortable 35°-40° oblique close-up computed from the landmark's local surface tangent plane,
   * leaving clear screen space for the portfolio card on desktop (right) or mobile (bottom).
   */
  focusLandmark(landmark, avatarDir = null) {
    this.setAutoRotate(false);
    this.mode = 'focus';

    const normal = landmark.dir.clone().normalize();
    const { east, north } = getTangentBasis(normal);
    const heading = landmark.heading ?? 0;

    // Landmark's fixed front direction (+Z in landmark space)
    const front = north
      .clone()
      .multiplyScalar(Math.cos(heading))
      .addScaledVector(east, Math.sin(heading))
      .normalize();
    const right = new THREE.Vector3().crossVectors(normal, front).normalize();

    // Base surface point slightly lifted to building mid-height
    const surfaceBase = landmark.surfacePos.clone().addScaledVector(normal, 0.72);
    // Slight midpoint bias toward entrance/avatar so both building & character are framed
    if (avatarDir) {
      const entSurface = landmark.entrancePos.clone().addScaledVector(normal, 0.55);
      surfaceBase.lerp(entSurface, 0.25);
    }

    const viewDist = landmark.view?.distance ?? 6.8;
    const elevationDeg = landmark.view?.elevationDeg ?? 36; // comfortable 30°-45° oblique angle
    const azimuthOffsetDeg = landmark.view?.azimuthDeg ?? 20;

    const elevRad = THREE.MathUtils.degToRad(elevationDeg);
    const azimRad = THREE.MathUtils.degToRad(azimuthOffsetDeg);

    // Camera direction in local tangent plane: mostly in front of landmark, angled softly to one side
    const horizDir = front
      .clone()
      .multiplyScalar(Math.cos(azimRad))
      .addScaledVector(right, Math.sin(azimRad))
      .normalize();

    const camOffset = horizDir
      .multiplyScalar(Math.cos(elevRad) * viewDist)
      .addScaledVector(normal, Math.sin(elevRad) * viewDist);

    // Shift lookAt slightly so desktop panel on right (or mobile sheet on bottom) does NOT cover landmark/avatar
    const isNarrow = window.innerWidth < 768;
    const screenRight = new THREE.Vector3().crossVectors(normal, camOffset).normalize();
    const shiftRight = isNarrow ? 0 : viewDist * 0.17;
    const shiftUp = isNarrow ? -viewDist * 0.12 : 0.12;

    this.targetLookAt
      .copy(surfaceBase)
      .addScaledVector(screenRight, shiftRight)
      .addScaledVector(normal, shiftUp);

    this.focusCamPos
      .copy(surfaceBase)
      .add(camOffset)
      .addScaledVector(screenRight, shiftRight)
      .addScaledVector(normal, shiftUp * 0.35);

    this.focusCamUp.copy(normal);
  }

  _applyPanoramaCameraImmediate() {
    const pos = new THREE.Vector3(0, 0, this.distance).applyQuaternion(this.orbitQuat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.orbitQuat);
    this.camera.position.copy(pos);
    this.camera.up.copy(up);
    this.camera.lookAt(0, 0, 0);
  }

  _rotateByScreenDelta(dx, dy) {
    if (this.mode === 'focus') {
      // Switching out of locked focus on drag smoothly hands control back to free orbit around origin
      this.mode = 'panorama';
      this.targetLookAt.set(0, 0, 0);
      this.targetDistance = THREE.MathUtils.clamp(
        this.camera.position.length(),
        this.minDistance,
        this.maxDistance
      );
      const m = new THREE.Matrix4().lookAt(
        this.camera.position.clone().normalize(),
        new THREE.Vector3(0, 0, 0),
        this.camera.up
      );
      this.orbitQuat.setFromRotationMatrix(m);
      this.targetOrbitQuat.copy(this.orbitQuat);
    }

    const sensitivity = 0.0052 * (this.distance / 28);
    // Rotate in camera-local axes so dragging feels like spinning a tangible globe in hand
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -dx * sensitivity);
    const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -dy * sensitivity);
    this.targetOrbitQuat.multiply(qYaw).multiply(qPitch).normalize();
  }

  _bindEvents() {
    const el = this.domElement;

    const onPointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      el.setPointerCapture?.(e.pointerId);
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1) {
        this.isDragging = true;
        this.dragMovedPx = 0;
        this.lastPointer = { x: e.clientX, y: e.clientY };
        this.lastPinchDist = null;
      } else if (this.activePointers.size === 2) {
        // Two-finger pinch zoom starts
        this.isDragging = false;
        this.dragMovedPx = 999; // never count pinch release as a click
        const pts = [...this.activePointers.values()];
        this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    };

    const onPointerMove = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this.lastPinchDist && dist > 10) {
          const factor = this.lastPinchDist / dist;
          this.zoomBy(factor);
        }
        this.lastPinchDist = dist;
        return;
      }

      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.dragMovedPx += Math.hypot(dx, dy);
      this.lastPointer = { x: e.clientX, y: e.clientY };

      if (this.dragMovedPx > 4) {
        if (this.autoRotate) this.setAutoRotate(false);
        this._rotateByScreenDelta(dx, dy);
        if (this.dragMovedPx > 28 && this.onDragCallback) {
          this.onDragCallback();
        }
      }
    };

    const onPointerUp = (e) => {
      const wasClick = this.activePointers.size === 1 && this.isDragging && this.dragMovedPx < 7;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.lastPinchDist = null;
      }
      if (this.activePointers.size === 0) {
        this.isDragging = false;
      }

      if (wasClick && this.onClickCallback) {
        this.onClickCallback(e.clientX, e.clientY);
      }
    };

    const onWheel = (e) => {
      e.preventDefault();
      // Wheel strictly changes distance only and disables auto-rotate
      const normalized = THREE.MathUtils.clamp(e.deltaY, -160, 160);
      const factor = Math.exp(normalized * 0.00125);
      this.zoomBy(factor);
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('wheel', onWheel, { passive: false });

    this.dispose = () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('wheel', onWheel);
    };
  }

  onResize() {
    if (this.mode === 'panorama') {
      this.targetDistance = this.computePanoramaDistance();
    }
  }

  update(dt) {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const smooth = 1 - Math.exp(-7.5 * clampedDt);

    if (this.mode === 'panorama') {
      if (this.autoRotate && !this.isDragging && this.activePointers.size === 0 && !this.reducedMotion) {
        const qSpin = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0),
          this.autoRotateSpeed * clampedDt
        );
        this.targetOrbitQuat.premultiply(qSpin).normalize();
      }

      this.orbitQuat.slerp(this.targetOrbitQuat, smooth);
      this.distance += (this.targetDistance - this.distance) * smooth;
      this.lookAt.lerp(this.targetLookAt, smooth);

      const desiredPos = new THREE.Vector3(0, 0, this.distance).applyQuaternion(this.orbitQuat);
      const desiredUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.orbitQuat);

      this.camera.position.lerp(desiredPos, smooth);
      this.camera.up.lerp(desiredUp, smooth).normalize();
      this.camera.lookAt(this.lookAt);
    } else {
      // Focus mode: smooth surface-tangent close-up
      this.lookAt.lerp(this.targetLookAt, smooth);
      this.camera.position.lerp(this.focusCamPos, smooth);
      this.camera.up.lerp(this.focusCamUp, smooth).normalize();
      this.camera.lookAt(this.lookAt);
    }
  }
}
