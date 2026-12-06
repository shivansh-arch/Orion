// The animation loop shared by Orion's canvases (the homepage constellation
// and the app's starfield). It sizes the canvas for the screen's pixel ratio,
// eases a pointer "lean" towards the mouse, draws one still frame for
// prefers-reduced-motion, stops asking for frames while the tab is hidden,
// and removes every listener when stopped.
//
// draw(ctx, state) gets { width, height, time, step, lean: {x, y}, reduced,
// colour(name, fallback) } where colour reads a theme variable as "r, g, b".

export function canvasLoop(canvas, draw, { win = window, doc = document } = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pointer = { x: 0, y: 0 };
  const lean = { x: 0, y: 0 };
  let width = 0;
  let height = 0;
  let raf = 0;
  let running = true;
  let started = null;
  let last = null;
  let css = null;

  function colour(name, fallback) {
    const parts = String(css?.getPropertyValue(`--c-${name}`) || '').trim().split(/\s+/);
    return parts.length === 3 ? parts.join(', ') : fallback;
  }

  function resize() {
    const ratio = Math.min(win.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (reduced && running && !raf) raf = win.requestAnimationFrame(frame); // redraw the still frame
  }

  function onPointer(event) {
    pointer.x = event.clientX / win.innerWidth - 0.5;
    pointer.y = event.clientY / win.innerHeight - 0.5;
  }

  function schedule() {
    if (running && !raf && !reduced && !doc.hidden) raf = win.requestAnimationFrame(frame);
  }

  function onVisibility() {
    if (doc.hidden) {
      win.cancelAnimationFrame(raf);
      raf = 0;
    } else {
      last = null; // no jump after a long pause
      schedule();
    }
  }

  function frame(time) {
    raf = 0;
    if (started === null) started = time;
    const step = last === null ? 16 : Math.min(time - last, 50);
    last = time;
    const ease = 1 - Math.pow(0.92, step / 16);
    lean.x += (pointer.x - lean.x) * ease;
    lean.y += (pointer.y - lean.y) * ease;
    // Theme colours are read each frame, so a theme switch shows at once.
    css = win.getComputedStyle(doc.documentElement);
    draw(ctx, { width, height, time: time - started, step, lean, reduced, colour });
    schedule();
  }

  resize();
  win.addEventListener('resize', resize);
  if (!reduced) win.addEventListener('pointermove', onPointer);
  doc.addEventListener('visibilitychange', onVisibility);
  // One frame always, so reduced motion still shows the picture.
  if (!raf) raf = win.requestAnimationFrame(frame);

  return function stop() {
    running = false;
    win.cancelAnimationFrame(raf);
    raf = 0;
    win.removeEventListener('resize', resize);
    win.removeEventListener('pointermove', onPointer);
    doc.removeEventListener('visibilitychange', onVisibility);
  };
}
