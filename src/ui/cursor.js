/**
 * Physics-damped dual-layer custom cursor, magnetic hover pull, and
 * cursor-reactive CSS variables (--mx, --my).
 *
 * Activates strictly on fine-pointer + hover devices when
 * prefers-reduced-motion is not enabled. Automatically hides for keyboard
 * navigation (preserving :focus-visible) and falls back cleanly on touch.
 */
const INNER_LERP = 0.45; // Responsive dot (0.35–0.5)
const OUTER_LERP = 0.14; // Trailing inertia ring (0.12–0.18)
const MAGNET_LERP = 0.20;
const SHEEN_LERP = 0.10;

const frameAlpha = (base, dt) => 1 - Math.pow(1 - base, Math.min(dt, 0.05) * 60);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function createCursorController({ root = document.querySelector('#cursor') } = {}) {
  const fineQuery = window.matchMedia('(pointer: fine) and (hover: hover)');
  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const docEl = document.documentElement;

  const dot = root?.querySelector('.cursor-dot') || null;
  const ring = root?.querySelector('.cursor-ring') || null;
  const labelEl = root?.querySelector('.cursor-label') || null;

  const magnets = new Map();
  let enabled = false;
  let visible = false;
  let pressed = false;
  let destroyed = false;
  let frame = null;
  let lastTime = 0;

  let targetX = window.innerWidth * 0.5;
  let targetY = window.innerHeight * 0.5;
  let dotX = targetX;
  let dotY = targetY;
  let ringX = targetX;
  let ringY = targetY;
  let sheenX = 50;
  let sheenY = 50;

  let currentMode = 'default';
  let currentLabel = '';

  function bindMagnets() {
    if (!enabled) return;
    const nodes = document.querySelectorAll('[data-magnetic]');
    for (const el of nodes) {
      if (magnets.has(el)) continue;
      const strength = clamp(Number(el.dataset.magnetic) || 6, 4, 10);
      const state = { el, strength, tx: 0, ty: 0, x: 0, y: 0 };

      const onMove = (event) => {
        if (!enabled || event.pointerType === 'touch') return;
        const rect = el.getBoundingClientRect();
        // Subtract current displacement so rect center never oscillates under transform
        const cx = rect.left + rect.width * 0.5 - state.x;
        const cy = rect.top + rect.height * 0.5 - state.y;
        const rx = Math.max(rect.width * 0.5, 16);
        const ry = Math.max(rect.height * 0.5, 16);
        const nx = clamp((event.clientX - cx) / rx, -1, 1);
        const ny = clamp((event.clientY - cy) / ry, -1, 1);
        state.tx = nx * state.strength;
        state.ty = ny * state.strength;
      };

      const onLeave = () => {
        state.tx = 0;
        state.ty = 0;
      };

      state.onMove = onMove;
      state.onLeave = onLeave;
      el.addEventListener('pointermove', onMove, { passive: true });
      el.addEventListener('pointerleave', onLeave);
      el.addEventListener('blur', onLeave);
      magnets.set(el, state);
    }
  }

  function unbindMagnets() {
    for (const state of magnets.values()) {
      state.el.removeEventListener('pointermove', state.onMove);
      state.el.removeEventListener('pointerleave', state.onLeave);
      state.el.removeEventListener('blur', state.onLeave);
      state.el.style.transform = '';
    }
    magnets.clear();
  }

  function setMode(mode, label = '') {
    if (!root) return;
    if (mode !== currentMode) {
      currentMode = mode;
      root.dataset.mode = mode;
    }
    if (label !== currentLabel) {
      currentLabel = label;
      if (labelEl) {
        labelEl.textContent = label;
        labelEl.classList.toggle('is-visible', Boolean(label));
      }
    }
  }

  function resolveTarget(target) {
    if (!(target instanceof Element)) {
      setMode('default', '');
      return;
    }
    const match = target.closest('[data-cursor]');
    if (!match) {
      setMode('default', '');
      return;
    }
    const mode = match.getAttribute('data-cursor') || 'default';
    const label = match.getAttribute('data-cursor-label') || '';
    setMode(mode, label);
  }

  function show() {
    if (visible || !root) return;
    visible = true;
    root.classList.add('is-visible');
    docEl.classList.add('has-custom-cursor');
    docEl.classList.remove('is-keyboard');
  }

  function hide() {
    visible = false;
    pressed = false;
    if (root) {
      root.classList.remove('is-visible', 'is-pressed');
    }
    docEl.classList.remove('has-custom-cursor');
  }

  function onPointerMove(event) {
    if (!enabled || event.pointerType === 'touch') return;
    targetX = event.clientX;
    targetY = event.clientY;
    if (!visible) {
      dotX = ringX = targetX;
      dotY = ringY = targetY;
      show();
    } else if (docEl.classList.contains('is-keyboard')) {
      docEl.classList.remove('is-keyboard');
      docEl.classList.add('has-custom-cursor');
      root?.classList.add('is-visible');
    }
    resolveTarget(event.target);
  }

  function onPointerOver(event) {
    if (!enabled || event.pointerType === 'touch') return;
    resolveTarget(event.target);
  }

  function onPointerDown(event) {
    if (!enabled || event.pointerType === 'touch') return;
    pressed = true;
    root?.classList.add('is-pressed');
  }

  function onPointerUp() {
    if (!pressed) return;
    pressed = false;
    root?.classList.remove('is-pressed');
  }

  function onKeyDown(event) {
    if (event.key === 'Tab') {
      docEl.classList.add('is-keyboard');
      docEl.classList.remove('has-custom-cursor');
      root?.classList.remove('is-visible');
      for (const state of magnets.values()) {
        state.tx = 0;
        state.ty = 0;
      }
    }
  }

  function onWindowBlur() {
    hide();
    for (const state of magnets.values()) {
      state.tx = 0;
      state.ty = 0;
    }
  }

  function tick(now) {
    if (!enabled || destroyed) {
      frame = null;
      return;
    }
    const dt = lastTime ? (now - lastTime) / 1000 : 1 / 60;
    lastTime = now;

    if (visible && dot && ring) {
      const aDot = frameAlpha(INNER_LERP, dt);
      const aRing = frameAlpha(OUTER_LERP, dt);
      dotX += (targetX - dotX) * aDot;
      dotY += (targetY - dotY) * aDot;
      ringX += (targetX - ringX) * aRing;
      ringY += (targetY - ringY) * aRing;

      dot.style.transform = `translate3d(${dotX.toFixed(2)}px, ${dotY.toFixed(2)}px, 0)`;
      ring.style.transform = `translate3d(${ringX.toFixed(2)}px, ${ringY.toFixed(2)}px, 0)`;

      const aSheen = frameAlpha(SHEEN_LERP, dt);
      const goalMx = (targetX / Math.max(1, window.innerWidth)) * 100;
      const goalMy = (targetY / Math.max(1, window.innerHeight)) * 100;
      if (Math.abs(goalMx - sheenX) > 0.03 || Math.abs(goalMy - sheenY) > 0.03) {
        sheenX += (goalMx - sheenX) * aSheen;
        sheenY += (goalMy - sheenY) * aSheen;
        docEl.style.setProperty('--mx', `${sheenX.toFixed(2)}%`);
        docEl.style.setProperty('--my', `${sheenY.toFixed(2)}%`);
      }
    }

    const aMag = frameAlpha(MAGNET_LERP, dt);
    for (const state of magnets.values()) {
      const dx = state.tx - state.x;
      const dy = state.ty - state.y;
      if (Math.abs(dx) < 0.04 && Math.abs(dy) < 0.04) {
        if (state.x !== state.tx || state.y !== state.ty) {
          state.x = state.tx;
          state.y = state.ty;
          state.el.style.transform =
            state.x === 0 && state.y === 0 ? '' : `translate3d(${state.x.toFixed(2)}px, ${state.y.toFixed(2)}px, 0)`;
        }
        continue;
      }
      state.x += dx * aMag;
      state.y += dy * aMag;
      state.el.style.transform = `translate3d(${state.x.toFixed(2)}px, ${state.y.toFixed(2)}px, 0)`;
    }

    frame = requestAnimationFrame(tick);
  }

  function start() {
    if (enabled || destroyed || !root) return;
    enabled = true;
    lastTime = 0;
    bindMagnets();
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerover', onPointerOver, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    document.addEventListener('pointerleave', onWindowBlur);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('keydown', onKeyDown, { passive: true });
    frame = requestAnimationFrame(tick);
  }

  function stop() {
    if (!enabled) return;
    enabled = false;
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    window.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerover', onPointerOver);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    document.removeEventListener('pointerleave', onWindowBlur);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('keydown', onKeyDown);
    hide();
    unbindMagnets();
    docEl.classList.remove('is-keyboard');
    docEl.style.removeProperty('--mx');
    docEl.style.removeProperty('--my');
  }

  function syncCapability() {
    if (fineQuery.matches && !reducedQuery.matches) {
      start();
    } else {
      stop();
    }
  }

  fineQuery.addEventListener('change', syncCapability);
  reducedQuery.addEventListener('change', syncCapability);
  syncCapability();

  return {
    refresh: bindMagnets,
    destroy() {
      destroyed = true;
      fineQuery.removeEventListener('change', syncCapability);
      reducedQuery.removeEventListener('change', syncCapability);
      stop();
    },
  };
}
