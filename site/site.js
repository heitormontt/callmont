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

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function setUpBrandDock() {
  const slot = document.querySelector("[data-brand-slot]");
  const carrier = document.querySelector("[data-brand-carrier]");
  const waves = document.querySelector("[data-brand-waves]");
  const glow = document.querySelector("[data-brand-glow]");
  const dock = document.querySelector("[data-brand-dock]");
  const flight = document.querySelector("[data-brand-flight]");
  const root = document.documentElement;
  let geometry;
  let frame = 0;

  function measure() {
    const from = slot.getBoundingClientRect();
    const to = dock.getBoundingClientRect();
    const startTop = from.top + window.scrollY;

    carrier.style.width = from.width + "px";
    geometry = {
      startX: from.left + from.width / 2,
      startY: startTop + from.height / 2,
      endX: to.left + to.width / 2,
      endY: to.top + to.height / 2,
      width: from.width,
      height: from.height,
      scaleAtDock: to.width / from.width,
      travel: Math.max(152, startTop + from.height - to.bottom + 46),
    };
  }

  function render() {
    frame = 0;
    if (reducedMotion.matches) return;
    if (!geometry) measure();

    const progress = Math.min(1, Math.max(0, window.scrollY / geometry.travel));
    const inFlight = progress < 1;
    flight.hidden = !inFlight;
    root.toggleAttribute("data-brand-in-flight", inFlight);
    if (!inFlight) return;

    const { startX, startY, endX, endY, width, height, scaleAtDock } = geometry;
    const curve = progress * progress * (3 - 2 * progress);
    const scale = 1 + (scaleAtDock - 1) * curve;
    const x = startX + (endX - startX) * curve - width * scale / 2;
    const y = startY + (endY - startY) * progress - height * scale / 2;
    carrier.style.transform = "translate3d(" + x.toFixed(3) + "px, " + y.toFixed(3) +
      "px, 0) scale(" + scale.toFixed(5) + ")";

    // The signal travels with the mark while its amplitude and glow settle into the header.
    waves.style.transform = "scale(" + (1 - 0.44 * curve).toFixed(3) + ", " +
      (1 - 0.61 * curve).toFixed(3) + ")";
    waves.style.opacity = String(Math.max(0, 1 - progress * 1.18));
    glow.style.opacity = String(1 - curve);
  }

  function queueRender() {
    if (!reducedMotion.matches && !frame) frame = requestAnimationFrame(render);
  }

  function resize() {
    geometry = undefined;
    queueRender();
  }

  function applyMotionPreference() {
    if (reducedMotion.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      flight.hidden = true;
      root.removeAttribute("data-brand-in-flight");
      slot.append(carrier);
      carrier.removeAttribute("style");
      waves.removeAttribute("style");
      glow.removeAttribute("style");
      return;
    }

    flight.append(carrier);
    geometry = undefined;
    render();
  }

  window.addEventListener("scroll", queueRender, { passive: true });
  window.addEventListener("resize", resize, { passive: true });
  if ("ResizeObserver" in window) {
    const sizes = new ResizeObserver(resize);
    sizes.observe(slot);
    sizes.observe(dock);
  }
  reducedMotion.addEventListener("change", applyMotionPreference);
  applyMotionPreference();
}

function setUpScreenshotGallery() {
  if (!("IntersectionObserver" in window)) return;

  const sections = [...document.querySelectorAll("[data-gallery-shot]")];
  const links = [...document.querySelectorAll("[data-gallery-nav] a")];
  function select(id) {
    for (const link of links) {
      if (link.hash === "#" + id) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }

  select(sections.find((section) => location.hash === "#" + section.id)?.id ?? sections[0].id);
  const positionObserver = new IntersectionObserver((entries) => {
    const current = entries.find((entry) => entry.isIntersecting);
    if (current) select(current.target.id);
  }, { rootMargin: "-28% 0px -56% 0px" });

  const revealObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.removeAttribute("data-pending");
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.15 });
  for (const section of sections) {
    positionObserver.observe(section);
    if (section.getBoundingClientRect().top >= window.innerHeight) {
      section.setAttribute("data-pending", "");
      revealObserver.observe(section);
    }
  }
}

setUpBrandDock();
setUpScreenshotGallery();
