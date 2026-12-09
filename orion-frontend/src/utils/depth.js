// Hero depth: writes three CSS variables on the hero section and styles.css
// does the rest.
//   --px, --py  where the pointer is, -0.5 to 0.5 across the window; layers
//               marked data-depth shift by different amounts, so they read
//               as sitting at different distances (parallax).
//   --scroll    0 at the top, 1 once the hero has scrolled away; the text
//               tips back and fades as you leave it.
// Off for reduced motion. Touch screens get the scroll part only.

// How far the hero has scrolled away, 0 to 1.
export function heroScroll(scrollY, height) {
  if (!(height > 0)) return 0;
  return Math.min(1, Math.max(0, scrollY / height));
}

export function attachDepth(hero, { win = window } = {}) {
  if (!hero || win.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const touch = win.matchMedia('(hover: none)').matches;
  let raf = 0;
  let px = 0;
  let py = 0;

  function paint() {
    raf = 0;
    hero.style.setProperty('--px', px.toFixed(3));
    hero.style.setProperty('--py', py.toFixed(3));
    hero.style.setProperty('--scroll', heroScroll(win.scrollY, hero.offsetHeight).toFixed(3));
  }
  // At most one style write per frame, however fast the events come.
  function request() {
    if (!raf) raf = win.requestAnimationFrame(paint);
  }
  function onPointer(event) {
    px = event.clientX / win.innerWidth - 0.5;
    py = event.clientY / win.innerHeight - 0.5;
    request();
  }

  if (!touch) win.addEventListener('pointermove', onPointer);
  win.addEventListener('scroll', request, { passive: true });
  request();

  return () => {
    win.cancelAnimationFrame(raf);
    raf = 0;
    win.removeEventListener('pointermove', onPointer);
    win.removeEventListener('scroll', request);
  };
}
