// Cards marked .tilt-card lean towards the pointer, with a soft glare that
// follows it (styles.css). --rx and --ry carry the angles to CSS, so a
// .tilt-pop inside (an icon) shifts further than the card and seems to float
// above it. Off for reduced motion and on touch screens.

// Degrees to lean for a pointer at (x, y) over a card's rect.
export function tiltAngles(x, y, rect, max = 6) {
  const across = (x - rect.left) / rect.width - 0.5;
  const down = (y - rect.top) / rect.height - 0.5;
  // `+ 0` turns -0 into 0, so the centre reads as exactly flat.
  return { rx: -down * 2 * max + 0, ry: across * 2 * max + 0 };
}

export function attachTilt(root, { win = window, max = 6 } = {}) {
  const still = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const touch = win.matchMedia('(hover: none)').matches;
  if (still || touch) return () => {};

  function onMove(event) {
    const card = event.target.closest?.('.tilt-card');
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const { rx, ry } = tiltAngles(event.clientX, event.clientY, rect, max);
    card.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
    card.style.setProperty('--rx', rx.toFixed(2));
    card.style.setProperty('--ry', ry.toFixed(2));
    card.style.setProperty('--glare-x', `${((event.clientX - rect.left) / rect.width) * 100}%`);
    card.style.setProperty('--glare-y', `${((event.clientY - rect.top) / rect.height) * 100}%`);
  }

  function onLeave(event) {
    const card = event.target.closest?.('.tilt-card');
    if (card && !card.contains(event.relatedTarget)) {
      card.style.transform = '';
      card.style.removeProperty('--rx');
      card.style.removeProperty('--ry');
    }
  }

  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerout', onLeave);
  return () => {
    root.removeEventListener('pointermove', onMove);
    root.removeEventListener('pointerout', onLeave);
  };
}
