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
  const angles = Array.from({ length: samples + 1 }, (_, index) => {
    const angle = index / samples * Math.PI * 2;
    return { cosine: Math.cos(angle), sine: Math.sin(angle), lobeCosine: Math.cos(angle * 3), lobeSine: Math.sin(angle * 3) };
  });
  let windowVisible = true;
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
      const phase = progress * Math.PI;
      const pulse = Math.sin(phase);
      const phaseCosine = Math.cos(phase);
      const accent = index % 3 === 1;
      const opacity = pulse * (accent ? .67 : .37) * intensity;
      context.beginPath();

      // The front opens toward the right as it travels, following the mark's voice waves.
      for (let index = 0; index < angles.length; index += 1) {
        const { cosine, sine, lobeSine, lobeCosine } = angles[index];
        const lobe = (lobeSine * phaseCosine + lobeCosine * pulse) * spread * .045;
        const horizontal = cosine * (spread * 1.17 + lobe) * stretch;
        const vertical = sine * (spread * .78 + lobe);
        const x = centerX + horizontal;
        const y = centerY + vertical - horizontal * .17;
        if (index === 0) context.moveTo(x, y);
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

  function canAnimate() {
    return windowVisible && visible && !document.hidden && !reducedMotion.matches && width > 0;
  }

  function animate(now) {
    if (!canAnimate()) {
      frameId = 0;
      return;
    }
    if (lastPaint === undefined || now - lastPaint >= 1000 / 30) {
      if (lastPaint !== undefined) signalTime += Math.min(now - lastPaint, 60);
      lastPaint = now;
      paint();
    }
    frameId = requestAnimationFrame(animate);
  }

  function syncMotion() {
    const shouldAnimate = canAnimate();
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
  window.callmont?.onWindowVisibility((shown) => {
    windowVisible = shown;
    syncMotion();
  });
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
