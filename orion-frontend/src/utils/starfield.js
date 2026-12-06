// The app's backdrop: a slow 3D drift through a field of stars, the camera
// leaning a little towards the pointer. Dark mode is deep space; light mode
// keeps faint indigo stars over the soft sky from styles.css (.app-sky).
import { canvasLoop } from './canvasLoop.js';
import { project, rotate, seeded } from './constellation.js';

const NEAR = -1.2; // closer than this and a star wraps back to the far end
const DEPTH = 5.2;
const SPEED = 0.00008; // depth units per millisecond: one pass takes about a minute

export function startStarfield(canvas, env = {}) {
  const random = seeded(42);
  const stars = Array.from({ length: 170 }, () => ({
    x: (random() * 2 - 1) * 1.8,
    y: (random() * 2 - 1) * 1.2,
    z: NEAR + random() * DEPTH,
    hue: random(), // a few stars take the theme's accent colours
    twinkle: random() * 6.3,
  }));

  return canvasLoop(canvas, (ctx, { width, height, time, step, lean, reduced, colour }) => {
    const tint = colour('tint', '255, 255, 255');
    const light = tint.startsWith('0,');
    const accents = [colour('primary', '192, 193, 255'), colour('secondary', '93, 230, 255')];
    const view = { width, height, distance: 2, scale: Math.max(width, height) * 0.55 };
    const yaw = lean.x * 0.25;
    const pitch = lean.y * 0.15;

    ctx.clearRect(0, 0, width, height);
    for (const star of stars) {
      if (!reduced) {
        star.z -= step * SPEED;
        if (star.z < NEAR) star.z += DEPTH;
      }
      const p = project(rotate(star, yaw, pitch), view);
      if (p.x < -4 || p.y < -4 || p.x > width + 4 || p.y > height + 4) continue;
      // Fade in from the far end and out just before passing the camera.
      const near = Math.min(1, (star.z - NEAR) / 0.6);
      const far = Math.min(1, (NEAR + DEPTH - star.z) / 1.2);
      const twinkle = reduced ? 0.8 : 0.7 + 0.3 * Math.sin(time * 0.0018 + star.twinkle);
      const alpha = near * far * twinkle * (light ? 0.45 : 0.85);
      const rgb = star.hue > 0.85 ? accents[star.hue > 0.93 ? 1 : 0] : (light ? accents[0] : tint);
      ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.min(0.35 + 0.75 * p.s, 2.2), 0, Math.PI * 2);
      ctx.fill();
    }
  }, env);
}
