# Privacy Policy — Driver Hub

> **Core Privacy Guarantee:**  
> **This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.**

Driver Hub (`aniketlab/DriverHub`) is an open-source, MIT-licensed desktop utility for Windows 10 and Windows 11 (x64). It contains **no telemetry SDKs, no analytics trackers, no crash-reporting beacons, no advertising networks, and no background data harvesting**.

---

## 1. Local & Offline Operations (Zero Network Transfer)

All core features operate completely locally on your PC and over your local USB / ADB connection:

- **USB & DriverStore Scanning:** Detecting connected Android phones, COM ports, ADB/Fastboot modes, and Windows DriverStore packages uses local Windows APIs (`detectDevices.ps1`, `pnputil.exe`, `adb`, `fastboot`).
- **Screen Mirroring & Audio Routing:** Embedded `scrcpy v5.0.1` WebCodecs mirroring, touch/keyboard input, screenshots, 60 FPS MP4 recording, and USB audio streaming stay strictly between your Android device and your Windows PC.
- **Phone Webcam & Virtual Camera (`DriverHub PhoneWebcam`):** Local Android Camera2 video and optional PC speaker monitoring stream directly between your device and Windows DirectShow / Media Foundation (`DriverHubCamHost.exe`) over local USB, local LAN Wi-Fi ADB, and local shared memory (`Global\` / `Local\`) — frames are never uploaded or processed in any cloud service.
- **Power Toolbox & ADB Debloater:** Battery/SoC diagnostics and package enable/disable/uninstall commands execute locally via `adb`.
- **Settings & Logs:** Preferences (`settings.json`), diagnostic logs, and screenshots are stored locally on your machine under `%LocalAppData%\DriverHub` (and never uploaded automatically).

---

## 2. Optional User-Initiated Network Requests

Driver Hub performs outbound HTTPS requests **only** when triggered by the user (or when the user keeps automatic update checks enabled in Settings):

1. **Application Update Checks & OTA Updates (`github.com` / `api.github.com`):**
   - When you click **Check for updates** (or enable automatic update checks in Settings), Driver Hub queries public release metadata from `https://api.github.com/repos/aniketlab/DriverHub/releases` and downloads official installer/portable updates only when you choose to update.
   - Standard HTTPS request metadata (your IP address and user-agent) is handled by GitHub under the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
2. **Driver Packs & Runtime Downloads (`github.com`, `dl.google.com`):**
   - When you click to install or update a driver pack, Platform-Tools (`adb`/`fastboot`), `scrcpy`, or `UsbDk`, Driver Hub downloads the SHA-256 verified archive from `https://github.com/aniketlab/DriverHub/releases/download/engine-assets/...` (or official fallback mirrors at `dl.google.com` / `github.com/Genymobile/scrcpy` / `github.com/daynix/UsbDk`).
   - Bundled offline fallback packs work without internet access.
   - Subject to the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) and [Google Privacy Policy](https://policies.google.com/privacy).
3. **Device Explorer Catalog Sync (`raw.githubusercontent.com`, `www.mfdl.io`, `cdn.jsdelivr.net`):**
   - The offline 16,580+ smartphone database works without internet. Only when you click **Sync catalog** (or request catalog refresh) does Driver Hub fetch updated public model JSON feeds from `aniketlab/DriverHub`, `https://www.mfdl.io/`, or `https://cdn.jsdelivr.net/gh/bsthen/device-models/devices.json`.
   - Subject to GitHub, MFDL (`mfdl.io`), and [jsDelivr Privacy Policy](https://www.jsdelivr.com/terms/privacy-policy-jsdelivr-net).
4. **External Links:**
   - Links to GitHub Issues, Discussions, Third-Party Notices, or `buymeacoffee.com/aniketlab` open in your default browser only when clicked.

---

## 3. Code Signing Policy

Free code signing provided by SignPath.io, certificate by SignPath Foundation.

- **Authors:** Aniket Sharma ([@aniketlab](https://github.com/aniketlab))
- **Reviewers:** Aniket Sharma ([@aniketlab](https://github.com/aniketlab))
- **Approvers:** Aniket Sharma ([@aniketlab](https://github.com/aniketlab))

See [`README.md`](README.md#code-signing-policy) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for full licensing and attribution details.

---

## 4. Uninstallation & Local Data Removal

- **Windows Installer (`Driver Hub Setup`):** Open **Windows Settings → Apps → Installed apps → Driver Hub → Uninstall** (or run `Uninstall Driver Hub.exe` inside `%LocalAppData%\Programs\Driver Hub\`).
- **Portable Executable (`Driver Hub.exe`):** Simply delete the executable file.
- **Optional Local Settings & Cache:** Remove `%LocalAppData%\DriverHub` if you wish to delete saved UI preferences and local diagnostic logs.
- **Drivers Injected into Windows DriverStore:** OEM WHCP USB drivers installed at your request into Windows DriverStore can be managed or removed via Windows Device Manager or `pnputil /delete-driver`.
