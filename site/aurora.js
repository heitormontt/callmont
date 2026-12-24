// The same light field runs in a worker, or directly on smaller canvases
// when the browser cannot transfer rendering off the main thread.
function lightField(canvas) {
  const context = canvas.getContext("2d", { alpha: false });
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
        data[offset] = 22 * light + 8 * echo;
        data[offset + 1] = (195 + blue * 43) * light + 99 * echo;
        data[offset + 2] = 184 * light + 171 * echo;
        data[offset + 3] = 255;
      }
    }
    context.putImageData(buffer, 0, 0);
  };
}

if (typeof document === "undefined") {
  let draw;
  self.onmessage = ({ data }) => {
    if (data.canvas) {
      draw = lightField(data.canvas);
      return;
    }
    draw(data);
    self.postMessage("ready");
  };
}

function createAurora(sky) {
  const stars = sky.querySelector(".stars");
  let canvas = sky.querySelector(".aurora");
  const space = stars.getContext("2d");
  if (!space) return null;

  let width, height, frame = 0, time = 0, last = 0;
  let active = false, dim = false, scroll = 0, x = 0, y = 0, pulse = -10;
  let worker, draw, busy = false, pending = false;

  function useLocalCanvas() {
    worker?.terminate();
    worker = null;
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    canvas = fresh;
    draw = lightField(canvas);
    resize();
  }

  // Keep only the latest pointer and scroll position if a frame is still drawing.
  function paint() {
    if (busy && worker) {
      pending = true;
      return;
    }
    const state = { width, height, x, y, scroll, time, pulse };
    if (worker) {
      busy = true;
      pending = false;
      worker.postMessage(state);
    } else {
      draw(state);
    }
  }

  function resize() {
    const dpi = Math.min(devicePixelRatio, 2);
    const ratio = Math.min(1, (worker ? 760 : 490) / innerWidth, (worker ? 430 : 285) / innerHeight);
    width = Math.ceil(innerWidth * ratio);
    height = Math.ceil(innerHeight * ratio);
    stars.width = Math.ceil(innerWidth * dpi);
    stars.height = Math.ceil(innerHeight * dpi);
    space.scale(dpi, dpi);
    let seed = 94;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < innerWidth * innerHeight / 1250; i++) {
      const r = .28 + random() ** 5 * 1.02;
      space.globalAlpha = .25 + random() * .72;
      space.fillStyle = i % 3 ? "#d4f6ff" : "#76cdff";
      space.beginPath();
      space.arc(random() * innerWidth, random() * innerHeight, r, 0, 2 * Math.PI);
      space.fill();
    }
    paint();
  }


  function tick(now) {
    if (now - last >= (dim ? 80 : 32)) {
      if (last) time += Math.min(.1, (now - last) / 1000);
      last = now;
      paint();
    }
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    cancelAnimationFrame(frame);
    last = 0;
    if (active && !document.hidden) frame = requestAnimationFrame(tick);
  }
  document.addEventListener("visibilitychange", sync);
  if (window.Worker && canvas.transferControlToOffscreen && location.protocol !== "file:") {
    try {
      worker = new Worker("aurora.js");
      worker.onmessage = () => {
        busy = false;
        if (pending && !document.hidden) paint();
      };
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
        x = y = scroll = 0;
        pulse = -10;
        stars.style.transform = "";
        paint();
      }
      sync();
    },
    move(px, py) {
      x = px;
      y = py;
      stars.style.transform = "translate3d(" + (-x * 1.3) + "%," + (-y * 1.2) + "%,0)";
    },
    travel(progress, inTour) {
      scroll = progress;
      dim = inTour;
    },
    flash() { pulse = time; },
  };
}
