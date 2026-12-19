'use strict';

function startBrandSignal(canvas, {
  anchorX = .42,
  anchorY = .51,
  stretch = 1,
  intensity = 1,
  waveCount = 7,
  samples = 64,
  cycle = 8400,
  maxScale = 1.5,
  bloom = 0,
} = {}) {
  const context = canvas?.getContext('2d');
  if (!context) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0;
  let height = 0;
  let ink;
  let visible = false;
  let frameId = 0;
  let lastPaint;
  let signalTime = cycle * .29;

  function paint() {
    if (!width || !height) return;
    context.clearRect(0, 0, width, height);
    const extent = Math.min(width, height);
    const originX = width * anchorX;
    const originY = height * anchorY;
    context.strokeStyle = ink;

    for (let index = 0; index < waveCount; index += 1) {
      const progress = (signalTime / cycle + index / waveCount) % 1;
      const spread = extent * (.12 + progress * .83);
      const centerX = originX + spread * .27 * stretch;
      const centerY = originY - spread * .1;
      const pulse = Math.sin(progress * Math.PI);
      const accent = index % 3 === 1;
      const opacity = pulse * (accent ? .67 : .37) * intensity;
      context.beginPath();

      // The front opens toward the right as it travels, following the mark's voice waves.
      for (let sample = 0; sample <= samples; sample += 1) {
        const angle = sample / samples * Math.PI * 2;
        const lobe = Math.sin(angle * 3 + progress * Math.PI) * spread * .045;
        const horizontal = Math.cos(angle) * (spread * 1.17 + lobe) * stretch;
        const vertical = Math.sin(angle) * (spread * .78 + lobe);
        const x = centerX + horizontal;
        const y = centerY + vertical - horizontal * .17;
        if (sample === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.closePath();
      if (bloom) {
        context.globalAlpha = opacity * .12;
        context.lineWidth = bloom;
        context.stroke();
      }
      context.globalAlpha = opacity;
      context.lineWidth = accent ? 1.6 : 1;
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
    const shouldAnimate = visible && !document.hidden && !reducedMotion.matches && width > 0;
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
      const scale = Math.min(window.devicePixelRatio || 1, maxScale);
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

  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncMotion();
  }).observe(canvas);
  document.addEventListener('visibilitychange', syncMotion);
  reducedMotion.addEventListener('change', syncMotion);
  resize();
}

startBrandSignal(document.getElementById('login-signal'), {
  anchorX: .46, anchorY: .47, stretch: 1.18, intensity: .74,
});
const ambientSignal = {
  stretch: 1.48,
  intensity: .62,
  waveCount: 8,
  samples: 192,
  cycle: 16800,
  maxScale: 1,
  bloom: 12,
};
startBrandSignal(document.getElementById('workspace-signal'), {
  ...ambientSignal, anchorX: .53, anchorY: .02,
});
startBrandSignal(document.getElementById('room-access-signal'), {
  ...ambientSignal, anchorX: .31, anchorY: .32,
});
startBrandSignal(document.getElementById('call-signal'), {
  ...ambientSignal, anchorX: .73, anchorY: .04,
});
