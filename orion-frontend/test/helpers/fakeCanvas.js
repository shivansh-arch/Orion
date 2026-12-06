// A canvas, window and document just real enough for the animation loops.
export function fakeEnv({ reduced = false, hidden = false } = {}) {
  const listeners = {};
  const on = (target) => (type, fn) => { (listeners[`${target}:${type}`] ||= []).push(fn); };
  const off = (target) => (type, fn) => {
    listeners[`${target}:${type}`] = (listeners[`${target}:${type}`] || []).filter((f) => f !== fn);
  };
  let frames = [];
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const canvas = { clientWidth: 800, clientHeight: 600, width: 0, height: 0, getContext: () => ctx };
  const win = {
    devicePixelRatio: 1,
    innerWidth: 800,
    innerHeight: 600,
    matchMedia: (q) => ({ matches: reduced && q.includes('reduced-motion') }),
    requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
    cancelAnimationFrame: () => { frames = []; },
    addEventListener: on('win'), removeEventListener: off('win'),
    getComputedStyle: () => ({ getPropertyValue: () => '192 193 255' }),
  };
  const doc = { hidden, documentElement: {}, addEventListener: on('doc'), removeEventListener: off('doc') };
  let clock = 0;
  return {
    canvas, win, doc, listeners, ctx,
    runFrame() { const f = frames; frames = []; clock += 16; f.forEach((fn) => fn(clock)); return f.length; },
    pending: () => frames.length,
    fire(key) { (listeners[key] || []).forEach((fn) => fn({ clientX: 400, clientY: 300 })); },
  };
}

// The same three promises for every animated canvas.
export function loopContract(test, assert, name, start) {
  test(`${name}: animates, and stops when told`, () => {
    const env = fakeEnv();
    const stop = start(env.canvas, { win: env.win, doc: env.doc });
    assert.equal(env.canvas.width, 800);
    assert.equal(env.runFrame(), 1);
    assert.equal(env.pending(), 1, 'asks for the next frame');
    stop();
    assert.equal(env.pending(), 0);
    for (const [key, fns] of Object.entries(env.listeners)) assert.equal(fns.length, 0, `${key} still listening`);
  });

  test(`${name}: reduced motion draws one still frame and never loops`, () => {
    const env = fakeEnv({ reduced: true });
    start(env.canvas, { win: env.win, doc: env.doc });
    env.runFrame();
    assert.equal(env.pending(), 0);
  });

  test(`${name}: a hidden tab stops asking for frames until it is shown again`, () => {
    const env = fakeEnv();
    start(env.canvas, { win: env.win, doc: env.doc });
    env.doc.hidden = true;
    env.fire('doc:visibilitychange');
    env.runFrame();
    assert.equal(env.pending(), 0);
    env.doc.hidden = false;
    env.fire('doc:visibilitychange');
    assert.equal(env.pending(), 1);
  });
}
