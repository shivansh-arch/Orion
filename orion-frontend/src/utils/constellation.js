// The homepage's 3D Orion: the real constellation, placed by each star's sky
// position and distance from Earth, drawn on a 2D canvas with a hand-written
// perspective projection (no WebGL, no library). It sways slowly, leans
// towards the pointer, holds still for prefers-reduced-motion and stops
// drawing while the tab is hidden.

// Right ascension in hours, declination in degrees, distance in light-years,
// apparent magnitude (smaller is brighter). Colour only where it is famous.
export const ORION = [
  { name: 'Betelgeuse', ra: 5.919, dec: 7.407, ly: 550, mag: 0.5, color: '255, 160, 110' },
  { name: 'Rigel', ra: 5.242, dec: -8.202, ly: 860, mag: 0.13, color: '165, 195, 255' },
  { name: 'Bellatrix', ra: 5.419, dec: 6.35, ly: 250, mag: 1.64 },
  { name: 'Saiph', ra: 5.796, dec: -9.67, ly: 650, mag: 2.06 },
  { name: 'Alnitak', ra: 5.679, dec: -1.943, ly: 1260, mag: 1.77 },
  { name: 'Alnilam', ra: 5.603, dec: -1.202, ly: 2000, mag: 1.69 },
  { name: 'Mintaka', ra: 5.533, dec: -0.299, ly: 1200, mag: 2.23 },
  { name: 'Meissa', ra: 5.585, dec: 9.934, ly: 1100, mag: 3.33 },
  { name: 'Orion Nebula', ra: 5.588, dec: -5.39, ly: 1344, mag: 4, nebula: true },
];

// The usual stick figure: head, shoulders, belt, knees.
export const LINES = [
  [7, 0], [7, 2], [0, 2],
  [0, 4], [2, 6],
  [4, 5], [5, 6],
  [4, 3], [6, 1],
];

const DEG = Math.PI / 180;

// Sky coordinates to a centred model in a unit box. On the sky east is on the
// left and screen y grows downwards; depth comes from log distance, so the
// belt's far star (Alnilam) sits well behind Bellatrix.
export function starModel(stars) {
  const mean = (f) => stars.reduce((sum, s) => sum + f(s), 0) / stars.length;
  const ra0 = mean((s) => s.ra);
  const dec0 = mean((s) => s.dec);
  const z0 = mean((s) => Math.log(s.ly));
  const raw = stars.map((s) => ({
    x: -(s.ra - ra0) * 15 * Math.cos(s.dec * DEG),
    y: -(s.dec - dec0),
    z: Math.log(s.ly) - z0,
  }));
  const extent = Math.max(...raw.flatMap((p) => [Math.abs(p.x), Math.abs(p.y)]));
  const depth = Math.max(...raw.map((p) => Math.abs(p.z)));
  return raw.map((p) => ({ x: p.x / extent, y: p.y / extent, z: (p.z / depth) * 0.8 }));
}

// Turn by yaw around the vertical axis, then by pitch around the horizontal one.
export function rotate(p, yaw, pitch) {
  const x = p.x * Math.cos(yaw) + p.z * Math.sin(yaw);
  const z = -p.x * Math.sin(yaw) + p.z * Math.cos(yaw);
  return {
    x,
    y: p.y * Math.cos(pitch) - z * Math.sin(pitch),
    z: p.y * Math.sin(pitch) + z * Math.cos(pitch),
  };
}

// Perspective: the camera sits `distance` in front of the origin; s is the
// size factor, above 1 for points nearer than the origin.
export function project(p, { width, height, scale, distance, cx = width / 2, cy = height / 2 }) {
  const s = distance / (distance + p.z);
  return { x: cx + p.x * scale * s, y: cy + p.y * scale * s, s };
}

// A small seeded generator, so the background stars are the same every visit.
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function backgroundStars(count) {
  const random = seeded(7);
  return Array.from({ length: count }, () => {
    // Even spread over a shell around the figure.
    const u = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const r = 1.4 + random() * 1.2;
    const ring = Math.sqrt(1 - u * u);
    return { x: r * ring * Math.cos(angle), y: r * u, z: r * ring * Math.sin(angle), twinkle: random() * 6.3 };
  });
}

function rgb(value, fallback) {
  const parts = String(value || '').trim().split(/\s+/);
  return parts.length === 3 ? parts.join(', ') : fallback;
}

export function startConstellation(canvas, { win = window, doc = document } = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const model = starModel(ORION);
  const field = backgroundStars(220);
  let width = 0;
  let height = 0;
  let raf = 0;
  let running = true;
  let started = null;
  let last = null;
  const pointer = { x: 0, y: 0 };
  const lean = { x: 0, y: 0 };

  function resize() {
    const ratio = Math.min(win.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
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

  function draw(time) {
    // Theme colours are read each frame, so a theme switch shows at once.
    const css = win.getComputedStyle(doc.documentElement);
    const tint = rgb(css.getPropertyValue('--c-tint'), '255, 255, 255');
    const primary = rgb(css.getPropertyValue('--c-primary'), '192, 193, 255');
    const secondary = rgb(css.getPropertyValue('--c-secondary'), '93, 230, 255');

    const fade = reduced ? 1 : Math.min(1, (time - started) / 1200);
    const yaw = (reduced ? 0.35 : Math.sin(time * 0.00015) * 0.55) + lean.x * 0.7;
    const pitch = (reduced ? -0.08 : Math.sin(time * 0.0001) * 0.12) + lean.y * 0.35;
    // Wide screens: the figure stands in the right half, beside the text.
    // Narrow ones: centred and fainter, behind the text.
    const wide = width >= 1024;
    const view = {
      width, height, distance: 3,
      scale: Math.min(wide ? width * 0.5 : width, height) * 0.4,
      cx: wide ? width * 0.74 : width / 2,
      cy: height / 2,
    };
    const strength = wide ? 1 : 0.45;

    ctx.clearRect(0, 0, width, height);
    ctx.shadowBlur = 0;

    for (const star of field) {
      const p = project(rotate(star, yaw * 0.6, pitch * 0.6), view);
      if (p.s > 1.5) continue; // too close to the camera: a big blob, not a star
      const twinkle = reduced ? 0.7 : 0.55 + 0.45 * Math.sin(time * 0.002 + star.twinkle);
      ctx.fillStyle = `rgba(${tint}, ${0.35 * p.s * twinkle * fade * strength})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.min(0.9 * p.s, 1.2), 0, Math.PI * 2);
      ctx.fill();
    }

    const points = model.map((m) => project(rotate(m, yaw, pitch), view));

    ctx.lineWidth = 1.2;
    for (const [a, b] of LINES) {
      const depth = (points[a].s + points[b].s) / 2;
      ctx.strokeStyle = `rgba(${primary}, ${0.5 * depth * fade * strength})`;
      ctx.beginPath();
      ctx.moveTo(points[a].x, points[a].y);
      ctx.lineTo(points[b].x, points[b].y);
      ctx.stroke();
    }

    ORION.forEach((star, i) => {
      const p = points[i];
      if (star.nebula) {
        for (let ring = 4; ring >= 1; ring -= 1) {
          ctx.fillStyle = `rgba(${secondary}, ${0.07 * fade * strength})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, ring * 6 * p.s, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }
      const radius = Math.max(2.2, 6.5 - star.mag * 1.3) * p.s;
      const pulse = reduced ? 1 : 0.85 + 0.15 * Math.sin(time * 0.0015 + i);
      const colour = star.color || tint;
      ctx.shadowColor = `rgba(${star.color || primary}, 0.9)`;
      ctx.shadowBlur = 26 * p.s * pulse;
      ctx.fillStyle = `rgba(${colour}, ${fade * strength})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.shadowBlur = 0;
  }

  function frame(time) {
    raf = 0;
    if (started === null) started = time;
    const step = last === null ? 16 : Math.min(time - last, 50);
    last = time;
    // Ease towards the pointer so the lean follows smoothly.
    const ease = 1 - Math.pow(0.92, step / 16);
    lean.x += (pointer.x - lean.x) * ease;
    lean.y += (pointer.y - lean.y) * ease;
    draw(time);
    schedule();
  }

  resize();
  win.addEventListener('resize', resize);
  if (!reduced) win.addEventListener('pointermove', onPointer);
  doc.addEventListener('visibilitychange', onVisibility);
  // One frame always, so reduced motion still shows the stars.
  raf = win.requestAnimationFrame(frame);

  return function stop() {
    running = false;
    win.cancelAnimationFrame(raf);
    raf = 0;
    win.removeEventListener('resize', resize);
    win.removeEventListener('pointermove', onPointer);
    doc.removeEventListener('visibilitychange', onVisibility);
  };
}
