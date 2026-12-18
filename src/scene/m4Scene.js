import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createCameraRig, getPresenceFlare } from './chapters.js';
import {
  DEFAULT_FINISH_ID,
  createBodyPaintMaterial,
  getPaintFinish,
  tuneCarMaterials,
} from './materials.js';
import { createStage, createStudioEnvironment, createStudioLights } from './studioStage.js';

const STUDIO_CAMERA_PRESETS = {
  hero: { position: [5.6, 2.15, 6.55], target: [0, 0.68, 0], fov: 35.0 },
  front: { position: [0.12, 1.88, 8.35], target: [0, 0.78, 1.5], fov: 34.0 },
  rear: { position: [-0.2, 2.02, -8.75], target: [0, 0.76, -1.45], fov: 35.0 },
  low: { position: [6.6, 1.34, 5.6], target: [0, 0.5, 0], fov: 35.5 },
};

const STUDIO_LIGHTING_MOODS = {
  midnight: {
    ambient: 0.78,
    key: 2.9,
    warm: 1.45,
    front: 1.15,
    rearRim: 2.35,
    grazingRim: 1.25,
    environmentMix: 1.0,
    floorRoughness: 0.45,
    floorReflection: 1.0,
  },
  softbox: {
    ambient: 1.05,
    key: 4.1,
    warm: 2.05,
    front: 1.55,
    rearRim: 1.65,
    grazingRim: 0.82,
    environmentMix: 1.22,
    floorRoughness: 0.36,
    floorReflection: 0.9,
  },
  rim: {
    ambient: 0.17,
    key: 0.26,
    warm: 0.12,
    front: 0.22,
    rearRim: 3.9,
    grazingRim: 2.7,
    environmentMix: 0.7,
    floorRoughness: 0.66,
    floorReflection: 0.62,
  },
};

const STUDIO_LIGHT_KEYS = Object.keys(STUDIO_LIGHTING_MOODS.midnight);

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

function makeBmwRoundelTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const center = size / 2;
  const outerRadius = size * 0.47;
  const innerRadius = size * 0.33;

  // Dark enamel roundel with a fine satin-metal outer lip.
  ctx.beginPath();
  ctx.arc(center, center, outerRadius, 0, Math.PI * 2);
  ctx.fillStyle = '#11151b';
  ctx.fill();
  ctx.lineWidth = size * 0.018;
  ctx.strokeStyle = '#c7ccd2';
  ctx.stroke();

  // Four alternating blue-and-white Bavarian quadrants.
  ctx.save();
  ctx.beginPath();
  ctx.arc(center, center, innerRadius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#f2f1eb';
  ctx.fillRect(center - innerRadius, center - innerRadius, innerRadius * 2, innerRadius * 2);
  ctx.fillStyle = '#1684c4';
  ctx.fillRect(center, center - innerRadius, innerRadius, innerRadius);
  ctx.fillRect(center - innerRadius, center, innerRadius, innerRadius);
  ctx.strokeStyle = '#131820';
  ctx.lineWidth = size * 0.018;
  ctx.beginPath();
  ctx.moveTo(center, center - innerRadius);
  ctx.lineTo(center, center + innerRadius);
  ctx.moveTo(center - innerRadius, center);
  ctx.lineTo(center + innerRadius, center);
  ctx.stroke();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(center, center, innerRadius, 0, Math.PI * 2);
  ctx.lineWidth = size * 0.018;
  ctx.strokeStyle = '#e6e8e9';
  ctx.stroke();

  // Compact white BMW lettering on the upper black ring, legible at hub scale.
  ctx.fillStyle = '#f0f2f4';
  ctx.font = `700 ${Math.round(size * 0.095)}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BMW', center, center - size * 0.395);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeFallback(paint, lamps) {
  const car = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.62, metalness: 0.14 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#14171c', roughness: 0.08, metalness: 0.1, clearcoat: 1 });
  const wheel = new THREE.MeshStandardMaterial({ color: '#131417', roughness: 0.84, metalness: 0.02 });
  const alloy = new THREE.MeshStandardMaterial({ color: '#2b3038', metalness: 0.78, roughness: 0.32 });
  const roundelMaterial = new THREE.MeshBasicMaterial({
    map: makeBmwRoundelTexture(128),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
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

      const roundel = new THREE.Mesh(new THREE.CircleGeometry(0.058, 32), roundelMaterial);
      roundel.position.set(x + Math.sign(x) * 0.151, 0.34, z);
      roundel.rotation.y = Math.sign(x) * Math.PI / 2;
      roundel.renderOrder = 2;
      car.add(roundel);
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

function measureWheelRoundelAnchors(model) {
  model.updateWorldMatrix(true, true);
  const anchors = [];
  const vertex = new THREE.Vector3();

  model.traverse((mesh) => {
    // The supplied G82 GLB uses this material for the four flat wheel-center caps.
    if (!mesh.isMesh || mesh.material?.name !== 'Material.001') return;
    const positions = mesh.geometry?.attributes?.position;
    if (!positions) return;

    const sides = new Map([
      [-1, { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity }],
      [1, { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity }],
    ]);

    for (let i = 0; i < positions.count; i++) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      const side = vertex.x < 0 ? -1 : 1;
      if (Math.abs(vertex.x) < 2.6) continue;
      const bounds = sides.get(side);
      bounds.minX = Math.min(bounds.minX, vertex.x);
      bounds.maxX = Math.max(bounds.maxX, vertex.x);
      bounds.minY = Math.min(bounds.minY, vertex.y);
      bounds.maxY = Math.max(bounds.maxY, vertex.y);
      bounds.minZ = Math.min(bounds.minZ, vertex.z);
      bounds.maxZ = Math.max(bounds.maxZ, vertex.z);
    }

    for (const [side, bounds] of sides) {
      if (!Number.isFinite(bounds.minX) || !Number.isFinite(bounds.minY) || !Number.isFinite(bounds.minZ)) continue;
      const radius = Math.min(bounds.maxY - bounds.minY, bounds.maxZ - bounds.minZ) * 0.46;
      if (radius < 0.04) continue;
      anchors.push({
        position: new THREE.Vector3(
          (side > 0 ? bounds.maxX : bounds.minX) + side * 0.006,
          (bounds.minY + bounds.maxY) * 0.5,
          (bounds.minZ + bounds.maxZ) * 0.5,
        ),
        radius,
        side,
      });
    }
  });

  return anchors;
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
  const wheelRoundelAnchors = measureWheelRoundelAnchors(model);

  const scale = 4.79 / (body.max.z - body.min.z);
  const center = body.getCenter(new THREE.Vector3());
  const ground = tiresBox.isEmpty() ? body.min.y : tiresBox.min.y;
  const car = new THREE.Group();
  car.add(model);
  car.scale.setScalar(scale);
  car.position.set(-center.x * scale, -ground * scale - 0.003, -center.z * scale);

  if (wheelRoundelAnchors.length) {
    const roundelMap = makeBmwRoundelTexture();
    const roundelMaterial = new THREE.MeshBasicMaterial({
      map: roundelMap,
      side: THREE.DoubleSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    for (const anchor of wheelRoundelAnchors) {
      const roundel = new THREE.Mesh(new THREE.CircleGeometry(anchor.radius, 48), roundelMaterial);
      roundel.name = 'BMW wheel-center roundel';
      roundel.position.copy(anchor.position);
      roundel.rotation.y = anchor.side * Math.PI / 2;
      roundel.renderOrder = 2;
      car.add(roundel);
    }
  }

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
  const controls = new OrbitControls(camera, canvas);
  controls.enabled = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.enableZoom = true;
  controls.minDistance = 5.35;
  controls.maxDistance = 15.5;
  controls.minPolarAngle = 0.16;
  controls.maxPolarAngle = Math.PI / 2 - 0.035;
  controls.rotateSpeed = 0.58;
  controls.zoomSpeed = 0.68;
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
  const lastFilmLookTarget = new THREE.Vector3();
  const studioLookTarget = new THREE.Vector3();
  const cameraRenderPosition = new THREE.Vector3();
  const cameraShakeRight = new THREE.Vector3();
  const cameraShakeUp = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camForward = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const clock = new THREE.Clock();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let studioMode = false;
  let exitingStudio = false;
  let cameraPresetTween = null;
  let activeCameraPreset = null;
  let activeLightingMood = 'midnight';
  let currentLightingMood = { ...STUDIO_LIGHTING_MOODS.midnight };
  let targetLightingMood = { ...STUDIO_LIGHTING_MOODS.midnight };
  let revActive = false;
  let revStartedAt = 0;
  let revEnvelope = 0;
  let orbitInteracting = false;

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

  let frontLightsEnabled = options.initialLights !== false;
  let rearLightsEnabled = options.initialLights !== false;
  let frontLampMaster = frontLightsEnabled ? 1 : 0;
  let rearLampMaster = rearLightsEnabled ? 1 : 0;
  let frontFlare = 0;
  let rearFlare = 0;
  let targetTitleHover = 0;
  let smoothTitleHover = 0;

  let lastReportedScroll = -1;

  function onOrbitControlsStart() {
    if (!studioMode) return;
    orbitInteracting = true;
    if (cameraPresetTween || activeCameraPreset !== null) {
      cameraPresetTween = null;
      activeCameraPreset = null;
      options.onCameraPresetCancelled?.();
    }
  }
  function onOrbitControlsEnd() {
    orbitInteracting = false;
  }
  controls.addEventListener('start', onOrbitControlsStart);
  controls.addEventListener('end', onOrbitControlsEnd);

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

  function updateLamps(dt, flareTargets, revAmount = 0) {
    const frontTarget = frontLightsEnabled ? 1 : 0;
    const rearTarget = rearLightsEnabled ? 1 : 0;
    const frontRate = frontLightsEnabled ? 5.8 : 7.2;
    const rearRate = rearLightsEnabled ? 5.8 : 7.2;
    const frontK = reducedMotion.matches ? 1 : 1 - Math.exp(-frontRate * dt);
    const rearK = reducedMotion.matches ? 1 : 1 - Math.exp(-rearRate * dt);
    frontLampMaster += (frontTarget - frontLampMaster) * frontK;
    rearLampMaster += (rearTarget - rearLampMaster) * rearK;
    if (Math.abs(frontTarget - frontLampMaster) < 0.001) frontLampMaster = frontTarget;
    if (Math.abs(rearTarget - rearLampMaster) < 0.001) rearLampMaster = rearTarget;

    const kFlare = reducedMotion.matches ? 1 : 1 - Math.exp(-3.8 * dt);
    frontFlare += (flareTargets.front - frontFlare) * kFlare;
    rearFlare += (flareTargets.rear - rearFlare) * kFlare;

    // Hover and ignition add restrained lifts to the DRLs and floor pools.
    const titleLift = smoothTitleHover * 0.045;
    const revLift = studioMode ? revAmount * 0.12 : 0;
    // Subtle crisp organic pulse when headlights flare in Chapter 04
    const pulse = reducedMotion.matches ? 0 : Math.sin(elapsed * 2.1) * 0.06 * frontFlare;
    const frontMult = frontLampMaster * (1 + frontFlare * 1.15 + pulse + titleLift + revLift);
    const rearMult = rearLampMaster * (1 + rearFlare * 1.45 + revLift * 1.15);

    for (const entry of lamps.emitters.front) {
      entry.material.emissiveIntensity = entry.baseIntensity * frontLampMaster * (1 + frontFlare * (entry.flareMultiplier - 1) + pulse + titleLift + revLift);
    }
    for (const entry of lamps.emitters.rear) {
      entry.material.emissiveIntensity = entry.baseIntensity * rearLampMaster * (1 + rearFlare * (entry.flareMultiplier - 1) + revLift * 1.15);
    }

    if (lamps.ledMaterial) {
      if (frontLampMaster > 0.02) {
        lamps.ledMaterial.color
          .copy(lamps.baseLedColor)
          .lerp(lamps.flareLedColor, THREE.MathUtils.clamp(frontFlare * 0.85, 0, 1))
          .multiplyScalar(1 + frontFlare * 0.75 + titleLift + revLift);
        lamps.ledMaterial.opacity = THREE.MathUtils.lerp(0.28, 1.0, frontLampMaster);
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
      const master = front ? frontLampMaster : rearLampMaster;
      const baseOpacity = front ? 0.96 : 0.78;
      const opacity = angleVis * master * (baseOpacity + flare * (front ? 0.42 : 0.36));
      sprite.material.opacity = Math.min(1.0, opacity);
      sprite.visible = sprite.material.opacity > 0.006;

      const scaleBoost = 1 + flare * (front ? 0.58 : 0.46);
      sprite.scale.set(sprite.userData.baseScaleX * scaleBoost, sprite.userData.baseScaleY * scaleBoost, 1);
    }

    stage.setLampPools(frontMult * 0.92, rearMult * 0.88);
  }

  function setLightingMood(moodId) {
    const mood = STUDIO_LIGHTING_MOODS[moodId];
    if (!mood) return false;
    if (activeLightingMood === moodId) return true;
    activeLightingMood = moodId;
    targetLightingMood = { ...mood };
    dirty = true;
    return true;
  }

  function updateLightingMood(delta) {
    const rate = 3.8;
    const alpha = reducedMotion.matches ? 1 : 1 - Math.exp(-rate * delta);
    let pending = false;

    for (const key of STUDIO_LIGHT_KEYS) {
      currentLightingMood[key] += (targetLightingMood[key] - currentLightingMood[key]) * alpha;
      if (Math.abs(targetLightingMood[key] - currentLightingMood[key]) < 0.001) {
        currentLightingMood[key] = targetLightingMood[key];
      } else {
        pending = true;
      }
    }

    scene.environmentIntensity = currentLightingMood.environmentMix;
    lights.setMood(currentLightingMood);
    stage.setReflectionMood(currentLightingMood.floorRoughness, currentLightingMood.floorReflection);
    return pending;
  }

  function setCameraPreset(presetId) {
    if (!studioMode || exitingStudio) return false;
    const preset = STUDIO_CAMERA_PRESETS[presetId];
    if (!preset) return false;

    // Clear any leftover OrbitControls damping before starting a new authored move.
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    controls.enabled = true;

    cameraPresetTween = {
      position: new THREE.Vector3(...preset.position),
      target: new THREE.Vector3(...preset.target),
      fov: preset.fov,
      exiting: false,
    };
    activeCameraPreset = presetId;
    options.onCameraPresetSelected?.(presetId);
    dirty = true;
    return true;
  }

  function updateStudioCamera(delta, reduced) {
    if (!studioMode) return false;

    controls.enableDamping = !reduced;
    if (cameraPresetTween) {
      const tween = cameraPresetTween;
      if (reduced) {
        camera.position.copy(tween.position);
        studioLookTarget.copy(tween.target);
        camera.fov = tween.fov;
      } else {
        const alpha = 1 - Math.exp(-4.8 * delta);
        camera.position.lerp(tween.position, alpha);
        studioLookTarget.lerp(tween.target, alpha);
        camera.fov += (tween.fov - camera.fov) * alpha;
      }
      camera.updateProjectionMatrix();
      camera.lookAt(studioLookTarget);
      controls.target.copy(studioLookTarget);

      if (!tween.exiting && controls.enabled) controls.update();

      const settled =
        camera.position.distanceToSquared(tween.position) < 0.0004 &&
        studioLookTarget.distanceToSquared(tween.target) < 0.0001 &&
        Math.abs(camera.fov - tween.fov) < 0.015;
      if (settled) {
        camera.position.copy(tween.position);
        studioLookTarget.copy(tween.target);
        camera.fov = tween.fov;
        camera.updateProjectionMatrix();
        camera.lookAt(studioLookTarget);
        controls.target.copy(studioLookTarget);
        cameraPresetTween = null;

        if (tween.exiting) {
          studioMode = false;
          exitingStudio = false;
          activeCameraPreset = null;
          controls.enabled = false;
          controls.enableDamping = true;
          targetScroll = 0;
          smoothScroll = 0;
          revActive = false;
          revEnvelope = 0;
          dirty = true;
          options.onStudioExitComplete?.();
        } else if (controls.enabled) {
          controls.update();
        }
      }
      return true;
    }

    if (controls.enabled) {
      const changed = controls.update();
      studioLookTarget.copy(controls.target);
      return changed;
    }
    return false;
  }

  function updateRev(now) {
    if (!studioMode || !revActive) {
      revEnvelope = 0;
      return;
    }

    const age = Math.max(0, now / 1000 - revStartedAt);
    const duration = 0.84;
    if (age >= duration) {
      revActive = false;
      revEnvelope = 0;
      return;
    }

    const attack = THREE.MathUtils.smoothstep(age, 0, 0.065);
    const decay = 1 - THREE.MathUtils.smoothstep(age, 0.065, duration);
    revEnvelope = attack * decay;
  }

  function animate(now = performance.now()) {
    if (disposed || hidden) return;
    frame = requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.05);
    const reduced = reducedMotion.matches;
    if (!reduced) elapsed += delta;

    // Film mode remains fully scroll-bound; studio mode keeps its final scroll anchor fixed.
    let velocity = 0;
    if (!studioMode) {
      const scrollK = reduced ? 1 : 1 - Math.exp(-4.2 * delta);
      smoothScroll += (targetScroll - smoothScroll) * scrollK;
      if (Math.abs(targetScroll - smoothScroll) < 0.00001) smoothScroll = targetScroll;
      velocity = targetScroll - smoothScroll;
    }

    // Damped mouse parallax (±0.26m horizontal, ±0.16m vertical)
    const ptrK = reduced ? 1 : 1 - Math.exp(-3.4 * delta);
    const ptrXGoal = reduced ? 0 : targetPointerX;
    const ptrYGoal = reduced ? 0 : targetPointerY;
    smoothPointerX += (ptrXGoal - smoothPointerX) * ptrK;
    smoothPointerY += (ptrYGoal - smoothPointerY) * ptrK;

    const titleHoverK = reduced ? 1 : 1 - Math.exp(-4.8 * delta);
    smoothTitleHover += (targetTitleHover - smoothTitleHover) * titleHoverK;
    if (Math.abs(targetTitleHover - smoothTitleHover) < 0.001) smoothTitleHover = targetTitleHover;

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
    const hadDirty = dirty;
    dirty = false;
    const lightingPending = updateLightingMood(delta);
    const cameraPending = studioMode ? updateStudioCamera(delta, reduced) : false;
    updateRev(now);
    const flareTargets = getPresenceFlare(smoothScroll);
    const lampsPending =
      Math.abs((frontLightsEnabled ? 1 : 0) - frontLampMaster) >= 0.001 ||
      Math.abs((rearLightsEnabled ? 1 : 0) - rearLampMaster) >= 0.001 ||
      Math.abs(flareTargets.front - frontFlare) > 0.002 ||
      Math.abs(flareTargets.rear - rearFlare) > 0.002 ||
      Math.abs(targetTitleHover - smoothTitleHover) >= 0.001 ||
      revActive;

    const scrollSettled = smoothScroll === targetScroll && Math.abs(roll) < 0.00002;
    const pointerSettled = Math.abs(ptrXGoal - smoothPointerX) < 0.0005 && Math.abs(ptrYGoal - smoothPointerY) < 0.0005;
    const orbitSettled = smoothOrbitYaw === targetOrbitYaw && smoothOrbitPitch === targetOrbitPitch;
    if (
      reduced && !hadDirty && !dirty && scrollSettled && pointerSettled && orbitSettled &&
      !paintMoving && !lightingPending && !cameraPending && !lampsPending && introSettle === 0
    ) {
      return;
    }

    if (!studioMode) {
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
      lastFilmLookTarget.copy(baseLook);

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
    }

    updateLamps(delta, flareTargets, revEnvelope);
    lights.update(camera.position, smoothPointerX, smoothPointerY);

    if (!studioMode && (Math.abs(smoothScroll - lastReportedScroll) > 0.00002 || lastReportedScroll < 0)) {
      lastReportedScroll = smoothScroll;
      options.onProgress?.(smoothScroll);
    }

    let shookCamera = false;
    if (studioMode && revEnvelope > 0.001 && !reduced && !orbitInteracting) {
      camera.updateMatrixWorld();
      cameraRenderPosition.copy(camera.position);
      cameraShakeRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      cameraShakeUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
      const revAge = now / 1000 - revStartedAt;
      const shakeX = Math.sin(revAge * 88) * 0.012 * revEnvelope;
      const shakeY = (Math.sin(revAge * 116 + 0.8) * 0.007 + Math.sin(revAge * 49) * 0.004) * revEnvelope;
      camera.position.addScaledVector(cameraShakeRight, shakeX).addScaledVector(cameraShakeUp, shakeY);
      camera.lookAt(studioLookTarget);
      shookCamera = true;
    }

    renderer.render(scene, camera);

    if (shookCamera) {
      camera.position.copy(cameraRenderPosition);
      camera.lookAt(studioLookTarget);
    }
  }

  function enterStudio() {
    if (studioMode) return false;
    studioMode = true;
    exitingStudio = false;
    orbitInteracting = false;
    revActive = false;
    revEnvelope = 0;
    controls.enabled = true;
    controls.enableDamping = true;
    studioLookTarget.copy(lastFilmLookTarget);
    controls.target.copy(studioLookTarget);
    controls.update();
    setLightingMood('midnight');
    setCameraPreset('hero');
    dirty = true;
    return true;
  }

  function exitStudio() {
    if (!studioMode || exitingStudio) return false;
    exitingStudio = true;
    controls.enabled = false;
    orbitInteracting = false;
    cameraPresetTween = null;
    if (activeCameraPreset !== null) options.onCameraPresetCancelled?.();
    activeCameraPreset = null;
    revActive = false;
    revEnvelope = 0;
    setLightingMood('midnight');

    const returnPosition = new THREE.Vector3();
    const returnTarget = new THREE.Vector3();
    const returnFov = cameraRig.sample(0, returnPosition, returnTarget);
    cameraPresetTween = {
      position: returnPosition,
      target: returnTarget,
      fov: returnFov,
      exiting: true,
    };
    dirty = true;
    return true;
  }

  function triggerRev() {
    if (!studioMode || exitingStudio) return false;
    revStartedAt = performance.now() / 1000;
    revActive = true;
    revEnvelope = 0;
    dirty = true;
    return true;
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
  lastFilmLookTarget.copy(baseLook);
  controls.target.copy(baseLook);
  setViewport(window.innerWidth, window.innerHeight);
  animate();

  return {
    enterStudio,
    exitStudio,
    setCameraPreset,
    setLightingMood,
    triggerRev,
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
      frontLightsEnabled = Boolean(enabled);
      rearLightsEnabled = Boolean(enabled);
      dirty = true;
    },
    setFrontLightsEnabled(enabled) {
      frontLightsEnabled = Boolean(enabled);
      dirty = true;
    },
    setRearLightsEnabled(enabled) {
      rearLightsEnabled = Boolean(enabled);
      dirty = true;
    },
    setTitleHover(value) {
      targetTitleHover = THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
      dirty = true;
    },
    triggerIntroSettle() {
      introActive = true;
      dirty = true;
    },
    setViewport,
    dispose() {
      disposed = true;
      studioMode = false;
      exitingStudio = false;
      cameraPresetTween = null;
      revActive = false;
      controls.enabled = false;
      controls.removeEventListener('start', onOrbitControlsStart);
      controls.removeEventListener('end', onOrbitControlsEnd);
      controls.dispose();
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
