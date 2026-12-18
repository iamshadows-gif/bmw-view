import './style.css';
import { CHAPTERS, getActiveChapterIndex } from './scene/chapters.js';
import { DEFAULT_FINISH_ID, PAINT_FINISHES, getPaintFinish } from './scene/materials.js';
import { initM4Scene } from './scene/m4Scene.js';
import { createSpecCounters } from './ui/counters.js';
import { createCursorController } from './ui/cursor.js';
import { createPreloader } from './ui/preloader.js';
import { createTitleLockup } from './ui/titleLockup.js';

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
const chapterNav = document.querySelector('.chapter-nav');
const titleLockupLink = document.querySelector('.title-lockup__link');
const studioDock = document.querySelector('#studio-dock');
const studioPanels = [...document.querySelectorAll('.studio-dock__camera, .studio-dock__lighting, .studio-dock__actions')];
const studioButtons = [...document.querySelectorAll('.studio-chip, .studio-action')];
const cameraPresetButtons = [...document.querySelectorAll('[data-camera-preset]')];
const lightingMoodButtons = [...document.querySelectorAll('[data-lighting-mood]')];
const revButton = document.querySelector('#rev-s58');
const replayButton = document.querySelector('#replay-film');
const drlToggle = document.querySelector('#toggle-drl');
const drlStateLabel = drlToggle?.querySelector('.drl-state');
const tailToggle = document.querySelector('#toggle-taillights');
const tailStateLabel = tailToggle?.querySelector('.drl-state');
const finishContainer = document.querySelector('.finish-swatches');
const finishReadout = document.querySelector('.finish-readout');

const specCounters = createSpecCounters(document.querySelectorAll('[data-count-to]'));
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let studioMode = 'film';
let studioExitPending = false;
let restoreFilmFocusOnExit = false;
let edgeWheelDistance = 0;
let edgeWheelTimer = null;
let bottomDwellTimer = null;
let lastDownWheelAt = 0;
let touchStartY = null;
let touchStartedAtBottom = false;
let touchBottomSince = null;
const EDGE_WHEEL_THRESHOLD = 42;
const EDGE_WHEEL_RESET_MS = 240;
const BOTTOM_RELEASE_DWELL_MS = 720;
const studioAbortController = new AbortController();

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
  if (studioMode !== 'film') return;
  clearEdgeWheel();
  clearBottomDwell();
  lastDownWheelAt = 0;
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

function setPressedSelection(buttons, dataKey, value) {
  for (const button of buttons) {
    const selected = value !== null && button.dataset[dataKey] === value;
    button.classList.toggle('is-active', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}

function setStudioInterface(mode, exiting = false) {
  const activeElement = document.activeElement;
  const chapterHadFocus = Boolean(chapterNav?.contains(activeElement));
  const dockHadFocus = Boolean(studioDock?.contains(activeElement));
  studioMode = mode;
  studioExitPending = exiting;
  const active = mode === 'studio';
  if (active && exiting && dockHadFocus) restoreFilmFocusOnExit = true;
  document.body.classList.toggle('is-studio', active);
  document.documentElement.classList.toggle('is-studio', active);

  if (studioDock) {
    // The utility strip remains available in film mode; only Studio panels are inert.
    studioDock.removeAttribute('aria-hidden');
    studioDock.inert = false;
    studioDock.classList.toggle('is-exiting', exiting);
  }
  for (const panel of studioPanels) {
    const unavailable = !active || exiting;
    panel.inert = unavailable;
    panel.setAttribute('aria-hidden', String(unavailable));
  }
  for (const button of studioButtons) button.disabled = !active || exiting;

  if (chapterNav) {
    chapterNav.inert = active;
    if (active) chapterNav.setAttribute('aria-hidden', 'true');
    else chapterNav.removeAttribute('aria-hidden');
  }

  if (active) {
    for (const item of callouts) {
      item.element.classList.remove('is-active');
      item.element.setAttribute('aria-hidden', 'true');
    }
    if (!exiting && chapterHadFocus) cameraPresetButtons[0]?.focus({ preventScroll: true });
  } else if (dockHadFocus || restoreFilmFocusOnExit) {
    restoreFilmFocusOnExit = false;
    chapterButtons[0]?.focus({ preventScroll: true });
  }
}

function enterStudioMode() {
  if (studioMode !== 'film') return;
  cancelScrollAnimation();
  clearEdgeWheel();
  clearBottomDwell();
  lastDownWheelAt = 0;
  touchStartY = null;
  touchStartedAtBottom = false;
  touchBottomSince = null;
  setStudioInterface('studio');
  setPressedSelection(lightingMoodButtons, 'lightingMood', 'midnight');
  scene?.enterStudio();
}

function beginStudioExit() {
  if (studioMode !== 'studio' || studioExitPending) return;
  cancelScrollAnimation();
  setStudioInterface('studio', true);
  scene?.exitStudio();
}

function completeStudioExit() {
  if (studioMode !== 'studio') return;
  cancelScrollAnimation();
  setStudioInterface('film');
  setPressedSelection(cameraPresetButtons, 'cameraPreset', null);
  setPressedSelection(lightingMoodButtons, 'lightingMood', 'midnight');
  window.scrollTo(0, 0);
  scene?.setScrollProgress(0, true);
  handleSceneProgress(0);
}

function handleSceneProgress(value) {
  if (studioMode === 'studio') return;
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
  onCameraPresetSelected(presetId) {
    setPressedSelection(cameraPresetButtons, 'cameraPreset', presetId);
  },
  onCameraPresetCancelled() {
    setPressedSelection(cameraPresetButtons, 'cameraPreset', null);
  },
  onStudioExitComplete() {
    completeStudioExit();
  },
  onReady() {
    preloader.complete('Ready');
  },
});

const titleLockup = createTitleLockup(titleLockupLink, {
  onHoverChange(value) {
    scene.setTitleHover(value);
  },
});
const cursor = createCursorController();

function getScrollProgress() {
  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  return clamp(maxScroll > 0 ? window.scrollY / maxScroll : 0, 0, 1);
}

function syncScroll(immediate = false) {
  if (studioMode !== 'film') return;
  scene.setScrollProgress(getScrollProgress(), immediate);
}

// Cancel programmatic chapter scroll immediately when user takes manual control
const scrollKeys = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Space', 'Home', 'End']);
const onScroll = () => {
  syncScroll(false);
  if (studioMode === 'film' && touchStartY !== null) {
    if (isAtScrollEnd()) touchBottomSince ??= performance.now();
    else touchBottomSince = null;
  }
  if (studioMode !== 'film' || !isAtScrollEnd()) {
    clearBottomDwell();
    return;
  }
  if (lastDownWheelAt && performance.now() - lastDownWheelAt < 320) scheduleBottomDwell();
};
const onResize = () => {
  scene.setViewport(window.innerWidth, window.innerHeight);
  layoutAnchors();
  syncScroll(false);
};
const onKeyDown = (event) => {
  if (bottomDwellTimer !== null) clearBottomDwell();
  if (scrollKeys.has(event.code)) cancelScrollAnimation();
};

function isAtScrollEnd() {
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  return maxScroll <= 1 || (getScrollProgress() >= 0.998 && maxScroll - window.scrollY <= 6);
}

function clearEdgeWheel() {
  edgeWheelDistance = 0;
  if (edgeWheelTimer !== null) {
    window.clearTimeout(edgeWheelTimer);
    edgeWheelTimer = null;
  }
}

function clearBottomDwell() {
  if (bottomDwellTimer !== null) {
    window.clearTimeout(bottomDwellTimer);
    bottomDwellTimer = null;
  }
}

// A quiet downward-wheel stream at the actual page edge is treated as released
// after a short dwell; touch users get the same path on touchend below.
function scheduleBottomDwell() {
  clearBottomDwell();
  if (studioMode !== 'film' || !isAtScrollEnd()) return;
  bottomDwellTimer = window.setTimeout(() => {
    bottomDwellTimer = null;
    if (studioMode === 'film' && isAtScrollEnd()) enterStudioMode();
  }, BOTTOM_RELEASE_DWELL_MS);
}

function isInteractiveTarget(target) {
  return target instanceof Element && Boolean(target.closest('a, button, input, select, textarea, [role="button"], .callout, .controls-dock, .studio-dock'));
}

function onWheel(event) {
  cancelScrollAnimation();
  if (studioMode !== 'film') return;

  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
  const delta = event.deltaY * unit;
  if (delta <= 0) {
    lastDownWheelAt = 0;
    clearEdgeWheel();
    clearBottomDwell();
    return;
  }

  lastDownWheelAt = performance.now();
  if (!isAtScrollEnd()) {
    clearEdgeWheel();
    clearBottomDwell();
    return;
  }

  edgeWheelDistance += delta;
  if (edgeWheelTimer !== null) window.clearTimeout(edgeWheelTimer);
  edgeWheelTimer = window.setTimeout(clearEdgeWheel, EDGE_WHEEL_RESET_MS);
  scheduleBottomDwell();

  if (edgeWheelDistance >= EDGE_WHEEL_THRESHOLD) {
    event.preventDefault();
    clearEdgeWheel();
    clearBottomDwell();
    enterStudioMode();
  }
}

function onTouchStart(event) {
  cancelScrollAnimation();
  clearEdgeWheel();
  clearBottomDwell();
  lastDownWheelAt = 0;
  touchStartY = event.touches.length === 1 ? event.touches[0].clientY : null;
  touchStartedAtBottom = touchStartY !== null && isAtScrollEnd();
  touchBottomSince = touchStartedAtBottom ? performance.now() : null;
}

function onTouchMove(event) {
  if (event.touches.length !== 1) {
    resetTouchGesture();
    return;
  }
  if (studioMode !== 'film' || touchStartY === null) return;

  const atBottom = isAtScrollEnd();
  if (atBottom && touchBottomSince === null) touchBottomSince = performance.now();
  if (!atBottom) touchBottomSince = null;

  const overscroll = touchStartY - event.touches[0].clientY;
  if (touchStartedAtBottom && overscroll >= 28 && atBottom) {
    event.preventDefault();
    enterStudioMode();
  }
}

function resetTouchGesture() {
  touchStartY = null;
  touchStartedAtBottom = false;
  touchBottomSince = null;
}

function onTouchEnd(event) {
  const heldAtBottom =
    touchBottomSince !== null &&
    performance.now() - touchBottomSince >= BOTTOM_RELEASE_DWELL_MS &&
    isAtScrollEnd() &&
    !isInteractiveTarget(event.target);
  resetTouchGesture();
  if (studioMode === 'film' && heldAtBottom) enterStudioMode();
}

window.addEventListener('wheel', onWheel, { passive: false, signal: studioAbortController.signal });
window.addEventListener('touchstart', onTouchStart, { passive: true, signal: studioAbortController.signal });
window.addEventListener('touchmove', onTouchMove, { passive: false, signal: studioAbortController.signal });
window.addEventListener('touchend', onTouchEnd, { passive: true, signal: studioAbortController.signal });
window.addEventListener('touchcancel', resetTouchGesture, { passive: true, signal: studioAbortController.signal });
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
  if (studioMode === 'film' && bottomDwellTimer !== null) clearBottomDwell();
  if (event.button !== 0 || event.pointerType === 'touch') return;
  if (studioMode !== 'film') return;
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

// The centered lockup returns to the film opening or exits studio mode.
titleLockupLink?.addEventListener('click', (event) => {
  event.preventDefault();
  if (studioMode === 'studio') {
    beginStudioExit();
    return;
  }
  scrollToChapter(0);
}, { signal: studioAbortController.signal });

// Top-right clickable chapter index (01–05)
for (const btn of chapterButtons) {
  btn.addEventListener('click', () => {
    scrollToChapter(Number(btn.dataset.chapter));
  });
}

for (const btn of cameraPresetButtons) {
  btn.addEventListener('click', () => {
    if (studioMode !== 'studio' || studioExitPending) return;
    scene.setCameraPreset(btn.dataset.cameraPreset);
  }, { signal: studioAbortController.signal });
}

for (const btn of lightingMoodButtons) {
  btn.addEventListener('click', () => {
    if (studioMode !== 'studio' || studioExitPending) return;
    if (scene.setLightingMood(btn.dataset.lightingMood)) {
      setPressedSelection(lightingMoodButtons, 'lightingMood', btn.dataset.lightingMood);
    }
  }, { signal: studioAbortController.signal });
}

revButton?.addEventListener('click', () => {
  if (studioMode === 'studio' && !studioExitPending) scene.triggerRev();
}, { signal: studioAbortController.signal });
replayButton?.addEventListener('click', beginStudioExit, { signal: studioAbortController.signal });

// Independent front DRL and rear taillight toggles stay available in both modes.
let drlOn = true;
let taillightsOn = true;
drlToggle?.addEventListener('click', () => {
  drlOn = !drlOn;
  drlToggle.setAttribute('aria-pressed', String(drlOn));
  drlToggle.classList.toggle('is-off', !drlOn);
  if (drlStateLabel) drlStateLabel.textContent = drlOn ? 'on' : 'off';
  scene.setFrontLightsEnabled(drlOn);
});
tailToggle?.addEventListener('click', () => {
  taillightsOn = !taillightsOn;
  tailToggle.setAttribute('aria-pressed', String(taillightsOn));
  tailToggle.classList.toggle('is-off', !taillightsOn);
  if (tailStateLabel) tailStateLabel.textContent = taillightsOn ? 'on' : 'off';
  scene.setRearLightsEnabled(taillightsOn);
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
  studioAbortController.abort();
  clearEdgeWheel();
  clearBottomDwell();
  touchStartY = null;
  touchStartedAtBottom = false;
  touchBottomSince = null;
  if (readoutTimer !== null) window.clearTimeout(readoutTimer);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerdown', onPointerDown);
  window.removeEventListener('pointerup', endOrbitDrag);
  window.removeEventListener('pointercancel', endOrbitDrag);
  document.removeEventListener('pointerleave', resetPointer);
  window.removeEventListener('blur', resetPointer);
  titleLockup.destroy();
  cursor.destroy();
  specCounters.dispose();
  preloader.destroy();
  scene.dispose();
});
