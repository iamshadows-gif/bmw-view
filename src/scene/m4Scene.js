import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCameraRig, getPresenceFlare } from './chapters.js';
import {
  DEFAULT_FINISH_ID,
  createBodyPaintMaterial,
  getPaintFinish,
  tuneCarMaterials,
} from './materials.js';
import { createStage, createStudioEnvironment, createStudioLights } from './studioStage.js';

function loadCarModel(url, onProgress) {
  const loader = new GLTFLoader();
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => resolve(gltf.scene),
      (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress?.(THREE.MathUtils.clamp(event.loaded / event.total, 0, 1));
        }
      },
      reject,
    );
  });
}

function makeRadialHaloTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const half = size / 2;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.18, 'rgba(255, 255, 255, 0.60)');
  g.addColorStop(0.46, 'rgba(255, 255, 255, 0.20)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeFallback(paint, lamps) {
  const car = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.62, metalness: 0.14 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#14171c', roughness: 0.08, metalness: 0.1, clearcoat: 1 });
  const wheel = new THREE.MeshStandardMaterial({ color: '#131417', roughness: 0.84, metalness: 0.02 });
  const alloy = new THREE.MeshStandardMaterial({ color: '#2b3038', metalness: 0.78, roughness: 0.32 });
  const box = (w, h, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    car.add(m);
    return m;
  };
  box(1.9, 0.48, 4.35, 0, 0.6, 0, paint);
  box(1.66, 0.4, 2.05, 0, 1.02, -0.28, paint);
  box(1.58, 0.24, 1.75, 0, 1.09, -0.24, glass);
  box(1.64, 0.12, 1.78, 0, 1.28, -0.24, paint);
  box(0.92, 0.36, 0.05, 0, 0.62, 2.18, dark);
  for (const x of [-0.58, 0.58]) {
    const fMat = new THREE.MeshStandardMaterial({ color: '#0e141c', emissive: '#d4ecff', emissiveIntensity: 4 });
    const rMat = new THREE.MeshStandardMaterial({ color: '#200508', emissive: '#ff121a', emissiveIntensity: 3 });
    box(0.46, 0.09, 0.06, x, 0.82, 2.19, fMat);
    box(0.44, 0.08, 0.06, x, 0.82, -2.19, rMat);
    lamps.emitters.front.push({ material: fMat, baseIntensity: 4, flareMultiplier: 2 });
    lamps.emitters.rear.push({ material: rMat, baseIntensity: 3, flareMultiplier: 2 });
  }
  for (const x of [-0.84, 0.84]) {
    for (const z of [-1.34, 1.44]) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.28, 32), wheel);
      tire.rotation.z = Math.PI / 2;
      tire.position.set(x, 0.34, z);
      car.add(tire);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.29, 24), alloy);
      rim.rotation.z = Math.PI / 2;
      rim.position.copy(tire.position);
      car.add(rim);
    }
  }
  return car;
}

/**
 * Extracts exact left/right world-space contact patch centers for each axle
 * from transformed tire vertices so contact shadows lock tightly beneath every tire.
 */
function measureTirePatches(tireMeshes, center, scale) {
  const v = new THREE.Vector3();
  const patches = [];
  for (const mesh of tireMeshes) {
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.attributes.position;
    let leftMinX = Infinity, leftMaxX = -Infinity;
    let rightMinX = Infinity, rightMaxX = -Infinity;
    let zSum = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const x = (v.x - center.x) * scale;
      const z = (v.z - center.z) * scale;
      zSum += z;
      if (x < 0) {
        if (x < leftMinX) leftMinX = x;
        if (x > leftMaxX) leftMaxX = x;
      } else {
        if (x < rightMinX) rightMinX = x;
        if (x > rightMaxX) rightMaxX = x;
      }
    }
    const axleZ = pos.count > 0 ? zSum / pos.count : 0;
    if (leftMinX < Infinity) patches.push({ x: (leftMinX + leftMaxX) * 0.5, z: axleZ });
    if (rightMinX < Infinity) patches.push({ x: (rightMinX + rightMaxX) * 0.5, z: axleZ });
  }
  return patches;
}

function prepareCar(model, paint, lamps) {
  const body = new THREE.Box3().setFromObject(model, true);
  const tiresBox = new THREE.Box3();
  const tireMeshes = [];

  model.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.material) return;
    if (mesh.material.name === 'sidetyre') {
      tiresBox.union(new THREE.Box3().setFromObject(mesh, true));
      tireMeshes.push(mesh);
    }
  });

  lamps.emitters = tuneCarMaterials(model, paint);

  const scale = 4.79 / (body.max.z - body.min.z);
  const center = body.getCenter(new THREE.Vector3());
  const ground = tiresBox.isEmpty() ? body.min.y : tiresBox.min.y;
  const car = new THREE.Group();
  car.add(model);
  car.scale.setScalar(scale);
  car.position.set(-center.x * scale, -ground * scale - 0.003, -center.z * scale);

  const tirePatches = measureTirePatches(tireMeshes, center, scale);

  // Follow the outer contour of the tinted headlamp lenses in GLB-local units.
  const ledMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#eaf7ff'),
    transparent: true,
    opacity: 1,
    toneMapped: false,
  });
  lamps.ledMaterial = ledMat;

  for (const sign of [-1, 1]) {
    for (const path of [
      [[1.4, 1.86, 6.77], [1.51, 1.755, 6.731], [1.8, 1.77, 6.58], [1.91, 1.963, 6.47]],
      [[1.99, 1.86, 6.466], [2.07, 1.79, 6.423], [2.32, 1.814, 6.24], [2.444, 2.03, 6.035]],
    ]) {
      const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(sign * x, y, z)));
      car.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.025, 8, false), ledMat));
    }

    for (const [x, y, z, width, height] of [
      [1.72, 1.81, 6.67, 1.72, 1.06],
      [2.24, 1.87, 6.34, 1.44, 0.90],
      [1.55, 2.52, -6.84, 2.90, 1.12],
      [2.20, 2.44, -6.63, 1.72, 1.22],
    ]) {
      const front = z > 0;
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: lamps.texture,
          color: front ? '#bde0ff' : '#ff1622',
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      halo.position.set(sign * x, y, z);
      halo.renderOrder = 3;
      halo.scale.set(width, height, 1);
      halo.userData.baseScaleX = width;
      halo.userData.baseScaleY = height;
      halo.userData.front = front;
      car.add(halo);
      lamps.sprites.push(halo);
    }
  }

  return { car, tirePatches };
}

function disposeObject(root, sharedMaterial) {
  const resources = new Set();
  root.traverse((obj) => {
    if (obj.geometry && !obj.isSprite) resources.add(obj.geometry);
    if (!obj.material) return;
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of materials) {
      if (mat === sharedMaterial) continue;
      resources.add(mat);
      for (const value of Object.values(mat)) {
        if (value?.isTexture) resources.add(value);
      }
    }
  });
  for (const resource of resources) resource.dispose();
}

export function initM4Scene(canvas, options = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0B0C0E');

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  const cameraRig = createCameraRig();

  options.onLoadProgress?.(0.12, 'Calibrating studio');
  const environment = createStudioEnvironment(renderer);
  scene.environment = environment.texture;

  const lights = createStudioLights(scene);
  const isInitialCompact = window.innerWidth <= 760 || window.innerWidth / window.innerHeight < 1.15;
  const stage = createStage(scene, isInitialCompact);

  const initialFinish = getPaintFinish(options.initialFinish || DEFAULT_FINISH_ID);
  const paint = createBodyPaintMaterial(initialFinish);
  const targetPaintColor = new THREE.Color(initialFinish.color);
  let targetFinish = initialFinish;

  const lamps = {
    sprites: [],
    emitters: { front: [], rear: [] },
    ledMaterial: null,
    texture: makeRadialHaloTexture(128),
    baseLedColor: new THREE.Color('#eaf7ff'),
    flareLedColor: new THREE.Color('#ffffff'),
    offLedColor: new THREE.Color('#2a3442'),
  };

  let fallback = makeFallback(paint, lamps);
  scene.add(fallback);

  let disposed = false;
  let dirty = true;
  let frame = null;
  let hidden = document.hidden;
  let carRoot = null;

  options.onLoadProgress?.(0.18, 'Starting engine');
  loadCarModel(options.modelUrl || '/models/bmw-m4.glb', (ratio) => {
    if (disposed) return;
    options.onLoadProgress?.(0.18 + ratio * 0.72, 'Starting engine');
  })
    .then((model) => {
      if (disposed) {
        disposeObject(model);
        return;
      }
      options.onLoadProgress?.(0.93, 'Tuning clearcoat');
      const { car, tirePatches } = prepareCar(model, paint, lamps);
      carRoot = car;
      if (tirePatches.length) stage.updateContactShadows(tirePatches);

      scene.remove(fallback);
      disposeObject(fallback, paint);
      fallback = null;
      scene.add(car);

      // Pre-compile shaders before fading the preloader out to eliminate first-frame hitch
      renderer.compile(scene, camera);
      dirty = true;
      options.onLoadProgress?.(1.0, 'Ready');
      options.onReady?.();
    })
    .catch((error) => {
      console.warn('Using studio coupe fallback:', error);
      options.onLoadProgress?.(1.0, 'Ready');
      options.onReady?.();
    });

  // Motion & interactive state
  const basePos = new THREE.Vector3();
  const baseLook = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camForward = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const clock = new THREE.Clock();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let elapsed = 0;
  let targetScroll = 0;
  let smoothScroll = 0;
  let roll = 0;
  let introSettle = reducedMotion.matches ? 0 : 1;
  let introActive = false;

  let targetPointerX = 0;
  let targetPointerY = 0;
  let smoothPointerX = 0;
  let smoothPointerY = 0;

  let targetOrbitYaw = 0;
  let targetOrbitPitch = 0;
  let smoothOrbitYaw = 0;
  let smoothOrbitPitch = 0;
  let isDraggingOrbit = false;
  const orbitOffset = new THREE.Vector3();

  let lightsEnabled = options.initialLights !== false;
  let lampMaster = lightsEnabled ? 1 : 0;
  let frontFlare = 0;
  let rearFlare = 0;

  let lastReportedScroll = -1;

  function updatePaintTransition(dt) {
    const k = reducedMotion.matches ? 1 : 1 - Math.exp(-5.2 * dt);
    const colorDiff =
      Math.abs(paint.color.r - targetPaintColor.r) +
      Math.abs(paint.color.g - targetPaintColor.g) +
      Math.abs(paint.color.b - targetPaintColor.b);
    const propDiff =
      Math.abs(paint.roughness - targetFinish.roughness) +
      Math.abs(paint.clearcoatRoughness - targetFinish.clearcoatRoughness) +
      Math.abs(paint.metalness - targetFinish.metalness) +
      Math.abs(paint.envMapIntensity - targetFinish.envMapIntensity);

    if (colorDiff < 0.0005 && propDiff < 0.0005) {
      paint.color.copy(targetPaintColor);
      paint.metalness = targetFinish.metalness;
      paint.roughness = targetFinish.roughness;
      paint.clearcoat = targetFinish.clearcoat;
      paint.clearcoatRoughness = targetFinish.clearcoatRoughness;
      paint.envMapIntensity = targetFinish.envMapIntensity;
      return false;
    }

    paint.color.lerp(targetPaintColor, k);
    paint.metalness = THREE.MathUtils.lerp(paint.metalness, targetFinish.metalness, k);
    paint.roughness = THREE.MathUtils.lerp(paint.roughness, targetFinish.roughness, k);
    paint.clearcoat = THREE.MathUtils.lerp(paint.clearcoat, targetFinish.clearcoat, k);
    paint.clearcoatRoughness = THREE.MathUtils.lerp(paint.clearcoatRoughness, targetFinish.clearcoatRoughness, k);
    paint.envMapIntensity = THREE.MathUtils.lerp(paint.envMapIntensity, targetFinish.envMapIntensity, k);
    return true;
  }

  function updateLamps(dt, flareTargets) {
    const masterTarget = lightsEnabled ? 1 : 0;
    const masterRate = lightsEnabled ? 5.8 : 7.2;
    const kMaster = reducedMotion.matches ? 1 : 1 - Math.exp(-masterRate * dt);
    lampMaster += (masterTarget - lampMaster) * kMaster;
    if (Math.abs(masterTarget - lampMaster) < 0.001) lampMaster = masterTarget;

    const kFlare = reducedMotion.matches ? 1 : 1 - Math.exp(-3.8 * dt);
    frontFlare += (flareTargets.front - frontFlare) * kFlare;
    rearFlare += (flareTargets.rear - rearFlare) * kFlare;

    // Subtle crisp organic pulse when headlights flare in Chapter 04
    const pulse = reducedMotion.matches ? 0 : Math.sin(elapsed * 2.1) * 0.06 * frontFlare;
    const frontMult = lampMaster * (1 + frontFlare * 1.15 + pulse);
    const rearMult = lampMaster * (1 + rearFlare * 1.45);

    for (const entry of lamps.emitters.front) {
      entry.material.emissiveIntensity = entry.baseIntensity * lampMaster * (1 + frontFlare * (entry.flareMultiplier - 1) + pulse);
    }
    for (const entry of lamps.emitters.rear) {
      entry.material.emissiveIntensity = entry.baseIntensity * lampMaster * (1 + rearFlare * (entry.flareMultiplier - 1));
    }

    if (lamps.ledMaterial) {
      if (lampMaster > 0.02) {
        lamps.ledMaterial.color
          .copy(lamps.baseLedColor)
          .lerp(lamps.flareLedColor, THREE.MathUtils.clamp(frontFlare * 0.85, 0, 1))
          .multiplyScalar(1 + frontFlare * 0.75);
        lamps.ledMaterial.opacity = THREE.MathUtils.lerp(0.28, 1.0, lampMaster);
      } else {
        lamps.ledMaterial.color.copy(lamps.offLedColor);
        lamps.ledMaterial.opacity = 0.28;
      }
    }

    // Angle-weighted additive halo sprites (distance-independent direction dot product)
    const camLen = Math.hypot(camera.position.x, camera.position.z) || 1;
    const dirX = camera.position.x / camLen;
    const dirZ = camera.position.z / camLen;

    for (const sprite of lamps.sprites) {
      const front = sprite.userData.front;
      const facing = (front ? 1 : -1) * dirZ;
      const side = Math.sign(sprite.position.x) * dirX;
      const angleVis =
        THREE.MathUtils.smoothstep(facing, 0.24, 0.78) *
        THREE.MathUtils.smoothstep(side, -0.78, -0.14);
      const flare = front ? frontFlare : rearFlare;
      const baseOpacity = front ? 0.96 : 0.78;
      const opacity = angleVis * lampMaster * (baseOpacity + flare * (front ? 0.42 : 0.36));
      sprite.material.opacity = Math.min(1.0, opacity);
      sprite.visible = sprite.material.opacity > 0.006;

      const scaleBoost = 1 + flare * (front ? 0.58 : 0.46);
      sprite.scale.set(sprite.userData.baseScaleX * scaleBoost, sprite.userData.baseScaleY * scaleBoost, 1);
    }

    stage.setLampPools(frontMult * 0.92, rearMult * 0.88);
  }

  function animate() {
    if (disposed || hidden) return;
    frame = requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.05);
    const reduced = reducedMotion.matches;
    if (!reduced) elapsed += delta;

    // Smooth damped scroll inertia
    const scrollK = reduced ? 1 : 1 - Math.exp(-4.2 * delta);
    smoothScroll += (targetScroll - smoothScroll) * scrollK;
    if (Math.abs(targetScroll - smoothScroll) < 0.00001) smoothScroll = targetScroll;
    const velocity = targetScroll - smoothScroll;

    // Damped mouse parallax (±0.26m horizontal, ±0.16m vertical)
    const ptrK = reduced ? 1 : 1 - Math.exp(-3.4 * delta);
    const ptrXGoal = reduced ? 0 : targetPointerX;
    const ptrYGoal = reduced ? 0 : targetPointerY;
    smoothPointerX += (ptrXGoal - smoothPointerX) * ptrK;
    smoothPointerY += (ptrYGoal - smoothPointerY) * ptrK;

    // Gentle damped drag-to-peek orbit that springs smoothly back on release
    const orbitRate = isDraggingOrbit ? 9.2 : 3.2;
    const orbitK = reduced ? 1 : 1 - Math.exp(-orbitRate * delta);
    smoothOrbitYaw += (targetOrbitYaw - smoothOrbitYaw) * orbitK;
    smoothOrbitPitch += (targetOrbitPitch - smoothOrbitPitch) * orbitK;
    if (Math.abs(targetOrbitYaw - smoothOrbitYaw) < 0.0002) smoothOrbitYaw = targetOrbitYaw;
    if (Math.abs(targetOrbitPitch - smoothOrbitPitch) < 0.0002) smoothOrbitPitch = targetOrbitPitch;

    // Gentle floating hero camera settle once the preloader reveals the scene
    if (introActive && introSettle > 0) {
      introSettle = reduced ? 0 : introSettle * Math.exp(-1.55 * delta);
      if (introSettle < 0.001) introSettle = 0;
    }

    const paintMoving = updatePaintTransition(delta);
    const flareTargets = getPresenceFlare(smoothScroll);
    const lampsPending =
      Math.abs((lightsEnabled ? 1 : 0) - lampMaster) >= 0.001 ||
      Math.abs(flareTargets.front - frontFlare) > 0.002 ||
      Math.abs(flareTargets.rear - rearFlare) > 0.002;

    const scrollSettled = smoothScroll === targetScroll && Math.abs(roll) < 0.00002;
    const pointerSettled = Math.abs(ptrXGoal - smoothPointerX) < 0.0005 && Math.abs(ptrYGoal - smoothPointerY) < 0.0005;
    const orbitSettled = smoothOrbitYaw === targetOrbitYaw && smoothOrbitPitch === targetOrbitPitch;
    if (reduced && !dirty && scrollSettled && pointerSettled && orbitSettled && !paintMoving && !lampsPending && introSettle === 0) {
      return;
    }
    dirty = false;

    const baseFov = cameraRig.sample(smoothScroll, basePos, baseLook);

    if (smoothOrbitYaw !== 0 || smoothOrbitPitch !== 0) {
      orbitOffset.subVectors(basePos, baseLook);
      orbitOffset.applyAxisAngle(worldUp, smoothOrbitYaw);
      orbitOffset.y = Math.max(0.45 - baseLook.y, orbitOffset.y + smoothOrbitPitch * 2.2);
      basePos.copy(baseLook).add(orbitOffset);
    }

    // Local camera basis for view-aligned mouse parallax & gentle idle float
    camForward.subVectors(baseLook, basePos).normalize();
    camRight.crossVectors(camForward, worldUp).normalize();
    camUp.crossVectors(camRight, camForward).normalize();

    const heroWeight = 1 - THREE.MathUtils.smoothstep(smoothScroll, 0.06, 0.24);
    const floatAmp = reduced ? 0 : 0.42 + heroWeight * 0.58;
    const floatX = Math.sin(elapsed * 0.52) * 0.055 * floatAmp;
    const floatY = Math.sin(elapsed * 0.39 + 0.7) * 0.036 * floatAmp;

    const parallaxX = smoothPointerX * 0.26;
    const parallaxY = smoothPointerY * 0.16;

    // Hero settle eases smoothly down and slightly forward into the establishing frame
    const settlePull = introSettle * 0.62;
    const settleLift = introSettle * 0.16;

    camera.position
      .copy(basePos)
      .addScaledVector(camRight, parallaxX + floatX)
      .addScaledVector(camUp, parallaxY + floatY + settleLift)
      .addScaledVector(camForward, -settlePull);
    camera.position.y = Math.max(0.42, camera.position.y);

    baseLook
      .addScaledVector(camRight, smoothPointerX * -0.045)
      .addScaledVector(camUp, smoothPointerY * -0.028);

    camera.lookAt(baseLook);

    // Update lamp emissives, halos, and floor pools after camera pose is resolved
    updateLamps(delta, flareTargets);

    // Subtle speed-linked Dutch roll during brisk scrolling
    const rollGoal = reduced ? 0 : THREE.MathUtils.clamp(-velocity * 0.055, -0.0085, 0.0085);
    roll += (rollGoal - roll) * (1 - Math.exp(-6.0 * delta));
    if (Math.abs(roll) < 0.00001) roll = 0;
    camera.rotateZ(roll);

    // Chapter FOV choreography + subtle velocity kick
    const fovKick = reduced ? 0 : 3.8 * Math.min(Math.abs(velocity) * 1.6, 1);
    const desiredFov = baseFov + fovKick;
    const nextFov = reduced ? baseFov : camera.fov + (desiredFov - camera.fov) * (1 - Math.exp(-5.0 * delta));
    if (Math.abs(nextFov - camera.fov) > 0.008) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    lights.update(camera.position, smoothPointerX, smoothPointerY);

    if (Math.abs(smoothScroll - lastReportedScroll) > 0.00002 || lastReportedScroll < 0) {
      lastReportedScroll = smoothScroll;
      options.onProgress?.(smoothScroll);
    }

    renderer.render(scene, camera);
  }

  function setViewport(width, height) {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    const aspect = safeW / safeH;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(safeW, safeH, false);

    const compact = safeW <= 760 || aspect < 1.15;
    camera.aspect = aspect;
    camera.zoom = Math.min(1.22, aspect / (compact ? 1.16 : 1.56));
    // Keep the BMW strictly centered horizontally; subtle vertical lift leaves open air for lower corners
    camera.setViewOffset(
      safeW,
      safeH,
      0,
      compact ? safeH * 0.145 : safeH * 0.055,
      safeW,
      safeH,
    );
    camera.updateProjectionMatrix();
    dirty = true;
  }

  function handleVisibilityChange() {
    hidden = document.hidden;
    if (hidden) {
      if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
    } else if (!disposed) {
      clock.getDelta();
      dirty = true;
      animate();
    }
  }
  document.addEventListener('visibilitychange', handleVisibilityChange);

  cameraRig.sample(0, basePos, baseLook);
  camera.position.copy(basePos);
  camera.lookAt(baseLook);
  setViewport(window.innerWidth, window.innerHeight);
  animate();

  return {
    setScrollProgress(value, immediate = false) {
      targetScroll = THREE.MathUtils.clamp(value, 0, 1);
      if (immediate) smoothScroll = targetScroll;
      dirty = true;
    },
    setPointer(nx, ny) {
      targetPointerX = THREE.MathUtils.clamp(nx, -1, 1);
      targetPointerY = THREE.MathUtils.clamp(ny, -1, 1);
      dirty = true;
    },
    setOrbitDrag(yaw, pitch, dragging = false) {
      targetOrbitYaw = THREE.MathUtils.clamp(yaw, -0.48, 0.48);
      targetOrbitPitch = THREE.MathUtils.clamp(pitch, -0.14, 0.14);
      isDraggingOrbit = Boolean(dragging);
      dirty = true;
    },
    setPaintFinish(finishId) {
      targetFinish = getPaintFinish(finishId);
      targetPaintColor.set(targetFinish.color);
      dirty = true;
    },
    setLightsEnabled(enabled) {
      lightsEnabled = Boolean(enabled);
      dirty = true;
    },
    triggerIntroSettle() {
      introActive = true;
      dirty = true;
    },
    setViewport,
    dispose() {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (frame !== null) cancelAnimationFrame(frame);
      if (carRoot) disposeObject(carRoot, paint);
      if (fallback) disposeObject(fallback, paint);
      paint.dispose();
      lamps.texture.dispose();
      stage.dispose();
      environment.dispose();
      renderer.dispose();
    },
  };
}
