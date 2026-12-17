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
  const glass = new THREE.MeshPhysicalMaterial({color: 0x202a2b, roughness: .18, metalness: .3});
  const wheel = new THREE.MeshStandardMaterial({color: 0x161719, roughness: .65});
  const silver = new THREE.MeshStandardMaterial({color: 0x8b9290, metalness: .9, roughness: .25});
  const box = (w,h,d,x,y,z,mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat); m.position.set(x,y,z); car.add(m); return m; };
  box(1.85,.5,4.25,0,.62,0,paint);
  box(1.65,.42,2.05,0,1.05,-.3,paint);
  box(1.57,.25,1.75,0,1.12,-.25,glass);
  box(1.64,.13,1.8,0,1.32,-.25,paint);
  box(.95,.37,.05,0,.64,2.14,dark);
  for (const x of [-.57,.57]) { box(.46,.1,.06,x,.86,2.15,silver); box(.43,.08,.06,x,.84,-2.15,new THREE.MeshBasicMaterial({color:0x9d1f19})); }
  for (const x of [-.95,.95]) for (const z of [-1.35,1.35]) {
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(.37,.37,.25,32),wheel); tire.rotation.z=Math.PI/2; tire.position.set(x,.37,z); car.add(tire);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(.23,.23,.26,24),silver); rim.rotation.z=Math.PI/2; rim.position.copy(tire.position); car.add(rim);
  }
  return car;
}

export function initM4Scene(canvas, options = {}) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias:true});
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#0B0C0E');
  const camera = new THREE.PerspectiveCamera(36,1,.1,100);
  const room = new RoomEnvironment();
  const softboxMaterial = new THREE.MeshBasicMaterial({color:0xffffff});
  for (const x of [-3,3]) { const strip = new THREE.Mesh(new THREE.BoxGeometry(1, .12, 10),softboxMaterial); strip.position.set(x,6,0); room.add(strip); }
  const pmrem = new THREE.PMREMGenerator(renderer); const environment = pmrem.fromScene(room,.04); scene.environment = environment.texture; room.dispose(); pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xe4eef0,0x202321,1.5));
  const key = new THREE.DirectionalLight(0xffffff,3); key.position.set(3,8,5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xb7c9c3,2.5); rim.position.set(-5,4,-5); scene.add(rim);
  const paint = new THREE.MeshPhysicalMaterial({color:'#113C32',metalness:.78,roughness:.22,clearcoat:1,clearcoatRoughness:.06});
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshStandardMaterial({color:'#0B0C0E',roughness:.34,metalness:.15,envMapIntensity:.08})); floor.rotation.x=-Math.PI/2; floor.position.y=-.015; scene.add(floor);
  // A broad curved wall meets the floor beyond the camera path.
  const backdrop = new THREE.Mesh(new THREE.CylinderGeometry(35,35,30,64,1,true,0,Math.PI),new THREE.MeshStandardMaterial({color:'#0B0C0E',side:THREE.BackSide,roughness:1})); backdrop.position.y=14; scene.add(backdrop);
  const shadowCanvas = document.createElement('canvas'); shadowCanvas.width=128; shadowCanvas.height=128;
  const ctx=shadowCanvas.getContext('2d'); const gradient=ctx.createRadialGradient(64,64,5,64,64,64); gradient.addColorStop(0,'rgba(0,0,0,.65)'); gradient.addColorStop(1,'rgba(0,0,0,0)'); ctx.fillStyle=gradient; ctx.fillRect(0,0,128,128);
  const shadowTexture=new THREE.CanvasTexture(shadowCanvas); const shadow=new THREE.Mesh(new THREE.PlaneGeometry(3.3,5.6),new THREE.MeshBasicMaterial({map:shadowTexture,transparent:true,depthWrite:false})); shadow.rotation.x=-Math.PI/2; shadow.position.y=.005; scene.add(shadow);
  const fallback=makeFallback(paint); scene.add(fallback);
  let disposed=false; let loadedModel;
  loadCarModel(options.modelUrl || '/models/bmw-m4.glb').then(model => {
    if(disposed) { disposeObject(model); return; }
    const bounds=new THREE.Box3().setFromObject(model); const size=bounds.getSize(new THREE.Vector3()); const center=bounds.getCenter(new THREE.Vector3());
    const scale=4.4/Math.max(size.x,size.y,size.z); model.scale.setScalar(scale); model.position.set(-center.x*scale,-bounds.min.y*scale,-center.z*scale);
    model.traverse(o=>{ if(o.isMesh) { const mats=Array.isArray(o.material)?o.material:[o.material]; mats.forEach(m=>{ if((m.name||'').toLowerCase().includes('paint')) { m.color.set('#113C32'); m.metalness=.78; m.roughness=.22; if('clearcoat' in m) {m.clearcoat=1; m.clearcoatRoughness=.06;} } }); } });
    scene.remove(fallback); disposeObject(fallback,paint); loadedModel=model; scene.add(model);
  }).catch(()=>{});
  const curve = points => new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)),false,'centripetal');
  const cameraCurve=curve([[4.8,1.32,5.4],[1.6,.72,4.9],[5.6,1.02,.35],[3.9,1.12,-4.85],[0,.82,-5.2],[-3.8,2.35,-4.4]]);
  const lookCurve=curve([[0,.68,.9],[0,.58,1.95],[0,.66,0],[0,.62,-1.45],[0,.48,-2.05],[0,.72,-.2]]);
  const position=new THREE.Vector3(), look=new THREE.Vector3(); const clock=new THREE.Clock();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'); let target=0, smooth=0, frame;
  function animate() {
    if(disposed)return; frame=requestAnimationFrame(animate);
    const delta=Math.min(clock.getDelta(),.05); smooth=reduced.matches?target:smooth+(target-smooth)*(1-Math.exp(-3.8*delta));
    const velocity=target-smooth; cameraCurve.getPointAt(smooth,position); lookCurve.getPointAt(smooth,look); camera.position.copy(position); camera.lookAt(look);
    camera.rotateZ(reduced.matches?0:THREE.MathUtils.clamp(-velocity*.12,-.028,.028));
    const desired=reduced.matches?36:36+5*Math.min(Math.abs(velocity)*5,1); const nextFov=camera.fov+(desired-camera.fov)*(1-Math.exp(-4*delta));
    if(Math.abs(nextFov-camera.fov)>.01){camera.fov=nextFov;camera.updateProjectionMatrix();}
    options.onProgress?.(smooth); renderer.render(scene,camera);
  }
  function setViewport(width,height) {renderer.setPixelRatio(Math.min(window.devicePixelRatio,2)); renderer.setSize(width,height,false); camera.aspect=width/height; camera.updateProjectionMatrix();}
  setViewport(innerWidth,innerHeight); animate();
  return {setScrollProgress(value){target=THREE.MathUtils.clamp(value,0,1);},setViewport,dispose(){disposed=true;cancelAnimationFrame(frame);scene.remove(loadedModel||fallback);disposeObject(loadedModel||fallback);floor.geometry.dispose();floor.material.dispose();backdrop.geometry.dispose();backdrop.material.dispose();shadow.geometry.dispose();shadow.material.dispose();shadowTexture.dispose();environment.dispose();renderer.dispose();}};
}
function disposeObject(root, shared) { root.traverse(o=>{ if(o.geometry)o.geometry.dispose(); if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{if(m!==shared)m.dispose();}); }); }

