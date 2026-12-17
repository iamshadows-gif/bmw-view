/**
 * Animates numeric telemetry counters (e.g. 503 HP, 650 Nm, 3.5 s) with a crisp
 * staggered ease-out sweep whenever Chapter 03 enters the viewport.
 */
export function createSpecCounters(elements) {
  const items = [...elements].map((el, index) => ({
    el,
    target: Number(el.dataset.countTo || 0),
    decimals: Number(el.dataset.decimals || 0),
    suffix: el.dataset.suffix || '',
    delay: index * 95,
  }));

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration = 1050;
  let active = false;
  let frame = null;
  let startTime = 0;

  const format = (item, value) => `${value.toFixed(item.decimals)}${item.suffix}`;
  const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);

  function cancel() {
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
  }

  function step(now) {
    let running = false;
    for (const item of items) {
      const local = (now - startTime - item.delay) / duration;
      if (local <= 0) {
        item.el.textContent = format(item, 0);
        running = true;
      } else if (local < 1) {
        item.el.textContent = format(item, item.target * easeOutQuart(local));
        running = true;
      } else {
        item.el.textContent = format(item, item.target);
      }
    }
    if (running) {
      frame = requestAnimationFrame(step);
    } else {
      frame = null;
    }
  }

  function update(chapterVisibility) {
    if (!items.length) return;
    if (reducedMotion.matches) {
      if (!active && chapterVisibility > 0.25) {
        active = true;
        for (const item of items) item.el.textContent = format(item, item.target);
      }
      return;
    }

    if (!active && chapterVisibility >= 0.34) {
      active = true;
      cancel();
      startTime = performance.now();
      for (const item of items) item.el.textContent = format(item, 0);
      frame = requestAnimationFrame(step);
    } else if (active && chapterVisibility <= 0.02) {
      active = false;
      cancel();
    }
  }

  return {
    update,
    dispose: cancel,
  };
}
