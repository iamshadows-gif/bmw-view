import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export async function loadCarModel(url) {
  const draco = new DRACOLoader();
  draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  try { return (await loader.loadAsync(url)).scene; } finally { draco.dispose(); }
}

function makeFallback(paint) {
  const car = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({color: 0x111315, roughness: .4, metalness: .5});
  const glass = new THREE.MeshPhysicalMaterial({color: 0x17191c, roughness: .18, metalness: .3});
  const wheel = new THREE.MeshStandardMaterial({color: 0x161719, roughness: .65});
  const silver = new THREE.MeshStandardMaterial({color: 0x8b9290, metalness: .9, roughness: .25});
  const box = (w,h,d,x,y,z,mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat); m.position.set(x,y,z); car.add(m); return m; };
  box(1.85,.5,4.25,0,.62,0,paint);
  box(1.65,.42,2.05,0,1.05,-.3,paint);
  box(1.57,.25,1.75,0,1.12,-.25,glass);
  box(1.64,.13,1.8,0,1.32,-.25,paint);
  box(.95,.37,.05,0,.64,2.14,dark);
  for (const x of [-.57,.57]) { box(.46,.1,.06,x,.86,2.15,new THREE.MeshBasicMaterial({color:0xd9efff})); box(.43,.08,.06,x,.84,-2.15,new THREE.MeshBasicMaterial({color:0x9d1f19})); }
  for (const x of [-.95,.95]) for (const z of [-1.35,1.35]) {
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(.37,.37,.25,32),wheel); tire.rotation.z=Math.PI/2; tire.position.set(x,.37,z); car.add(tire);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(.23,.23,.26,24),silver); rim.rotation.z=Math.PI/2; rim.position.copy(tire.position); car.add(rim);
  }
  return car;
}

function prepareCar(model, paint, lamps) {
  // Use transformed vertices. Rotated local bounding boxes extend well below the tread.
  const body = new THREE.Box3().setFromObject(model, true);
  const tires = new THREE.Box3();
  const axles = [];
  const oldPaint = new Set();
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const material = mesh.material;
    if (material.name === 'sidetyre') {
      const box = new THREE.Box3().setFromObject(mesh, true);
      tires.union(box);
      axles.push(box.getCenter(new THREE.Vector3()).z);
    }
    if (/paint/i.test(material.name)) {
      oldPaint.add(material);
      mesh.material = paint;
    }
    if (material.name === 'emit') {
      material.emissive.set('#d0eaff');
      material.emissiveIntensity = 10;
      material.transparent = false;
    }
    if (material.name === 'red_glass' || material.name === 'wmit_red') {
      material.emissive.set('#ff1018');
      material.emissiveIntensity = 2.6;
    }
  });
  for (const material of oldPaint) material.dispose();
  const scale = 4.79 / (body.max.z - body.min.z);
  const center = body.getCenter(new THREE.Vector3());
  const ground = tires.isEmpty() ? body.min.y : tires.min.y;
  const car = new THREE.Group();
  car.add(model);
  car.scale.setScalar(scale);
  car.position.set(-center.x * scale, -ground * scale - .003, -center.z * scale);

  // Follow the outer surface of the tinted headlamp lenses in the GLB's local units.
  const led = new THREE.MeshBasicMaterial({color:0xeaf7ff,toneMapped:false});
  for (const sign of [-1, 1]) {
    for (const path of [
      [[1.4,1.86,6.77],[1.51,1.755,6.731],[1.8,1.77,6.58],[1.91,1.963,6.47]],
      [[1.99,1.86,6.466],[2.07,1.79,6.423],[2.32,1.814,6.24],[2.444,2.03,6.035]]
    ]) {
      const line = new THREE.CatmullRomCurve3(path.map(([x,y,z]) => new THREE.Vector3(sign*x,y,z)));
      car.add(new THREE.Mesh(new THREE.TubeGeometry(line,24,.025,8,false),led));
    }
    for (const [x,y,z,width,height] of [
      [1.72,1.81,6.67,1.7,1.04], [2.24,1.87,6.34,1.42,.88],
      [1.55,2.52,-6.84,2.9,1.1], [2.2,2.44,-6.63,1.7,1.2]
    ]) {
      const front = z > 0;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: lamps.texture, color: front ? 0xbddfff : 0xff1520,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
      }));
      halo.position.set(sign*x,y,z);
      halo.renderOrder = 2;
      halo.scale.set(width,height,1);
      car.add(halo);
      lamps.sprites.push(halo);
    }
  }
  return { car, axles: axles.map(z => (z-center.z)*scale) };
}

function studio(renderer) {
  const room = new RoomEnvironment();
  for (const object of room.children) {
    if (object.isPointLight) object.intensity = 100;
    if (object.material?.isMeshBasicMaterial) object.material.color.multiplyScalar(.12);
  }
  // Long sources create continuous highlights along the shoulder, roof and sill.
  for (const sign of [-1,1]) {
    for (const [x,y,width,height,length,intensity] of [
      [2.3,4.3,1,.04,10,5], [5,1.5,.04,.65,11,2.4]
    ]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(width,height,length),
        new THREE.MeshBasicMaterial({color: new THREE.Color(0xe1ebff).multiplyScalar(intensity)}));
      strip.position.set(sign*x,y,0);
      room.add(strip);
    }
  }
  const generator = new THREE.PMREMGenerator(renderer);
  const environment = generator.fromScene(room,.02);
  room.dispose();
  generator.dispose();
  return environment;
}

function radialTexture(size, draw) {
  const surface = document.createElement('canvas');
  surface.width = surface.height = size;
  const ctx = surface.getContext('2d');
  ctx.translate(size/2,size/2);
  ctx.scale(size/2,size/2);
  function patch(x,z,w,h,stops) {
    ctx.save();
    ctx.translate(x,z);
    ctx.scale(w,h);
    const g = ctx.createRadialGradient(0,0,0,0,0,1);
    for (const [stop,color] of stops) g.addColorStop(stop,color);
    ctx.fillStyle=g;
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
  }
  draw(ctx,patch);
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function floorMap(axles) {
  // Bake the pools of light in floor coordinates so shadows stay fixed throughout the orbit.
  return radialTexture(1024, (ctx,patch) => {
    ctx.scale(.125,.125);
    ctx.fillStyle = '#0b0c0e';
    ctx.fillRect(-8,-8,16,16);
    patch(0,0,7,7,[[0,'#606673'],[.46,'#393e48'],[1,'#0b0c0e']]);
    for (const sign of [-1,1]) {
      patch(sign*.84,3.05,.81,1.7,[[0,'#d7ebff70'],[1,'#b4d6ff00']]);
      patch(sign*.65,-2.68,.6,1.2,[[0,'#ff1a293d'],[1,'#ff1a2900']]);
    }
    patch(0,0,1.53,3.23,[[0,'#000'],[.55,'#000000fc'],[.8,'#000000ad'],[1,'#00000000']]);
    for (const z of axles) for (const x of [-.85,.85]) {
      patch(x,z,.46,.64,[[0,'#000'],[.33,'#000000ef'],[1,'#00000000']]);
      patch(x,z,.24,.21,[[0,'#000'],[.6,'#000'],[1,'#00000000']]);
    }
  });
}

function makeStage(scene) {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16,16),
    new THREE.MeshBasicMaterial({map:floorMap([-1.35,1.35]),toneMapped:false}));
  floor.rotation.x = -Math.PI/2;
  scene.add(floor);
  const profile = [];
  for (let i=0;i<=32;i++) {
    const a=i*Math.PI/64;
    profile.push(new THREE.Vector2(7+3*Math.sin(a),3-3*Math.cos(a)));
  }
  profile.push(new THREE.Vector2(10,6),new THREE.Vector2(10,16));
  const geometry = new THREE.LatheGeometry(profile,128);
  const colors = [];
  const base = new THREE.Color('#0B0C0E');
  const edge = new THREE.Color('#424853');
  for (let i=0;i<geometry.attributes.position.count;i++) {
    const y=geometry.attributes.position.getY(i);
    const color=base.clone().lerp(edge,Math.sin(Math.min(1,y/4.5)*Math.PI)**2);
    colors.push(color.r,color.g,color.b);
  }
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  scene.add(new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.BackSide,toneMapped:false})));
  return floor;
}
export function initM4Scene(canvas, options = {}) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias:true});
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0B0C0E');
  const camera = new THREE.PerspectiveCamera(36,1,.1,100);
  const environment = studio(renderer);
  scene.environment = environment.texture;
  scene.add(new THREE.HemisphereLight(0xe6eeff,0x49474a,1.7));
  const key = new THREE.DirectionalLight(0xffffff,1.8);
  key.position.set(4,8,4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xdbe6ff,2);
  rim.position.set(-4,5,-5);
  scene.add(rim);
  const paint = new THREE.MeshPhysicalMaterial({
    color:'#07080a',metalness:.78,roughness:.23,clearcoat:1,clearcoatRoughness:.11
  });
  const floor = makeStage(scene);
  const lamps = {
    sprites: [],
    texture: radialTexture(128, (_,patch) => patch(0,0,1,1,
      [[0,'#ffffffff'],[.18,'#ffffff99'],[.45,'#ffffff36'],[1,'#ffffff00']]))
  };
  const fallback = makeFallback(paint);
  scene.add(fallback);
  let disposed=false, dirty=true, frame;
  loadCarModel(options.modelUrl || '/models/bmw-m4.glb').then(model => {
    if (disposed) return disposeObject(model);
    const { car, axles } = prepareCar(model,paint,lamps);
    if (axles.length) {
      floor.material.map.dispose();
      floor.material.map = floorMap(axles);
    }
    scene.remove(fallback);
    disposeObject(fallback,paint);
    scene.add(car);
    dirty=true;
  }).catch(error => console.warn('Using the studio coupe fallback',error));

  const curve = points => new THREE.CatmullRomCurve3(
    points.map(p=>new THREE.Vector3(...p)),false,'centripetal');
  // Follow one uninterrupted arc, pulling back as the long side enters frame.
  const cameraCurve=curve([
    [4.65,1.45,5.55],[2.35,1.15,5.92],[0,.92,5.8],[-2.5,1.05,6.04],
    [-5.42,1.36,4.85],[-7.1,1.5,2.55],[-7.65,1.46,0],[-7.05,1.32,-2.65],
    [-5.32,1.18,-4.86],[-2.52,1,-5.98],[0,.96,-5.96],[2.62,1.53,-6.18],[4.95,2.36,-5.7]
  ]);
  const lookCurve=curve([[0,.66,.47],[0,.65,.27],[0,.65,0],[0,.65,-.29],[0,.67,-.42],[0,.7,-.46]]);
  const position=new THREE.Vector3(), look=new THREE.Vector3();
  const clock=new THREE.Clock();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let target=0, smooth=0, roll=0;
  function animate() {
    if (disposed) return;
    frame=requestAnimationFrame(animate);
    const delta=Math.min(clock.getDelta(),.05);
    if (!dirty && target===smooth && roll===0 && camera.fov===36) return;
    dirty=false;
    smooth += (target-smooth)*(1-Math.exp(-3.8*delta));
    if (reduced.matches || Math.abs(target-smooth)<.00001) smooth=target;
    const velocity=target-smooth;
    cameraCurve.getPointAt(smooth,position);
    lookCurve.getPointAt(smooth,look);
    camera.position.copy(position);
    camera.lookAt(look);
    roll += (THREE.MathUtils.clamp(-velocity*.05,-.009,.009)-roll)*(1-Math.exp(-6*delta));
    if (reduced.matches || Math.abs(roll)<.00001) roll=0;
    camera.rotateZ(roll);
    const desired=36+5*Math.min(Math.abs(velocity)*1.6,1);
    let nextFov=camera.fov+(desired-camera.fov)*(1-Math.exp(-5*delta));
    if (reduced.matches || (target===smooth && nextFov<36.15)) nextFov=36;
    if (Math.abs(nextFov-camera.fov)>.01) {
      camera.fov=nextFov;
      camera.updateProjectionMatrix();
    }
    for (let i=0;i<lamps.sprites.length;i++) {
      const sprite=lamps.sprites[i];
      const facing=(sprite.position.z>0?1:-1)*position.z;
      const side = Math.sign(sprite.position.x)*position.x;
      sprite.material.opacity=THREE.MathUtils.smoothstep(facing,2,5.2)*
        THREE.MathUtils.smoothstep(side,-5.5,-1)*(sprite.position.z>0?1:.78);
    }
    options.onProgress?.(smooth);
    renderer.render(scene,camera);
  }
  function setViewport(width,height) {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
    renderer.setSize(width,height,false);
    const compact=width<=700 || width/height<1.15;
    camera.zoom=Math.min(1.25,width/height/(compact?1.32:1.60));
    camera.setViewOffset(width,height,compact?0:-width*.07,compact?height*.15:0,width,height);
    dirty=true;
  }
  setViewport(innerWidth,innerHeight);
  animate();
  return {
    setScrollProgress(value){target=THREE.MathUtils.clamp(value,0,1);},
    setViewport,
    dispose(){
      disposed=true;
      cancelAnimationFrame(frame);
      disposeObject(scene);
      lamps.texture.dispose();
      environment.dispose();
      renderer.dispose();
    }
  };
}

function disposeObject(root, shared) {
  const resources = new Set();
  root.traverse(o=>{
    if (o.geometry && !o.isSprite) resources.add(o.geometry);
    if (!o.material) return;
    for (const m of Array.isArray(o.material)?o.material:[o.material]) {
      if (m===shared) continue;
      resources.add(m);
      for (const item of Object.values(m)) if (item?.isTexture) resources.add(item);
    }
  });
  for (const resource of resources) resource.dispose();
}
