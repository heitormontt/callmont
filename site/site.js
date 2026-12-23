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

function showRelease(release, installer) {
  document.querySelector("[data-release-version]").textContent = release.tag_name;
  document.querySelector("[data-installer-meta]").textContent = installer
    ? "· " + byteFormatter.format(installer.size / 1_000_000) + " MB · Instalador .exe"
    : "· Consulte os arquivos da versão";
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
    if (typeof release?.tag_name !== "string" || release.draft || release.prerelease) {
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

    const status = link.closest(".hero-copy, .release").querySelector("[data-download-status]");
    downloadPending = true;
    status.textContent = "Consultando a versão mais recente…";
    const installer = await refreshRelease();
    downloadPending = false;

    status.textContent = installer ? "Instalador solicitado ao GitHub." : "Abrindo a página da versão no GitHub…";
    window.location.assign(installer?.browser_download_url ?? releasePage);
  });
}

document.querySelector("[data-download-nav]").addEventListener("click", refreshRelease);
refreshRelease();

const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
const demo = document.querySelector("[data-reveal]");
const tablist = document.querySelector("[data-tabs]");
const scenes = demo.querySelector(".demo-scenes");
const tabs = Array.from(tablist.querySelectorAll("button"));
const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls")));
let activeTab = -1;

function selectTab(index, animate = false) {
  if (index === activeTab) return;

  scenes.toggleAttribute("data-motion", animate);
  tabs.forEach((tab, tabIndex) => {
    const selected = tabIndex === index;
    const panel = panels[tabIndex];
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    panel.inert = !selected;
    panel.toggleAttribute("data-current", selected);
    panel.toggleAttribute("data-outgoing", animate && tabIndex === activeTab);
  });
  activeTab = index;
}

tablist.setAttribute("role", "tablist");
tablist.setAttribute("aria-orientation", "horizontal");
tabs.forEach((tab, index) => {
  tab.setAttribute("role", "tab");
  const panel = panels[index];
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-labelledby", tab.id);
  panel.removeAttribute("aria-label");
  panel.tabIndex = 0;
  tab.addEventListener("click", (event) => selectTab(index, event.detail > 0));
  tab.addEventListener("keydown", (event) => {
    const destinations = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    if (!Object.hasOwn(destinations, event.key)) return;

    event.preventDefault();
    const nextIndex = destinations[event.key];
    selectTab(nextIndex);
    tabs[nextIndex].focus();
  });
});
selectTab(0);
scenes.setAttribute("data-enhanced", "");
for (const panel of panels) panel.hidden = false;
tablist.hidden = false;

for (const control of demo.querySelectorAll("[data-demo-view]")) {
  control.hidden = false;
  control.addEventListener("click", (event) => {
    const index = Number(control.dataset.demoView);
    selectTab(index, event.detail > 0);
    panels[index].focus({ preventScroll: true });
  });
}

const mic = demo.querySelector("[data-mic]");
const micStatus = demo.querySelector("[data-mic-status]");
const voiceControls = demo.querySelector(".voice-controls");
mic.addEventListener("click", (event) => {
  const muted = mic.getAttribute("aria-pressed") === "true";
  voiceControls.toggleAttribute("data-motion", event.detail > 0);
  voiceControls.toggleAttribute("data-muted", muted);
  mic.setAttribute("aria-pressed", String(!muted));
  mic.querySelector("use").setAttribute("href", muted ? "#i-mic-off" : "#i-mic");
  micStatus.textContent = muted ? "Seu microfone está silenciado" : "Seu microfone está ativo";
});

const demoObserver = new IntersectionObserver(([entry], observer) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();

  if (!motionPreference.matches && !demo.contains(document.activeElement)) {
    const entrance = demo.animate(
      [{ opacity: 0.72, transform: "translateY(20px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 500, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
    motionPreference.addEventListener("change", () => entrance.cancel(), { once: true });
    demo.addEventListener("focusin", () => entrance.finish(), { once: true });
  }
}, { threshold: 0.22 });
demoObserver.observe(demo);

const brandArt = document.querySelector("[data-brand-art]");
const brandTilt = brandArt.querySelector("[data-brand-tilt]");
const pointerMotion = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");

function enableBrandTilt() {
  const axes = [
    { angle: 0, target: 0, velocity: 0 },
    { angle: 0, target: 0, velocity: 0 },
  ];
  let frame = 0;
  let lastTime = 0;

  function animateTilt(time) {
    const step = lastTime ? Math.min((time - lastTime) / 1000, 0.032) : 1 / 60;
    lastTime = time;

    // The same damped spring carries the current velocity when the cursor changes direction.
    for (const axis of axes) {
      axis.velocity += (100 * (axis.target - axis.angle) - 10 * axis.velocity) * step;
      axis.angle += axis.velocity * step;
    }

    const settling = axes.some((axis) =>
      Math.abs(axis.target - axis.angle) > 0.02 || Math.abs(axis.velocity) > 0.08
    );
    const [pitch, yaw] = axes.map((axis) => settling ? axis.angle : axis.target);
    brandTilt.style.transform = pitch || yaw
      ? "perspective(720px) rotateX(" + pitch.toFixed(3) + "deg) rotateY(" + yaw.toFixed(3) + "deg)"
      : "";
    frame = settling ? requestAnimationFrame(animateTilt) : 0;
    if (!settling) lastTime = 0;
  }

  function retarget(pitch, yaw) {
    axes[0].target = pitch;
    axes[1].target = yaw;
    if (!frame) frame = requestAnimationFrame(animateTilt);
  }

  function resetTilt() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    for (const axis of axes) axis.angle = axis.target = axis.velocity = 0;
    brandTilt.style.transform = "";
  }

  brandArt.addEventListener("pointermove", (event) => {
    if (!pointerMotion.matches || event.pointerType === "touch") return;
    const bounds = brandArt.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    retarget(-16 * y, 22 * x);
  }, { passive: true });
  brandArt.addEventListener("pointerleave", () => {
    if (pointerMotion.matches) retarget(0, 0);
  });
  pointerMotion.addEventListener("change", resetTilt);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) resetTilt();
  });
}

function enableScrollDepthFallback() {
  const hero = document.querySelector(".hero");
  const signal = hero.querySelector(".signal-field");
  const mark = hero.querySelector(".brand-depth");
  let frame = 0;

  function drawDepth() {
    frame = 0;
    if (motionPreference.matches) {
      signal.style.translate = mark.style.translate = "";
      return;
    }

    const bounds = hero.getBoundingClientRect();
    const progress = Math.min(1, Math.max(0, -bounds.top / bounds.height));
    signal.style.translate = "0 " + (23 * progress).toFixed(2) + "%";
    mark.style.translate = "0 " + (-26 * progress).toFixed(2) + "%";
  }

  function queueDepth() {
    if (!frame) frame = requestAnimationFrame(drawDepth);
  }

  window.addEventListener("scroll", queueDepth, { passive: true });
  window.addEventListener("resize", queueDepth, { passive: true });
  motionPreference.addEventListener("change", queueDepth);
  queueDepth();
}

enableBrandTilt();
if (!CSS.supports("animation-timeline: view()")) enableScrollDepthFallback();
