import './style.css';
import { initM4Scene } from './scene/m4Scene.js';

const callouts=[...document.querySelectorAll('.callout')].map(element=>({element,start:Number(element.dataset.start),end:Number(element.dataset.end)}));
const progress=document.querySelector('#progress');
const line=document.querySelector('.rail-line i');
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const ramp=t=>{const x=clamp(t,0,1);return x*x*(3-2*x);};
const scene=initM4Scene(document.querySelector('#scene'),{modelUrl:`${import.meta.env.BASE_URL}models/bmw-m4.glb`,onProgress(value){
  progress.textContent=`${(value*100).toFixed(1).padStart(4,'0')}%`;
  line.style.transform=`scaleY(${value})`;
  for(const item of callouts){
    const fadeIn=item.start===0?1:ramp((value-item.start)/.055);
    const fadeOut=item.end===1?1:ramp((item.end-value)/.055);
    const opacity=Math.min(fadeIn,fadeOut);
    item.element.style.opacity=opacity;
    item.element.style.transform=`translate3d(0, ${(1-fadeIn)*24-(1-fadeOut)*16}px, 0)`;
  }
}});
function scroll(){const maxScroll=document.documentElement.scrollHeight-window.innerHeight;scene.setScrollProgress(clamp(maxScroll>0?window.scrollY/maxScroll:0,0,1));}
window.addEventListener('scroll',scroll,{passive:true});
window.addEventListener('resize',()=>{scene.setViewport(innerWidth,innerHeight);scroll();});
scroll();

