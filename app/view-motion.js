'use strict';

const reducedViewMotion = matchMedia('(prefers-reduced-motion: reduce)');

function animateView(element, distance = 7) {
  if (reducedViewMotion.matches || !element.getClientRects().length) return;
  for (const animation of element.getAnimations()) {
    if (animation.id === 'view-entry') animation.cancel();
  }
  const animation = element.animate([
    { opacity: .62, translate: '0 ' + distance + 'px' },
    { opacity: 1, translate: 'none' },
  ], { duration: 220, easing: 'cubic-bezier(.18, .75, .24, 1)' });
  animation.id = 'view-entry';
}

reducedViewMotion.addEventListener('change', ({ matches }) => {
  if (!matches) return;
  for (const animation of document.getAnimations()) {
    if (animation.id === 'view-entry') animation.cancel();
  }
});
