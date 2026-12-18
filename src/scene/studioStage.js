import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

const STAGE_BG_HEX = '#0B0C0E';

function createCanvasTexture(size, draw, srgb = true) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return texture;
}

/**
 * Soft-feathered rectangular scrim texture so reflections across the clearcoat
 * read as genuine studio softboxes with silky falloff rather than harsh boxes.
 */
function createSoftboxTexture() {
  return createCanvasTexture(256, (ctx, size) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);

    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const ny = (y / (size - 1)) * 2 - 1;
      const fy = Math.pow(Math.max(0, Math.cos((ny * Math.PI) / 2)), 0.95);
      for (let x = 0; x < size; x++) {
        const nx = (x / (size - 1)) * 2 - 1;
        const fx = Math.pow(Math.max(0, Math.cos((nx * Math.PI) / 2)), 0.95);
        // Subtle hot core surrounded by smooth feathered diffusion
        const v = Math.min(1, fx * fy * 1.12);
        const c = Math.round(v * 255);
        const i = (y * size + x) * 4;
        data[i] = c;
        data[i + 1] = c;
        data[i + 2] = c;
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, true);
}

/**
 * Procedural dark studio environment baked into a PMREM cubemap.
 * Pairs cool-white (#e6edf7) overhead key lightformers with subtle warm
 * (#f2e8df) lower flank fills, ice-blue rear rim strips, and dark negative-fill
 * flags to give metallic clearcoat rich liquid contrast.
 */
export function createStudioEnvironment(renderer) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#07080b');

  const tempGeo = [];
  const tempMat = [];
  const softboxMap = createSoftboxTexture();

  // Gradient studio shell providing subtle charcoal horizon lift
  const domeGeo = new THREE.SphereGeometry(24, 48, 24);
  const pos = domeGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const floorCol = new THREE.Color('#07080b');
  const horizonCol = new THREE.Color('#1a202a');
  const zenithCol = new THREE.Color('#0c1017');
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = THREE.MathUtils.clamp(pos.getY(i) / 24, -1, 1);
    if (ny >= 0) {
      tmp.copy(horizonCol).lerp(zenithCol, Math.pow(ny, 0.55));
    } else {
      tmp.copy(horizonCol).lerp(floorCol, Math.pow(-ny, 0.45));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));
  tempGeo.push(domeGeo);
  tempMat.push(domeMat);

  function addLightformer({ width, height, position, target = [0, 0.7, 0], color, intensity, feathered = true }) {
    const geo = new THREE.PlaneGeometry(width, height);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      map: feathered ? softboxMap : null,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...position);
    mesh.lookAt(...target);
    envScene.add(mesh);
    tempGeo.push(geo);
    tempMat.push(mat);
  }

  // Primary overhead cool-white longitudinal key scrims (#e6edf7) running nose-to-tail (Z)
  addLightformer({ width: 2.2, height: 13.5, position: [0.0, 6.2, 0.0], target: [0, 0, 0], color: '#e6edf7', intensity: 4.0 });
  addLightformer({ width: 13.0, height: 1.55, position: [3.4, 5.1, 0.0], target: [0.2, 0.7, 0.0], color: '#e6edf7', intensity: 5.4 });
  addLightformer({ width: 13.0, height: 1.45, position: [-3.6, 5.0, 0.0], target: [-0.2, 0.7, 0.0], color: '#e6edf7', intensity: 4.6 });

  // Soft overhead cross-key above the sculpted hood powerdome
  addLightformer({ width: 5.2, height: 1.6, position: [0.6, 5.4, 4.4], target: [0, 0.8, 1.2], color: '#e6edf7', intensity: 3.1 });

  // Subtle warm flank fill strips (#f2e8df) wrapping doors, creases, and fenders
  addLightformer({ width: 13.5, height: 1.15, position: [7.4, 2.05, 0.0], target: [0, 0.8, 0], color: '#f2e8df', intensity: 2.4 });
  addLightformer({ width: 13.5, height: 1.15, position: [-7.4, 2.05, 0.0], target: [0, 0.8, 0], color: '#f2e8df', intensity: 2.1 });

  // Broad cool front diffuser to trace the kidney grille and bumper planes
  addLightformer({ width: 7.2, height: 1.8, position: [0.8, 2.5, 9.2], target: [0, 0.7, 1.5], color: '#e6edf7', intensity: 2.2 });

  // Cool-ice rear & quarter rim strips framing the roofline, wing, and wide haunches
  addLightformer({ width: 8.0, height: 1.35, position: [0.0, 4.3, -8.8], target: [0, 0.9, -1.0], color: '#b4d6ff', intensity: 4.8 });
  addLightformer({ width: 1.2, height: 4.6, position: [5.8, 2.8, -7.2], target: [0, 0.8, -0.8], color: '#c0dcff', intensity: 2.9 });
  addLightformer({ width: 1.2, height: 4.6, position: [-5.8, 2.8, -7.2], target: [0, 0.8, -0.8], color: '#c0dcff', intensity: 3.2 });

  // Dark negative-fill flags low on the flanks to sharpen liquid paint contrast
  addLightformer({ width: 15.0, height: 1.3, position: [6.5, 0.75, 0.0], target: [0, 0.6, 0], color: '#040507', intensity: 1.0, feathered: false });
  addLightformer({ width: 15.0, height: 1.3, position: [-6.5, 0.75, 0.0], target: [0, 0.6, 0], color: '#040507', intensity: 1.0, feathered: false });

  const generator = new THREE.PMREMGenerator(renderer);
  const envRT = generator.fromScene(envScene, 0.018);

  softboxMap.dispose();
  for (const g of tempGeo) g.dispose();
  for (const m of tempMat) m.dispose();
  generator.dispose();

  return envRT;
}

/**
 * Replaces harsh directional specular hotspots with soft RectAreaLight strips
 * plus a cool-ice silhouette rim light separating the dark coupe from the cove.
 */
export function createStudioLights(scene) {
  RectAreaLightUniformsLib.init();

  const hemi = new THREE.HemisphereLight('#dce6f5', '#1b1d22', 0.78);
  scene.add(hemi);

  // Soft overhead cool-white key strip aligned nose-to-tail along the car
  const keyStrip = new THREE.RectAreaLight('#e6edf7', 2.9, 11.0, 2.6);
  keyStrip.position.set(1.8, 5.4, 0.0);
  keyStrip.lookAt(0, 0.65, 0.0);
  scene.add(keyStrip);

  // Secondary warm side fill strip for subtle cool/warm editorial separation
  const warmFill = new THREE.RectAreaLight('#f2e8df', 1.45, 11.0, 2.0);
  warmFill.position.set(-6.0, 2.2, -0.2);
  warmFill.lookAt(0, 0.7, 0);
  scene.add(warmFill);

  // Gentle front-quarter cool fill to reveal grille slats & carbon splitter
  const frontFill = new THREE.RectAreaLight('#e6edf7', 1.15, 5.6, 1.9);
  frontFill.position.set(2.8, 1.95, 6.8);
  frontFill.lookAt(0, 0.55, 1.2);
  scene.add(frontFill);

  // Primary cool-blue/ice silhouette rim light behind & above the roofline, wing & fenders
  const rearRim = new THREE.DirectionalLight('#a6cfff', 2.35);
  rearRim.position.set(-2.6, 4.4, -7.2);
  scene.add(rearRim);

  // Subtle camera-opposed grazing ice rim that keeps the silhouette etched during orbit
  const grazingRim = new THREE.DirectionalLight('#9cc8ff', 1.25);
  grazingRim.position.set(-4.5, 3.9, -5.8);
  scene.add(grazingRim);

  function update(cameraPos, pointerX = 0, pointerY = 0) {
    const len = Math.hypot(cameraPos.x, cameraPos.z) || 1;
    // Stay gently opposite the viewer with a slight high-angle bias (no front hotspot)
    const nx = -cameraPos.x / len;
    const nz = -cameraPos.z / len;
    grazingRim.position.set(nx * 6.8 - nz * 2.2, 4.1, nz * 6.8 + nx * 2.2);

    // Subtle cursor-reactive sheen shift across the hood and fender clearcoat
    frontFill.position.set(2.8 + pointerX * 1.15, 1.95 + pointerY * 0.4, 6.8);
    frontFill.lookAt(pointerX * 0.25, 0.55, 1.2);
  }

  function setMood(mood) {
    hemi.intensity = mood.ambient;
    keyStrip.intensity = mood.key;
    warmFill.intensity = mood.warm;
    frontFill.intensity = mood.front;
    rearRim.intensity = mood.rearRim;
    grazingRim.intensity = mood.grazingRim;
  }

  return { update, setMood };
}

/**
 * Tileable fine dark asphalt / satin studio floor micro-grain noise texture.
 */
function createAsphaltNoiseTexture() {
  const tex = createCanvasTexture(256, (ctx, size) => {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    // Deterministic hash so texture looks identical across sessions
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < data.length; i += 4) {
      const fine = rand();
      const speckle = rand() > 0.965 ? 210 : 90 + fine * 85;
      data[i] = Math.round(90 + fine * 85); // R: micro roughness variation
      data[i + 1] = Math.round(rand() * 255); // G: U jitter
      data[i + 2] = Math.round(rand() * 255); // B: V jitter
      data[i + 3] = Math.round(speckle); // A: subtle mineral aggregate
    }
    ctx.putImageData(img, 0, 0);
  }, false);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function drawRadialPatch(ctx, x, z, w, h, stops) {
  ctx.save();
  ctx.translate(x, z);
  ctx.scale(w, h);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const [stop, color] of stops) g.addColorStop(stop, color);
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

/**
 * High-opacity, low-blur contact shadow decal locking all four tires and the
 * under-chassis cleanly onto the reflective floor.
 */
function createContactShadowTexture(tires) {
  return createCanvasTexture(1024, (ctx, size) => {
    ctx.clearRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2);
    // Maps world plane [-4.5..4.5]m to canvas
    const scale = size / 9.0;
    ctx.scale(scale, scale);

    // Broad soft ambient occlusion footprint beneath the full M4 body
    drawRadialPatch(ctx, 0, -0.02, 1.56, 3.05, [
      [0.0, 'rgba(0, 0, 0, 0.90)'],
      [0.42, 'rgba(0, 0, 0, 0.80)'],
      [0.72, 'rgba(0, 0, 0, 0.34)'],
      [1.0, 'rgba(0, 0, 0, 0.0)'],
    ]);

    // Tighter core shadow underneath the rocker panels, splitter, and diffuser
    drawRadialPatch(ctx, 0, 0.02, 1.06, 2.42, [
      [0.0, 'rgba(0, 0, 0, 0.97)'],
      [0.62, 'rgba(0, 0, 0, 0.92)'],
      [0.86, 'rgba(0, 0, 0, 0.35)'],
      [1.0, 'rgba(0, 0, 0, 0.0)'],
    ]);

    // Low-blur, high-opacity contact shadows directly underneath all four tires
    for (const tire of tires) {
      // Soft AO collar around tire shoulder
      drawRadialPatch(ctx, tire.x, tire.z, 0.44, 0.62, [
        [0.0, 'rgba(0, 0, 0, 0.98)'],
        [0.34, 'rgba(0, 0, 0, 0.82)'],
        [0.72, 'rgba(0, 0, 0, 0.22)'],
        [1.0, 'rgba(0, 0, 0, 0.0)'],
      ]);
      // Crisp, tight, near-opaque tire tread contact patch
      drawRadialPatch(ctx, tire.x, tire.z, 0.23, 0.28, [
        [0.0, 'rgba(0, 0, 0, 1.0)'],
        [0.58, 'rgba(0, 0, 0, 0.98)'],
        [0.82, 'rgba(0, 0, 0, 0.55)'],
        [1.0, 'rgba(0, 0, 0, 0.0)'],
      ]);
    }
  }, true);
}

/**
 * Separate additive floor glow pool for headlights & taillights so toggling
 * DRLs off or flaring Chapter 04 dynamically reflects on the asphalt stage.
 */
function createLampPoolTexture() {
  return createCanvasTexture(512, (ctx, size) => {
    ctx.clearRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2);
    // Maps world plane [-6..6]m to canvas
    const scale = size / 12.0;
    ctx.scale(scale, scale);

    for (const sign of [-1, 1]) {
      // Forward cool-ice Angel Eye & beam reflection streaks on the dark asphalt
      drawRadialPatch(ctx, sign * 0.72, 3.05, 0.86, 1.85, [
        [0.0, 'rgba(186, 224, 255, 0.34)'],
        [0.4, 'rgba(148, 200, 255, 0.14)'],
        [1.0, 'rgba(110, 170, 255, 0.0)'],
      ]);
      drawRadialPatch(ctx, sign * 0.68, 2.38, 0.42, 0.65, [
        [0.0, 'rgba(218, 240, 255, 0.42)'],
        [1.0, 'rgba(170, 215, 255, 0.0)'],
      ]);
    }
  }, true);
}

function createRearLampPoolTexture() {
  return createCanvasTexture(512, (ctx, size) => {
    ctx.clearRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2);
    const scale = size / 12.0;
    ctx.scale(scale, scale);

    for (const sign of [-1, 1]) {
      drawRadialPatch(ctx, sign * 0.66, -2.95, 0.78, 1.55, [
        [0.0, 'rgba(255, 28, 42, 0.32)'],
        [0.45, 'rgba(220, 18, 30, 0.11)'],
        [1.0, 'rgba(180, 10, 20, 0.0)'],
      ]);
    }
    drawRadialPatch(ctx, 0, -2.72, 0.55, 0.75, [
      [0.0, 'rgba(255, 22, 34, 0.22)'],
      [1.0, 'rgba(255, 22, 34, 0.0)'],
    ]);
  }, true);
}

function createSoftAsphaltReflectorShader() {
  return {
    name: 'SoftAsphaltReflectorShader',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      tNoise: { value: null },
      reflectionRoughness: { value: 0.45 },
      reflectionMix: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vReflUv;
      varying vec3 vWorldPos;

      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldPos = world.xyz;
        vReflUv = textureMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tNoise;
      uniform float reflectionRoughness;
      uniform float reflectionMix;
      varying vec4 vReflUv;
      varying vec3 vWorldPos;

      void main() {
        vec2 distXZ = vWorldPos.xz;
        float radius = length(distXZ);

        // Two-octave tiled micro-asphalt grain for subtle tactile surface breakup
        vec2 nUv = distXZ * 1.15;
        vec4 n1 = texture2D(tNoise, nUv);
        vec4 n2 = texture2D(tNoise, distXZ * 3.7 + vec2(0.37, 0.61));
        float grain = mix(n1.r, n2.r, 0.42);
        vec2 jitter = (vec2(n1.g, n1.b) - 0.5) * 0.0026;

        // Soft 9-tap anisotropically blurred reflection sample (low-roughness satin floor)
        vec2 uv = vReflUv.xy / max(vReflUv.w, 0.0001) + jitter;
        float roughnessScale = 0.65 + clamp(reflectionRoughness, 0.0, 1.0) * 0.78;
        vec2 blur = vec2(0.0036, 0.0068) * roughnessScale * (0.85 + grain * 0.55);

        vec3 refl = texture2D(tDiffuse, clamp(uv, 0.003, 0.997)).rgb * 0.24;
        refl += texture2D(tDiffuse, clamp(uv + vec2( blur.x,  0.0), 0.003, 0.997)).rgb * 0.11;
        refl += texture2D(tDiffuse, clamp(uv + vec2(-blur.x,  0.0), 0.003, 0.997)).rgb * 0.11;
        refl += texture2D(tDiffuse, clamp(uv + vec2( 0.0,  blur.y), 0.003, 0.997)).rgb * 0.12;
        refl += texture2D(tDiffuse, clamp(uv + vec2( 0.0, -blur.y), 0.003, 0.997)).rgb * 0.12;
        refl += texture2D(tDiffuse, clamp(uv + vec2( blur.x,  blur.y) * 0.85, 0.003, 0.997)).rgb * 0.075;
        refl += texture2D(tDiffuse, clamp(uv + vec2(-blur.x,  blur.y) * 0.85, 0.003, 0.997)).rgb * 0.075;
        refl += texture2D(tDiffuse, clamp(uv + vec2( blur.x, -blur.y) * 0.85, 0.003, 0.997)).rgb * 0.075;
        refl += texture2D(tDiffuse, clamp(uv + vec2(-blur.x, -blur.y) * 0.85, 0.003, 0.997)).rgb * 0.075;

        // Subtle overhead charcoal spotlight pool on the studio floor (linear)
        float spot = smoothstep(9.2, 0.4, radius);
        float innerSpot = smoothstep(4.6, 0.0, radius);
        vec3 baseLinear = vec3(0.0036, 0.0040, 0.0050);
        vec3 litLinear = vec3(0.017, 0.0195, 0.025);
        vec3 floorCol = mix(baseLinear, litLinear, spot * 0.68 + innerSpot * 0.32);
        floorCol *= 0.88 + grain * 0.24;

        // Faint, physically restrained Fresnel-weighted reflection that vanishes into the cove
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(viewDir.y, 0.0, 1.0);
        float fresnel = mix(0.11, 0.28, pow(1.0 - ndotv, 2.2)) * clamp(reflectionMix, 0.0, 1.25);
        float reflMask = smoothstep(8.2, 1.8, radius) * (0.78 + (1.0 - grain) * 0.34);

        vec3 linearColor = floorCol + refl * fresnel * reflMask;
        gl_FragColor = vec4(linearColor, 1.0);

        #include <tonemapping_fragment>
        #include <colorspace_fragment>

        // Seamless fade to exact #0B0C0E cyclorama edge so no disc boundary ever appears
        float edgeFade = smoothstep(7.2, 11.2, radius);
        vec3 edgeSrgb = vec3(0.04314, 0.04706, 0.05490);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, edgeSrgb, edgeFade);
      }
    `,
  };
}

export function createStage(scene, initialCompact = false) {
  const noiseTexture = createAsphaltNoiseTexture();
  const reflRes = initialCompact ? 256 : 512;

  const floorGeo = new THREE.CircleGeometry(14.8, 96);
  const reflector = new Reflector(floorGeo, {
    clipBias: 0.003,
    textureWidth: reflRes,
    textureHeight: reflRes,
    multisample: 0, // Avoid MSAA resolve cost on integrated GPUs; shader blur softens cleanly
    shader: createSoftAsphaltReflectorShader(),
  });
  reflector.material.uniforms.tNoise.value = noiseTexture;
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = 0;
  reflector.renderOrder = 0;
  scene.add(reflector);

  // Tight contact shadow decal plane right above the reflective floor
  const defaultTires = [
    { x: -0.80, z: 1.45 },
    { x: 0.80, z: 1.45 },
    { x: -0.80, z: -1.33 },
    { x: 0.80, z: -1.33 },
  ];
  const shadowMat = new THREE.MeshBasicMaterial({
    map: createContactShadowTexture(defaultTires),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(9.0, 9.0), shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.002;
  shadowMesh.renderOrder = 1;
  scene.add(shadowMesh);

  // Dynamic additive headlight & taillight reflection pools on the stage floor
  const frontPoolMat = new THREE.MeshBasicMaterial({
    map: createLampPoolTexture(),
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const frontPool = new THREE.Mesh(new THREE.PlaneGeometry(12.0, 12.0), frontPoolMat);
  frontPool.rotation.x = -Math.PI / 2;
  frontPool.position.y = 0.003;
  frontPool.renderOrder = 1;
  scene.add(frontPool);

  const rearPoolMat = new THREE.MeshBasicMaterial({
    map: createRearLampPoolTexture(),
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const rearPool = new THREE.Mesh(new THREE.PlaneGeometry(12.0, 12.0), rearPoolMat);
  rearPool.rotation.x = -Math.PI / 2;
  rearPool.position.y = 0.003;
  rearPool.renderOrder = 1;
  scene.add(rearPool);

  // Exclude floor overlays from the mirrored reflection pass so only the car & cove reflect
  const baseBeforeRender = reflector.onBeforeRender;
  reflector.onBeforeRender = function (renderer, currentScene, camera, geometry, material, group) {
    const wasFront = frontPool.visible;
    const wasRear = rearPool.visible;
    shadowMesh.visible = false;
    frontPool.visible = false;
    rearPool.visible = false;
    baseBeforeRender.call(this, renderer, currentScene, camera, geometry, material, group);
    shadowMesh.visible = true;
    frontPool.visible = wasFront;
    rearPool.visible = wasRear;
  };

  // Expanded infinity cyclorama cove giving generous camera clearance at every chapter angle
  const profile = [];
  for (let i = 0; i <= 32; i++) {
    const a = (i * Math.PI) / 64;
    profile.push(new THREE.Vector2(10.5 + 4.5 * Math.sin(a), 4.5 - 4.5 * Math.cos(a)));
  }
  profile.push(new THREE.Vector2(15.0, 10.0), new THREE.Vector2(15.0, 22.0));
  const coveGeo = new THREE.LatheGeometry(profile, 128);
  const coveColors = new Float32Array(coveGeo.attributes.position.count * 3);
  const base = new THREE.Color(STAGE_BG_HEX);
  const horizon = new THREE.Color('#272d38');
  const bandColor = new THREE.Color();
  for (let i = 0; i < coveGeo.attributes.position.count; i++) {
    const y = coveGeo.attributes.position.getY(i);
    const band = Math.pow(Math.sin(Math.min(1, y / 6.2) * Math.PI), 2.1);
    bandColor.copy(base).lerp(horizon, band);
    coveColors[i * 3] = bandColor.r;
    coveColors[i * 3 + 1] = bandColor.g;
    coveColors[i * 3 + 2] = bandColor.b;
  }
  coveGeo.setAttribute('color', new THREE.BufferAttribute(coveColors, 3));
  const coveMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    toneMapped: false,
  });
  const cove = new THREE.Mesh(coveGeo, coveMat);
  scene.add(cove);

  function updateContactShadows(tires) {
    if (!tires || !tires.length) return;
    if (shadowMat.map) shadowMat.map.dispose();
    shadowMat.map = createContactShadowTexture(tires);
    shadowMat.needsUpdate = true;
  }

  function setLampPools(frontStrength, rearStrength) {
    frontPoolMat.opacity = Math.max(0, frontStrength);
    frontPool.visible = frontPoolMat.opacity > 0.005;
    rearPoolMat.opacity = Math.max(0, rearStrength);
    rearPool.visible = rearPoolMat.opacity > 0.005;
  }

  function setReflectionMood(roughness, reflectionMix) {
    reflector.material.uniforms.reflectionRoughness.value = THREE.MathUtils.clamp(roughness, 0, 1);
    reflector.material.uniforms.reflectionMix.value = THREE.MathUtils.clamp(reflectionMix, 0, 1.25);
  }

  function dispose() {
    reflector.dispose();
    floorGeo.dispose();
    noiseTexture.dispose();
    shadowMesh.geometry.dispose();
    if (shadowMat.map) shadowMat.map.dispose();
    shadowMat.dispose();
    frontPool.geometry.dispose();
    if (frontPoolMat.map) frontPoolMat.map.dispose();
    frontPoolMat.dispose();
    rearPool.geometry.dispose();
    if (rearPoolMat.map) rearPoolMat.map.dispose();
    rearPoolMat.dispose();
    coveGeo.dispose();
    coveMat.dispose();
  }

  return { updateContactShadows, setLampPools, setReflectionMood, dispose };
}
