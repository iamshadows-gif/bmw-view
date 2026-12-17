import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import './style.css';

const host = document.querySelector('#webgl');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#08090b');
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, .01, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; host.appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xc8d8ff, 0x101116, 2.1));
const key = new THREE.DirectionalLight(0xffffff, 3.2); key.position.set(-4, 8, 6); scene.add(key);
const rim = new THREE.DirectionalLight(0x8ea9ff, 3.5); rim.position.set(4, 3, -7); scene.add(rim);
const fill = new THREE.PointLight(0xadbfff, 80, 40); fill.position.set(-8, 2, -1); scene.add(fill);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(200,200), new THREE.MeshStandardMaterial({color:0x08090b, roughness:.78, metalness:.1})); ground.rotation.x=-Math.PI/2; ground.position.y=-100; scene.add(ground);
const vehicle = new THREE.Group(); scene.add(vehicle);
let parts=[]; let modelCenter=new THREE.Vector3(); let modelScale=1; let scrollTarget=0, scrollCurrent=0, pointerX=0, pointerY=0;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)); const smooth=t=>t*t*(3-2*t);
function onScroll(){const max=document.documentElement.scrollHeight-innerHeight; scrollTarget=max>0?clamp(scrollY/max,0,1):0; document.querySelector('#progress i').style.transform=`scaleX(${scrollTarget})`;}
addEventListener('scroll',onScroll,{passive:true}); onScroll();
addEventListener('pointermove',e=>{pointerX=(e.clientX/innerWidth-.5); pointerY=(e.clientY/innerHeight-.5);},{passive:true});
function setPaint(root){root.traverse(o=>{if(!o.isMesh)return; const mats=Array.isArray(o.material)?o.material:[o.material]; for(const m of mats){const n=(m?.name||'').toLowerCase(); if(n.includes('painttnr')){m.color.set('#08090b');m.metalness=.92;m.roughness=.19;m.clearcoat=1;m.clearcoatRoughness=.08;m.needsUpdate=true;}}});}
function prepModel(root){
 setPaint(root); root.updateMatrixWorld(true);
 const bounds=new THREE.Box3().setFromObject(root); modelCenter.copy(bounds.getCenter(new THREE.Vector3())); const size=bounds.getSize(new THREE.Vector3()); modelScale=4.65/Math.max(size.x,size.y,size.z); root.scale.setScalar(modelScale); root.position.multiplyScalar(-modelScale); root.position.x-=modelCenter.x*modelScale;root.position.y-=modelCenter.y*modelScale;root.position.z-=modelCenter.z*modelScale;
 // Animate top-level assemblies only, preserving their original local transforms. Parts already grouped in the source hierarchy stay together.
 const assemblyContainer=root.getObjectByName('GLTF_SceneRootNode_2') || root;
 const assemblyRoots=assemblyContainer.children.slice();
 assemblyRoots.forEach((obj,index)=>{
   obj.updateMatrix(); const origin=obj.position.clone(); const box=new THREE.Box3().setFromObject(obj); const center=box.getCenter(new THREE.Vector3());
   const radial=new THREE.Vector3(center.x-modelCenter.x,center.y-modelCenter.y,center.z-modelCenter.z);
   if(radial.length()<.03) radial.set((index%2?1:-1)*.15,.4,(index%3-1)*.2);
   radial.normalize();
   const name=(obj.name||'').toLowerCase(); let axisBias=new THREE.Vector3();
   if(name.includes('hood'))axisBias.set(0,1,0);
   if(name.includes('wing'))axisBias.set(0,.8,-.5);
   const direction=radial.add(axisBias).normalize();
   parts.push({obj,origin,baseRotation:obj.rotation.clone(),offset:direction.multiplyScalar((1.1+(index%5)*.32)/modelScale),rotation: new THREE.Vector3(direction.z*.025,-direction.x*.018, direction.x*.018)});
 });
 // Camera and vehicle orientation
 vehicle.rotation.y=-.48;
 const fit=Math.max(size.x,size.y,size.z)*modelScale; camera.position.set(fit*1.32,fit*.74,fit*2.06); camera.lookAt(0,0,0); camera.fov=innerWidth<720?37:32; camera.updateProjectionMatrix();
 document.querySelector('#loading').classList.add('done');
}
new GLTFLoader().load('/source/BMW.glb',g=>{vehicle.add(g.scene);prepModel(g.scene);},e=>{if(e.total)document.querySelector('#loading span').textContent=`Loading the machine ${Math.round(e.loaded/e.total*100)}%`;},()=>{document.querySelector('#loading').classList.add('done');console.error('BMW model failed to load.');});
function resize(){camera.aspect=innerWidth/innerHeight;camera.fov=innerWidth<720?38:32;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,2));}
addEventListener('resize',resize);
const clock=new THREE.Clock();
function animate(){requestAnimationFrame(animate);scrollCurrent+=(scrollTarget-scrollCurrent)*.075;const t=smooth(scrollCurrent); for(const p of parts){p.obj.position.copy(p.origin).addScaledVector(p.offset,t);p.obj.rotation.set(p.baseRotation.x+p.rotation.x*t,p.baseRotation.y+p.rotation.y*t,p.baseRotation.z+p.rotation.z*t);} vehicle.rotation.y=-.48+pointerX*.12; vehicle.rotation.x=pointerY*.035; renderer.render(scene,camera);}
animate();
