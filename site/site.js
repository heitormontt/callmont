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

const tablist = document.querySelector("[data-tabs]");
const tabs = Array.from(tablist.querySelectorAll("button"));

function selectTab(index) {
  tabs.forEach((tab, tabIndex) => {
    const selected = tabIndex === index;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
  });
}

tablist.setAttribute("role", "tablist");
tablist.setAttribute("aria-orientation", "vertical");
tabs.forEach((tab, index) => {
  tab.setAttribute("role", "tab");
  const panel = document.getElementById(tab.getAttribute("aria-controls"));
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-labelledby", tab.id);
  panel.removeAttribute("aria-label");
  panel.tabIndex = 0;
  tab.addEventListener("click", () => selectTab(index));
  tab.addEventListener("keydown", (event) => {
    const destinations = {
      ArrowDown: (index + 1) % tabs.length,
      ArrowUp: (index + tabs.length - 1) % tabs.length,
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
tablist.hidden = false;

const mic = document.querySelector("[data-mic]");
mic.addEventListener("click", () => {
  const muted = mic.getAttribute("aria-pressed") === "true";
  mic.setAttribute("aria-pressed", String(!muted));
  mic.querySelector("use").setAttribute("href", muted ? "#i-mic-off" : "#i-mic");
  document.querySelector("[data-mic-status]").textContent = muted
    ? "Microfone silenciado na demonstração"
    : "Microfone ativo na demonstração";
});

const demo = document.querySelector("[data-reveal]");
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
const demoObserver = new IntersectionObserver(([entry], observer) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();

  if (!motionPreference.matches && !demo.contains(document.activeElement)) {
    const entrance = demo.animate(
      [{ opacity: 0.68, transform: "translateY(12px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 500, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
    motionPreference.addEventListener("change", () => entrance.cancel(), { once: true });
    demo.addEventListener("focusin", () => entrance.finish(), { once: true });
  }
}, { threshold: 0.22 });
demoObserver.observe(demo);
