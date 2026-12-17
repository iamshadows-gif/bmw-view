import './style.css';
import { CHAPTERS, getActiveChapterIndex } from './scene/chapters.js';
import { DEFAULT_FINISH_ID, PAINT_FINISHES, getPaintFinish } from './scene/materials.js';
import { initM4Scene } from './scene/m4Scene.js';
import { createSpecCounters } from './ui/counters.js';
import { createCursorController } from './ui/cursor.js';
import { createPreloader } from './ui/preloader.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothRamp = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

const callouts = CHAPTERS.map((chapter) => ({
  ...chapter,
  element: document.querySelector(chapter.selector),
})).filter((item) => item.element);

const anchors = [...document.querySelectorAll('.chapter-anchor')];
const progressOutput = document.querySelector('#progress');
const progressFill = document.querySelector('.scroll-progress i');
const chapterButtons = [...document.querySelectorAll('.chapter-btn')];
const brandLink = document.querySelector('.brand');
const drlToggle = document.querySelector('#toggle-drl');
const drlStateLabel = drlToggle?.querySelector('.drl-state');
const finishContainer = document.querySelector('.finish-swatches');
const finishReadout = document.querySelector('.finish-readout');

const specCounters = createSpecCounters(document.querySelectorAll('[data-count-to]'));
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// Build compact square paint finish chips
let activeFinishId = DEFAULT_FINISH_ID;
let readoutTimer = null;
const swatchButtons = [];

function showFinishReadout(text, autoHideMs = 0) {
  if (!finishReadout) return;
  if (readoutTimer !== null) {
    window.clearTimeout(readoutTimer);
    readoutTimer = null;
  }
  finishReadout.textContent = text;
  finishReadout.classList.add('is-visible');
  if (autoHideMs > 0) {
    readoutTimer = window.setTimeout(() => {
      finishReadout.classList.remove('is-visible');
      readoutTimer = null;
    }, autoHideMs);
  }
}

function hideFinishReadout() {
  if (!finishReadout || readoutTimer !== null) return;
  finishReadout.classList.remove('is-visible');
}

if (finishContainer) {
  finishContainer.textContent = '';
  for (const finish of PAINT_FINISHES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.dataset.finish = finish.id;
    btn.dataset.cursor = 'link';
    btn.dataset.cursorLabel = finish.name;
    btn.dataset.magnetic = '4';
    btn.style.setProperty('--swatch-bg', finish.swatch);
    btn.setAttribute('aria-label', `Paint finish: ${finish.name}`);
    btn.setAttribute('aria-pressed', String(finish.id === activeFinishId));
    btn.setAttribute('title', finish.name);
    if (finish.id === activeFinishId) btn.classList.add('is-active');
    btn.addEventListener('pointerenter', () => showFinishReadout(finish.name));
    btn.addEventListener('focus', () => showFinishReadout(finish.name));
    btn.addEventListener('pointerleave', hideFinishReadout);
    btn.addEventListener('blur', hideFinishReadout);
    finishContainer.appendChild(btn);
    swatchButtons.push(btn);
  }
}

// Keep semantic anchor positions aligned to exact chapter progress targets
function layoutAnchors() {
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  for (const anchor of anchors) {
    const idx = Number(anchor.dataset.chapter);
    const chapter = CHAPTERS[idx];
    if (!chapter) continue;
    anchor.style.top = `${chapter.anchor * maxScroll}px`;
  }
}

// Interruptible smooth scroll-to-anchor transition
let scrollAnimFrame = null;
function cancelScrollAnimation() {
  if (scrollAnimFrame !== null) {
    cancelAnimationFrame(scrollAnimFrame);
    scrollAnimFrame = null;
  }
}

function easeInOutQuart(t) {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

function scrollToChapter(index) {
  const chapter = CHAPTERS[clamp(index, 0, CHAPTERS.length - 1)];
  if (!chapter) return;
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const destination = Math.round(chapter.anchor * maxScroll);
  const startY = window.scrollY;
  const distance = destination - startY;

  cancelScrollAnimation();
  if (reducedMotion.matches || Math.abs(distance) < 2) {
    window.scrollTo(0, destination);
    return;
  }

  const duration = clamp(520 + Math.abs(distance) * 0.22, 620, 1320);
  const startTime = performance.now();

  function step(now) {
    const t = clamp((now - startTime) / duration, 0, 1);
    window.scrollTo(0, startY + distance * easeInOutQuart(t));
    if (t < 1) {
      scrollAnimFrame = requestAnimationFrame(step);
    } else {
      scrollAnimFrame = null;
    }
  }
  scrollAnimFrame = requestAnimationFrame(step);
}

let activeChapterIndex = -1;
function updateChapterNav(index) {
  if (index === activeChapterIndex) return;
  activeChapterIndex = index;
  for (let i = 0; i < chapterButtons.length; i++) {
    const isCurrent = i === index;
    const btn = chapterButtons[i];
    btn.classList.toggle('is-active', isCurrent);
    if (isCurrent) {
      btn.setAttribute('aria-current', 'step');
    } else {
      btn.removeAttribute('aria-current');
    }
  }
}

function handleSceneProgress(value) {
  const pct = (value * 100).toFixed(1).padStart(4, '0');
  if (progressOutput) progressOutput.textContent = `${pct}%`;
  if (progressFill) progressFill.style.transform = `scaleX(${value})`;

  for (let i = 0; i < callouts.length; i++) {
    const item = callouts[i];
    const fadeIn = item.start === 0 ? 1 : smoothRamp((value - item.start) / 0.055);
    const fadeOut = item.end === 1 ? 1 : smoothRamp((item.end - value) / 0.055);
    const opacity = Math.min(fadeIn, fadeOut);
    const isVisible = opacity >= 0.45;
    item.element.style.opacity = opacity.toFixed(4);
    const translateY = (1 - fadeIn) * 10 - (1 - fadeOut) * 10;
    item.element.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0)`;
    item.element.classList.toggle('is-active', isVisible);
    item.element.setAttribute('aria-hidden', opacity < 0.05 ? 'true' : 'false');

    // Chapter 03 (index 2): smooth telemetry counter sweep
    if (i === 2) specCounters.update(opacity);
  }

  updateChapterNav(getActiveChapterIndex(value));
}

const hashMatch = window.location.hash.match(/^#chapter-0([1-5])$/);
let pendingHashChapter = hashMatch ? Number(hashMatch[1]) - 1 : null;

let scene = null;
const preloader = createPreloader(document.querySelector('#preloader'), {
  onReveal() {
    if (pendingHashChapter !== null) {
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const anchor = CHAPTERS[pendingHashChapter].anchor;
      window.scrollTo(0, anchor * maxScroll);
      scene?.setScrollProgress(anchor, true);
      pendingHashChapter = null;
    }
    scene?.triggerIntroSettle();
  },
});

scene = initM4Scene(document.querySelector('#scene'), {
  modelUrl: `${import.meta.env.BASE_URL}models/bmw-m4.glb`,
  initialFinish: activeFinishId,
  initialLights: true,
  onProgress: handleSceneProgress,
  onLoadProgress(ratio, label) {
    preloader.setProgress(ratio, label);
  },
  onReady() {
    preloader.complete('Ready');
  },
});

const cursor = createCursorController();

function getScrollProgress() {
  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  return clamp(maxScroll > 0 ? window.scrollY / maxScroll : 0, 0, 1);
}

function syncScroll(immediate = false) {
  scene.setScrollProgress(getScrollProgress(), immediate);
}

// Cancel programmatic chapter scroll immediately when user takes manual control
const scrollKeys = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Space', 'Home', 'End']);
const onScroll = () => syncScroll(false);
const onResize = () => {
  scene.setViewport(window.innerWidth, window.innerHeight);
  layoutAnchors();
  syncScroll(false);
};
const onKeyDown = (event) => {
  if (scrollKeys.has(event.code)) cancelScrollAnimation();
};

window.addEventListener('wheel', cancelScrollAnimation, { passive: true });
window.addEventListener('touchstart', cancelScrollAnimation, { passive: true });
window.addEventListener('keydown', onKeyDown);
window.addEventListener('scroll', onScroll, { passive: true });
window.addEventListener('resize', onResize);

// Subtle pointer parallax + spring-back drag-to-peek orbit on the open 3D stage
let dragActive = false;
let dragStartX = 0;
let dragStartY = 0;

function onPointerMove(event) {
  if (event.pointerType === 'touch') return;
  const nx = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
  const ny = -((event.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
  scene.setPointer(nx, ny);

  if (dragActive) {
    const dx = (event.clientX - dragStartX) / Math.max(1, window.innerWidth);
    const dy = (event.clientY - dragStartY) / Math.max(1, window.innerHeight);
    scene.setOrbitDrag(-dx * 1.15, dy * 0.45, true);
  }
}

function onPointerDown(event) {
  if (event.button !== 0 || event.pointerType === 'touch') return;
  if (document.body.classList.contains('is-loading')) return;
  if (event.target instanceof Element && event.target.closest('a, button, .callout.is-active, .controls-dock, .chapter-nav, .preloader')) {
    return;
  }
  dragActive = true;
  dragStartX = event.clientX;
  dragStartY = event.clientY;
  document.body.classList.add('is-dragging');
  event.preventDefault();
}

function endOrbitDrag() {
  if (!dragActive) return;
  dragActive = false;
  document.body.classList.remove('is-dragging');
  scene.setOrbitDrag(0, 0, false);
}

function resetPointer() {
  endOrbitDrag();
  scene.setPointer(0, 0);
}

window.addEventListener('pointermove', onPointerMove, { passive: true });
window.addEventListener('pointerdown', onPointerDown);
window.addEventListener('pointerup', endOrbitDrag, { passive: true });
window.addEventListener('pointercancel', endOrbitDrag, { passive: true });
document.addEventListener('pointerleave', resetPointer);
window.addEventListener('blur', resetPointer);

// Brand logo scrolls smoothly to Chapter 01
brandLink?.addEventListener('click', (event) => {
  event.preventDefault();
  scrollToChapter(0);
});

// Top-right clickable chapter index (01–05)
for (const btn of chapterButtons) {
  btn.addEventListener('click', () => {
    scrollToChapter(Number(btn.dataset.chapter));
  });
}

// Compact rectangular DRL toggle
let lightsOn = true;
drlToggle?.addEventListener('click', () => {
  lightsOn = !lightsOn;
  drlToggle.setAttribute('aria-pressed', String(lightsOn));
  drlToggle.classList.toggle('is-off', !lightsOn);
  if (drlStateLabel) drlStateLabel.textContent = lightsOn ? 'on' : 'off';
  scene.setLightsEnabled(lightsOn);
});

// Compact square paint finish switcher
for (const btn of swatchButtons) {
  btn.addEventListener('click', () => {
    const id = btn.dataset.finish;
    if (!id || id === activeFinishId) return;
    activeFinishId = id;
    const finish = getPaintFinish(id);
    for (const other of swatchButtons) {
      const selected = other.dataset.finish === id;
      other.classList.toggle('is-active', selected);
      other.setAttribute('aria-pressed', String(selected));
    }
    showFinishReadout(finish.shortName, 1400);
    scene.setPaintFinish(id);
  });
}

// Initialize layout, deep-link hash (if any), and initial scroll sync
layoutAnchors();
const initialProgress = pendingHashChapter !== null ? CHAPTERS[pendingHashChapter].anchor : getScrollProgress();
scene.setScrollProgress(initialProgress, true);
handleSceneProgress(initialProgress);

window.addEventListener('beforeunload', () => {
  cancelScrollAnimation();
  if (readoutTimer !== null) window.clearTimeout(readoutTimer);
  window.removeEventListener('wheel', cancelScrollAnimation);
  window.removeEventListener('touchstart', cancelScrollAnimation);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerdown', onPointerDown);
  window.removeEventListener('pointerup', endOrbitDrag);
  window.removeEventListener('pointercancel', endOrbitDrag);
  document.removeEventListener('pointerleave', resetPointer);
  window.removeEventListener('blur', resetPointer);
  cursor.destroy();
  specCounters.dispose();
  preloader.destroy();
  scene.dispose();
});
