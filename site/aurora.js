// The same light field runs in a worker, or directly on smaller canvases
// when the browser cannot transfer rendering off the main thread.
function lightField(canvas) {
  const context = canvas.getContext("2d");
  let buffer;
  const { sin, cos, abs, exp, min, max } = Math;
  const noise = new Float32Array(2048);
  let seed = 42;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < noise.length; i++) noise[i] = random() - .5;
  function sample(z) {
    const i = Math.floor(z);
    const f = z - i;
    return noise[i & 2047] * (1 - f) + noise[(i + 1) & 2047] * f;
  }

  // Each column samples a continuous sheet of light. The bright lower edge
  // falls off quickly, while the thin rays above it dissolve into the sky.
  const curtain = new Float32Array(1024);
  for (let i = 0; i < curtain.length; i++) {
    const d = (i - 768) / 768;
    curtain[i] = (d > 0 ? exp(-d * 30) : exp(d * 4.8)) * .66 +
      exp(-abs(d) * 62) * .28 + exp(-abs(d) * 9) * .19;
  }

  return ({ width, height, x, y, scroll, time, pulse }) => {
    if (!buffer || buffer.width !== width || buffer.height !== height) {
      canvas.width = width;
      canvas.height = height;
      buffer = context.createImageData(width, height);
    }
    const data = buffer.data;
    const t = time;
    const movement = scroll * 1.3;
    const phase = t * .34 + movement;
    const portrait = width < height * .84;
    const center = .5 + x * .044;
    const age = t - pulse;
    for (let col = 0; col < width; col++) {
      const u = col / width;
      const side = u - center;
      const d = abs(side) * 2;
      const wing = min(1, d ** 1.45 * 1.15);
      const v = u + .021 * sin(phase + u * 9) + .027 * cos(t * .26 - u * 6) + x * .016;
      const fold = sin(v * 15 + phase) * .038 + sin(v * 30 - phase * .7) * .016 +
        sin(v * 48 + phase * .6) * .006;
      const base = (portrait ? .81 : .77) - .43 * d ** 1.7 + fold +
        .045 * sin(v * 8 - phase * 1.4) + .085 * y * wing - .075 * sin(movement);
      const second = base + .14 * cos(v * 8 + phase * .65) + .074;
      const rays = sample(v * 36 + t * .6) * .27 + sample(v * 130 - phase) * .22 +
        sample(v * 370 + phase * .65) * .12 + sample(v * 780) * .07;
      const flare = age < 1.6 ? exp(-((d - age * .87) ** 2) * 30) * (1 - age / 1.6) : 0;
      const energy = (.24 + .76 * wing) * (.87 + rays + .14 * sin(v * 21 + phase)) + flare;
      const scale = 768 / (height * (.82 + .22 * cos(phase + v * 16) + rays * .6));
      const top = base * height;
      const back = second * height;
      const blue = .5 + .5 * sin(v * 10 - phase * .75);
      for (let row = 0, offset = col * 4; row < height; row++, offset += width * 4) {
        const a = ((row - top) * scale + 768) | 0;
        const b = ((row - back) * scale * 1.26 + 768) | 0;
        const light = (a >= 0 && a < 1024 ? curtain[a] : 0) * energy;
        const echo = (b >= 0 && b < 1024 ? curtain[b] : 0) * (.16 + wing * .48);
        // Encode brightness in alpha so normal compositing can draw the sky
        // without a full-resolution screen blend on each display refresh.
        const green = (195 + blue * 43) * light + 99 * echo;
        const cyan = 184 * light + 171 * echo;
        const alpha = max(green, cyan);
        const factor = 255 / min(255, max(1, alpha));
        data[offset] = (22 * light + 8 * echo) * factor;
        data[offset + 1] = green * factor;
        data[offset + 2] = cyan * factor;
        data[offset + 3] = alpha;
      }
    }
    context.putImageData(buffer, 0, 0);
  };
}

// Render on the worker's own display clock. The page only sends changes to
// the scene, so moving the logo never waits for a round trip to the worker.
function animateField(canvas) {
  const draw = lightField(canvas);
  let state;
  let frame = 0;
  let last = 0;
  let time = 0;
  let pulse = -10;
  let quality = 1;
  let drawCost = 0;
  let samples = 0;

  function render() {
    draw({
      ...state, time, pulse,
      width: Math.ceil(state.width * quality),
      height: Math.ceil(state.height * quality),
    });
  }

  function tick(now) {
    // The gallery covers most of the sky. Give its moving screenshots priority.
    if (!last || !state.dim || now - last >= 1000 / 24 - 1) {
      if (last) time += Math.min(.1, (now - last) / 1000);
      last = now;
      const start = performance.now();
      render();
      // Adjust only the soft light field. Average a full run of frames so a
      // single resize or a slow startup frame cannot lower the resolution.
      drawCost += performance.now() - start;
      if (++samples === 60) {
        const average = drawCost / samples;
        const budget = typeof document === "undefined" ? 7 : 4;
        if (average > budget) quality = Math.max(.55, quality - .15);
        else if (average < budget * .4) quality = Math.min(1, quality + .15);
        samples = drawCost = 0;
      }
    }
    frame = requestAnimationFrame(tick);
  }

  return (next) => {
    const enteringStill = next.still && !state?.still;
    const resized = next.width !== state?.width || next.height !== state?.height;
    if (state && next.flash !== state.flash) pulse = time;
    state = next;
    if (state.running) {
      if (!frame) frame = requestAnimationFrame(tick);
    } else {
      if (frame) cancelAnimationFrame(frame);
      frame = last = 0;
      if (state.still && (resized || enteringStill)) {
        time = 0;
        pulse = -10;
        render();
      }
    }
  };
}

if (typeof document === "undefined") {
  let update;
  self.onmessage = ({ data }) => {
    if (data.canvas) update = animateField(data.canvas);
    else update(data);
  };
}

function createAurora(sky) {
  const stars = sky.querySelector(".stars");
  let canvas = sky.querySelector(".aurora");
  const space = stars.getContext("2d");
  if (!space) return null;

  const scene = { x: 0, y: 0, scroll: 0, dim: false, flash: 0 };
  let worker, update;
  let active = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let viewportWidth, viewportHeight, density;

  function sync() {
    scene.running = active && !document.hidden;
    scene.still = !active;
    if (worker) worker.postMessage(scene);
    else update({ ...scene });
  }

  function useLocalCanvas() {
    worker?.terminate();
    worker = null;
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    canvas = fresh;
    update = animateField(canvas);
    viewportWidth = 0;
    resize();
  }

  function resize() {
    const width = sky.clientWidth;
    const height = sky.clientHeight;
    const dpi = Math.min(devicePixelRatio, 2);
    if (width === viewportWidth && height === viewportHeight && dpi === density) return;
    viewportWidth = width;
    viewportHeight = height;
    density = dpi;
    const ratio = Math.min(1, (worker ? 760 : 490) / width, (worker ? 430 : 285) / height);
    scene.width = Math.max(1, Math.ceil(width * ratio));
    scene.height = Math.max(1, Math.ceil(height * ratio));
    stars.width = Math.ceil(width * dpi);
    stars.height = Math.ceil(height * dpi);
    space.scale(dpi, dpi);
    let seed = 94;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < width * height / 1250; i++) {
      const r = .28 + random() ** 5 * 1.02;
      space.globalAlpha = .25 + random() * .72;
      space.fillStyle = i % 3 ? "#d4f6ff" : "#76cdff";
      space.beginPath();
      space.arc(random() * width, random() * height, r, 0, 2 * Math.PI);
      space.fill();
    }
    sync();
  }

  document.addEventListener("visibilitychange", sync);
  if (window.Worker && canvas.transferControlToOffscreen && location.protocol !== "file:") {
    try {
      worker = new Worker("aurora.js");
      worker.onerror = useLocalCanvas;
      const surface = canvas.transferControlToOffscreen();
      worker.postMessage({ canvas: surface }, [surface]);
      resize();
    } catch {
      useLocalCanvas();
    }
  } else {
    useLocalCanvas();
  }
  return {
    resize,
    setActive(enabled) {
      active = enabled;
      if (!active) {
        scene.x = scene.y = scene.scroll = 0;
        stars.style.transform = "";
      }
      sync();
    },
    move(x, y) {
      scene.x = x;
      scene.y = y;
      stars.style.transform = "translate3d(" + (-x * 1.3) + "%," + (-y * 1.2) + "%,0)";
      sync();
    },
    travel(progress, inTour) {
      scene.scroll = progress;
      scene.dim = inTour;
      sync();
    },
    flash() {
      scene.flash++;
      sync();
    },
  };
}
