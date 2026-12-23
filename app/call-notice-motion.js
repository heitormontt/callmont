'use strict';

function animateCallNoticeExit(element, distance, collapse = false) {
  if (document.hidden || document.documentElement.hasAttribute('data-window-hidden') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches || !element.getClientRects().length) return;

  const { opacity, transform } = getComputedStyle(element);
  const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
  const from = { opacity, transform };
  const to = { opacity: 0, transform: matrix.translate(0, distance).scale(.985).toString() };
  if (collapse) {
    from.height = element.getBoundingClientRect().height + 'px';
    to.height = '0px';
  }

  return element.animate([from, to], {
    duration: 190,
    easing: 'cubic-bezier(.32, 0, .62, 1)',
    fill: 'forwards',
  });
}
