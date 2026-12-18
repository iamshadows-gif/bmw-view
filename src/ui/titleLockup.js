/**
 * Pointer-damped editorial title interaction. The pointer response uses
 * composited transforms only; RAF runs only while moving or settling and
 * yields completely to prefers-reduced-motion.
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const REST = Object.freeze({ x: 0, y: 0, rx: 0, ry: 0 });
const EPSILON = 0.012;

export function createTitleLockup(link, { onHoverChange = () => {} } = {}) {
  if (!link) return { destroy() {} };

  const bounds = link.closest('.title-lockup') || link;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(pointer: fine) and (hover: hover)');
  const current = { ...REST };
  let target = { ...REST };
  let pointerInside = false;
  let focusInside = false;
  let publishedHover = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let frame = null;
  let lastFrameTime = 0;
  let destroyed = false;

  const canMove = () => finePointer.matches && !reducedMotion.matches;

  function isAtRest(values = current) {
    return Math.abs(values.x) < EPSILON &&
      Math.abs(values.y) < EPSILON &&
      Math.abs(values.rx) < EPSILON &&
      Math.abs(values.ry) < EPSILON;
  }

  function writeTransform() {
    if (isAtRest()) {
      link.style.removeProperty('--title-x');
      link.style.removeProperty('--title-y');
      link.style.removeProperty('--title-rx');
      link.style.removeProperty('--title-ry');
      return;
    }

    link.style.setProperty('--title-x', `${current.x.toFixed(2)}px`);
    link.style.setProperty('--title-y', `${current.y.toFixed(2)}px`);
    link.style.setProperty('--title-rx', `${current.rx.toFixed(2)}deg`);
    link.style.setProperty('--title-ry', `${current.ry.toFixed(2)}deg`);
  }

  function tick(now) {
    frame = null;
    const delta = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.05) : 1 / 60;
    lastFrameTime = now;
    const alpha = 1 - Math.exp(-11 * delta);
    let unsettled = false;

    for (const key of ['x', 'y', 'rx', 'ry']) {
      current[key] += (target[key] - current[key]) * alpha;
      if (Math.abs(target[key] - current[key]) < EPSILON) {
        current[key] = target[key];
      } else {
        unsettled = true;
      }
    }

    writeTransform();
    if (unsettled) {
      frame = requestAnimationFrame(tick);
      return;
    }

    lastFrameTime = 0;
    link.classList.remove('is-animating');
  }

  function schedule() {
    if (destroyed || frame !== null) return;
    link.classList.add('is-animating');
    frame = requestAnimationFrame(tick);
  }

  function setTarget(next) {
    target = { ...next };
    if (!canMove()) {
      current.x = target.x;
      current.y = target.y;
      current.rx = target.rx;
      current.ry = target.ry;
      writeTransform();
      link.classList.remove('is-animating');
      return;
    }

    if (['x', 'y', 'rx', 'ry'].every((key) => Math.abs(target[key] - current[key]) < EPSILON)) {
      return;
    }
    schedule();
  }

  function aimAt(clientX, clientY) {
    if (!canMove()) return;
    const rect = bounds.getBoundingClientRect();
    const halfWidth = Math.max(rect.width * 0.5, 1);
    const halfHeight = Math.max(rect.height * 0.5, 1);
    const nx = clamp((clientX - (rect.left + halfWidth)) / halfWidth, -1, 1);
    const ny = clamp((clientY - (rect.top + halfHeight)) / halfHeight, -1, 1);

    setTarget({
      x: nx * 8,
      y: ny * 5.5,
      rx: -ny * 3.4,
      ry: nx * 3.8,
    });
  }

  function publishHover() {
    const active = pointerInside || focusInside;
    link.classList.toggle('is-hovered', active);
    const next = active && canMove() ? 1 : 0;
    if (next !== publishedHover) {
      publishedHover = next;
      onHoverChange(next);
    }
  }

  function handlePointerEnter(event) {
    if (event.pointerType === 'touch') return;
    pointerInside = true;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    publishHover();
    aimAt(lastPointerX, lastPointerY);
  }

  function handlePointerMove(event) {
    if (!pointerInside || event.pointerType === 'touch') return;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    aimAt(lastPointerX, lastPointerY);
  }

  function handlePointerLeave(event) {
    if (event.pointerType === 'touch') return;
    pointerInside = false;
    publishHover();
    setTarget(REST);
  }

  function handleFocus() {
    focusInside = link.matches(':focus-visible');
    publishHover();
  }

  function handleBlur() {
    focusInside = false;
    publishHover();
    if (!pointerInside) setTarget(REST);
  }

  function resetImmediately() {
    target = { ...REST };
    current.x = REST.x;
    current.y = REST.y;
    current.rx = REST.rx;
    current.ry = REST.ry;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    lastFrameTime = 0;
    writeTransform();
    link.classList.remove('is-animating');
  }

  function handleEnvironmentChange() {
    if (!canMove()) {
      resetImmediately();
    } else if (pointerInside) {
      aimAt(lastPointerX, lastPointerY);
    }
    publishHover();
  }

  link.addEventListener('pointerenter', handlePointerEnter, { passive: true });
  link.addEventListener('pointermove', handlePointerMove, { passive: true });
  link.addEventListener('pointerleave', handlePointerLeave, { passive: true });
  link.addEventListener('focus', handleFocus);
  link.addEventListener('blur', handleBlur);
  reducedMotion.addEventListener?.('change', handleEnvironmentChange);
  finePointer.addEventListener?.('change', handleEnvironmentChange);

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      link.removeEventListener('pointerenter', handlePointerEnter);
      link.removeEventListener('pointermove', handlePointerMove);
      link.removeEventListener('pointerleave', handlePointerLeave);
      link.removeEventListener('focus', handleFocus);
      link.removeEventListener('blur', handleBlur);
      reducedMotion.removeEventListener?.('change', handleEnvironmentChange);
      finePointer.removeEventListener?.('change', handleEnvironmentChange);
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      resetImmediately();
      link.classList.remove('is-hovered');
      if (publishedHover !== 0) onHoverChange(0);
    },
  };
}
