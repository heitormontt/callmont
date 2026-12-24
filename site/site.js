const repository = "heitormontt/callmont";
const releasePage = "https://github.com/" + repository + "/releases/latest";
const releaseApi = "https://api.github.com/repos/" + repository + "/releases/latest";
const installerPrefix = "/" + repository + "/releases/download/";
const byteFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
let releaseRequest;
let downloadPending = false;

function getInstaller(release) {
  if (!Array.isArray(release.assets)) return null;

  return release.assets.find((asset) => {
    if (!/^Callmont-Setup-[\w.+-]+-x64\.exe$/i.test(asset?.name) || asset.state !== "uploaded") {
      return false;
    }

    if (typeof asset.browser_download_url !== "string") return false;
    let url;
    try {
      url = new URL(asset.browser_download_url);
    } catch {
      return false;
    }
    return url.origin === "https://github.com" &&
      url.pathname.startsWith(installerPrefix) &&
      url.pathname.endsWith("/" + asset.name);
  }) ?? null;
}

const releaseDate = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "long",
  timeZone: "America/Sao_Paulo",
});

// The repository lists changes in Markdown before the installation instructions.
function readChanges(body) {
  if (typeof body !== "string") return [];
  const items = [];
  const paragraphs = [];
  for (const line of body.split(/\r?\n/)) {
    const text = line.trim();
    if (/^(?:#{1,6}\s+)?(?:instalação|instalador|download|sha-?256|mudanças desde|full changelog)\b/i.test(text)) break;
    if (!text || text.startsWith("#") || text.includes("/compare/")) continue;
    const bullet = text.match(/^(?:[-*+]|\d+[.)])\s+(.+)/);
    const content = (bullet ? bullet[1] : text)
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\*\*|__|\x60/g, "");
    if (bullet) items.push(content);
    else if (items.length && /^\s+/.test(line)) items[items.length - 1] += " " + content;
    else paragraphs.push(content);
  }
  return items.length ? items : paragraphs;
}

function showRelease(release, installer) {
  const version = release.tag_name;
  const date = new Date(release.published_at);
  const published = document.querySelector(".release-info time");
  published.hidden = !release.published_at || Number.isNaN(date.getTime());
  if (!published.hidden) {
    published.dateTime = date.toISOString();
    published.textContent = releaseDate.format(date);
  }

  document.querySelector("[data-release-version]").textContent = version;
  document.querySelector("[data-installer-meta]").textContent = installer?.size > 0
    ? " · " + byteFormatter.format(installer.size / 1_000_000) + " MB"
    : "";
  document.querySelector(".release-notes").href =
    "https://github.com/" + repository + "/releases/tag/" + encodeURIComponent(version);

  const changes = readChanges(release.body);
  const list = document.querySelector(".changes");
  list.replaceChildren(...changes.map(change => {
    const item = document.createElement("li");
    item.textContent = change;
    return item;
  }));
  list.hidden = changes.length === 0;
}

async function requestLatestRelease() {
  try {
    const response = await fetch(releaseApi, {
      cache: "no-cache",
      credentials: "omit",
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return null;

    const release = await response.json();
    if (typeof release?.tag_name !== "string" || !release.tag_name.trim() || release.draft || release.prerelease) {
      return null;
    }

    const installer = getInstaller(release);
    showRelease(release, installer);
    return installer;
  } catch {
    return null;
  }
}

function refreshRelease() {
  releaseRequest ??= requestLatestRelease().finally(() => { releaseRequest = undefined; });
  return releaseRequest;
}

for (const link of document.querySelectorAll("[data-download]")) {
  link.addEventListener("click", async (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (downloadPending) return;

    const status = link.closest(".cta").querySelector("[data-download-status]");
    downloadPending = true;
    status.textContent = "Consultando a versão mais recente…";
    const installer = await refreshRelease();
    downloadPending = false;

    status.textContent = installer ? "Solicitação de download enviada ao GitHub." : "Abrindo a versão mais recente no GitHub…";
    window.location.assign(installer?.browser_download_url ?? releasePage);
  });
}


refreshRelease();

const $ = (selector) => document.querySelector(selector);
const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
const clamp = (n) => Math.min(1, Math.max(0, n));
const smooth = (n) => n * n * (3 - 2 * n);
const header = $("header");
const slot = $(".slot");
const carrier = $(".carrier");
const dock = $(".dock");
const sky = window.createAurora?.($(".sky"));
const emblem = $(".emblem");
const eyes = $(".eyes");
const halo = $(".halo");
const signals = [...document.querySelectorAll(".sound")];
const tour = $(".tour");
const stage = $(".stage");
const outro = $(".outro");
const chapters = [...document.querySelectorAll("figure")];
const frames = $(".frames");
const pulse = $(".pulse");
const choices = [...document.querySelectorAll(".choices a")];
const menu = [...document.querySelectorAll(".bar nav a")];
const selection = $(".selection");
const slides = chapters.map(chapter => ({
  caption: chapter.querySelector("figcaption"),
  panel: chapter.querySelector(".window"),
}));
let bounds;
let frame;
let current = -1;

// An uneven envelope gives both sides of the mark the rhythm of a voice.
const envelope = [8, 13, 24, 38, 21, 49, 73, 57, 30, 44, 22, 14, 26, 48, 36, 17, 11, 15, 25, 18, 32, 20, 12, 9, 15, 8, 6, 5, 4];
signals.forEach((signal, side) => {
  envelope.forEach((height, i) => {
    const bar = document.createElement("i");
    bar.style.height = height + "%";
    bar.style.opacity = 1 - (i / envelope.length) ** 1.4;
    bar.style.animationDelay = -(i * .36 + side * .6) + "s";
    bar.style.animationDuration = 1.2 + (i % 5) * .18 + "s";
    signal.append(bar);
  });
});

function measure() {
  const start = slot.getBoundingClientRect();
  const end = dock.getBoundingClientRect();
  const top = start.top + scrollY;
  const tourTop = tour.getBoundingClientRect().top + scrollY;
  const available = Math.min(innerHeight, tourTop) - header.offsetHeight;
  const fits = available >= 490 && (innerWidth > 620 || available >= innerWidth * .7 + 240);
  const pin = !reduced.matches && fits;
  tour.classList.toggle("pinned", pin);
  const stageHeight = stage.offsetHeight;
  const tourHeight = tour.offsetHeight;
  bounds = {
    pin, tourTop, tourHeight, range: tourHeight - stageHeight,
    width: start.width, x: start.left, y: top, endX: end.left, endY: end.top,
    ratio: end.width / start.width, travel: Math.max(160, top + start.height * .75),
  };
  if (!reduced.matches) carrier.style.width = start.width + "px";
  prepareFlight();
  current = -1;
}

// Use the browser's scroll clock when available. The same path also drives
// the fallback on browsers without pixel ranges on scroll timelines.
function logoTransform(p) {
  const b = bounds;
  const t = smooth(p);
  const x = b.x + (b.endX - b.x) * t;
  const top = b.y + (b.endY - b.y) * p;
  const scale = 1 - (1 - b.ratio) * t;
  return "translate3d(" + x + "px," + top + "px,0) scale(" + scale + ")";
}

function waveTransform(p) {
  return "scale(" + (1 - .62 * smooth(p)) + "," + (1 + .6 * Math.sin(p * Math.PI)) + ")";
}

const scrollClock = window.ScrollTimeline && window.Animation && "rangeEnd" in Animation.prototype
  ? new ScrollTimeline({ source: root, axis: "block" }) : null;
const flights = [];

function clearFlight() {
  for (const animation of flights) animation.cancel();
  flights.length = 0;
}

function prepareFlight() {
  clearFlight();
  if (!scrollClock || reduced.matches) return;
  const options = {
    timeline: scrollClock, rangeStart: "0px", rangeEnd: bounds.travel + "px", fill: "both",
  };
  const steps = Array.from({ length: 25 }, (_, i) => i / 24);
  try {
    flights.push(carrier.animate(steps.map(p => ({ transform: logoTransform(p) })), options));
    flights.push(halo.animate(steps.map(p => ({ opacity: 1 - smooth(p) })), options));
    const wave = steps.map(p => ({ transform: waveTransform(p), opacity: 1 - clamp(p * 1.45) }));
    for (const signal of signals) flights.push(signal.animate(wave, options));
  } catch {
    // Some browsers expose ScrollTimeline before supporting range offsets.
    clearFlight();
  }
}

function renderHero(y) {
  const b = bounds;
  const p = clamp(y / b.travel);
  const docked = p >= 1;
  root.classList.toggle("flying", !docked);
  root.classList.toggle("approaching", p > .55);
  if (carrier.hidden !== docked) carrier.hidden = docked;
  if (pulse.hidden !== (p > .08)) pulse.hidden = p > .08;
  sky?.travel(y / b.tourTop, y >= b.tourTop && y < b.tourTop + b.range);
  if (docked || flights.length) return;

  carrier.style.transform = logoTransform(p);
  halo.style.opacity = 1 - smooth(p);
  for (const signal of signals) {
    signal.style.transform = waveTransform(p);
    signal.style.opacity = 1 - clamp(p * 1.45);
  }
}

function highlight(links, index) {
  links.forEach((link, i) => {
    if (i === index) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
}

// Drive every layer from one position. A new scroll direction immediately
// retargets the same animation, including an in-progress settle.
let previousPosition = 0;
let shown = 0;
let target = 0;
let lastDraw = 0;
let settleTimer;
let slideFrame = 0;

function selectChapter(index) {
  if (index === current) return;
  current = index;
  highlight(choices, index);
  chapters.forEach((chapter, i) => {
    chapter.inert = bounds.pin && i !== index;
  });
}

function positionTabs(value) {
  selection.style.transform = "translate3d(" + value * 100 + "%,0,0)";
  selection.style.opacity = 1;
}

function drawSlides(value) {
  selectChapter(Math.round(value));
  positionTabs(value);
  slides.forEach(({ caption, panel }, i) => {
    const distance = i - value;
    const coming = distance > 0;
    const amount = Math.min(1, Math.abs(distance));
    panel.style.visibility = amount >= 1 ? "hidden" : "visible";
    panel.style.transform = !amount ? "none" : coming
      ? "translate3d(0," + amount * 103 + "%,0)"
      : "translate3d(0," + (-amount * 6) + "%,0) scale(" + (1 - amount * .055) + ")";
    panel.style.opacity = coming ? 1 : 1 - amount * .68;
    caption.style.opacity = clamp(1 - amount * 2.2);
    caption.style.transform = !amount ? "none" : "translate3d(0," + distance * 18 + "px,0)";
  });
}

function advanceSlides(now) {
  slideFrame = 0;
  if (!bounds?.pin) return;
  const elapsed = Math.min(64, now - lastDraw);
  lastDraw = now;
  shown += (target - shown) * (1 - Math.exp(-elapsed / 56));
  if (Math.abs(target - shown) < .001) shown = target;
  drawSlides(shown);
  if (shown !== target) slideFrame = requestAnimationFrame(advanceSlides);
}

function seek(value, instant) {
  target = value;
  if (instant) {
    cancelAnimationFrame(slideFrame);
    slideFrame = 0;
    shown = value;
    drawSlides(value);
  } else if (!slideFrame && shown !== target) {
    lastDraw = performance.now();
    slideFrame = requestAnimationFrame(advanceSlides);
  }
}

function renderTour(y) {
  const { tourTop, range, pin } = bounds;
  clearTimeout(settleTimer);
  if (!pin) {
    if (current === -1) {
      cancelAnimationFrame(slideFrame);
      slideFrame = 0;
      frames.removeAttribute("style");
      for (const { caption, panel } of slides) {
        caption.removeAttribute("style");
        panel.removeAttribute("style");
      }
    }
    selectChapter(chapters.reduce((active, shot, i) =>
      shot.getBoundingClientRect().top < innerHeight * .55 ? i : active, 0));
    positionTabs(current);
    return;
  }

  const position = clamp((y - tourTop) / range) * (chapters.length - 1);
  const base = Math.floor(position);
  const nearest = Math.round(position);
  const instant = current === -1 || root.classList.contains("keyboard");
  const fraction = smooth(clamp((position - base - .18) / .64));
  // After a settle, tiny scrolls in the same direction must not rewind the stack.
  const next = base + fraction;
  const forward = position > previousPosition;
  const destination = forward ? Math.max(next, target) : Math.min(next, target);
  if (instant || position !== previousPosition) seek(instant ? nearest : destination, instant);
  previousPosition = position;
  // Finish on a readable screenshot without moving the scroll bar.
  if (!instant && fraction > 0 && fraction < 1 && target !== nearest) {
    settleTimer = setTimeout(() => seek(nearest, false), 130);
  }

  const entry = 1 - smooth(clamp(1 + (y - tourTop) / (innerHeight * .85)));
  const exit = smooth(clamp((y - tourTop - range) / (innerHeight * .85)));
  frames.style.transform = !entry && !exit ? "none" : "perspective(1200px) translate3d(0," + (42 * entry - 18 * exit) +
    "px,0) rotateX(" + entry * 12 + "deg) scale(" + (1 - .14 * entry - .07 * exit) + ")";
}

let lastProgress;
function render() {
  frame = 0;
  if (!bounds) measure();
  const y = Math.max(0, scrollY);
  const end = bounds.tourTop + bounds.tourHeight;
  const section = y + innerHeight * .55;
  const nav = section >= end || y + innerHeight >= root.scrollHeight - 2 ? 2 : section >= bounds.tourTop ? 1 : 0;
  header.classList.toggle("solid", y > bounds.travel * .36);
  if (!menu[nav].hasAttribute("aria-current")) highlight(menu, nav);
  renderTour(y);
  if (reduced.matches) return;
  renderHero(y);
  const progress = smooth(clamp((y + innerHeight - end) / (innerHeight * .58)));
  if (progress === lastProgress) return;
  lastProgress = progress;
  outro.style.transform = "translate3d(0," + (1 - progress) * 68 + "px,0) scale(" + (.93 + progress * .07) + ")";
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(render);
}

function resize() {
  bounds = null;
  schedule();
}

// A damped pointer response is independent of the scroll position.
const pointer = { x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0 };
let pointerFrame = 0;
let lastTime = 0;
function track(now) {
  const dt = Math.min(.032, (now - lastTime) / 1000);
  lastTime = now;
  let moving = false;
  for (const axis of ["x", "y"]) {
    const delta = pointer["t" + axis] - pointer[axis];
    const v = "v" + axis;
    pointer[v] += (100 * delta - 10 * pointer[v]) * dt;
    pointer[axis] += pointer[v] * dt;
    moving ||= Math.abs(delta) + Math.abs(pointer[v]) > .002;
  }
  const { x, y } = pointer;
  sky?.move(x, y);
  emblem.style.transform = "perspective(600px) rotateY(" + x * 14 + "deg) rotateX(" + y * -12 + "deg)";
  eyes.style.transform = "translate(" + x * 14 + "px," + y * 15 + "px)";
  halo.style.transform = "translate(" + x * 6 + "%," + y * 6 + "%)";
  pointerFrame = moving ? requestAnimationFrame(track) : 0;
}

function aim(x, y) {
  if (reduced.matches || !finePointer.matches) return;
  pointer.tx = x;
  pointer.ty = y;
  if (!pointerFrame) {
    lastTime = performance.now();
    pointerFrame = requestAnimationFrame(track);
  }
}
window.addEventListener("pointermove", (event) => {
  if (event.pointerType === "mouse") {
    aim(event.clientX / innerWidth * 2 - 1, event.clientY / innerHeight * 2 - 1);
  }
});
root.addEventListener("pointerleave", () => aim(0, 0));

function motionMode() {
  const stop = reduced.matches;
  sky?.setActive(!stop);
  pulse.hidden = stop;
  root.classList.remove("calling");
  if (stop) {
    cancelAnimationFrame(pointerFrame);
    for (const key in pointer) pointer[key] = 0;
    pointerFrame = 0;
    root.classList.remove("flying", "approaching");
    carrier.hidden = false;
    slot.append(carrier);
    lastProgress = undefined;
    for (const item of [carrier, ...signals, halo, outro, emblem, eyes]) item.removeAttribute("style");
  } else {
    document.body.append(carrier);
  }
  bounds = null;
  render();
}

function chapterTop(i) {
  return bounds.tourTop + bounds.range * i / (chapters.length - 1);
}

function jump(hash, smoothScroll) {
  if (!bounds) measure();
  const index = choices.findIndex((a) => a.hash === hash);
  let top;
  if (index >= 0 && bounds.pin) top = chapterTop(index);
  else if (hash === "#recursos") top = bounds.tourTop - (bounds.pin ? 0 : header.offsetHeight);
  else if (hash === "#download" || hash === "#inicio") top = 0;
  else {
    const target = document.getElementById(hash.slice(1));
    if (!target) return;
    top = target.getBoundingClientRect().top + scrollY - header.offsetHeight;
  }
  scrollTo({ top, behavior: smoothScroll && !reduced.matches ? "smooth" : "instant" });
}

for (const anchor of document.querySelectorAll('a[href^="#"]')) {
  anchor.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (anchor.hash !== location.hash) history.pushState(null, "", anchor.hash);
    if (anchor.hash === "#novidades") refreshRelease();
    jump(anchor.hash, event.detail > 0);
    if (!event.detail) {
      const firstAction = {
        "#recursos": choices[0],
        "#download": $("[data-download]"),
        "#novidades": $(".release-notes"),
      }[anchor.hash];
      firstAction?.focus({ preventScroll: true });
    }
  });
}

const dialog = $("dialog");
const viewer = $(".full-image");
const zoomButton = $(".zoom");
function zoomCapture() {
  const enlarged = viewer.classList.toggle("zoomed");
  zoomButton.textContent = enlarged ? "Ver inteira" : "Ampliar";
  if (enlarged) {
    viewer.scrollLeft = (viewer.scrollWidth - viewer.clientWidth) * .77;
    viewer.scrollTop = (viewer.scrollHeight - viewer.clientHeight) / 2;
  }
}
zoomButton.addEventListener("click", zoomCapture);
viewer.querySelector("img").addEventListener("click", zoomCapture);
for (const shot of document.querySelectorAll(".shot")) {
  shot.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !dialog.showModal) return;
    event.preventDefault();
    const img = dialog.querySelector("img");
    img.src = shot.href;
    img.alt = shot.querySelector("img").alt;
    viewer.classList.remove("zoomed");
    zoomButton.textContent = "Ampliar";
    dialog.showModal();
  });
}
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

// The mark answers a press with a brief burst, also on touch screens.
let releasePulse;
pulse.addEventListener("click", () => {
  sky?.flash();
  root.classList.add("calling");
  clearTimeout(releasePulse);
  releasePulse = setTimeout(() => root.classList.remove("calling"), 220);
});

window.addEventListener("keydown", () => root.classList.add("keyboard"));
for (const type of ["pointerdown", "wheel"]) {
  window.addEventListener(type, () => root.classList.remove("keyboard"), { passive: true });
}

reduced.addEventListener("change", motionMode);
window.addEventListener("scroll", schedule, { passive: true });
// Observing the actual layout avoids resetting an in-progress slide when
// the browser's address bar changes the visual viewport during a swipe.
if (window.ResizeObserver) {
  const layout = new ResizeObserver(resize);
  for (const element of [$(".hero"), header, slot, dock]) layout.observe(element);
  if (sky) new ResizeObserver(sky.resize).observe($(".sky"));
} else {
  window.addEventListener("resize", resize);
  if (sky) window.addEventListener("resize", sky.resize);
}
window.addEventListener("hashchange", () => jump(location.hash || "#download", false));
motionMode();
document.fonts.ready.then(() => {
  resize();
  if (location.hash) jump(location.hash, false);
});
