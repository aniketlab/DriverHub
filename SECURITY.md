# Security Policy

Driver Hub (`aniketlab/DriverHub`) interacts directly with elevated Windows system components (`pnputil.exe` DriverStore injection, Volume Shadow Copy System Restore Points, Registry PATH updates), Android Debug Bridge (`adb` / `fastboot` / wireless `tcpip 5555`), downloaded runtime archives, and native Windows Virtual Camera IPC (`DriverHubCamHost.exe` / DirectShow / Media Foundation). We treat security reports seriously and appreciate responsible disclosure.

---

## Supported Versions

Only the latest minor release line receives security fixes and signed/verified rebuilds. Older versions can upgrade directly via the in-app OTA updater or [GitHub Releases](https://github.com/aniketlab/DriverHub/releases/latest).

| Version | Supported | Notes |
| :--- | :--- | :--- |
| `1.5.x` (`v1.5.0`+) | :white_check_mark: Yes | Active release line (Phone Webcam, 60 FPS Recorder, Wireless Mirror) |
| `1.4.x` and earlier | :x: No | Upgrade to `v1.5.0` or newer |

---

## Reporting a Vulnerability (Private Disclosure)

**Please do NOT open a public GitHub Issue for security vulnerabilities** — especially anything involving UAC privilege escalation, arbitrary command execution, archive extraction / path traversal, preload IPC bypasses, or tampered driver/runtime verification.

Instead, report vulnerabilities privately through GitHub's encrypted advisory channel:

- **Primary Channel:** [Submit a Private Security Advisory](https://github.com/aniketlab/DriverHub/security/advisories/new) on `aniketlab/DriverHub`
- **Maintainer:** Aniket Sharma ([@aniketlab](https://github.com/aniketlab))

When submitting a report, please include:

1. **Affected version** (`v1.5.0`, Setup or Portable build, Windows 10/11 architecture).
2. **Component involved** (e.g., `electron/main.js`, `electron/preload.js`, `installerService.js`, `driverUpdateService.js`, `screenMirrorService.js`, `native/virtualcam/`, or `.github/workflows/`).
3. **Clear reproduction steps or Proof-of-Concept** along with potential impact.
4. **Suggested remediation** (optional, if you already have a patch idea).

### Response Timeline

- **Initial Acknowledgement:** Within **48 hours** of submission.
- **Triage & Assessment:** Within **5 business days**, confirming reproducibility and severity.
- **Fix & Coordinated Disclosure:** Patches are developed in a private GitHub Security Advisory fork/branch and published alongside `SHA256SUMS.txt` checksums in the next release before public advisory details are disclosed.

---

## Security Architecture & Supply-Chain Guarantees

Driver Hub applies defense-in-depth across Electron, PowerShell, native C++, and CI/CD:

1. **Electron Process Isolation:** Browser windows run with `contextIsolation: true`, `nodeIntegration: false`, and an explicit allow-listed `ipcRenderer` bridge in `electron/preload.js`.
2. **SHA-256 Archive & OTA Verification:** Remote `engine-assets` packages (`scrcpy`, Google Platform-Tools, `UsbDk`, OEM WHCP `.inf` packs) and in-app OTA `.exe` installers are validated against exact SHA-256 digests (`drivers_manifest.json` / `SHA256SUMS.txt`) prior to staging or execution.
3. **Single-UAC Elevation & Rollback Guardrails:** Driver installations stage files before requesting a single Administrator UAC prompt and create a Windows System Restore Point (VSS) prior to calling `pnputil.exe /add-driver`.
4. **Native VirtualCam Isolation (`v1.5.0`):** `DriverHubCamHost.exe` uses `CMSH264DecoderMFT` inside an explicit shared-memory descriptor boundary (`Global\` when elevated under FrameServer, `Local\` under non-elevated DirectShow) with bounds-checked frame strides.
5. **Strict Local-First Privacy (`PRIVACY.md`):** Zero analytics SDKs, zero adware, and zero automatic telemetry uploads. See [`PRIVACY.md`](PRIVACY.md).
6. **Code Signing & Two-Factor Governance:** Maintainer and code-signing workflows enforce 2FA and public CI reproducibility (`windows-latest`), documented under our [Code Signing Policy](README.md#code-signing-policy).

---

## Out-of-Scope vs. In-Scope Reports

- **In Scope:** Arbitrary command/argument injection in `adb`/`fastboot`/`pnputil`/PowerShell helpers, Electron RCE / `preload.js` sandbox escapes, zip-slip / path traversal during archive unpacking, SHA-256 verification bypasses, symlink/TOCTOU elevation bugs during `.inf`/`.msi` staging, or memory corruption in `native/virtualcam/`.
- **Out of Scope (Expected Windows/Android Behavior):**
  - Windows Defender SmartScreen warnings on freshly built/unsigned development executables (verify binary integrity with `Get-FileHash <file>.exe -Algorithm SHA256` against [`SHA256SUMS.txt`](https://github.com/aniketlab/DriverHub/releases/latest)).
  - Standard Windows UAC prompts required for `pnputil.exe` DriverStore writes.
  - Standard Android `"Allow USB debugging?"` RSA key confirmation prompts.
  - Bugs strictly inside third-party upstream binaries (`adb.exe`, `fastboot.exe`, `scrcpy-server`, WHCP OEM `.inf`/`.sys` packages), which should also be coordinated upstream once confirmed.
