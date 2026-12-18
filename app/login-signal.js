'use strict';

function startLoginSignal() {
  const canvas = document.getElementById('login-signal');
  const context = canvas.getContext('2d');
  const toggle = document.getElementById('toggle-login-motion');
  if (!context) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const waveCount = 7;
  const cycle = 8400;
  let width = 0;
  let height = 0;
  let ink;
  let visible = false;
  let paused = false;
  let frameId = 0;
  let lastPaint;
  let signalTime = cycle * .29;

  function paint() {
    if (!width || !height) return;
    context.clearRect(0, 0, width, height);
    const extent = Math.min(width, height);
    const originX = width * .42;
    const originY = height * .51;
    context.strokeStyle = ink;

    for (let index = 0; index < waveCount; index += 1) {
      const progress = (signalTime / cycle + index / waveCount) % 1;
      const spread = extent * (.12 + progress * .83);
      const centerX = originX + spread * .27;
      const centerY = originY - spread * .1;
      const pulse = Math.sin(progress * Math.PI);
      const accent = index % 3 === 1;
      context.globalAlpha = pulse * (accent ? .67 : .37);
      context.lineWidth = accent ? 1.6 : 1;
      context.beginPath();

      // The front opens toward the right as it travels, following the mark's voice waves.
      for (let sample = 0; sample <= 64; sample += 1) {
        const angle = sample / 64 * Math.PI * 2;
        const lobe = Math.sin(angle * 3 + progress * Math.PI) * spread * .045;
        const horizontal = Math.cos(angle) * (spread * 1.17 + lobe);
        const vertical = Math.sin(angle) * (spread * .78 + lobe);
        const x = centerX + horizontal;
        const y = centerY + vertical - horizontal * .17;
        if (sample === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.closePath();
      context.stroke();
    }
    context.globalAlpha = 1;
  }

  function animate(now) {
    if (lastPaint === undefined || now - lastPaint >= 1000 / 30) {
      if (lastPaint !== undefined) signalTime += Math.min(now - lastPaint, 60);
      lastPaint = now;
      paint();
    }
    frameId = requestAnimationFrame(animate);
  }

  function syncMotion() {
    const shouldAnimate = visible && !document.hidden && !paused && !reducedMotion.matches && width > 0;
    toggle.hidden = reducedMotion.matches || !width;
    if (shouldAnimate && !frameId) {
      lastPaint = undefined;
      frameId = requestAnimationFrame(animate);
    } else if (!shouldAnimate && frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (width && height) {
      const scale = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      ink = context.createLinearGradient(0, height, width, 0);
      ink.addColorStop(0, '#133b51');
      ink.addColorStop(.37, '#2b8ca6');
      ink.addColorStop(.67, '#65e9ef');
      ink.addColorStop(1, '#194158');
      paint();
    }
    syncMotion();
  }

  toggle.addEventListener('click', () => {
    paused = !paused;
    toggle.querySelector('span').textContent = paused ? 'Retomar animação' : 'Pausar animação';
    toggle.querySelector('use').setAttribute('href', paused ? '#i-motion-play' : '#i-motion-pause');
    syncMotion();
  });
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncMotion();
  }).observe(canvas);
  document.addEventListener('visibilitychange', syncMotion);
  reducedMotion.addEventListener('change', syncMotion);
  resize();
}

startLoginSignal();
