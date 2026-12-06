import test from 'node:test';
import assert from 'node:assert/strict';
import { ORION, LINES, starModel, rotate, project, startConstellation } from '../src/utils/constellation.js';
import { tiltAngles, attachTilt } from '../src/utils/tilt.js';

const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('Orion has its eight named stars and the stick figure joins real stars', () => {
  const names = ORION.map((s) => s.name);
  for (const n of ['Betelgeuse', 'Rigel', 'Bellatrix', 'Saiph', 'Alnitak', 'Alnilam', 'Mintaka', 'Meissa']) {
    assert.ok(names.includes(n), n);
  }
  for (const [a, b] of LINES) {
    assert.ok(ORION[a] && ORION[b] && a !== b);
  }
});

test('the model keeps the sky layout: Betelgeuse top left, Rigel bottom right', () => {
  const model = starModel(ORION);
  const by = (n) => model[ORION.findIndex((s) => s.name === n)];
  // Screen y grows downwards, and on the sky east is to the left.
  assert.ok(by('Betelgeuse').x < by('Rigel').x);
  assert.ok(by('Betelgeuse').y < by('Rigel').y);
  // The belt runs between the shoulders and the knees.
  assert.ok(by('Alnilam').y > by('Bellatrix').y && by('Alnilam').y < by('Saiph').y);
  // Alnilam (about 2000 light-years) sits behind Bellatrix (about 250).
  assert.ok(by('Alnilam').z > by('Bellatrix').z);
  // Fits a unit box, centred.
  for (const p of model) assert.ok(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1);
});

test('rotate turns around the vertical axis and keeps length', () => {
  const p = rotate({ x: 1, y: 0, z: 0 }, Math.PI / 2, 0);
  assert.ok(close(p.x, 0) && close(p.z, -1) && close(p.y, 0));
  const q = rotate({ x: 0.3, y: -0.4, z: 0.5 }, 0.7, -0.2);
  assert.ok(close(Math.hypot(q.x, q.y, q.z), Math.hypot(0.3, 0.4, 0.5)));
});

test('project centres the origin and makes nearer stars bigger', () => {
  const view = { width: 800, height: 600, scale: 200, distance: 3 };
  const centre = project({ x: 0, y: 0, z: 0 }, view);
  assert.equal(centre.x, 400);
  assert.equal(centre.y, 300);
  const near = project({ x: 0.5, y: 0, z: -1 }, view);
  const far = project({ x: 0.5, y: 0, z: 1 }, view);
  assert.ok(near.s > far.s);
  assert.ok(near.x - 400 > far.x - 400);
});

function fakeEnv({ reduced = false, hidden = false } = {}) {
  const listeners = {};
  const on = (target) => (type, fn) => { (listeners[`${target}:${type}`] ||= []).push(fn); };
  const off = (target) => (type, fn) => {
    listeners[`${target}:${type}`] = (listeners[`${target}:${type}`] || []).filter((f) => f !== fn);
  };
  let frames = [];
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const canvas = {
    clientWidth: 800, clientHeight: 600, width: 0, height: 0,
    getContext: () => ctx,
  };
  const win = {
    devicePixelRatio: 1,
    matchMedia: (q) => ({ matches: reduced && q.includes('reduced-motion') }),
    requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
    cancelAnimationFrame: () => { frames = []; },
    addEventListener: on('win'), removeEventListener: off('win'),
    getComputedStyle: () => ({ getPropertyValue: () => '192 193 255' }),
  };
  const doc = {
    hidden,
    documentElement: {},
    addEventListener: on('doc'), removeEventListener: off('doc'),
  };
  return {
    canvas, win, doc, listeners,
    runFrame() { const f = frames; frames = []; f.forEach((fn) => fn(16)); return f.length; },
    pending: () => frames.length,
  };
}

test('the constellation animates, and stops when told', () => {
  const env = fakeEnv();
  const stop = startConstellation(env.canvas, { win: env.win, doc: env.doc });
  assert.equal(env.canvas.width, 800);
  assert.equal(env.runFrame(), 1);
  assert.equal(env.pending(), 1, 'asks for the next frame');
  stop();
  assert.equal(env.pending(), 0);
  for (const [key, fns] of Object.entries(env.listeners)) assert.equal(fns.length, 0, `${key} still listening`);
});

test('reduced motion draws one still frame and never loops', () => {
  const env = fakeEnv({ reduced: true });
  startConstellation(env.canvas, { win: env.win, doc: env.doc });
  env.runFrame();
  assert.equal(env.pending(), 0);
});

test('a hidden tab stops asking for frames until it is shown again', () => {
  const env = fakeEnv();
  startConstellation(env.canvas, { win: env.win, doc: env.doc });
  env.doc.hidden = true;
  env.listeners['doc:visibilitychange'].forEach((fn) => fn());
  env.runFrame();
  assert.equal(env.pending(), 0);
  env.doc.hidden = false;
  env.listeners['doc:visibilitychange'].forEach((fn) => fn());
  assert.equal(env.pending(), 1);
});

test('tilt leans a card towards the pointer, flat in the middle', () => {
  const rect = { left: 100, top: 100, width: 200, height: 100 };
  assert.deepEqual(tiltAngles(200, 150, rect, 6), { rx: 0, ry: 0 });
  const right = tiltAngles(300, 150, rect, 6);
  assert.equal(right.ry, 6);
  const top = tiltAngles(200, 100, rect, 6);
  assert.equal(top.rx, 6);
});

test('tilt is off for reduced motion and touch screens', () => {
  let added = 0;
  const root = { addEventListener: () => { added += 1; }, removeEventListener() {} };
  attachTilt(root, { win: { matchMedia: (q) => ({ matches: q.includes('reduced-motion') }) } });
  attachTilt(root, { win: { matchMedia: (q) => ({ matches: q.includes('hover: none') }) } });
  assert.equal(added, 0);
  attachTilt(root, { win: { matchMedia: () => ({ matches: false }) } });
  assert.ok(added > 0);
});
