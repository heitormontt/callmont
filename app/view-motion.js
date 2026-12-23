'use strict';

const reducedViewMotion = matchMedia('(prefers-reduced-motion: reduce)');
let viewWindowVisible = true;
let skipViewTransition;

function canAnimateView() {
  return viewWindowVisible && !document.hidden && !reducedViewMotion.matches;
}

function animateView(element, distance = 7) {
  if (!canAnimateView() || !element.getClientRects().length) return;
  for (const animation of element.getAnimations()) {
    if (animation.id === 'view-entry') animation.cancel();
  }
  const animation = element.animate([
    { opacity: .62, translate: '0 ' + distance + 'px' },
    { opacity: 1, translate: 'none' },
  ], { duration: 220, easing: 'cubic-bezier(.18, .75, .24, 1)' });
  animation.id = 'view-entry';
}

function transitionView(types, update) {
  skipViewTransition?.();
  if (!canAnimateView() || !document.startViewTransition) return update();

  const view = Promise.withResolvers();
  let applied = false;
  let fallback;
  function applyOnce() {
    if (applied) return;
    applied = true;
    clearTimeout(fallback);
    try { view.resolve(update()); }
    catch (error) { view.reject(error); }
  }

  let transition;
  try { transition = document.startViewTransition({ types, update: applyOnce }); }
  catch { applyOnce(); return view.promise; }

  function clear() {
    if (skipViewTransition === skip) skipViewTransition = undefined;
  }
  function skip() {
    clear();
    try { transition.skipTransition(); }
    catch { /* The update still needs to run if the animation is no longer available. */ }
    applyOnce();
  }
  skipViewTransition = skip;
  if (!applied) fallback = setTimeout(skip, 250);
  void transition.ready.catch(() => {});
  void transition.updateCallbackDone.catch(applyOnce);
  void transition.finished.then(clear, clear);
  return view.promise;
}

function syncViewMotion() {
  if (canAnimateView()) return;
  skipViewTransition?.();
  for (const animation of document.getAnimations()) {
    if (animation.id === 'view-entry') animation.cancel();
  }
}

reducedViewMotion.addEventListener('change', syncViewMotion);
document.addEventListener('visibilitychange', syncViewMotion);
window.callmont.onWindowVisibility((visible) => {
  viewWindowVisible = visible;
  document.documentElement.toggleAttribute('data-window-hidden', !visible);
  syncViewMotion();
});
