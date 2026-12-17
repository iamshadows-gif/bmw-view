/**
 * Minimalist fullscreen RPM / tachometer sweep preloader (0% -> 100%).
 * Smoothly interpolates toward real asset loading progress and sweeps cleanly
 * through redline before revealing the studio stage.
 */
export function createPreloader(root, { onReveal } = {}) {
  if (!root) {
    onReveal?.();
    return { setProgress() {}, complete() {}, destroy() {} };
  }

  const bar = root.querySelector('.preloader-fill');
  const needle = root.querySelector('.preloader-needle');
  const valueEl = root.querySelector('.preloader-value');
  const statusEl = root.querySelector('.preloader-status');
  const ticks = [...root.querySelectorAll('.tach-tick')];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const minDuration = reducedMotion ? 120 : 720;
  const startTime = performance.now();

  let target = 0.08;
  let display = 0;
  let ready = false;
  let dismissed = false;
  let frame = null;
  let removeTimer = null;
  let lastTime = startTime;

  function render(p) {
    const clamped = Math.max(0, Math.min(1, p));
    if (bar) bar.style.transform = `scaleX(${clamped})`;
    if (needle) needle.style.transform = `translate3d(${clamped * 100}%, 0, 0)`;
    if (valueEl) {
      const pct = Math.round(clamped * 100);
      valueEl.textContent = `${String(pct).padStart(2, '0')}%`;
    }
    const litCount = Math.round(clamped * ticks.length);
    for (let i = 0; i < ticks.length; i++) {
      ticks[i].classList.toggle('is-lit', i < litCount);
    }
    root.classList.toggle('is-redline', clamped >= 0.78);
  }

  function dismiss() {
    if (dismissed) return;
    dismissed = true;
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    render(1);
    document.body.classList.remove('is-loading');
    root.classList.add('is-hidden');
    root.setAttribute('aria-hidden', 'true');
    onReveal?.();
    removeTimer = window.setTimeout(() => {
      root.remove();
    }, reducedMotion ? 80 : 750);
  }

  function tick(now) {
    if (dismissed) return;
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    // Gently advance if a chunked server response lacks Content-Length
    if (!ready) {
      const asymptotic = target + (0.86 - target) * (1 - Math.exp(-0.45 * dt));
      if (asymptotic > target) target = Math.min(0.86, asymptotic);
    }

    const elapsed = now - startTime;
    const cap = ready ? 1 : 0.94;
    const goal = Math.min(cap, target);
    const rate = ready ? 7.5 : 4.2;
    display += (goal - display) * (reducedMotion ? 1 : 1 - Math.exp(-rate * dt));

    if (ready && display > 0.992 && elapsed >= minDuration) {
      dismiss();
      return;
    }

    render(display);
    frame = requestAnimationFrame(tick);
  }

  document.body.classList.add('is-loading');
  render(0);
  frame = requestAnimationFrame(tick);

  return {
    setProgress(ratio, label) {
      if (dismissed) return;
      if (Number.isFinite(ratio)) {
        target = Math.max(target, Math.max(0, Math.min(1, ratio)));
      }
      if (label && statusEl) statusEl.textContent = label;
    },
    complete(label = 'Ready') {
      if (dismissed) return;
      ready = true;
      target = 1;
      if (statusEl) statusEl.textContent = label;
    },
    destroy() {
      dismissed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      if (removeTimer !== null) clearTimeout(removeTimer);
      document.body.classList.remove('is-loading');
    },
  };
}
