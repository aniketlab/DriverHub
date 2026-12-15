/* ============================================================================
   Driver Hub Website — Interactive Workbench, Compatibility Matrix & 4K Gallery
   ============================================================================ */

const RAW_BASE = "https://raw.githubusercontent.com/aniketlab/DriverHub/master/assets/screenshots/";

const STAGE_VIEWS = {
  mirror: {
    file: "driverhub_screen_mirror_4k.png",
    title: "Screen Mirror + Telemetry HUD",
    caption: "<strong>In-App scrcpy WebCodecs Stage:</strong> Hardware H.264 stream with thermal HUD, 60 FPS continuous-rotation MP4 recorder, Wi-Fi switching, and clipboard snapshots.",
    badges: ["WebCodecs H.264", "60 FPS MP4", "adb tcpip 5555"]
  },
  webcam: {
    file: "driverhub_phone_webcam_4k.png",
    title: "Phone Webcam & Virtual Camera",
    caption: "<strong>Native Windows Virtual Camera:</strong> Streams Android 12+ Camera2 feeds directly into WhatsApp Desktop, Google Meet, Zoom, and Discord up to 4K 60 FPS.",
    badges: ["Win11 FrameServer", "COM DirectShow", "Camera2 API 36"]
  },
  dashboard: {
    file: "driverhub_dashboard_light_4k.png",
    title: "Clear Liquid Glass Dashboard",
    caption: "<strong>Live USB & DriverStore Readiness:</strong> Instant hardware telemetry alongside top WHCP driver packages staged for single-UAC installation.",
    badges: ["Clear Liquid Glass", "PnP + ADB Sync", "System Restore"]
  },
  debloater: {
    file: "driverhub_toolbox_debloater_4k.png",
    title: "Real-Time Safe ADB Debloater",
    caption: "<strong>Safe Non-Root Package Control:</strong> Inspects all installed packages (<code>pm list packages</code>), locks boot-critical core apps, and restores removed items in one click.",
    badges: ["349 Live Packages", "Protected Core Lock", "1-Click Restore"]
  }
};

const WORKFLOW_STEPS = [
  {
    file: "driverhub_phone_webcam_4k.png",
    meta: "DriverHub PhoneWebcam (Win11) \u00B7 Camera2 API 36 \u00B7 Lock-free SHM v2",
    title: "Phone Webcam & Native Windows Virtual Camera"
  },
  {
    file: "driverhub_screen_mirror_4k.png",
    meta: "scrcpy v5.0.1 WebCodecs \u00B7 Thermal HUD \u00B7 Continuous-rotation mp4-muxer",
    title: "In-App 60 FPS Screen Mirror & Wi-Fi Switching"
  },
  {
    file: "driverhub_drivers_4k.png",
    meta: "9 Curated WHCP Suites \u00B7 Single-UAC Batch \u00B7 Volume Shadow Copy Restore Point",
    title: "1-Click WHCP DriverStore Suite"
  },
  {
    file: "driverhub_toolbox_health_4k.png",
    meta: "dumpsys battery \u00B7 Storage & RAM telemetry \u00B7 16,580+ Device DB",
    title: "Power Toolbox & 16,580+ Offline Device DB"
  }
];

const DRIVER_SUITES = [
  {
    name: "ADB Platform-Tools",
    version: "v37.0.3",
    vendor: "google",
    desc: "Official Google adb.exe, fastboot.exe, mke2fs.exe & sqlite3.exe with User PATH sync and tcp:5037 daemon control.",
    chips: ["ADB", "Fastboot", "PATH Sync", "SHA-256"]
  },
  {
    name: "Google & Multi-OEM USB",
    version: "v11.0.0.0",
    vendor: "google",
    desc: "WHCP WinUSB ADB drivers mapped across Google Pixel, Xiaomi HyperOS, OnePlus, OPPO, and Realme hardware IDs.",
    chips: ["Pixel", "Xiaomi", "OnePlus / OPPO", "ADB"]
  },
  {
    name: "Google & Motorola Bootloader",
    version: "v11.0.0.0",
    vendor: "google",
    desc: "Clean WinUSB Fastboot & Motorola Bootloader / Serial interfaces for unlocking, recovery boots, and image flashing.",
    chips: ["Fastboot", "Bootloader", "Motorola", "WinUSB"]
  },
  {
    name: "Samsung Mobile USB Suite",
    version: "v2.21.4.0",
    vendor: "samsung",
    desc: "Official Samsung Composite Bus, Galaxy ADB, Odin Download Mode Modem, and RNDIS tethering drivers.",
    chips: ["Samsung Odin", "Galaxy ADB", "Composite", "RNDIS"]
  },
  {
    name: "MediaTek VCOM & BROM",
    version: "WHCP",
    vendor: "mediatek",
    desc: "MediaTek Preloader VCOM & low-level BootROM (BROM) serial port drivers for SP Flash Tool & MTK unbrick recovery.",
    chips: ["MTK BROM", "Preloader", "VCOM Port", "Helio / Dimensity"]
  },
  {
    name: "Qualcomm HS-USB QDLoader 9008",
    version: "WHCP",
    vendor: "qualcomm",
    desc: "Snapdragon Emergency Download (EDL 9008) and diagnostics COM drivers for unbricking Qualcomm-powered Android devices.",
    chips: ["EDL 9008", "Snapdragon", "Diag COM", "QFIL Ready"]
  },
  {
    name: "Unisoc / Spreadtrum (SPD)",
    version: "WHCP",
    vendor: "unisoc",
    desc: "SPD ADB, VCOM Diagnostics, and Download Mode serial drivers for Unisoc Tiger & SC-series budget smartphones and tablets.",
    chips: ["Unisoc SPD", "VCOM Diag", "Download Mode", "MODEM"]
  },
  {
    name: "Daynix UsbDk Kernel Filter",
    version: "x64",
    vendor: "mediatek",
    desc: "Windows x64 USB Development Kit user-mode pass-through kernel filter used by modern BROM & flashing utilities.",
    chips: ["x64 Kernel Filter", "MTKClient", "Low-Level USB", "MSI"]
  },
  {
    name: "Device Explorer Catalog",
    version: "16,580+ DB",
    vendor: "all",
    desc: "Offline MFDL & bsthen/device-models matcher mapping 153 OEM brands and SoC families directly to required Windows drivers.",
    chips: ["16,580 Models", "153 Brands", "Offline Lookup", "Live Monitor"]
  }
];

const GALLERY_ITEMS = [
  {
    file: "driverhub_screen_mirror_4k.png",
    title: "Screen Mirror + Telemetry HUD",
    badge: "Dark Clear",
    cat: "stream",
    caption: "WebCodecs H.264 stream, thermal/wattage HUD, Wi-Fi switch, and 60 FPS continuous-rotation MP4 controls."
  },
  {
    file: "driverhub_phone_webcam_4k.png",
    title: "Phone Webcam Virtual Camera",
    badge: "v1.5.0 NEW",
    cat: "stream",
    caption: "Android 12+ Camera2 streamed into DriverHub PhoneWebcam (Win11 FrameServer + DirectShow) at 1080p/4K."
  },
  {
    file: "driverhub_dashboard_light_4k.png",
    title: "Flagship Dashboard (Light Clear)",
    badge: "Light Clear",
    cat: "glass",
    caption: "Real-time USB 3.0 Pixel 6a detection paired with WHCP driver suite status and live terminal logs."
  },
  {
    file: "driverhub_dashboard_4k.png",
    title: "Flagship Dashboard (Dark Clear)",
    badge: "Dark Clear",
    cat: "glass",
    caption: "Hardware status card, single-UAC installer action bar, and Live Device Monitor side rail."
  },
  {
    file: "driverhub_screen_mirror_light_4k.png",
    title: "Screen Mirror (Light Clear)",
    badge: "Light Clear",
    cat: "stream",
    caption: "Daylight Clear Liquid Glass surface over active scrcpy v5.0.1 stream and telemetry HUD."
  },
  {
    file: "driverhub_settings_4k.png",
    title: "Liquid Glass & Shader Settings",
    badge: "Clear UI",
    cat: "glass",
    caption: "Clear / Frosted / Off modes, 5 live shader backdrops, Blur Frost slider, UAC restart, and 10 languages."
  },
  {
    file: "driverhub_drivers_4k.png",
    title: "Driver Packages Manager",
    badge: "Single UAC",
    cat: "hardware",
    caption: "9 WHCP driver packs synced against GitHub manifest with automatic Windows System Restore Point toggle."
  },
  {
    file: "driverhub_device_explorer_4k.png",
    title: "Device Explorer (16,580+ DB)",
    badge: "153 Brands",
    cat: "hardware",
    caption: "Offline searchable model & SoC database showing exact INF drivers required per smartphone."
  },
  {
    file: "driverhub_toolbox_health_4k.png",
    title: "Power Toolbox — Battery & SoC",
    badge: "Diagnostics",
    cat: "hardware",
    caption: "Live dumpsys battery temperature, charge cycles, voltage, /data storage, RAM utilization, and A/B slots."
  },
  {
    file: "driverhub_toolbox_debloater_4k.png",
    title: "Multi-Brand Safe ADB Debloater",
    badge: "Non-Root",
    cat: "hardware",
    caption: "Categorizes 349 live device packages into Safe Bloat, Optional OEM, User Apps, Disabled, and Protected."
  },
  {
    file: "driverhub_device_monitor_4k.png",
    title: "Live Device Monitor",
    badge: "USB Telemetry",
    cat: "hardware",
    caption: "Real-time PnP/WPD/ADB pipeline tracker with 1-click Bootloader, Recovery, and ADB Shell controls."
  },
  {
    file: "driverhub_platform_tools_4k.png",
    title: "Platform-Tools Terminal",
    badge: "v37.0.3",
    cat: "system",
    caption: "Bundled adb & fastboot manager with User PATH toggle, tcp:5037 server control, and quick console."
  },
  {
    file: "driverhub_about_4k.png",
    title: "About, Links & In-App OTA",
    badge: "v1.5.0 OTA",
    cat: "system",
    caption: "Version metadata, SHA-256 Setup/Portable update checks, and Release notes modal launcher in Links."
  }
];

function initSignalCanvas() {
  const canvas = document.getElementById("signal-field");
  if (!canvas) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let particles = [];
  let rafId = null;

  const resize = () => {
    const rect = canvas.parentElement.getBoundingClientRect();
    width = Math.max(320, Math.floor(rect.width));
    height = Math.max(320, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const count = Math.min(54, Math.max(24, Math.floor(width / 28)));
    particles = Array.from({ length: count }, (_, i) => ({
      x: ((i * 97) % width),
      y: ((i * 53) % (height * 0.65)),
      r: 1 + (i % 3) * 0.55,
      vx: (i % 2 === 0 ? 1 : -1) * (0.08 + (i % 5) * 0.03),
      vy: 0.05 + (i % 4) * 0.025,
      alpha: 0.14 + (i % 4) * 0.06
    }));
  };

  const drawFrame = () => {
    ctx.clearRect(0, 0, width, height);
    for (const p of particles) {
      if (!reduced) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < -10) p.x = width + 10;
        if (p.x > width + 10) p.x = -10;
        if (p.y > height * 0.72) p.y = -10;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(110, 231, 183, ${p.alpha})`;
      ctx.fill();
    }
  };

  resize();
  drawFrame();

  if (!reduced) {
    const loop = () => {
      drawFrame();
      rafId = requestAnimationFrame(loop);
    };
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) {
        if (rafId === null) rafId = requestAnimationFrame(loop);
      } else if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }, { threshold: 0.01 });
    observer.observe(canvas);
  }

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resize();
      if (reduced) drawFrame();
    }, 140);
  });
}

function initReveals() {
  const nodes = Array.from(document.querySelectorAll(".reveal"));
  if (!nodes.length) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
    nodes.forEach((el) => el.classList.add("is-visible"));
    return;
  }

  document.documentElement.classList.add("dh-anim");

  const revealInViewport = () => {
    const vh = window.innerHeight || 900;
    for (const el of nodes) {
      if (el.classList.contains("is-visible")) continue;
      const r = el.getBoundingClientRect();
      if (r.top < vh + 120 && r.bottom > -120) {
        el.classList.add("is-visible");
      }
    }
  };

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        io.unobserve(entry.target);
      }
    }
  }, { rootMargin: "120px 0px 120px 0px", threshold: 0.01 });

  nodes.forEach((el) => io.observe(el));
  revealInViewport();
  window.addEventListener("scroll", revealInViewport, { passive: true });
  window.addEventListener("hashchange", () => setTimeout(revealInViewport, 50));
}

function initMobileMenu() {
  const btn = document.getElementById("mobile-menu-btn");
  const nav = document.getElementById("mobile-nav");
  if (!btn || !nav) return;

  const setOpen = (open) => {
    nav.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    btn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };

  btn.addEventListener("click", () => setOpen(nav.hidden));
  nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setOpen(false)));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !nav.hidden) setOpen(false);
  });
}

function initHeroStage(openLightboxByFile) {
  const tabs = document.querySelectorAll(".stage-tab");
  const img = document.getElementById("stage-img");
  const caption = document.getElementById("stage-caption");
  const telemetry = document.getElementById("stage-telemetry");
  const zoomBtn = document.getElementById("hero-zoom-btn");
  const viewport = document.getElementById("stage-viewport");
  if (!tabs.length || !img || !caption || !telemetry) return;

  let currentKey = "mirror";

  const activate = (key) => {
    const view = STAGE_VIEWS[key];
    if (!view) return;
    currentKey = key;
    tabs.forEach((t) => t.setAttribute("aria-selected", String(t.dataset.stage === key)));

    img.classList.add("is-switching");
    const preload = new Image();
    preload.onload = () => {
      img.src = preload.src;
      img.alt = `Driver Hub v1.5.0 ${view.title}`;
      img.classList.remove("is-switching");
    };
    preload.onerror = () => {
      img.src = RAW_BASE + view.file;
      img.classList.remove("is-switching");
    };
    preload.src = RAW_BASE + view.file;

    caption.innerHTML = view.caption;
    telemetry.innerHTML = view.badges.map((b) => `<span class="tele-badge">${b}</span>`).join("");
  };

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => activate(tab.dataset.stage));
  });

  const openCurrent = () => {
    const view = STAGE_VIEWS[currentKey] || STAGE_VIEWS.mirror;
    openLightboxByFile(view.file, view.title, caption.textContent || "");
  };
  zoomBtn?.addEventListener("click", openCurrent);
  viewport?.addEventListener("click", openCurrent);
}

function initWorkflowTour(openLightboxByFile) {
  const stepBtns = document.querySelectorAll(".step-item");
  const img = document.getElementById("workflow-img");
  const meta = document.getElementById("workflow-meta");
  const frame = document.getElementById("workflow-frame");
  const zoomBtn = document.getElementById("workflow-zoom-btn");
  if (!stepBtns.length || !img || !meta) return;

  let activeIdx = 0;

  const selectStep = (idx) => {
    const step = WORKFLOW_STEPS[idx];
    if (!step) return;
    activeIdx = idx;
    stepBtns.forEach((btn, i) => {
      const active = i === idx;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    img.style.opacity = "0.4";
    const preload = new Image();
    preload.onload = () => {
      img.src = preload.src;
      img.alt = step.title;
      img.style.opacity = "1";
    };
    preload.onerror = () => {
      img.src = RAW_BASE + step.file;
      img.style.opacity = "1";
    };
    preload.src = RAW_BASE + step.file;
    meta.textContent = step.meta;
  };

  stepBtns.forEach((btn) => {
    btn.addEventListener("click", () => selectStep(Number(btn.dataset.step)));
  });

  const openStepModal = () => {
    const s = WORKFLOW_STEPS[activeIdx];
    openLightboxByFile(s.file, s.title, s.meta);
  };
  frame?.addEventListener("click", openStepModal);
  zoomBtn?.addEventListener("click", openStepModal);
}

function initDriverMatrix() {
  const grid = document.getElementById("driver-matrix");
  const pills = document.querySelectorAll("[data-driver-filter]");
  const search = document.getElementById("driver-search");
  if (!grid) return;

  let activeFilter = "all";
  let query = "";

  const render = () => {
    const q = query.trim().toLowerCase();
    const matched = DRIVER_SUITES.filter((item) => {
      const catMatch = activeFilter === "all" || item.vendor === activeFilter || (activeFilter === "google" && item.vendor === "all");
      if (!catMatch) return false;
      if (!q) return true;
      const hay = `${item.name} ${item.version} ${item.desc} ${item.chips.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });

    if (!matched.length) {
      grid.innerHTML = `<div class="matrix-empty">No bundled driver suite matches "${q.replace(/[<>&"]/g, "")}". Try Pixel, Samsung, MediaTek, 9008, or Unisoc.</div>`;
      return;
    }

    grid.innerHTML = matched.map((item) => `
      <article class="matrix-card">
        <div class="matrix-top">
          <h3 class="matrix-title">${item.name}</h3>
          <span class="matrix-ver">${item.version}</span>
        </div>
        <p class="matrix-desc">${item.desc}</p>
        <div class="matrix-chips">${item.chips.map((c) => `<span class="chip">${c}</span>`).join("")}</div>
      </article>
    `).join("");
  };

  pills.forEach((pill) => {
    pill.addEventListener("click", () => {
      activeFilter = pill.dataset.driverFilter || "all";
      pills.forEach((p) => p.setAttribute("aria-pressed", String(p === pill)));
      render();
    });
  });

  search?.addEventListener("input", (e) => {
    query = e.target.value || "";
    render();
  });

  render();
}

function initGalleryAndLightbox() {
  const grid = document.getElementById("gallery-grid");
  const filterBtns = document.querySelectorAll("[data-gallery-filter]");
  const lightbox = document.getElementById("lightbox");
  const lbImg = document.getElementById("lightbox-img");
  const lbTitle = document.getElementById("lightbox-title");
  const lbDesc = document.getElementById("lightbox-desc");
  const lbRaw = document.getElementById("lb-raw");
  const lbPrev = document.getElementById("lb-prev");
  const lbNext = document.getElementById("lb-next");
  const lbClose = document.getElementById("lb-close");

  let activeCat = "all";
  let currentGalleryList = GALLERY_ITEMS;
  let currentIndex = 0;

  const openModalWithItem = (item) => {
    if (!lightbox || !lbImg || !lbTitle || !lbDesc) return;
    const url = RAW_BASE + item.file;
    lbImg.src = url;
    lbImg.alt = item.title;
    lbTitle.textContent = item.title;
    lbDesc.textContent = `${item.caption} (4020 \u00D7 2280 PNG)`;
    if (lbRaw) lbRaw.href = url;
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
  };

  const openLightboxByFile = (file, title, desc) => {
    const idx = GALLERY_ITEMS.findIndex((x) => x.file === file);
    if (idx >= 0) {
      currentGalleryList = GALLERY_ITEMS;
      currentIndex = idx;
      openModalWithItem(GALLERY_ITEMS[idx]);
    } else {
      openModalWithItem({ file, title, caption: desc });
    }
  };

  const closeModal = () => {
    if (!lightbox) return;
    lightbox.hidden = true;
    document.body.style.overflow = "";
  };

  const stepModal = (delta) => {
    if (!currentGalleryList.length) return;
    currentIndex = (currentIndex + delta + currentGalleryList.length) % currentGalleryList.length;
    openModalWithItem(currentGalleryList[currentIndex]);
  };

  lbPrev?.addEventListener("click", () => stepModal(-1));
  lbNext?.addEventListener("click", () => stepModal(1));
  lbClose?.addEventListener("click", closeModal);
  lightbox?.addEventListener("click", (e) => {
    if (e.target === lightbox) closeModal();
  });

  window.addEventListener("keydown", (e) => {
    if (!lightbox || lightbox.hidden) return;
    if (e.key === "Escape") closeModal();
    else if (e.key === "ArrowLeft") stepModal(-1);
    else if (e.key === "ArrowRight") stepModal(1);
  });

  const renderGallery = () => {
    if (!grid) return;
    currentGalleryList = GALLERY_ITEMS.filter((item) => activeCat === "all" || item.cat === activeCat);
    grid.innerHTML = currentGalleryList.map((item, i) => `
      <figure class="shot-card">
        <div class="shot-media" data-shot-idx="${i}" tabindex="0" role="button" aria-label="Inspect ${item.title} in 4K">
          <img loading="lazy" src="${RAW_BASE + item.file}" alt="${item.title}" width="4020" height="2280" />
          <span class="shot-zoom-pill">4K Inspect</span>
        </div>
        <figcaption class="shot-body">
          <div class="shot-meta">
            <span class="shot-title">${item.title}</span>
            <span class="shot-badge">${item.badge}</span>
          </div>
          <span class="shot-caption">${item.caption}</span>
        </figcaption>
      </figure>
    `).join("");

    grid.querySelectorAll(".shot-media").forEach((el) => {
      const open = () => {
        currentIndex = Number(el.dataset.shotIdx || 0);
        openModalWithItem(currentGalleryList[currentIndex]);
      };
      el.addEventListener("click", open);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    });
  };

  filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeCat = btn.dataset.galleryFilter || "all";
      filterBtns.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderGallery();
    });
  });

  renderGallery();
  return openLightboxByFile;
}

function initCopyButtons() {
  const bindCopy = (id, getText, defaultHtml) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(getText());
        const prev = btn.innerHTML;
        btn.innerHTML = `<span>Copied</span>`;
        setTimeout(() => { btn.innerHTML = defaultHtml || prev; }, 1600);
      } catch {}
    });
  };

  bindCopy("copy-winget-btn", () => "winget install AniketSharma.DriverHub");
  bindCopy("copy-sha-btn", () => document.getElementById("sha-verify-cmd")?.textContent || "Get-FileHash .\\Driver.Hub.Setup.1.5.0.exe -Algorithm SHA256");
}

async function syncLatestReleaseMeta() {
  try {
    const res = await fetch("https://api.github.com/repos/aniketlab/DriverHub/releases/latest", { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) return;
    const data = await res.json();
    const tag = data?.tag_name;
    const assets = Array.isArray(data?.assets) ? data.assets : [];
    if (!tag || !assets.length) return;

    const setup = assets.find((a) => /Setup.*\.exe$/i.test(a.name));
    const portable = assets.find((a) => /\.exe$/i.test(a.name) && !/Setup|uninstall/i.test(a.name));
    const sha = assets.find((a) => /SHA256SUMS\.txt$/i.test(a.name));

    const fmtMiB = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;

    const navVer = document.getElementById("nav-ver");
    const pillText = document.getElementById("hero-pill-text");
    if (navVer) navVer.textContent = tag;
    if (pillText) pillText.textContent = `Release ${tag} \u00B7 Windows 10 & 11 (x64) \u00B7 MIT`;

    if (setup) {
      const heroBtn = document.getElementById("hero-download-btn");
      const setupLink = document.getElementById("setup-dl-link");
      const setupSize = document.getElementById("setup-size");
      const shaCmd = document.getElementById("sha-verify-cmd");
      if (heroBtn) {
        heroBtn.href = setup.browser_download_url;
        heroBtn.querySelector("span").textContent = `Download Setup (${tag})`;
      }
      if (setupLink) setupLink.href = setup.browser_download_url;
      if (setupSize && setup.size) setupSize.textContent = fmtMiB(setup.size);
      if (shaCmd) shaCmd.textContent = `Get-FileHash .\\${setup.name} -Algorithm SHA256`;
    }

    if (portable) {
      const heroPort = document.getElementById("hero-portable-btn");
      const portLink = document.getElementById("portable-dl-link");
      const portSize = document.getElementById("portable-size");
      if (heroPort) heroPort.href = portable.browser_download_url;
      if (portLink) portLink.href = portable.browser_download_url;
      if (portSize && portable.size) portSize.textContent = fmtMiB(portable.size);
    }

    if (sha) {
      const shaLink = document.getElementById("sha-dl-link");
      if (shaLink) shaLink.href = sha.browser_download_url;
    }
  } catch {
    // Keep static v1.5.0 fallback intact if offline or rate-limited
  }
}

document.addEventListener("DOMContentLoaded", () => {
  initSignalCanvas();
  initReveals();
  initMobileMenu();
  const openLightboxByFile = initGalleryAndLightbox();
  initHeroStage(openLightboxByFile);
  initWorkflowTour(openLightboxByFile);
  initDriverMatrix();
  initCopyButtons();
  void syncLatestReleaseMeta();
});
