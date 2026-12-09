import test from 'node:test';
import assert from 'node:assert/strict';
import { attachReveal, staggerDelay } from '../src/utils/reveal.js';
import { attachDepth, heroScroll } from '../src/utils/depth.js';
import { flyThrough, startConstellation } from '../src/utils/constellation.js';
import { fakeEnv } from './helpers/fakeCanvas.js';

const media = (matches = []) => (q) => ({ matches: matches.some((m) => q.includes(m)) });

// An element just real enough for reveal.js and depth.js.
function fakeEl(parentNode = 'p1') {
  const attrs = new Set(['data-reveal']);
  const classes = new Set();
  const props = {};
  const listeners = {};
  return {
    parentNode, attrs, classes, props, listeners, offsetHeight: 800,
    removeAttribute: (a) => attrs.delete(a),
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) },
    style: { setProperty: (k, v) => { props[k] = v; }, removeProperty: (k) => { delete props[k]; } },
    addEventListener: (t, fn) => { listeners[t] = fn; },
    removeEventListener: (t) => { delete listeners[t]; },
  };
}

function fakeObserverWin(extra = {}) {
  const state = { observed: [], disconnected: false, callback: null };
  class IO {
    constructor(cb) { state.callback = cb; }
    observe(el) { state.observed.push(el); }
    unobserve(el) { state.observed = state.observed.filter((e) => e !== el); }
    disconnect() { state.disconnected = true; }
  }
  return { state, win: { matchMedia: media(), IntersectionObserver: IO, ...extra } };
}

test('stagger: each sibling a beat later, capped for long lists', () => {
  assert.equal(staggerDelay(0), 0);
  assert.equal(staggerDelay(2), 180);
  assert.equal(staggerDelay(50), staggerDelay(6));
});

test('reveal: reduced motion shows everything at once', () => {
  const items = [fakeEl(), fakeEl()];
  const root = { querySelectorAll: () => items };
  attachReveal(root, { win: { matchMedia: media(['reduced-motion']), IntersectionObserver: class {} } });
  for (const el of items) assert.ok(!el.attrs.has('data-reveal'));
});

test('reveal: no IntersectionObserver also shows everything', () => {
  const items = [fakeEl()];
  attachReveal({ querySelectorAll: () => items }, { win: { matchMedia: media() } });
  assert.ok(!items[0].attrs.has('data-reveal'));
});

test('reveal: swings in when seen, settles after, and cleans up', () => {
  const items = [fakeEl('a'), fakeEl('a'), fakeEl('b')];
  const { state, win } = fakeObserverWin();
  const stop = attachReveal({ querySelectorAll: () => items }, { win });

  assert.equal(state.observed.length, 3);
  assert.deepEqual(items.map((el) => el.props['--reveal-delay']), ['0ms', '90ms', '0ms']);

  state.callback([{ target: items[0], isIntersecting: true }, { target: items[1], isIntersecting: false }]);
  assert.ok(items[0].classes.has('is-revealed'));
  assert.ok(!items[1].classes.has('is-revealed'));
  assert.equal(state.observed.length, 2, 'a revealed element is no longer watched');

  // Its opacity finishing is not enough; the transform finishing settles it.
  const onEnd = items[0].listeners.transitionend;
  onEnd({ target: items[0], currentTarget: items[0], propertyName: 'opacity' });
  assert.ok(items[0].attrs.has('data-reveal'));
  onEnd({ target: items[0], currentTarget: items[0], propertyName: 'transform' });
  assert.ok(!items[0].attrs.has('data-reveal'));
  assert.ok(!items[0].classes.has('is-revealed'));
  assert.equal(items[0].props['--reveal-delay'], undefined);

  stop();
  assert.ok(state.disconnected);
});

test('hero scroll runs 0 to 1 and never past', () => {
  assert.equal(heroScroll(0, 800), 0);
  assert.equal(heroScroll(400, 800), 0.5);
  assert.equal(heroScroll(5000, 800), 1);
  assert.equal(heroScroll(-50, 800), 0);
  assert.equal(heroScroll(100, 0), 0);
});

function depthWin(matches = []) {
  const listeners = {};
  let frames = [];
  return {
    listeners,
    run() { const f = frames; frames = []; f.forEach((fn) => fn()); },
    win: {
      matchMedia: media(matches), innerWidth: 1000, innerHeight: 800, scrollY: 200,
      addEventListener: (t, fn) => { listeners[t] = fn; },
      removeEventListener: (t) => { delete listeners[t]; },
      requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
      cancelAnimationFrame: () => { frames = []; },
    },
  };
}

test('depth: writes pointer and scroll to CSS, and stops cleanly', () => {
  const hero = fakeEl();
  const env = depthWin();
  const stop = attachDepth(hero, { win: env.win });
  env.listeners.pointermove({ clientX: 1000, clientY: 0 });
  env.run();
  assert.equal(hero.props['--px'], '0.500');
  assert.equal(hero.props['--py'], '-0.500');
  assert.equal(hero.props['--scroll'], '0.250');
  stop();
  assert.deepEqual(Object.keys(env.listeners), []);
});

test('depth: off for reduced motion; touch keeps scroll but not the pointer', () => {
  const still = depthWin(['reduced-motion']);
  attachDepth(fakeEl(), { win: still.win });
  assert.deepEqual(Object.keys(still.listeners), []);

  const touch = depthWin(['hover: none']);
  attachDepth(fakeEl(), { win: touch.win });
  assert.deepEqual(Object.keys(touch.listeners), ['scroll']);
});

test('fly-through: still at the top, zoomed, turned and faded a screen down', () => {
  assert.deepEqual(flyThrough(0), { zoom: 1, spin: 0, fade: 1 });
  const end = flyThrough(1);
  assert.ok(end.zoom > 2 && end.spin > 1 && end.fade < 0.2);
  assert.deepEqual(flyThrough(3), end, 'clamped past the hero');
  const mid = flyThrough(0.5);
  assert.ok(mid.zoom > 1 && mid.zoom < end.zoom);
});

test('the constellation draws with the page scrolled', () => {
  const env = fakeEnv();
  env.win.scrollY = 300;
  const stop = startConstellation(env.canvas, { win: env.win, doc: env.doc });
  assert.equal(env.runFrame(), 1);
  stop();
});
