# Changelog

All notable changes to **Driver Hub** are documented in this file.

## [1.5.0] - 2026-12-15

Biggest release yet — adding **Phone Webcam & Native Windows Virtual Camera**, **60 FPS continuous-rotation MP4 recording**, **1-click Wireless Wi-Fi Mirror**, **Telemetry HUD**, **Smart Eco Idle & deep CPU/GPU/RAM/audio performance optimizations**, and **Windows 11 NSIS 3.12 packaging**.

### Added
- **Phone Webcam & Native Windows Virtual Camera (`DriverHub PhoneWebcam`):** Stream Android 12+ Camera2 video (`720p HD`, `1080p FHD`, `4K UHD` at `30`/`60 FPS`) over USB or Wi-Fi into a native Windows virtual camera for **Google Meet, Zoom, WhatsApp Desktop, Discord, and Chrome**, powered by both COM DirectShow and Windows 11 `MFCreateVirtualCamera` (`FrameServer`). Includes Front Camera default, live Back/Front switching, Mirror Flip, Rear Flashlight, Phone Mic + PC speaker monitoring, Phone Sleep Guard, Pop-Out window, and a mirror-safe frosted Standby card.
- **Zero-Reencode 60 FPS In-App MP4 Recorder (`mp4-muxer`):** Record live Screen Mirror and Phone Webcam sessions directly into `.mp4` with synchronized AAC phone audio, pause/resume, and an auto-fit WebCodecs compositor (`Match` / `16:9`) that preserves one continuous `.mp4` across phone rotation.
- **1-Click Wireless Wi-Fi Mirror (`adb tcpip 5555`):** Automatically enable wireless ADB, detect device Wi-Fi IP, switch live between USB and Wi-Fi without unplugging, or connect manually by IP/port.
- **Instant Screenshot to Windows Clipboard (`Ctrl+Shift+S`):** Automatically copies captured PNGs (`CF_HDROP` file drop + PNG bitmap) so `Ctrl+V` pastes directly into File Explorer, WhatsApp, Discord, or image editors.
- **Screen Mirror Telemetry Tab & Corner Gaming HUD:** Real-time foreground package, SoC/battery temperature (`°C`), charging wattage (`W`), `mA`, RAM usage, and active display refresh rate overlay above the device bezel.
- **OriginOS Scroll & Liquid Glass Experience:** Added universal inertial spring scroll physics (`originScrollEngine.js`), backdrop scenes, `FluidDialog` modals, refractive Clear Liquid Glass controls with `Frosted` / `Off` parity and SwiftShader fallback, and an optically centered Liquid Glass app icon.
- **Security, Integrity & Community Docs:** Published SHA-256 `SHA256SUMS.txt` release verification in OTA checks, SignPath Code Signing Policy (`README` / GitHub Pages), `PRIVACY.md`, and complete third-party open-source attributions (`THIRD_PARTY_NOTICES.md`).

### Performance & Optimizations
- **Smart Eco Idle (`powerIdleManager.js`):** Automatically dials back animations and background visual work when Driver Hub is minimized, unfocused, or idle while keeping active Screen Mirror and Phone Webcam streams running at full frame rate without Chromium background suspension.
- **CPU, GPU & DOM Efficiency:** Eliminated background idle polling storms, SMIL layout thrash, and `IntersectionObserver` animation boundary loops; isolated Device Explorer (`16,580+` catalog) scroll layout to eliminate scroll-time reflows; cached `Clear` Liquid Glass startup/mode switches; and excluded live video `<canvas>` elements from WebGL2 DOM snapshots.
- **Low-Latency Audio & ADB Pipeline:** Reduced PC audio latency via `interactive` `AudioContext`, adaptive USB jitter buffering, and automatic drift trim; replaced blocking ADB shell calls with batched `execFile` probes, exponential ADB backoff, and skipped static ADB queries during active streaming.
- **Native Virtual Camera Throughput:** Implemented lock-free Shared Memory (`v2`) double-buffering up to `1080p`, low-latency `CMSH264DecoderMFT` decoding, and `--preserve` frame hold for glitch-free lens/resolution transitions without flashing Standby.

### Fixed
- **Virtual Camera Reliability:** Fixed `CMSH264DecoderMFT` multi-frame freezes after frame #1, macroblock stride cropping (`1088→1080`, `2176→2160`), and Windows 11 Session-0 `FrameServer` access via `Global\` SHM security descriptors (`Local\` DirectShow guard when non-elevated).
- **Screen Mirror & Audio:** Restored phone speaker audio cleanly when turning off *Route phone audio to PC*, fixed mid-stream rotation H.264 decoder resets, recovered dropped `adb push` file transfers, fixed live canvas screenshot capture without ADB stalls, and fixed Power Menu trigger without waking Gemini.
- **Device & ADB Targeting:** Passed active `-s` serial across Power Toolbox and device actions when USB and Wi-Fi ADB coexist, auto-woke cold `adb` daemons, removed fake battery/storage fallbacks on offline devices, fixed DPI blur on Windows cards, and expanded `REG_EXPAND_SZ PATH` resolution.
- **UI & Build Compatibility:** Reset per-section filters, overlays, and scroll positions cleanly on tab switches, fixed `GlassSelect` alignment/radius, fixed Explorer `Preferred DropEffect` clipboard paste, and upgraded `electron-builder` (`26.18.1`) + NSIS (`3.12`) for Windows 11 silent install (`/S`) compatibility.

## [1.4.5] and earlier

See [GitHub Releases](https://github.com/aniketlab/DriverHub/releases) for full notes on `v1.0.0` – `v1.4.5`.
