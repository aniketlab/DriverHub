<div align="center">

<img src="assets/logo/driverhub_logo_with_tagline.png" alt="Driver Hub Logo" width="540" />

<h1>Driver Hub — Open-Source Android USB Driver Installer, 90Hz Scrcpy Screen Mirror &amp; ADB Debloater for Windows</h1>

<p><strong>Official Website:</strong> <a href="https://aniketlab.github.io/DriverHub/">aniketlab.github.io/DriverHub</a> • <strong>100% MIT Open-Source · Zero Ads · Zero Telemetry</strong></p>

<p align="center">
  <a href="https://github.com/aniketlab/DriverHub/releases/latest"><img src="https://img.shields.io/badge/Release-v1.4.5-10b981?style=for-the-badge&logo=github&logoColor=white" alt="Latest Release" /></a>
  <a href="https://github.com/aniketlab/DriverHub/actions/workflows/build.yml"><img src="https://img.shields.io/badge/Build-Passing-22c55e?style=for-the-badge&logo=github-actions&logoColor=white" alt="Build Status" /></a>
  <a href="https://github.com/aniketlab/DriverHub/actions/workflows/sync-upstream-assets.yml"><img src="https://img.shields.io/badge/Asset%20Sync-Automated-0ea5e9?style=for-the-badge&logo=github-actions&logoColor=white" alt="Asset Sync" /></a>
  <a href="https://github.com/aniketlab/DriverHub/releases"><img src="https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011%20(x64)-0284c7?style=for-the-badge&logo=windows&logoColor=white" alt="Platform" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-8b5cf6?style=for-the-badge" alt="License" /></a>
  <a href="https://buymeacoffee.com/aniketlab"><img src="https://img.shields.io/badge/Sponsor-Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me a Coffee" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-30.0-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 30" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/TailwindCSS-v4-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/scrcpy-v5.0.1%20WebCodecs-10b981?style=flat-square" alt="scrcpy WebCodecs" />
  <img src="https://img.shields.io/badge/Platform--Tools-37.0.3-3ddc84?style=flat-square&logo=android&logoColor=black" alt="Platform-Tools 37.0.3" />
  <img src="https://img.shields.io/badge/Device%20DB-16%2C580%2B%20Models-f59e0b?style=flat-square" alt="Device Database" />
</p>

<br />

<p align="center">
  <a href="https://github.com/aniketlab/DriverHub/releases/latest"><b>⬇️ Download v1.4.5</b></a> •
  <a href="#-key-features"><b>✨ Key Features</b></a> •
  <a href="#-interface-walkthrough-4k"><b>📸 4K Interface Tour</b></a> •
  <a href="#code-signing-policy"><b>🔐 Code Signing Policy</b></a> •
  <a href="#privacy-policy"><b>🔒 Privacy Policy</b></a> •
  <a href="#-roadmap"><b>🗺️ Roadmap</b></a> •
  <a href="https://github.com/aniketlab/DriverHub/discussions"><b>💬 Discussions</b></a> •
  <a href="https://buymeacoffee.com/aniketlab"><b>☕ Sponsor</b></a> •
  <a href="#-building-from-source"><b>💻 Build Guide</b></a>
</p>

---

</div>

<br />

## 🌟 Overview

**Driver Hub** is an open-source, all-in-one Android desktop suite for **Windows 10 & Windows 11 (x64)** — built for power users, custom ROM flashers, developers, and repair technicians.

It replaces scattered sketchy driver links, manual Device Manager hacks, bare CLI windows, and outdated Windows utilities with a single **Liquid Glass** desktop workbench that handles:
- **1-Click WHCP DriverStore Injection** (single UAC elevation + automatic Windows System Restore Points)
- **Live In-App Screen Mirroring** via `scrcpy v5.0.1` WebCodecs hardware H.264 decoding + USB audio routing + APK/file drag & drop
- **16,580+ Device & Chipset Intelligence** across 153+ brands (offline + online catalog sync)
- **Power Toolbox** featuring live battery/SoC telemetry and a real multi-brand ADB Debloater with 1-click safety restore
- **Automated Single-Source Asset Pipeline** syncing `scrcpy`, Google `Platform-Tools`, `UsbDk`, and WHCP packs into `aniketlab/DriverHub` with SHA-256 verification

<br />

<div align="center">
  <img src="assets/screenshots/driverhub_screen_mirror_4k.png" alt="Driver Hub Embedded Screen Mirror (Dark Liquid Glass)" width="96%" />
  <p><em>Live In-App 90 Hz Screen Mirroring (WebCodecs H.264) + USB Audio Routing + Drag & Drop APK Install</em></p>
</div>

<div align="center">
  <img src="assets/screenshots/driverhub_dashboard_light_4k.png" alt="Driver Hub Flagship Dashboard (Light Liquid Glass)" width="96%" />
  <p><em>Light & Dark Frosted Liquid Glass Theme — Live Hardware Detection & DriverStore Readiness</em></p>
</div>

<br />

---

## ⚔️ Why Driver Hub?

| Pain Point | Traditional Way ❌ | The Driver Hub Way ⚡ |
| :--- | :--- | :--- |
| **Driver Hunting** | Random blogs, dead MediaFire links, adware-packed installers | **Curated, WHCP-signed OEM driver packs bundled & SHA-256 synced** |
| **System Safety** | Silent registry breaks with no rollback | **Automatic Windows System Restore Point (VSS) + single UAC batch** |
| **Screen Mirroring** | Separate terminal windows, no audio or file drop UX | **Embedded 60/90/120 Hz WebCodecs stage inside app + Pop-Out mode** |
| **Bloatware Removal** | Risky manual `pm uninstall` commands with static guesswork | **Real-time package scan classified into Safe / Caution / Protected tiers** |
| **Phone Identification** | Unknown yellow exclamation devices in COM ports | **Live USB/ADB/Fastboot/MTP monitor + 16,580+ offline device DB** |
| **Tool Freshness** | Stale bundled binaries shipped months ago | **Daily GitHub Actions mirror (`engine-assets`) + In-App OTA updates** |

<br />

---

## ✨ Key Features

### 📱 1. Embedded In-App Screen Mirroring (`scrcpy v5.0.1`)
- **Zero-Popup Canvas Stage**: Streams crisp hardware-decoded **H.264 video via WebCodecs** directly inside Driver Hub (with optional **Pop-Out** window and **Full** stage mode).
- **High Refresh Support**: Queries active panel refresh rate (`60 Hz`, `90 Hz`, `120 Hz+`) alongside real-time decoded FPS telemetry.
- **Full PC Input & Hardware Keys**: Mouse click/drag touch, scroll-wheel gestures, PC keyboard typing, clipboard sync, `Back`, `Home`, `Recents`, `Vol-/+`, **Power Hold Menu** (`550ms` long-press), `Rotate`, and quick screenshots saved to `Captures`.
- **Live Stream Controls**: Switch between `1080p HD`, `720p Fast`, and `Original Native` quality presets on the fly, toggle **Turn phone screen off** (OLED privacy), **Keep device awake**, and **Route phone audio to PC** (Android 11+ USB audio).
- **Drag & Drop APK + File Push**: Drop any `.apk` onto the mirror stage to install via `adb install -r`, or drop photos, `.zip`, `.mp4`, and documents directly into `/sdcard/Download/` with instant MediaScanner indexing.

### 🧰 2. Power Toolbox: Hardware Health & Real Multi-Brand ADB Debloater
- **Battery & SoC Diagnostics**: Live `dumpsys battery` health, temperature (`°C`), charging wattage (`W`), voltage (`mV`), active `/data` storage, RAM utilization gauge, Android & Security Patch level, SoC/ABI, active A/B slot, bootloader lock state, and uptime.
- **Multi-Brand Real-Time ADB Debloater**: Scans **actual packages installed on the connected device** (`pm list packages`) and separates them into **Safe Bloat**, **Optional OEM**, **User Apps**, **Disabled / Removed**, and **Protected Core** (boot-critical packages locked against removal), with **Disable**, **Uninstall (`--user 0`)**, and **1-Click Restore**.

### ⚡ 3. One-Click WHCP DriverStore Installer (`pnputil.exe`)
- **Single-UAC Batch Elevation**: Stages selected `.inf` driver packs and `.msi` packages first, then runs **one single Administrator UAC prompt** for everything.
- **Comprehensive Chipset & OEM Coverage**:
  - **ADB Platform-Tools** (`adb.exe`, `fastboot.exe`, `mke2fs.exe`, `sqlite3.exe`)
  - **Google & Multi-OEM USB ADB** (`Google`, `Xiaomi`, `OnePlus`, `OPPO`, `Realme`)
  - **Google & Motorola Bootloader / Fastboot Interfaces**
  - **Samsung Mobile USB Suite** (`Composite Bus`, `ADB`, `Odin Download Mode Modem`, `RNDIS`)
  - **MediaTek (MTK) VCOM Preloader & BootROM (`BROM`) Drivers**
  - **Qualcomm HS-USB QDLoader `9008` EDL & Diagnostics**
  - **Unisoc / Spreadtrum (`SPD`) Drivers** (`ADB`, `VCOM Diag`, `Modem`)
  - **UsbDk Kernel USB Filter (`x64`)** for low-level MTK/BROM tools

### 🧠 4. 16,580+ Device Explorer & Live USB Monitor
- **Device Explorer**: Instant offline search across **16,580+ smartphones and 153+ brands** powered by the MFDL community database (`mfdl_device_db.json`) with SoC family chips (`Snapdragon`, `MediaTek`, `Unisoc`, `Exynos`, `Tensor`), hardware codes, release years, and required Windows driver readiness badges.
- **Live Device Monitor**: Real-time Windows PnP + WPD + ADB + Fastboot pipeline monitor showing USB speed (`USB 2.0` / `USB 3.0`), mode states (`MTP`, `ADB`, `Fastboot`, `MTK BROM`, `Qualcomm 9008`), storage meter, bootloader status, and quick mode reboots (`Bootloader`, `Recovery`, `ADB Shell`, `System`).

### 💻 5. Embedded Android Platform-Tools Terminal
- One-click Windows User `PATH` registration, `adbd` (`tcp:5037`) start/restart/kill controls, binary integrity verification, and an embedded terminal with quick `adb` / `fastboot` command chips.

### 🪟 6. Liquid Glass UI, Dual Themes & Seamless OTA Updates
- **Apple / Glisse-Inspired Liquid Glass**: Switch live between **Clear**, **Frosted**, and **Off** surface modes with an interactive **Frost Blur Slider** (`0px–28px`), **Light / Dark / System** themes, **Custom Frameless Titlebar**, **Quick Search (`Ctrl+K`)**, **10 Interface Languages**, and **Audio Micro-Haptics**.
- **In-App OTA Updater**: Automatically detects new stable GitHub releases (`Driver.Hub.Setup.exe` and Portable `Driver.Hub.exe`), verifies download integrity, and restarts seamlessly after update.

<br />

---

## 🔄 Single-Source GitHub Asset Pipeline

Driver Hub distributes every external runtime (`scrcpy`, Google `Platform-Tools`, `UsbDk`) and all packaged WHCP INF archives through this repository's unified pipeline:

1. **Daily Upstream Sync ([sync-upstream-assets.yml](.github/workflows/sync-upstream-assets.yml))**: Checks `Genymobile/scrcpy`, `dl.google.com` Platform-Tools (`source.properties`), `daynix/UsbDk`, local INF driver packs, and the MFDL catalog on a daily cron schedule (`03:15 UTC`) or manual workflow dispatch.
2. **Managed Asset Mirror (`engine-assets`)**: Publishes deterministic, Windows CRLF-normalized archives with exact `SHA-256` digests to the `engine-assets` GitHub prerelease (so stable `v*` app OTA checks remain cleanly separated).
3. **Manifest & Fallback Safety ([drivers_manifest.json](electron/data/drivers_manifest.json))**: The desktop client always prefers `aniketlab/DriverHub/releases/download/engine-assets/...` with strict SHA-256 verification, automatically falling back to upstream URLs or the offline bundled binaries if offline.

<br />

---

## 📸 Interface Walkthrough (4K)

> All screenshots below were captured live at `4020×2280` (4K) on **Driver Hub v1.4.5** connected to a physical **OnePlus 7T (`HD1901` · `Android 16`)**.

<details open>
<summary><b>🖼️ Expand / Collapse All 4K Screen Previews</b></summary>

<br />

<div align="center">

### 1. Dashboard — Hardware Readiness & Live Driver Summary (Dark Frosted)
*Connected device card, Top 5 essential driver packs, live terminal logs, and Device Monitor rail.*
<img src="assets/screenshots/driverhub_dashboard_4k.png" alt="Driver Hub Dark Dashboard" width="94%" />

### 2. In-App Screen Mirror — 90 Hz WebCodecs H.264 Stream (Dark & Light)
*Live Android display inside the app with quality presets, USB audio routing, power hold menu, and APK drag & drop.*
<img src="assets/screenshots/driverhub_screen_mirror_4k.png" alt="Screen Mirror Dark" width="94%" />
<br /><br />
<img src="assets/screenshots/driverhub_screen_mirror_light_4k.png" alt="Screen Mirror Light" width="94%" />

### 3. Driver Packages — Categorized WHCP & Platform-Tools Manager
*9 driver suites with GitHub manifest version tracking, Restore Point guard, and 1-Click UAC batch installation.*
<img src="assets/screenshots/driverhub_drivers_4k.png" alt="Drivers Page" width="94%" />

### 4. Device Explorer — 16,580+ Models Across 153 Brands
*Search any phone, model number, or chipset to inspect required Windows drivers offline or via catalog sync.*
<img src="assets/screenshots/driverhub_device_explorer_4k.png" alt="Device Explorer" width="94%" />

### 5. Power Toolbox — Hardware & Battery Telemetry
*Live `dumpsys battery` diagnostics, wattage, temperature (°C), storage, RAM usage, SoC, active A/B slot, and uptime.*
<img src="assets/screenshots/driverhub_toolbox_health_4k.png" alt="Power Toolbox Battery & Hardware Health" width="94%" />

### 6. Power Toolbox — Multi-Brand ADB Debloater
*Real-time scan of 373 installed packages categorized into Safe Bloat, Optional OEM, User Apps, Disabled, and Protected.*
<img src="assets/screenshots/driverhub_toolbox_debloater_4k.png" alt="Power Toolbox ADB Debloater" width="94%" />

### 7. Live Device Monitor — USB Pipeline & Mode Switcher
*Live USB 3.0 ADB tunnel, driver status, storage gauge, mode indicators, and 1-click Bootloader / Recovery / Shell controls.*
<img src="assets/screenshots/driverhub_device_monitor_4k.png" alt="Live Device Monitor" width="94%" />

### 8. Android Platform Tools & Embedded Console
*Managed ADB/Fastboot binaries, User `PATH` toggle, `tcp:5037` server state, and interactive quick command terminal.*
<img src="assets/screenshots/driverhub_platform_tools_4k.png" alt="Platform Tools Console" width="94%" />

### 9. Settings — Liquid Glass Clear / Frosted Controls & Preferences
*Interactive Frost slider, Dark/Light/System switcher, Administrator elevation, Restore Point, and language selector.*
<img src="assets/screenshots/driverhub_settings_4k.png" alt="Settings Liquid Glass" width="94%" />

### 10. About & In-App OTA Updater
*Version `1.4.5` release status, bundled tools summary, logs folder access, and open-source attributions.*
<img src="assets/screenshots/driverhub_about_4k.png" alt="About & Updates" width="94%" />

</div>

</details>

<br />

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    subgraph HW["🔌 Hardware & USB Layer"]
        USB["Android Device (MTP / ADB / Fastboot / MTK BROM / Qualcomm 9008)"]
    end

    subgraph WIN["🪟 Windows OS Subsystem"]
        PnP["Windows PnP & WPD Stack (detectDevices.ps1)"]
        VSS["Volume Shadow Copy (System Restore Point)"]
        DStore["Windows DriverStore (pnputil.exe + msiexec)"]
    end

    subgraph CORE["⚡ Electron 30 Main Process"]
        Mon["monitorService.js (USB Bus + ADB Telemetry)"]
        Intel["deviceIntelligenceService.js (16,580+ MFDL DB)"]
        Inst["installerService.js (Single-UAC Batch Engine)"]
        Mirror["screenMirrorService.js (scrcpy 5.0.1 H.264 / Audio / Drop)"]
        Box["powerToolboxService.js + bloatIntelligence.js"]
        Sync["driverUpdateService.js + updateService.js"]
    end

    subgraph GH["☁️ aniketlab/DriverHub Single Source"]
        Action["GitHub Action (Daily Asset & Manifest Sync)"]
        Assets["engine-assets Release + drivers_manifest.json + v* Releases"]
    end

    subgraph UI["🎨 React 19 + Liquid Glass UI"]
        Views["Dashboard · Drivers · Explorer · Screen Mirror · Toolbox · Monitor · Platform Tools · Settings"]
    end

    USB --> PnP
    USB --> Mirror
    USB --> Box
    PnP --> Mon
    Mon --> Intel
    Action --> Assets
    Assets --> Sync
    Sync --> Inst
    Sync --> Mirror
    Inst --> VSS
    Inst --> DStore
    CORE <-->|IPC Bridge| Views
```

<br />

---

## 🗺️ Roadmap

- ✅ **Phase 1 (`v1.1.0`) — Complete:** 16,580+ Device Intelligence DB, chipset resolution, Unisoc SPD, Qualcomm 9008, and UsbDk integration.
- ✅ **Phase 2 (`v1.2.x`) — Complete:** 3-zone navigation, Device Explorer, Smart Fix dashboard cards, Liquid Glass design system, and Portable/Setup OTA updates.
- ✅ **Phase 3 (`v1.3.0` – `v1.4.5`) — Complete:** In-app `scrcpy v5.0.1` WebCodecs screen mirroring, live presets & USB audio routing, APK/file drag & drop, Battery & SoC Hardware Inspector, multi-brand ADB Debloater, and Automated Single-Source GitHub Asset Sync.
- 🔜 **Upcoming `v1.5.0` — Next-Level Screen Mirror Suite:**
  1. In-App 60 FPS PC Screen Recorder (`.mp4`) + Phone Audio
  2. 1-Click Wireless Wi-Fi Mirror (`adb tcpip 5555` + auto IP)
  3. 1-Click Screenshot-to-Clipboard (`Ctrl+V` ready)
  4. Live Gaming & Thermal Telemetry HUD (foreground app, `°C`, `W`, `mA`, RAM, `Hz`)
  5. Quick URL / Deep-Link Launcher & Mini App Drawer
  6. Phone Camera → PC Webcam Preview & Gaming Macro Keymapper
- 🧭 **Upcoming `v2.0.0` (Phase 4) — Advanced Recovery & Flashing:**
  - Saved Wireless ADB Manager, Drag & Drop Fastboot Flasher (`boot.img` / `recovery.img` + `getvar all`), and Broken-Display Emergency Data Rescue (`DCIM` / `Download` / WhatsApp pull).

<br />

---

## 🚀 Quick Start (For Users & Testers)

1. Head to **[GitHub Releases](https://github.com/aniketlab/DriverHub/releases/latest)** and download either:
   - **`Driver.Hub.Setup.1.4.5.exe`** — Standard Windows Installer (recommended, supports automatic Setup updates)
   - **`Driver.Hub.1.4.5.exe`** — Portable single-file executable (runs directly without installation)
2. Launch **Driver Hub** (grant Administrator UAC when prompted so PnPUtil can write to DriverStore).
   > **First-Time Windows SmartScreen Note:** Fresh open-source `.exe` builds do not yet carry a paid Authenticode certificate, so Windows Defender SmartScreen may show *"Windows protected your PC"* once on first launch. Every installer is compiled publicly via GitHub Actions with verifiable [`SHA256SUMS.txt`](https://github.com/aniketlab/DriverHub/releases/latest) hashes — verify with `Get-FileHash <file>.exe -Algorithm SHA256`, then click **More info → Run anyway**.
3. Connect your Android device via USB, run **Scan PC**, or explore **Device Explorer**, **Screen Mirror**, and **Power Toolbox**.
4. Found a bug, driver quirk, or device idea? **[Open an Issue](https://github.com/aniketlab/DriverHub/issues/new/choose)**!

> See our [Code signing policy](#code-signing-policy) and [Privacy Policy](PRIVACY.md) for binary verification and uninstallation details.

### 🧹 Uninstallation
- **Standard Setup:** Uninstall anytime via **Windows Settings → Apps → Installed apps → Driver Hub → Uninstall** (or run `Uninstall Driver Hub.exe` in `%LocalAppData%\Programs\Driver Hub\`).
- **Portable Build:** Delete the portable `.exe` (and optionally remove `%LocalAppData%\DriverHub` to clear local preferences and logs).

<br />

---

## Code signing policy

Free code signing provided by SignPath.io, certificate by SignPath Foundation.

- **Verifiable Builds:** Release artifacts are built directly from public source commits on GitHub Actions (`windows-latest`), enforcing matching `ProductName` and `ProductVersion` metadata alongside published `SHA256SUMS.txt` digests.
- **Security Controls:** Two-factor authentication (2FA) is enforced for all repository and signing accounts, and every contributor pull request requires maintainer review prior to merge.
- **Team Roles:**
  - **Authors:** Aniket Sharma ([@aniketlab](https://github.com/aniketlab)) — maintainer authorized to commit to `master` (all external PRs require maintainer review).
  - **Reviewers:** Aniket Sharma ([@aniketlab](https://github.com/aniketlab)) — reviews pull requests, dependencies, and workflow updates.
  - **Approvers:** Aniket Sharma ([@aniketlab](https://github.com/aniketlab)) — verifies release builds and manually approves signing requests.

<br />

---

## Privacy policy

**This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.**

- All USB detection, Windows DriverStore injection (`pnputil.exe`), `scrcpy` screen/audio mirroring, and ADB inspection run 100% locally with **zero telemetry, ads, or analytics**.
- Network requests occur only when initiated by the user (checking/downloading OTA updates via GitHub Releases, syncing driver packs/Platform-Tools/scrcpy/UsbDk archives via `aniketlab/DriverHub`, `dl.google.com`, or `Genymobile/scrcpy`, or refreshing the Device Explorer catalog from `mfdl.io` / `bsthen/device-models` via jsDelivr).
- Full details and affected upstream service privacy policies are documented in [`PRIVACY.md`](PRIVACY.md).

<br />

---

## 💻 Building From Source

### Prerequisites
- **Node.js** `v20.x` or newer
- **Windows 10 / 11 (x64)** with PowerShell 5.1+
- **Git**

### Setup & Commands
```bash
git clone https://github.com/aniketlab/DriverHub.git
cd DriverHub
npm install

# Run Vite + Electron in hot-reload dev mode
npm run dev

# Lint with oxlint
npm run lint

# Build production UI bundle & Windows installer/portable binaries (dist-electron/)
npm run build
```

<br />

---

## 📁 Repository Structure

```text
DriverHub/
├── .github/workflows/
│   ├── build.yml                   # Automated Windows NSIS + Portable build & v* GitHub Release
│   └── sync-upstream-assets.yml    # Daily single-source sync for scrcpy, ADB, UsbDk & driver packs
├── assets/
│   ├── logo/                       # Vector SVG, squircle icon, ICO, and wordmarks
│   └── screenshots/                # Live 4K (4020×2280) UI showcase captures
├── docs/                         # GitHub Pages SEO landing site, sitemap.xml & robots.txt
├── electron/
│   ├── bin/                        # Bundled offline WHCP drivers, Platform-Tools & scrcpy baseline
│   ├── data/
│   │   ├── deviceDatabase.js       # Hardware VID/PID parser
│   │   ├── drivers_manifest.json   # Single-source GitHub asset manifest + SHA-256 digests
│   │   └── mfdl_device_db.json     # 16,580+ smartphone catalog across 153+ brands
│   ├── services/
│   │   ├── bloatIntelligence.js    # Multi-brand safe/caution/protected package classifier
│   │   ├── deviceIntelligenceService.js
│   │   ├── deviceSyncService.js    # GitHub + MFDL + bsthen catalog sync
│   │   ├── driverUpdateService.js  # Remote pack fetch, fallback & SHA-256 verifier
│   │   ├── installerService.js     # Single-UAC batch PnPUtil/MSI & Restore Point engine
│   │   ├── monitorService.js       # Live USB/ADB/Fastboot/MTP telemetry polling
│   │   ├── platformToolsService.js # ADB/Fastboot PATH & daemon controller
│   │   ├── powerToolboxService.js  # Hardware diagnostics & non-root ADB debloater
│   │   ├── scannerService.js       # Windows DriverStore inspector
│   │   ├── screenMirrorService.js  # In-app scrcpy 5.0.1 H.264/audio & drop bridge
│   │   └── updateService.js        # Portable & Setup GitHub Releases OTA updater
│   ├── main.js                     # Electron lifecycle, frameless window & IPC handlers
│   └── preload.js                  # Context-isolated renderer bridge
├── scripts/
│   └── syncUpstreamAssets.mjs      # Cross-platform deterministic ZIP & upstream mirror script
├── src/
│   ├── components/                 # Page views, FluidMotion, CleanTooltip & ToastTray
│   ├── utils/                      # Spring physics, Liquid Glass, i18n, release notes & haptics
│   └── App.jsx                     # App shell, Quick Search (Ctrl+K) & theme/OTA orchestrator
├── THIRD_PARTY_NOTICES.md          # Complete open-source & upstream license attributions
├── PRIVACY.md                      # Local-first Privacy & Code Signing Policy
└── LICENSE                         # MIT License
```

<br />

---

## 💖 Acknowledgements & Open-Source Credits

Driver Hub is built on top of incredible open-source projects, design systems, and Android community tools:

### UI Systems, Liquid Glass, Motion & Icons
- **[Liquid Glass WebGL2 UI Kit (`bilalgursen/liquid-glass`)](https://github.com/bilalgursen/liquid-glass)** by Bilal Gursen ([Docs](https://liquidglass.onemorethink.dev)) (MIT): Shared WebGL2 refractive glass shader, DOM snapshot compositor, and Clear Glass primitives, incorporating upstream physics and cohesion references from **[Glass HQ `liquid-glass`](https://github.com/Glass-HQ/liquid-glass)** (MIT), **[Liquid Glass Studio](https://github.com/iyinchao/liquid-glass-studio)** (MIT), and Emil Kowalski's timing curves.
- **[Vercel UI SDK (`vercel-labs/ui`)](https://github.com/vercel-labs/ui)** ([ui-sdk.dev](https://ui-sdk.dev)) (Apache-2.0): `@ui-sdk/core` and `@ui-sdk/react` headless ARIA behaviors, keyboard navigation, and focus primitives powering Clear Glass controls.
- **[Meta Astryx (`meta/astryx`)](https://github.com/meta/astryx)** by Meta Platforms, Inc. (MIT): `@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@stylexjs/stylex` UI primitives, focus behavior, and `175ms` press-release interaction physics, alongside **`Figtree`** typography (SIL OFL 1.1) and **`FormatJS` (`intl-messageformat`)** (BSD-3-Clause).
- **[Glisse (`0kzh/glisse`)](https://github.com/0kzh/glisse)** by [Kelvin Zhang](https://glisse.kelvinzhang.com/) (MIT): Inspired the `Clear` / `Frosted` appearance tokens, specular inner rims, and interactive Frost slider.
- **[Motion (`motiondivision/motion`)](https://github.com/motiondivision/motion)** (MIT): Fluid spring physics, `LayoutGroup` FLIP transitions, and `AnimatePresence` animations.
- **[PulsoIcon (`CityPulso/PulsoIcon-Package`)](https://github.com/CityPulso/PulsoIcon-Package)** (ISC): Animated SVG icons (`pulsoicon-react`), incorporating Lucide, Feather, Tabler Icons, Iconoir, Phosphor Icons, Hugeicons, and Simple Icons attributions.
- **[Lucide React (`lucide-icons/lucide`)](https://github.com/lucide-icons/lucide)** (ISC): Crisp supporting utility glyphs.
- **[Unslop (`heydamir/unslop`)](https://github.com/heydamir/unslop)** by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)) (CC BY 4.0): 4px spacing grid, neutral graphite surface hierarchy, and UI polish discipline.

### Android Runtimes, Device Catalogs & Kernel Drivers
- **[Genymobile `scrcpy`](https://github.com/Genymobile/scrcpy)** (`v5.0.1`, Apache-2.0 — Copyright © Genymobile & Romain Vimont): Low-latency Android display, audio, and input mirroring server — together with its companion open-source media and USB libraries (**[FFmpeg](https://ffmpeg.org)** LGPL v2.1+, **[SDL3](https://libsdl.org)** zlib License, and **[libusb](https://libusb.info)** LGPL v2.1).
- **[Google Android Platform-Tools & USB Driver](https://developer.android.com/tools/releases/platform-tools)** (Apache-2.0): Official `adb`, `fastboot`, `mke2fs`, `make_f2fs`, `sqlite3`, MinGW-w64 `winpthreads`, and Windows WinUSB drivers.
- **[MFDL / AndroidUtility](https://www.mfdl.io/)**: Community smartphone hardware intelligence dataset powering Driver Hub's 16,580+ offline device catalog.
- **[Device Models (`bsthen/device-models`)](https://github.com/bsthen/device-models)** (MIT) & **Google Play Supported Devices Catalog** (`supported_devices.csv`): Secondary fallback smartphone catalogs.
- **[Daynix Computing Ltd / Red Hat `UsbDk`](https://github.com/daynix/UsbDk)** (Apache-2.0): Open-source USB Development Kit kernel filter driver (`UsbDk_1.0.22_x64.msi`).
- **Hardware Vendor Trademarks & Bundled WHCP Drivers:** Google LLC, Samsung Electronics Co., Ltd., Xiaomi Corporation, Qualcomm Incorporated, MediaTek Inc., Motorola Mobility LLC, Unisoc Communications Inc. / Spreadtrum, and Microsoft Corporation (WinUSB, WDF, `pnputil`, VSS).

### Core Desktop & Build Stack
- **[Electron](https://www.electronjs.org/)** (MIT, embedding Chromium, Node.js, V8, and ANGLE), **[React 19](https://react.dev/)**, **[Tailwind CSS v4](https://tailwindcss.com/)**, **[Vite](https://vite.dev/)**, **`oxlint` (`oxc`)**, **`clsx`**, **`tailwind-merge`**, **`tslib`** (`0BSD`), **[electron-builder](https://www.electron.build/)**, & **NSIS**.

Complete license texts, copyright holders, and component notices are available in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

<br />

---

## ❓ Frequently Asked Questions

**Is this open-source Android Driver Hub safe, and why can Windows SmartScreen show "Unknown publisher" on first download?**  
Yes — `aniketlab/DriverHub` is 100% open-source under the MIT License, built transparently via GitHub Actions (with published `SHA256SUMS.txt` checksums and SHA-256 verified OTA downloads), and designed exclusively for **Android USB/ADB/Fastboot/flashing drivers and device diagnostics**. Windows SmartScreen shows *"Windows protected your PC"* for new unsigned open-source `.exe` downloads until file reputation builds or open-source code signing is attached — you can inspect the full source code, verify the SHA-256 hash against the GitHub Release, and click **More info → Run anyway** safely.

**Which Android chipset & OEM drivers can Driver Hub install on Windows 10 & Windows 11?**  
One-click `pnputil.exe` DriverStore injection (with an automatic Windows System Restore Point) covers **Google & Multi-OEM WinUSB** (Pixel, Xiaomi, OnePlus, OPPO, Realme), **Samsung Mobile USB** (ADB + Odin Download Mode), **MediaTek (`MTK` BROM & VCOM Preloader)**, **Qualcomm HS-USB QDLoader `9008` EDL**, **Unisoc / Spreadtrum (`SPD`)**, **Motorola**, **Daynix `UsbDk` x64**, and **Google Android Platform-Tools (`adb`, `fastboot`)**.

**Does Driver Hub work as an all-in-one `scrcpy` GUI and ADB Debloater for Windows?**  
Yes. Driver Hub embeds **WebCodecs hardware H.264 mirroring (`scrcpy v5.0.1`)** directly inside the desktop app with 60/90/120 Hz support, USB audio routing to PC, live quality presets, OLED screen-off, and APK/file drag & drop — alongside a **real-time multi-brand ADB Debloater** and **battery/SoC hardware inspector** in Power Toolbox.

**Can I debloat Xiaomi, Samsung, OnePlus, or Realme phones safely without root?**  
Yes. The Power Toolbox scans actual installed packages from your connected device via `adb` and separates **Safe Bloat** and **Optional OEM** apps from locked boot-critical system services, with 1-click disable, uninstall (`--user 0`), and restore.

<br />

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for details.

<br />

---

## 👨‍💻 Author & Maintainer

<p align="center">
  Crafted by <strong>Aniket Sharma</strong><br />
  <a href="https://github.com/aniketlab"><strong>@aniketlab</strong></a> •
  <a href="https://github.com/aniketlab/DriverHub/discussions"><strong>💬 Community Discussions</strong></a> •
  <a href="https://buymeacoffee.com/aniketlab"><strong>☕ Buy Me a Coffee</strong></a>
</p>

<p align="center">
  <a href="https://github.com/aniketlab/DriverHub/stargazers"><img src="https://img.shields.io/github/stars/aniketlab/DriverHub?style=social" alt="GitHub Stars" /></a>
  <a href="https://github.com/aniketlab/DriverHub/network/members"><img src="https://img.shields.io/github/forks/aniketlab/DriverHub?style=social" alt="GitHub Forks" /></a>
  <a href="https://github.com/aniketlab/DriverHub/watchers"><img src="https://img.shields.io/github/watchers/aniketlab/DriverHub?style=social" alt="GitHub Watchers" /></a>
</p>
