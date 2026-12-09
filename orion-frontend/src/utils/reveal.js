// Scroll reveal in 3D: anything marked data-reveal starts tipped back and
// pushed into the page (styles.css), then swings up into place the first
// time it scrolls into view. Siblings follow one another a beat apart.
// Reduced motion, or a browser without IntersectionObserver, shows
// everything at once.

const STAGGER_MS = 90;

// Delay for the index-th revealed child of one parent, capped so a long list
// does not keep you waiting.
export function staggerDelay(index, step = STAGGER_MS, max = 6) {
  return Math.min(index, max) * step;
}

export function attachReveal(root, { win = window } = {}) {
  const items = [...root.querySelectorAll('[data-reveal]')];
  const still = win.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Once it has landed, drop the reveal rules so the element's own
  // transitions (the tilt cards') take over again.
  function settle(el) {
    el.removeAttribute('data-reveal');
    el.classList.remove('is-revealed');
    el.style.removeProperty('--reveal-delay');
  }

  if (still || typeof win.IntersectionObserver !== 'function') {
    items.forEach(settle);
    return () => {};
  }

  const seen = new Map(); // parent -> how many of its children are set up
  for (const el of items) {
    const count = seen.get(el.parentNode) || 0;
    seen.set(el.parentNode, count + 1);
    el.style.setProperty('--reveal-delay', `${staggerDelay(count)}ms`);
  }

  function onEnd(event) {
    if (event.target === event.currentTarget && event.propertyName === 'transform') {
      event.currentTarget.removeEventListener('transitionend', onEnd);
      settle(event.currentTarget);
    }
  }

  const observer = new win.IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      entry.target.addEventListener('transitionend', onEnd);
      entry.target.classList.add('is-revealed');
    }
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });

  items.forEach((el) => observer.observe(el));
  return () => {
    observer.disconnect();
    items.forEach((el) => el.removeEventListener('transitionend', onEnd));
  };
}
