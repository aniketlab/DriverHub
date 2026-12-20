import fs from 'fs';
import path from 'path';
import os from 'os';
import net from 'net';
import crypto from 'crypto';
import { execFile, spawn } from 'child_process';
import util from 'util';
import { fileURLToPath } from 'url';
import { getAdbExecutable } from './deviceActionService.js';
import { setMonitorMirrorActive, checkConnectedDevices } from './monitorService.js';
import { logMirrorDiag } from './mirrorLogger.js';
import { isUserAdmin } from './settingsService.js';
import {
  isWirelessSerial,
  parseAdbDevicesOutput,
  selectAdbEntry,
  getPreferredTransport,
  setPreferredTransport,
  parseDeviceWifiIp,
  normalizeWirelessTarget,
  readSavedWirelessDevice,
  saveWirelessDevice
} from './adbTransportStore.js';
import {
  MirrorMp4Recorder,
  buildAvccDescriptionFromAnnexB,
  parseAudioSpecificConfig
} from './mirrorRecorder.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execFilePromise = util.promisify(execFile);

const APP_DATA_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub');
const SCRCPY_CACHE_DIR = path.join(APP_DATA_DIR, 'scrcpy');
const CAPTURES_DIR = path.join(APP_DATA_DIR, 'captures');
const VIRTUALCAM_LEGACY_DIR = path.join(APP_DATA_DIR, 'virtualcam');
const VIRTUALCAM_PROGRAMDATA_DIR = path.join(process.env.ProgramData || 'C:\\ProgramData', 'DriverHub', 'virtualcam');
const MIRROR_STATE_FILE = path.join(APP_DATA_DIR, 'mirror_phone_state.json');
const VIRTUALCAM_CLSID = '{73D6535A-68DD-4E68-96DE-696ECFDFA8AE}';
const VIRTUALCAM_MF_CLSID = '{E4E1900A-C568-4A99-B251-FC62A7EB6462}';
const VIRTUALCAM_PIPE_MAGIC = 0x44484631;
const VIRTUALCAM_FLAG_CONFIG = 1 << 0;
const VIRTUALCAM_FLAG_KEY = 1 << 1;
const VIRTUALCAM_FLAG_FLIP = 1 << 2;
const VIRTUALCAM_FLAG_STOP = 1 << 3;
const VIRTUALCAM_FLAG_HB = 1 << 4;
const VIRTUALCAM_FLAG_DETACH = 1 << 5;
const DRIVERHUB_MANIFEST_URL = 'https://raw.githubusercontent.com/aniketlab/DriverHub/master/electron/data/drivers_manifest.json';
const GITHUB_SCRCPY_LATEST = 'https://api.github.com/repos/Genymobile/scrcpy/releases/latest';
const FALLBACK_SCRCPY_URL = 'https://github.com/Genymobile/scrcpy/releases/download/v5.0.1/scrcpy-win64-v5.0.1.zip';

const KEY_CODE_MAP = {
  back: 4,
  home: 3,
  recents: 187,
  volume_up: 24,
  volume_down: 25,
  power: 26,
  enter: 66,
  backspace: 67,
  tab: 61,
  escape: 111,
  dpad_up: 19,
  dpad_down: 20,
  dpad_left: 21,
  dpad_right: 22
};

// Genymobile scrcpy ControlMessage protocol opcodes
const MSG_TYPE_INJECT_KEYCODE = 0;
const MSG_TYPE_INJECT_TEXT = 1;
const MSG_TYPE_INJECT_TOUCH = 2;
const MSG_TYPE_INJECT_SCROLL = 3;
const MSG_TYPE_SET_DISPLAY_POWER = 10;
const MSG_TYPE_ROTATE_DEVICE = 11;

let activeSession = null;
let activeTransferState = null;
let pendingStopPromise = null;
let rotatePromiseLock = Promise.resolve();
let recoveryAttemptedSerial = null;
let onMirrorActiveChangedCb = null;

export function setOnMirrorActiveChanged(cb) {
  onMirrorActiveChangedCb = typeof cb === 'function' ? cb : null;
}

function setMirrorActiveState(active) {
  setMonitorMirrorActive(active);
  try {
    onMirrorActiveChangedCb?.(Boolean(active));
  } catch {}
}

function readPendingPhoneState() {
  try {
    if (fs.existsSync(MIRROR_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MIRROR_STATE_FILE, 'utf8'));
      if (parsed && parsed.serial) return parsed;
    }
  } catch {}
  return null;
}

function savePendingPhoneState(patch = {}) {
  try {
    if (!fs.existsSync(APP_DATA_DIR)) {
      fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    }
    const existing = readPendingPhoneState() || {};
    const next = {
      ...existing,
      ...patch,
      updatedAt: Date.now()
    };
    fs.writeFileSync(MIRROR_STATE_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {}
}

function clearPendingPhoneState() {
  try {
    if (fs.existsSync(MIRROR_STATE_FILE)) {
      fs.unlinkSync(MIRROR_STATE_FILE);
    }
  } catch {}
}

export function hasMirrorCleanupPending() {
  return Boolean(activeSession || readPendingPhoneState());
}

export function isEmbeddedMirrorActive() {
  return Boolean(activeSession && mirrorSessionInfo.running && mirrorSessionInfo.mode === 'embedded');
}

export function buildRotationRestoreShellCmd(initialDisplayRotation) {
  if (initialDisplayRotation?.acc === '1') {
    return 'wm user-rotation lock 0 2>/dev/null; wm fixed-to-user-rotation default 2>/dev/null; wm set-ignore-orientation-request false 2>/dev/null; settings put system accelerometer_rotation 1 2>/dev/null; wm user-rotation free 2>/dev/null';
  }
  const initRot = ['0', '1', '2', '3'].includes(String(initialDisplayRotation?.urot))
    ? String(initialDisplayRotation.urot)
    : '0';
  return `wm user-rotation lock ${initRot} 2>/dev/null; wm fixed-to-user-rotation default 2>/dev/null; wm set-ignore-orientation-request false 2>/dev/null`;
}

async function restorePhoneDisplayState(serial, initialDisplayRotation, { wakeDisplay = false } = {}) {
  if (!serial) {
    clearPendingPhoneState();
    return false;
  }
  const adb = getAdbPath();
  const cmdParts = [buildRotationRestoreShellCmd(initialDisplayRotation)];
  if (wakeDisplay) {
    cmdParts.push('input keyevent 224 2>/dev/null || true');
  }
  try {
    await execFilePromise(adb, ['-s', serial, 'shell', cmdParts.join('; ')], {
      timeout: 3000,
      windowsHide: true
    });
    clearPendingPhoneState();
    return true;
  } catch {
    return false;
  }
}

export async function recoverStaleMirrorPhoneState(serial = null) {
  if (activeSession) return false;
  const pending = readPendingPhoneState();
  if (!pending?.serial) return false;
  if (serial && pending.serial !== serial) return false;
  if (!serial) {
    const adbCheck = await queryAuthorizedAdbDevice().catch(() => ({ ok: false }));
    if (!adbCheck.ok || adbCheck.serial !== pending.serial) return false;
  }
  if (recoveryAttemptedSerial === pending.serial && Date.now() - (pending.lastRecoveryTryAt || 0) < 4000) {
    return false;
  }
  recoveryAttemptedSerial = pending.serial;
  savePendingPhoneState({ lastRecoveryTryAt: Date.now() });

  const ok = await restorePhoneDisplayState(pending.serial, pending.initialDisplayRotation, {
    wakeDisplay: Boolean(pending.turnScreenOff)
  });
  return ok;
}

export function formatFriendlyMirrorError(err, isWifi = false) {
  const raw = String(err?.stderr || err?.stdout || err?.message || 'Screen Mirror error').trim();
  const lines = raw
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !/^Command failed:/i.test(l));
  const rawWithoutCmd = raw.replace(/^Command failed:[^\r\n]*/i, '').trim();
  const detail = lines[lines.length - 1] || lines[0] || rawWithoutCmd || (isWifi ? 'Wireless ADB connection failed.' : 'Phone USB ADB connection failed.');
  if (/error:\s*closed/i.test(raw)) {
    return isWifi
      ? 'Wireless ADB connection dropped (error: closed). Check phone Wi-Fi and reconnect.'
      : 'Phone USB ADB connection dropped (error: closed). Toggle USB Debugging off & on or reconnect cable.';
  }
  if (/offline/i.test(raw)) {
    return isWifi
      ? 'Wireless ADB went offline. Unlock phone and reconnect Wi-Fi ADB.'
      : 'Phone ADB went offline. Unlock phone and reconnect USB Debugging.';
  }
  if (/unauthorized/i.test(raw)) {
    return 'ADB debugging authorization pending — tap Allow on your phone screen.';
  }
  if (/not found/i.test(raw)) {
    return isWifi
      ? 'Wireless ADB disconnected. Reconnect Wi-Fi or plug USB cable.'
      : 'Phone disconnected from ADB. Reconnect USB cable and try again.';
  }
  if (err?.killed || err?.signal === 'SIGTERM' || /timed out|timeout|ETIMEDOUT/i.test(raw)) {
    return isWifi
      ? 'Wireless ADB timed out. Keep phone screen awake on the same Wi-Fi network.'
      : 'Phone USB ADB connection timed out. Unlock phone, check cable, or toggle USB Debugging off & on.';
  }
  return detail.length > 160 ? `${detail.slice(0, 157)}...` : detail;
}

async function pushScrcpyServerWithRecovery(adb, serial, serverPath, alreadyCached = null) {
  if (alreadyCached === true) {
    return;
  }
  const isWifi = isWirelessSerial(serial);
  const remoteJar = '/data/local/tmp/scrcpy-server.jar';
  let localSize = 0;
  try {
    localSize = fs.statSync(serverPath).size;
  } catch {}

  // Skip redundant push if exact same server binary is already cached on device (prevents Custom ROM adbd bulk-pipe stalls)
  if (alreadyCached === null && localSize > 0) {
    try {
      const { stdout } = await execFilePromise(
        adb,
        ['-s', serial, 'shell', 'ls', '-ln', remoteJar],
        { timeout: isWifi ? 3800 : 2200, windowsHide: true }
      );
      const sizeMatch = String(stdout || '').match(/\s(\d+)\s+\d{4}-\d{2}-\d{2}\s/);
      const sizeAlt = sizeMatch ? parseInt(sizeMatch[1], 10) : parseInt(String(stdout || '').trim().split(/\s+/)[4] || '0', 10);
      if (sizeAlt === localSize) {
        return;
      }
    } catch {}
  }

  try {
    await execFilePromise(adb, ['-s', serial, 'push', serverPath, remoteJar], {
      timeout: isWifi ? 22000 : 15000,
      windowsHide: true
    });
    return;
  } catch (firstErr) {
    const rawMsg = String(firstErr?.stderr || firstErr?.stdout || firstErr?.message || '');
    const recoverable = Boolean(firstErr?.killed || firstErr?.signal === 'SIGTERM') ||
      /closed|offline|not found|busy|permission denied|timed out|protocol fault/i.test(rawMsg);
    if (!recoverable) {
      throw new Error(formatFriendlyMirrorError(firstErr, isWifi));
    }

    await execFilePromise(adb, ['-s', serial, 'reconnect'], { timeout: 2500, windowsHide: true }).catch(() => {});
    await new Promise((r) => setTimeout(r, 450));
    await execFilePromise(adb, ['-s', serial, 'shell', `rm -f ${remoteJar} 2>/dev/null || true`], {
      timeout: isWifi ? 3000 : 1800,
      windowsHide: true
    }).catch(() => {});

    try {
      await execFilePromise(adb, ['-s', serial, 'push', serverPath, remoteJar], {
        timeout: isWifi ? 22000 : 15000,
        windowsHide: true
      });
    } catch (secondErr) {
      throw new Error(formatFriendlyMirrorError(secondErr, isWifi));
    }
  }
}

let mirrorSessionInfo = {
  running: false,
  mode: 'embedded',
  sourceMode: 'display',
  transport: null,
  pid: null,
  startedAt: null,
  options: null,
  resolution: null,
  width: 0,
  height: 0,
  refreshRateHz: null,
  audioActive: false,
  audioAvailable: false,
  recording: null,
  deviceName: null,
  lastError: null,
  logs: []
};

function stripQuotes(cmd) {
  return String(cmd || '').replace(/^"|"$/g, '').trim();
}

function getAdbPath() {
  return stripQuotes(getAdbExecutable()) || 'adb';
}

function resolveScrcpyAssets() {
  const dirs = [
    { dir: SCRCPY_CACHE_DIR, source: 'online-cache' },
    { dir: path.join(__dirname, '..', 'bin', 'scrcpy'), source: 'offline-bundle' }
  ];

  if (process.resourcesPath) {
    dirs.splice(1, 0,
      { dir: path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'bin', 'scrcpy'), source: 'offline-bundle' },
      { dir: path.join(process.resourcesPath, 'electron', 'bin', 'scrcpy'), source: 'offline-bundle' }
    );
  }

  for (const item of dirs) {
    const exePath = path.join(item.dir, 'scrcpy.exe');
    const serverPath = path.join(item.dir, 'scrcpy-server');
    if (fs.existsSync(serverPath)) {
      return {
        dir: item.dir,
        exePath: fs.existsSync(exePath) ? exePath : null,
        serverPath,
        source: item.source
      };
    }
  }
  for (const item of dirs) {
    const exePath = path.join(item.dir, 'scrcpy.exe');
    if (fs.existsSync(exePath)) {
      return {
        dir: item.dir,
        exePath,
        serverPath: null,
        source: item.source
      };
    }
  }
  return null;
}

function resolveVirtualCamAssets() {
  const dirs = [
    path.join(__dirname, '..', 'bin', 'virtualcam')
  ];
  if (process.resourcesPath) {
    dirs.unshift(
      path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'bin', 'virtualcam'),
      path.join(process.resourcesPath, 'electron', 'bin', 'virtualcam')
    );
  }
  for (const dir of dirs) {
    const dll64Path = path.join(dir, 'DriverHubVirtualCam64.dll');
    const hostExePath = path.join(dir, 'DriverHubCamHost.exe');
    if (fs.existsSync(dll64Path) && fs.existsSync(hostExePath)) {
      const dll32Path = path.join(dir, 'DriverHubVirtualCam32.dll');
      return {
        dir,
        dll64Path,
        dll32Path: fs.existsSync(dll32Path) ? dll32Path : null,
        hostExePath
      };
    }
  }
  return null;
}

function writeCamHostPacket(proc, flags, ptsUs = 0, data = null) {
  if (!proc || proc.killed || !proc.stdin || !proc.stdin.writable) return false;
  try {
    const hdr = Buffer.allocUnsafe(24);
    hdr.writeUInt32LE(VIRTUALCAM_PIPE_MAGIC, 0);
    hdr.writeUInt32LE(data ? data.byteLength : 0, 4);
    hdr.writeUInt32LE(flags >>> 0, 8);
    hdr.writeUInt32LE(0, 12);
    hdr.writeBigUInt64LE(BigInt(Math.max(0, Math.round(Number(ptsUs) || 0))), 16);
    proc.stdin.write(hdr);
    if (data && data.byteLength > 0) {
      proc.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    }
    return true;
  } catch {
    return false;
  }
}

function readLocalScrcpyVersion(dirPath) {
  try {
    const verJson = path.join(dirPath, 'version.json');
    if (fs.existsSync(verJson)) {
      const parsed = JSON.parse(fs.readFileSync(verJson, 'utf8'));
      if (parsed?.version) return String(parsed.version).replace(/^v/i, '');
    }
  } catch {}
  return '5.0.1';
}

async function queryAuthorizedAdbDevice({ allowReconnect = false, serialOverride = null, preferredMode = null } = {}) {
  const adb = getAdbPath();
  const checkOnce = async () => {
    const { stdout } = await execFilePromise(adb, ['devices', '-l'], { timeout: 7500, windowsHide: true });
    const parsed = parseAdbDevicesOutput(stdout);
    const usbSerial = parsed.usbOnline?.serial || null;
    const wifiSerial = parsed.wifiOnline?.serial || null;
    const wirelessIp = wifiSerial && /^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(wifiSerial) ? wifiSerial.split(':')[0] : null;

    if (serialOverride) {
      const exact = parsed.entries.find((e) => e.serial === serialOverride && e.state === 'device');
      if (exact) {
        return {
          ok: true,
          serial: exact.serial,
          transport: exact.isWireless ? 'wifi' : 'usb',
          usbSerial,
          wifiSerial,
          wirelessIp,
          parsed
        };
      }
    }

    const picked = selectAdbEntry(parsed, preferredMode || getPreferredTransport());
    if (picked && picked.state === 'device') {
      return {
        ok: true,
        serial: picked.serial,
        transport: picked.isWireless ? 'wifi' : 'usb',
        usbSerial,
        wifiSerial,
        wirelessIp,
        parsed
      };
    }

    if (parsed.firstUnauthorized) {
      return { ok: false, state: 'unauthorized', reason: 'ADB Debugging prompt pending on your phone screen — tap Allow.', usbSerial, wifiSerial, wirelessIp, parsed };
    }
    if (parsed.firstOffline) {
      return {
        ok: false,
        state: 'offline',
        reason: parsed.firstOffline.isWireless
          ? 'Wireless ADB went offline. Unlock phone and reconnect Wi-Fi.'
          : 'Phone ADB went offline. Toggle USB Debugging off & on or reconnect USB cable.',
        usbSerial,
        wifiSerial,
        wirelessIp,
        parsed
      };
    }
    return {
      ok: false,
      state: 'missing',
      reason: 'No authorized ADB device detected. Connect USB or Wireless Wi-Fi ADB.',
      usbSerial,
      wifiSerial,
      wirelessIp,
      parsed
    };
  };

  const first = await checkOnce();
  if (first.ok || !allowReconnect || first.state === 'unauthorized') {
    return first;
  }

  // Only on explicit Start/Restart/Pop-Out: attempt one non-destructive adb reconnect if device dropped offline
  await execFilePromise(adb, ['reconnect', 'offline'], { timeout: 2200, windowsHide: true }).catch(() => {});
  await new Promise((r) => setTimeout(r, 450));
  return await checkOnce();
}

let cachedRefreshRate = { serial: null, hz: null, ts: 0 };

async function queryDeviceRefreshRateHz(serial = null) {
  const now = Date.now();
  if (serial && cachedRefreshRate.serial === serial && now - cachedRefreshRate.ts < 45000 && cachedRefreshRate.hz) {
    return cachedRefreshRate.hz;
  }
  try {
    const adb = getAdbPath();
    // Lightweight settings query (<30ms, avoids piping heavy dumpsys display through head/SIGPIPE on Android 16 ROMs)
    const args = serial
      ? ['-s', serial, 'shell', 'settings get system peak_refresh_rate; settings get system user_refresh_rate; settings get system min_refresh_rate']
      : ['shell', 'settings get system peak_refresh_rate; settings get system user_refresh_rate; settings get system min_refresh_rate'];
    const { stdout } = await execFilePromise(adb, args, { maxBuffer: 64 * 1024, timeout: 1800, windowsHide: true });
    let hz = null;
    for (const line of String(stdout || '').split(/\r?\n/)) {
      const val = Math.round(parseFloat(line.trim()));
      if (Number.isFinite(val) && val >= 48 && val <= 240) {
        hz = Math.max(hz || 0, val);
      }
    }
    if (hz && serial) {
      cachedRefreshRate = { serial, hz, ts: now };
    }
    return hz;
  } catch {
    return null;
  }
}

/**
 * Single lightweight pre-flight ADB shell probe (runs after monitor polling is paused):
 * verifies responsive shell pipe before touching adb push, checks cached scrcpy-server byte size,
 * reads display refresh rate, and cleans up any stale scrcpy-server processes.
 */
async function prepareMirrorDeviceSession(adb, serial, serverPath = null) {
  const isWifi = isWirelessSerial(serial);
  let localSize = 0;
  if (serverPath) {
    try {
      localSize = fs.statSync(serverPath).size;
    } catch {}
  }

  const jarCheck = serverPath ? 'ls -ln /data/local/tmp/scrcpy-server.jar 2>/dev/null; ' : '';
  const cmd =
    `echo __DH_OK__; ${jarCheck}` +
    'echo __DH_SDK__; getprop ro.build.version.sdk; ' +
    'echo __DH_HZ__; settings get system peak_refresh_rate; settings get system user_refresh_rate; settings get system min_refresh_rate; ' +
    'echo __DH_PIDS__; pgrep -f "[c]om.genymobile.scrcpy.Server" 2>/dev/null || true';

  const tStart = Date.now();
  let stdout = '';
  try {
    const res = await execFilePromise(adb, ['-s', serial, 'shell', cmd], {
      maxBuffer: 64 * 1024,
      timeout: isWifi ? 4200 : 2400,
      windowsHide: true
    });
    stdout = String(res.stdout || '');
  } catch (err1) {
    logMirrorDiag('PREFLIGHT', `initial adb shell failed (${Date.now() - tStart}ms), attempting adb reconnect`, {
      serial,
      isWifi,
      error: err1?.message || String(err1)
    });
    // Recover once before aborting so we never slam heavy adb push into a wedged adbd pipe
    await execFilePromise(adb, ['-s', serial, 'reconnect'], { timeout: 2200, windowsHide: true }).catch(() => {});
    await new Promise((r) => setTimeout(r, 550));
    try {
      const retryRes = await execFilePromise(adb, ['-s', serial, 'shell', cmd], {
        maxBuffer: 64 * 1024,
        timeout: isWifi ? 4000 : 2200,
        windowsHide: true
      });
      stdout = String(retryRes.stdout || '');
    } catch (err2) {
      logMirrorDiag('PREFLIGHT', `retry adb shell failed (${Date.now() - tStart}ms)`, {
        serial,
        isWifi,
        error: err2?.message || String(err2)
      });
      throw new Error(
        isWifi
          ? 'Wireless ADB shell timed out. Keep phone awake on the same Wi-Fi network or plug USB.'
          : 'Phone USB ADB shell timed out (adbd session stalled on device). Toggle USB Debugging off & on or reconnect USB cable.'
      );
    }
  }

  if (!stdout.includes('__DH_OK__')) {
    throw new Error(
      isWifi
        ? 'Wireless ADB shell did not respond cleanly. Check Wi-Fi connection and try again.'
        : 'Phone USB ADB shell did not respond cleanly. Toggle USB Debugging off & on or reconnect USB cable.'
    );
  }

  const jarSection = stdout.split('__DH_OK__')[1]?.split('__DH_SDK__')[0] || '';
  let serverCachedOnDevice = false;
  if (localSize > 0) {
    const sizeMatch = jarSection.match(/\s(\d+)\s+\d{4}-\d{2}-\d{2}\s/);
    const remoteSize = sizeMatch ? parseInt(sizeMatch[1], 10) : parseInt(jarSection.trim().split(/\s+/)[4] || '0', 10);
    serverCachedOnDevice = remoteSize === localSize;
  }

  const sdkSection = stdout.split('__DH_SDK__')[1]?.split('__DH_HZ__')[0] || '';
  const parsedSdk = parseInt(sdkSection.trim(), 10);
  const androidSdk = Number.isFinite(parsedSdk) && parsedSdk > 0 ? parsedSdk : null;

  const hzSection = stdout.split('__DH_HZ__')[1]?.split('__DH_PIDS__')[0] || '';
  let hz = null;
  for (const line of hzSection.split(/\r?\n/)) {
    const val = Math.round(parseFloat(line.trim()));
    if (Number.isFinite(val) && val >= 48 && val <= 240) {
      hz = Math.max(hz || 0, val);
    }
  }
  if (hz && serial) {
    cachedRefreshRate = { serial, hz, ts: Date.now() };
  }

  const pidsSection = stdout.split('__DH_PIDS__')[1] || '';
  const stalePids = pidsSection
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((pid) => /^\d+$/.test(pid));
  if (stalePids.length > 0) {
    await execFilePromise(adb, ['-s', serial, 'shell', 'kill', '-9', ...stalePids], {
      timeout: 1500,
      windowsHide: true
    }).catch(() => {});
    await new Promise((r) => setTimeout(r, 140));
  }

  logMirrorDiag('PREFLIGHT', `completed (${Date.now() - tStart}ms)`, {
    serial,
    androidSdk,
    hz,
    serverCachedOnDevice,
    stalePids
  });

  return {
    androidSdk,
    refreshRateHz: hz || (cachedRefreshRate.serial === serial ? cachedRefreshRate.hz : null),
    serverCachedOnDevice
  };
}

function getFreeTcpPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 27183;
      srv.close(() => resolve(port));
    });
  });
}

function appendLog(line) {
  const clean = String(line || '').trim();
  if (!clean) return;
  mirrorSessionInfo.logs = [...mirrorSessionInfo.logs.slice(-39), clean];
  logMirrorDiag('SCRCPY', clean);
}

function emitMirrorState(sender) {
  if (sender && !sender.isDestroyed()) {
    try {
      sender.send('mirror:state-changed', {
        ...mirrorSessionInfo,
        virtualCamActive: Boolean(activeSession?.camHostProc && !activeSession.camHostProc.killed)
      });
    } catch {}
  }
}

function connectVideoSocketWithDummyByte(port, host = '127.0.0.1', attempts = 55, intervalMs = 80, isCancelled = null) {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      if ((isCancelled && isCancelled()) || activeSession?.aborted) {
        return reject(new Error('Mirror session cancelled.'));
      }
      tries++;
      const sock = net.createConnection({ port, host });
      let settled = false;

      const fail = (err) => {
        if (settled) return;
        settled = true;
        try { sock.destroy(); } catch {}
        if (tries >= attempts || (isCancelled && isCancelled()) || activeSession?.aborted) {
          return reject(err || new Error('Timed out waiting for scrcpy-server video stream handshake.'));
        }
        setTimeout(attempt, intervalMs);
      };

      sock.once('connect', () => {
        sock.setNoDelay(true);
      });

      // Genymobile tunnel_forward protocol: adb forward accepts TCP before server listens and sends EOF;
      // only receiving the 1-byte dummy header confirms scrcpy-server actually accepted this video socket.
      sock.once('data', (firstChunk) => {
        if (settled) return;
        settled = true;
        sock.pause();
        resolve({ sock, firstChunk });
      });

      sock.once('close', () => fail(new Error('Socket closed before scrcpy-server dummy byte arrived.')));
      sock.once('error', fail);
    };
    attempt();
  });
}

function emitRecordingState(sender, recState) {
  const tagged = recState
    ? { ...recState, sourceMode: activeSession?.sourceMode || mirrorSessionInfo.sourceMode || 'display' }
    : null;
  mirrorSessionInfo.recording = tagged;
  if (sender && !sender.isDestroyed()) {
    try {
      sender.send('mirror:recording-state', tagged);
    } catch {}
  }
}

function connectSocketWithRetry(port, host = '127.0.0.1', attempts = 40, intervalMs = 85, isCancelled = null, pauseOnConnect = false) {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      if ((isCancelled && isCancelled()) || activeSession?.aborted) {
        return reject(new Error('Mirror session cancelled.'));
      }
      tries++;
      const sock = net.createConnection({ port, host });
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        try { sock.destroy(); } catch {}
        if (tries >= attempts || (isCancelled && isCancelled()) || activeSession?.aborted) {
          return reject(err || new Error('Timed out connecting to scrcpy-server socket.'));
        }
        setTimeout(attempt, intervalMs);
      };
      sock.once('connect', () => {
        settled = true;
        sock.setNoDelay(true);
        if (pauseOnConnect) sock.pause();
        resolve(sock);
      });
      sock.once('error', fail);
    };
    attempt();
  });
}

function createAudioStreamParser(onMeta, onFrame) {
  const STAGE_CODEC_ID = 0;
  const STAGE_FRAME_HDR = 1;
  const STAGE_FRAME_BODY = 2;

  let stage = STAGE_CODEC_ID;
  let needBytes = 4;
  let chunks = [];
  let totalBuffered = 0;
  let pendingPtsFlags = 0n;
  let disabled = false;

  const consumeBytes = (n) => {
    if (totalBuffered < n) return null;
    if (chunks.length === 1 && chunks[0].length === n) {
      const out = chunks[0];
      chunks = [];
      totalBuffered = 0;
      return out;
    }
    const joined = Buffer.concat(chunks, totalBuffered);
    const out = joined.subarray(0, n);
    const rem = joined.subarray(n);
    chunks = rem.length > 0 ? [rem] : [];
    totalBuffered = rem.length;
    return out;
  };

  return (incoming) => {
    if (disabled || !incoming || incoming.length === 0) return;
    chunks.push(incoming);
    totalBuffered += incoming.length;

    while (!disabled && totalBuffered >= needBytes) {
      const buf = consumeBytes(needBytes);
      if (!buf) break;

      if (stage === STAGE_CODEC_ID) {
        const codecId = buf.readUInt32BE(0);
        if (codecId === 0 || codecId === 1) {
          disabled = true;
          chunks = [];
          totalBuffered = 0;
          onMeta({ type: 'disabled', code: codecId });
          return;
        }
        const codecTag = buf.toString('ascii').replace(/\0/g, '').trim();
        stage = STAGE_FRAME_HDR;
        needBytes = 12;
        onMeta({ type: 'codec', codecId, codecTag });
      } else if (stage === STAGE_FRAME_HDR) {
        pendingPtsFlags = buf.readBigUInt64BE(0);
        const isSession = (pendingPtsFlags & (1n << 63n)) !== 0n;
        if (isSession) {
          stage = STAGE_FRAME_HDR;
          needBytes = 12;
          continue;
        }
        const packetSize = buf.readUInt32BE(8);
        if (packetSize === 0) {
          stage = STAGE_FRAME_HDR;
          needBytes = 12;
        } else if (packetSize > 2 * 1024 * 1024) {
          throw new Error(`Unexpected audio packet size (${packetSize} bytes)`);
        } else {
          stage = STAGE_FRAME_BODY;
          needBytes = packetSize;
        }
      } else if (stage === STAGE_FRAME_BODY) {
        const isConfig = (pendingPtsFlags & (1n << 62n)) !== 0n;
        const isKey = (pendingPtsFlags & (1n << 61n)) !== 0n;
        const ptsMask = (1n << 61n) - 1n;
        const ptsUs = Number(pendingPtsFlags & ptsMask);
        onFrame({
          isConfig,
          isKey,
          ptsUs,
          data: new Uint8Array(buf)
        });
        stage = STAGE_FRAME_HDR;
        needBytes = 12;
      }
    }
  };
}

function createVideoStreamParser(onMeta, onFrame) {
  const STAGE_DUMMY = 0;
  const STAGE_DEV_META = 1;
  const STAGE_CODEC_ID = 2;
  const STAGE_FRAME_HDR = 3;
  const STAGE_FRAME_BODY = 4;

  let stage = STAGE_DUMMY;
  let needBytes = 1;
  let chunks = [];
  let totalBuffered = 0;
  let pendingPtsFlags = 0n;
  let codecTag = 'h264';
  let screenWidth = 0;
  let screenHeight = 0;

  const consumeBytes = (n) => {
    if (totalBuffered < n) return null;
    if (chunks.length === 1 && chunks[0].length === n) {
      const out = chunks[0];
      chunks = [];
      totalBuffered = 0;
      return out;
    }
    const joined = Buffer.concat(chunks, totalBuffered);
    const out = joined.subarray(0, n);
    const rem = joined.subarray(n);
    chunks = rem.length > 0 ? [rem] : [];
    totalBuffered = rem.length;
    return out;
  };

  return (incoming) => {
    if (!incoming || incoming.length === 0) return;
    chunks.push(incoming);
    totalBuffered += incoming.length;

    while (totalBuffered >= needBytes) {
      const buf = consumeBytes(needBytes);
      if (!buf) break;

      if (stage === STAGE_DUMMY) {
        stage = STAGE_DEV_META;
        needBytes = 64;
      } else if (stage === STAGE_DEV_META) {
        const nullIdx = buf.indexOf(0);
        const deviceName = (nullIdx >= 0 ? buf.subarray(0, nullIdx) : buf).toString('utf8').trim();
        stage = STAGE_CODEC_ID;
        needBytes = 4;
        onMeta({ type: 'device', deviceName });
      } else if (stage === STAGE_CODEC_ID) {
        codecTag = buf.subarray(0, 4).toString('ascii');
        stage = STAGE_FRAME_HDR;
        needBytes = 12;
      } else if (stage === STAGE_FRAME_HDR) {
        pendingPtsFlags = buf.readBigUInt64BE(0);
        const isSession = (pendingPtsFlags & (1n << 63n)) !== 0n;
        if (isSession) {
          // scrcpy v4+/v5 PACKET_FLAG_SESSION carries codec meta [flags(4), width(4), height(4)] with 0 payload bytes
          screenWidth = buf.readUInt32BE(4);
          screenHeight = buf.readUInt32BE(8);
          stage = STAGE_FRAME_HDR;
          needBytes = 12;
          onMeta({ type: 'codec', codecTag, width: screenWidth, height: screenHeight });
          continue;
        }
        const packetSize = buf.readUInt32BE(8);
        if (packetSize === 0) {
          stage = STAGE_FRAME_HDR;
          needBytes = 12;
        } else if (packetSize > 24 * 1024 * 1024) {
          throw new Error(`Unexpected H264 packet size (${packetSize} bytes)`);
        } else {
          stage = STAGE_FRAME_BODY;
          needBytes = packetSize;
        }
      } else if (stage === STAGE_FRAME_BODY) {
        const isConfig = (pendingPtsFlags & (1n << 62n)) !== 0n;
        const isKey = (pendingPtsFlags & (1n << 61n)) !== 0n;
        const ptsMask = (1n << 61n) - 1n;
        const ptsUs = Number(pendingPtsFlags & ptsMask);
        onFrame({
          isConfig,
          isKey,
          ptsUs,
          data: new Uint8Array(buf)
        });
        stage = STAGE_FRAME_HDR;
        needBytes = 12;
      }
    }
  };
}

function writeControlPacket(buf) {
  const sock = activeSession?.controlSocket;
  if (!sock || sock.destroyed || !sock.writable) return false;
  try {
    sock.write(buf);
    return true;
  } catch {
    return false;
  }
}

/**
 * Inspect bundled / cached scrcpy engine version and current mirror session state.
 */
export async function getScrcpyStatus() {
  const assets = resolveScrcpyAssets();
  const version = assets ? readLocalScrcpyVersion(assets.dir) : null;
  let refreshRateHz = mirrorSessionInfo.refreshRateHz;
  let transportSnapshot = {
    transport: mirrorSessionInfo.running ? mirrorSessionInfo.transport : null,
    preferredTransport: getPreferredTransport(),
    usbSerial: null,
    wifiSerial: null,
    wirelessIp: null
  };

  try {
    const adbCheck = await queryAuthorizedAdbDevice({ serialOverride: mirrorSessionInfo.running ? activeSession?.serial : null });
    transportSnapshot = {
      transport: mirrorSessionInfo.running ? (mirrorSessionInfo.transport || adbCheck.transport || null) : (adbCheck.transport || null),
      preferredTransport: getPreferredTransport(),
      usbSerial: adbCheck.usbSerial || null,
      wifiSerial: adbCheck.wifiSerial || null,
      wirelessIp: adbCheck.wirelessIp || null
    };
    // Skip heavy dumpsys/settings polling while active video stream is running so bandwidth stays free
    if (!mirrorSessionInfo.running) {
      if (adbCheck.ok) {
        refreshRateHz = (await queryDeviceRefreshRateHz(adbCheck.serial)) || refreshRateHz;
      } else {
        refreshRateHz = null;
      }
    }
  } catch {}

  return {
    ready: Boolean(assets?.serverPath || assets?.exePath),
    hasEmbeddedServer: Boolean(assets?.serverPath),
    hasPopoutExe: Boolean(assets?.exePath),
    path: assets?.exePath || assets?.serverPath || SCRCPY_CACHE_DIR,
    source: assets?.source || 'missing',
    version: version || '5.0.1',
    capturesDir: CAPTURES_DIR,
    ...mirrorSessionInfo,
    ...transportSnapshot,
    virtualCamActive: Boolean(activeSession?.camHostProc && !activeSession.camHostProc.killed),
    savedWireless: readSavedWirelessDevice(),
    refreshRateHz
  };
}

export function setMirrorAudio(enabled, sender = null) {
  const want = Boolean(enabled);
  const targetSender = sender || activeSession?.sender || null;
  if (mirrorSessionInfo.options) {
    mirrorSessionInfo.options.audioForward = want;
  }
  if (!activeSession || activeSession.aborted) {
    mirrorSessionInfo.audioActive = false;
    emitMirrorState(targetSender);
    return { success: true, audioActive: false };
  }
  if (mirrorSessionInfo.mode === 'popout') {
    mirrorSessionInfo.audioActive = Boolean(want);
    emitMirrorState(targetSender);
    return { success: true, audioActive: mirrorSessionInfo.audioActive };
  }
  mirrorSessionInfo.audioActive = Boolean(want && activeSession.audioAvailable);
  if (want && activeSession.latestAudioConfig && activeSession.audioMeta && targetSender && !targetSender.isDestroyed()) {
    try {
      targetSender.send('mirror:audio-meta', {
        sourceMode: activeSession.sourceMode || 'display',
        sampleRate: activeSession.audioMeta.sampleRate,
        numberOfChannels: activeSession.audioMeta.numberOfChannels,
        description: activeSession.latestAudioConfig
      });
    } catch {}
  }
  emitMirrorState(targetSender);
  return { success: true, audioActive: mirrorSessionInfo.audioActive };
}

/**
 * Launch embedded live screen mirroring inside Driver Hub using scrcpy-server H264 over ADB TCP forward.
 */
export async function startMirrorSession(options = {}, sender = null) {
  if (options.popout) {
    return startPopoutMirrorSession(options, sender);
  }

  const assets = resolveScrcpyAssets();
  if (!assets?.serverPath) {
    return { success: false, error: 'scrcpy-server binary is missing. Click Check for scrcpy updates to fetch it.' };
  }

  const adbCheck = await queryAuthorizedAdbDevice({ allowReconnect: true, preferredMode: options.transport || null }).catch((err) => ({ ok: false, reason: formatFriendlyMirrorError(err) }));
  if (!adbCheck.ok) {
    return { success: false, error: adbCheck.reason };
  }

  const isSeamlessCamSwitch = Boolean(
    options.sourceMode === 'camera' &&
    (options.preserveVirtualCam || (activeSession?.sourceMode === 'camera' && activeSession?.camHostProc && !activeSession.camHostProc.killed))
  );
  await stopMirrorSession(sender, { preserveVirtualCam: isSeamlessCamSwitch });
  setMirrorActiveState(true);

  const serverVersion = readLocalScrcpyVersion(assets.dir);
  const sourceMode = options.sourceMode === 'camera' ? 'camera' : 'display';
  const isCameraMode = sourceMode === 'camera';
  const preset = options.preset || 'hd';
  const cameraFacing = options.cameraFacing === 'back' ? 'back' : 'front';
  const rawCamSize = String(options.cameraSize || '').trim();
  const cameraSize = /^\d{3,4}x\d{3,4}$/.test(rawCamSize)
    ? rawCamSize
    : (preset === 'fast' ? '1280x720' : preset === 'original' ? '3840x2160' : '1920x1080');
  const cameraFps = Number(options.cameraFps) === 60 ? 60 : 30;
  const cameraTorch = Boolean(options.cameraTorch && cameraFacing === 'back');
  const maxSize = preset === 'fast' ? 1024 : preset === 'original' ? 0 : 1440;
  const bitRate = isCameraMode
    ? (cameraSize.startsWith('3840') ? 22_000_000 : cameraSize.startsWith('1920') ? 12_000_000 : 6_000_000)
    : (preset === 'fast' ? 4_000_000 : preset === 'original' ? 20_000_000 : 8_000_000);
  const scid = crypto.randomInt(1, 0x7fffffff).toString(16).padStart(8, '0');
  const socketName = `scrcpy_${scid}`;

  const sessionObj = {
    aborted: false,
    sourceMode,
    serial: adbCheck.serial,
    transport: adbCheck.transport || (isWirelessSerial(adbCheck.serial) ? 'wifi' : 'usb'),
    localPort: null,
    serverProc: null,
    camHostProc: null,
    camHostMirrorFlip: Boolean(options.mirrorFlip),
    stopOnPhoneSleep: isCameraMode ? (options.stopOnPhoneSleep !== false) : false,
    videoSocket: null,
    audioSocket: null,
    controlSocket: null,
    healthTimer: null,
    lastVideoDataAt: Date.now(),
    latestAvcConfig: null,
    latestVideoGop: [],
    latestVideoGopBytes: 0,
    audioAvailable: false,
    latestAudioConfig: null,
    audioMeta: { sampleRate: 48000, numberOfChannels: 2 },
    recorder: null,
    sender
  };
  activeSession = sessionObj;
  mirrorSessionInfo = {
    running: true,
    mode: 'embedded',
    sourceMode,
    transport: sessionObj.transport,
    pid: null,
    startedAt: Date.now(),
    options: {
      ...options,
      sourceMode,
      preset,
      cameraFacing,
      cameraSize,
      cameraFps,
      cameraTorch
    },
    resolution: null,
    width: 0,
    height: 0,
    refreshRateHz: null,
    audioActive: false,
    audioAvailable: false,
    recording: null,
    deviceName: adbCheck.serial,
    lastError: null,
    logs: [`Pushing scrcpy-server v${serverVersion} to ${adbCheck.serial} (${sessionObj.transport === 'wifi' ? 'Wi-Fi' : 'USB'}${isCameraMode ? ` · ${cameraFacing} cam` : ''})...`]
  };
  emitMirrorState(sender);

  const adb = getAdbPath();
  let prep;
  try {
    prep = await prepareMirrorDeviceSession(adb, adbCheck.serial, assets.serverPath);
  } catch (prepErr) {
    if (sessionObj.aborted || activeSession !== sessionObj) {
      return { success: false, cancelled: true, error: `${isCameraMode ? 'Phone Webcam' : 'Screen Mirror'} stopped.` };
    }
    const msg = formatFriendlyMirrorError(prepErr);
    mirrorSessionInfo.lastError = msg;
    appendLog(`${isCameraMode ? 'Camera' : 'Mirror'} pre-flight failed: ${msg}`);
    await stopMirrorSession(sender);
    return { success: false, error: msg };
  }
  if (sessionObj.aborted || activeSession !== sessionObj) {
    return { success: false, cancelled: true, error: `${isCameraMode ? 'Phone Webcam' : 'Screen Mirror'} stopped.` };
  }

  if (isCameraMode && prep.androidSdk !== null && prep.androidSdk < 31) {
    const errMsg = 'Phone Webcam requires Android 12 or newer (scrcpy Camera2 API).';
    mirrorSessionInfo.lastError = errMsg;
    appendLog(errMsg);
    await stopMirrorSession(sender);
    return { success: false, error: errMsg };
  }

  const refreshRateHz = prep.refreshRateHz;
  const maxFps = isCameraMode
    ? cameraFps
    : (Number(options.maxFps) || (refreshRateHz && refreshRateHz >= 90 ? Math.min(120, refreshRateHz) : 60));
  mirrorSessionInfo.refreshRateHz = refreshRateHz;
  let localPort;
  try {
    localPort = await getFreeTcpPort();
  } catch (portErr) {
    await stopMirrorSession(sender);
    return { success: false, error: portErr.message };
  }
  if (sessionObj.aborted || activeSession !== sessionObj) {
    return { success: false, cancelled: true, error: `${isCameraMode ? 'Phone Webcam' : 'Screen Mirror'} stopped.` };
  }
  sessionObj.localPort = localPort;

  if (!isCameraMode && options.turnScreenOff === true) {
    savePendingPhoneState({ serial: adbCheck.serial, turnScreenOff: true });
  }

  try {
    await pushScrcpyServerWithRecovery(adb, adbCheck.serial, assets.serverPath, prep.serverCachedOnDevice);
    if (sessionObj.aborted) return { success: false, error: 'Cancelled' };

    await execFilePromise(adb, ['-s', adbCheck.serial, 'forward', `tcp:${localPort}`, `localabstract:${socketName}`], {
      timeout: sessionObj.transport === 'wifi' ? 6000 : 4000
    });
    if (sessionObj.aborted) return { success: false, error: 'Cancelled' };

    const wantAudioStream = isCameraMode
      ? (options.cameraMic === true && (prep.androidSdk === null || prep.androidSdk >= 30))
      : (options.audioForward !== false && (prep.androidSdk === null || prep.androidSdk >= 30));
    const wantControlSocket = !isCameraMode;
    const serverArgs = [
      '-s', adbCheck.serial,
      'shell',
      `CLASSPATH=/data/local/tmp/scrcpy-server.jar`,
      'app_process',
      '/',
      'com.genymobile.scrcpy.Server',
      serverVersion,
      `scid=${scid}`,
      'log_level=info',
      'video=true',
      `audio=${wantAudioStream ? 'true' : 'false'}`,
      `control=${wantControlSocket ? 'true' : 'false'}`,
      'video_codec=h264',
      `video_bit_rate=${bitRate}`,
      'video_codec_options=priority=0',
      'tunnel_forward=true',
      'send_dummy_byte=true',
      'send_device_meta=true',
      'send_frame_meta=true',
      `stay_awake=${!isCameraMode && options.stayAwake !== false ? 'true' : 'false'}`,
      'clipboard_autosync=false',
      'power_off_on_close=false',
      'cleanup=false'
    ];
    if (isCameraMode) {
      serverArgs.push(
        'video_source=camera',
        `camera_facing=${cameraFacing}`,
        `camera_size=${cameraSize}`,
        `camera_fps=${cameraFps}`
      );
      if (cameraTorch) {
        serverArgs.push('camera_torch=true');
      }
    } else {
      serverArgs.push(`max_fps=${maxFps}`);
      if (maxSize > 0) {
        serverArgs.push(`max_size=${maxSize}`);
      }
    }
    if (wantAudioStream) {
      serverArgs.push(
        isCameraMode ? 'audio_source=mic-voice-communication' : 'audio_source=output',
        'audio_codec=aac',
        'audio_bit_rate=128000'
      );
    } else if (!isCameraMode && options.audioForward === false) {
      appendLog('Audio output left on phone speakers (PC routing off).');
    }

    logMirrorDiag('START', `launching scrcpy-server`, {
      serial: adbCheck.serial,
      sourceMode,
      preset,
      maxSize,
      maxFps,
      cameraFacing: isCameraMode ? cameraFacing : null,
      cameraSize: isCameraMode ? cameraSize : null,
      cameraTorch: isCameraMode ? cameraTorch : false,
      bitRate,
      audioForward: options.audioForward !== false,
      turnScreenOff: Boolean(!isCameraMode && options.turnScreenOff),
      stayAwake: !isCameraMode && options.stayAwake !== false,
      localPort
    });

    const serverProc = spawn(adb, serverArgs, { windowsHide: true });
    sessionObj.serverProc = serverProc;
    mirrorSessionInfo.pid = serverProc.pid || null;

    if (isCameraMode && options.virtualCamEnabled !== false) {
      try {
        const vcamAssets = resolveVirtualCamAssets();
        let vcamState = await getVirtualCamStatus();
        if (
          vcamAssets?.hostExePath
          && vcamState.installed
          && vcamState.needsUpdate
          && (isUserAdmin() || !vcamState.systemRegistered)
        ) {
          await installVirtualCamDriver().catch(() => {});
          vcamState = await getVirtualCamStatus();
        }
        if (vcamAssets?.hostExePath && vcamState.installed) {
          const camHostArgs = isSeamlessCamSwitch ? ['--preserve'] : [];
          const camHostProc = spawn(vcamAssets.hostExePath, camHostArgs, {
            cwd: vcamAssets.dir,
            windowsHide: true,
            stdio: ['pipe', 'ignore', 'ignore']
          });
          camHostProc.stdin?.on('error', () => {});
          camHostProc.on('exit', () => {
            if (sessionObj.camHostProc === camHostProc) {
              sessionObj.camHostProc = null;
            }
          });
          sessionObj.camHostProc = camHostProc;
          appendLog(`Streaming camera feed to "DriverHub PhoneWebcam" Virtual Camera (${vcamState.scope === 'system' ? 'System' : 'User'}).`);
        }
      } catch (vcamErr) {
        logMirrorDiag('VCAM', 'failed to spawn DriverHubCamHost.exe', { error: vcamErr?.message || String(vcamErr) });
      }
    }

    serverProc.stderr?.on('data', (chunk) => {
      const txt = chunk.toString().trim();
      if (txt) {
        appendLog(txt);
        emitMirrorState(sender);
      }
    });

    serverProc.stdout?.on('data', (chunk) => {
      const txt = chunk.toString().trim();
      if (txt) {
        appendLog(txt);
        emitMirrorState(sender);
      }
    });

    serverProc.on('exit', (code) => {
      if (activeSession === sessionObj && !sessionObj.aborted) {
        const reason = code && code !== 0
          ? `${isCameraMode ? 'Phone Webcam' : 'USB ADB mirror'} ended unexpectedly (scrcpy exit ${code}).`
          : `${isCameraMode ? 'Camera' : 'Mirror'} stream ended from device.`;
        if (!mirrorSessionInfo.lastError) {
          mirrorSessionInfo.lastError = reason;
        }
        appendLog(`scrcpy-server ended (code ${code ?? 0}).`);
        stopMirrorSession(sender).catch(() => {});
      }
    });

    // Connect Video -> Audio (when requested & SDK>=30) -> Control (display mode) in exact DesktopConnection.open() accept order
    const isCancelled = () => activeSession !== sessionObj || sessionObj.aborted;
    const { sock: videoSocket, firstChunk } = await connectVideoSocketWithDummyByte(localPort, '127.0.0.1', 55, 80, isCancelled);
    sessionObj.videoSocket = videoSocket;

    let audioSocket = null;
    if (wantAudioStream) {
      audioSocket = await connectSocketWithRetry(localPort, '127.0.0.1', 35, 65, isCancelled, true);
      sessionObj.audioSocket = audioSocket;
    }

    if (wantControlSocket) {
      const controlSocket = await connectSocketWithRetry(localPort, '127.0.0.1', 25, 65, isCancelled);
      controlSocket.on('error', (cErr) => {
        logMirrorDiag('SOCKET', `controlSocket error`, { error: cErr?.message || String(cErr) });
      });
      controlSocket.on('close', () => {
        logMirrorDiag('SOCKET', `controlSocket closed`, { aborted: Boolean(sessionObj.aborted) });
      });
      sessionObj.controlSocket = controlSocket;
    }
    logMirrorDiag('SOCKET', `video, audio=${Boolean(audioSocket)} & control=${wantControlSocket} connected cleanly`, {
      firstChunkBytes: firstChunk?.length || 0,
      serial: adbCheck.serial,
      sourceMode
    });

    if (!isCameraMode && options.turnScreenOff === true) {
      sendDisplayPower(false);
    }

    if (audioSocket) {
      const parseAudioStream = createAudioStreamParser(
        (aMeta) => {
          if (activeSession !== sessionObj || sessionObj.aborted) return;
          if (aMeta.type === 'disabled') {
            sessionObj.audioAvailable = false;
            mirrorSessionInfo.audioAvailable = false;
            mirrorSessionInfo.audioActive = false;
            appendLog(`Phone audio capture unavailable on this device/app (code ${aMeta.code}).`);
            emitMirrorState(sender);
            try { audioSocket.destroy(); } catch {}
            sessionObj.audioSocket = null;
          } else if (aMeta.type === 'codec') {
            logMirrorDiag('AUDIO', `audio socket stream codec=${aMeta.codecTag}`, { serial: sessionObj.serial });
          }
        },
        (aFrame) => {
          if (activeSession !== sessionObj || sessionObj.aborted) return;
          if (aFrame.isConfig) {
            sessionObj.latestAudioConfig = aFrame.data;
            sessionObj.audioMeta = parseAudioSpecificConfig(aFrame.data);
            sessionObj.audioAvailable = true;
            mirrorSessionInfo.audioAvailable = true;
            mirrorSessionInfo.audioActive = Boolean(mirrorSessionInfo.options?.audioForward !== false);
            sessionObj.recorder?.updateLatestCaches({
              audioAvailable: true,
              audioConfig: aFrame.data
            });
            appendLog(`Phone audio active (${sessionObj.audioMeta.sampleRate} Hz, ${sessionObj.audioMeta.numberOfChannels}ch AAC).`);
            if (sender && !sender.isDestroyed()) {
              try {
                sender.send('mirror:audio-meta', {
                  sourceMode,
                  sampleRate: sessionObj.audioMeta.sampleRate,
                  numberOfChannels: sessionObj.audioMeta.numberOfChannels,
                  description: aFrame.data
                });
              } catch {}
            }
            emitMirrorState(sender);
            return;
          }
          if (sessionObj.recorder) {
            sessionObj.recorder.onAudioPacket(aFrame);
          }
          if (mirrorSessionInfo.options?.audioForward !== false && sender && !sender.isDestroyed()) {
            try {
              sender.send('mirror:audio-chunk', { ...aFrame, sourceMode });
            } catch {}
          }
        }
      );

      audioSocket.on('data', (chunk) => {
        try {
          parseAudioStream(chunk);
        } catch (aErr) {
          logMirrorDiag('AUDIO', `audio parse warning`, { error: aErr?.message || String(aErr) });
          sessionObj.audioAvailable = false;
          mirrorSessionInfo.audioAvailable = false;
          mirrorSessionInfo.audioActive = false;
          emitMirrorState(sender);
          try { audioSocket.destroy(); } catch {}
        }
      });
      audioSocket.on('close', () => {
        if (sessionObj.audioSocket === audioSocket) {
          sessionObj.audioSocket = null;
        }
        if (activeSession === sessionObj && !sessionObj.aborted && mirrorSessionInfo.audioActive) {
          mirrorSessionInfo.audioAvailable = false;
          mirrorSessionInfo.audioActive = false;
          emitMirrorState(sender);
        }
      });
      audioSocket.on('error', (aErr) => {
        logMirrorDiag('AUDIO', `audioSocket error`, { error: aErr?.message || String(aErr) });
      });
      audioSocket.resume();
    }

    const parseStream = createVideoStreamParser(
      (meta) => {
        if (meta.type === 'device' && meta.deviceName) {
          mirrorSessionInfo.deviceName = meta.deviceName;
          emitMirrorState(sender);
        } else if (meta.type === 'codec') {
          mirrorSessionInfo.width = meta.width;
          mirrorSessionInfo.height = meta.height;
          mirrorSessionInfo.resolution = `${meta.width}x${meta.height}`;
          appendLog(`Live H.264 stream active (${meta.width}x${meta.height} @ ${maxFps}fps)`);
          sessionObj.recorder?.onStreamDimensions(meta.width, meta.height);
          if (sender && !sender.isDestroyed()) {
            try {
              sender.send('mirror:stream-meta', {
                sourceMode,
                deviceName: mirrorSessionInfo.deviceName,
                width: meta.width,
                height: meta.height
              });
            } catch {}
          }
          emitMirrorState(sender);
        }
      },
      (frame) => {
        if (activeSession !== sessionObj || sessionObj.aborted) return;
        if (frame.isConfig) {
          const parsedAvcc = buildAvccDescriptionFromAnnexB(frame.data);
          if (parsedAvcc) {
            sessionObj.latestAvcConfig = parsedAvcc;
          }
        } else {
          if (frame.isKey) {
            sessionObj.latestVideoGop = [{ isKey: true, ptsUs: frame.ptsUs, data: frame.data }];
            sessionObj.latestVideoGopBytes = frame.data.byteLength;
          } else if (
            sessionObj.latestVideoGop.length > 0 &&
            sessionObj.latestVideoGop.length < 90 &&
            sessionObj.latestVideoGopBytes + frame.data.byteLength <= 12 * 1024 * 1024
          ) {
            sessionObj.latestVideoGop.push({ isKey: false, ptsUs: frame.ptsUs, data: frame.data });
            sessionObj.latestVideoGopBytes += frame.data.byteLength;
          }
        }
        if (sessionObj.recorder) {
          sessionObj.recorder.onVideoFrame(frame);
        }
        if (sessionObj.camHostProc) {
          const vFlags = (frame.isConfig ? VIRTUALCAM_FLAG_CONFIG : 0)
            | (frame.isKey ? VIRTUALCAM_FLAG_KEY : 0)
            | (sessionObj.camHostMirrorFlip ? VIRTUALCAM_FLAG_FLIP : 0);
          writeCamHostPacket(sessionObj.camHostProc, vFlags, frame.ptsUs, frame.data);
        }
        if (sender && !sender.isDestroyed()) {
          try {
            sender.send('mirror:video-chunk', { ...frame, sourceMode });
          } catch {}
        }
      }
    );

    videoSocket.on('data', (chunk) => {
      sessionObj.lastVideoDataAt = Date.now();
      try {
        parseStream(chunk);
      } catch (err) {
        mirrorSessionInfo.lastError = err.message;
        appendLog(`Stream parse error: ${err.message}`);
        stopMirrorSession(sender).catch(() => {});
      }
    });

    videoSocket.on('close', () => {
      const silentMs = Date.now() - (sessionObj.lastVideoDataAt || Date.now());
      logMirrorDiag('SOCKET', `videoSocket closed`, {
        aborted: Boolean(sessionObj.aborted),
        silentMs,
        serial: sessionObj.serial
      });
      if (activeSession === sessionObj && !sessionObj.aborted) {
        if (!mirrorSessionInfo.lastError) {
          mirrorSessionInfo.lastError = 'USB video stream closed unexpectedly (device disconnected or ADB session dropped).';
        }
        stopMirrorSession(sender).catch(() => {});
      }
    });

    videoSocket.on('error', (err) => {
      logMirrorDiag('SOCKET', `videoSocket error`, {
        error: err?.message || String(err),
        aborted: Boolean(sessionObj.aborted),
        serial: sessionObj.serial
      });
      if (activeSession === sessionObj && !sessionObj.aborted) {
        mirrorSessionInfo.lastError = err.message;
        stopMirrorSession(sender).catch(() => {});
      }
    });

    // Feed initial chunk (0x00 dummy byte + any concatenated headers) before resuming live socket stream
    if (firstChunk && firstChunk.length > 0) {
      sessionObj.lastVideoDataAt = Date.now();
      parseStream(firstChunk);
    }
    videoSocket.resume();

    // Non-invasive ADB session watchdog: polls local adb server (0 USB traffic) and only probes USB if stream silent >= 12s
    attachSessionHealthWatchdog(sessionObj, sender, !isCameraMode);

    return {
      success: true,
      ...mirrorSessionInfo,
      virtualCamActive: Boolean(sessionObj.camHostProc && !sessionObj.camHostProc.killed)
    };
  } catch (err) {
    if (sessionObj.aborted || activeSession !== sessionObj) {
      return { success: false, cancelled: true, error: 'Screen Mirror stopped.' };
    }
    const friendly = formatFriendlyMirrorError(err);
    mirrorSessionInfo.lastError = friendly;
    appendLog(`Mirror failed: ${friendly}`);
    await stopMirrorSession(sender);
    return { success: false, error: friendly };
  }
}

/**
 * Optional standalone Pop-Out scrcpy SDL window (only launched when user clicks Pop Out).
 */
async function startPopoutMirrorSession(options = {}, sender = null) {
  const assets = resolveScrcpyAssets();
  if (!assets?.exePath) {
    return { success: false, error: 'scrcpy.exe is missing.' };
  }

  const adbCheck = await queryAuthorizedAdbDevice({ allowReconnect: true, preferredMode: options.transport || null }).catch((err) => ({ ok: false, reason: formatFriendlyMirrorError(err) }));
  if (!adbCheck.ok) {
    return { success: false, error: adbCheck.reason };
  }

  const sourceMode = options.sourceMode === 'camera' ? 'camera' : 'display';
  const isCameraMode = sourceMode === 'camera';
  const preset = options.preset || 'hd';
  const cameraFacing = options.cameraFacing === 'back' ? 'back' : 'front';
  const rawCamSize = String(options.cameraSize || '').trim();
  const cameraSize = /^\d{3,4}x\d{3,4}$/.test(rawCamSize)
    ? rawCamSize
    : (preset === 'fast' ? '1280x720' : preset === 'original' ? '3840x2160' : '1920x1080');
  const cameraFps = Number(options.cameraFps) === 60 ? 60 : 30;
  const cameraTorch = Boolean(options.cameraTorch && cameraFacing === 'back');

  const hadActive = Boolean(activeSession);
  const isSeamlessCamSwitch = Boolean(
    options.sourceMode === 'camera' &&
    (options.preserveVirtualCam || (activeSession?.sourceMode === 'camera' && activeSession?.camHostProc && !activeSession.camHostProc.killed))
  );
  await stopMirrorSession(sender, { preserveVirtualCam: isSeamlessCamSwitch });
  setMirrorActiveState(true);
  const popoutTransport = adbCheck.transport || (isWirelessSerial(adbCheck.serial) ? 'wifi' : 'usb');
  const preflightSession = { aborted: false, sourceMode, serial: adbCheck.serial, transport: popoutTransport, serverProc: null, sender };
  activeSession = preflightSession;
  mirrorSessionInfo = {
    running: true,
    mode: 'popout',
    sourceMode,
    transport: popoutTransport,
    pid: null,
    startedAt: Date.now(),
    options: { ...options, sourceMode, preset, cameraFacing, cameraSize, cameraFps, cameraTorch },
    resolution: null,
    width: 0,
    height: 0,
    audioActive: false,
    deviceName: adbCheck.serial,
    lastError: null,
    logs: [`Preparing Pop-Out ${isCameraMode ? 'Phone Webcam' : 'scrcpy'} session on ${adbCheck.serial} (${popoutTransport === 'wifi' ? 'Wi-Fi' : 'USB'})...`]
  };
  emitMirrorState(sender);

  let popoutRefreshHz = null;
  let popoutAndroidSdk = null;
  try {
    const prep = await prepareMirrorDeviceSession(getAdbPath(), adbCheck.serial, null);
    popoutRefreshHz = prep.refreshRateHz;
    popoutAndroidSdk = prep.androidSdk;
  } catch (prepErr) {
    if (preflightSession.aborted || activeSession !== preflightSession) {
      return { success: false, cancelled: true, error: `${isCameraMode ? 'Phone Webcam' : 'Screen Mirror'} stopped.` };
    }
    const msg = formatFriendlyMirrorError(prepErr);
    mirrorSessionInfo.lastError = msg;
    appendLog(`Pop-Out pre-flight failed: ${msg}`);
    await stopMirrorSession(sender);
    return { success: false, error: msg };
  }
  if (preflightSession.aborted || activeSession !== preflightSession) {
    return { success: false, cancelled: true, error: `${isCameraMode ? 'Phone Webcam' : 'Screen Mirror'} stopped.` };
  }
  if (isCameraMode && popoutAndroidSdk !== null && popoutAndroidSdk < 31) {
    const errMsg = 'Phone Webcam requires Android 12 or newer (scrcpy Camera2 API).';
    mirrorSessionInfo.lastError = errMsg;
    appendLog(errMsg);
    await stopMirrorSession(sender);
    return { success: false, error: errMsg };
  }
  if (hadActive) {
    await new Promise((r) => setTimeout(r, 220));
    if (preflightSession.aborted || activeSession !== preflightSession) {
      return { success: false, cancelled: true, error: `${isCameraMode ? 'Phone Webcam' : 'Screen Mirror'} stopped.` };
    }
  }
  const buildArgs = (allowAudio, maxFpsOverride = null) => {
    const args = [
      '--window-title',
      isCameraMode ? 'Driver Hub — Phone Webcam' : 'Driver Hub — Screen Mirror (Pop-Out)',
      '--shortcut-mod=lctrl,rctrl'
    ];
    if (isCameraMode) {
      const camBitRate = cameraSize.startsWith('3840') ? '22M' : cameraSize.startsWith('1920') ? '12M' : '6M';
      args.push(
        '--video-source=camera',
        `--camera-facing=${cameraFacing}`,
        `--camera-size=${cameraSize}`,
        `--camera-fps=${maxFpsOverride || cameraFps}`,
        `--video-bit-rate=${camBitRate}`,
        '--no-control'
      );
      if (cameraTorch) args.push('--camera-torch');
      if (options.mirrorFlip) args.push('--capture-orientation=flip0');
    } else {
      const autoFps = popoutRefreshHz && popoutRefreshHz >= 90 ? Math.min(120, popoutRefreshHz) : 60;
      if (preset === 'fast') {
        args.push('--max-size=1024', '--video-bit-rate=4M', `--max-fps=${maxFpsOverride || 60}`);
      } else if (preset === 'original') {
        args.push('--video-bit-rate=20M', `--max-fps=${maxFpsOverride || autoFps}`);
      } else {
        args.push('--max-size=1440', '--video-bit-rate=8M', `--max-fps=${maxFpsOverride || 60}`);
      }
      if (options.turnScreenOff) args.push('--turn-screen-off');
      if (options.stayAwake !== false) args.push('--stay-awake');
    }
    if (!allowAudio) args.push('--no-audio');
    else if (isCameraMode) {
      args.push(
        '--audio-source=mic-voice-communication',
        '--audio-codec=aac',
        '--audio-bit-rate=128K',
        '--audio-buffer=35'
      );
    } else {
      const isWifiAudio = adbCheck.transport === 'wifi' || isWirelessSerial(adbCheck.serial);
      args.push(
        '--audio-source=output',
        '--audio-bit-rate=128K',
        `--audio-buffer=${isWifiAudio ? 65 : 30}`,
        `--audio-output-buffer=${isWifiAudio ? 8 : 6}`
      );
    }
    if (options.alwaysOnTop) args.push('--always-on-top');
    if (adbCheck.serial) args.push('--serial', adbCheck.serial);
    return args;
  };

  const launchAttempt = (allowAudio, maxFpsOverride = null) => new Promise((resolve) => {
    const args = buildArgs(allowAudio, maxFpsOverride);
    setMirrorActiveState(true);
    mirrorSessionInfo = {
      running: true,
      mode: 'popout',
      sourceMode,
      transport: popoutTransport,
      pid: null,
      startedAt: Date.now(),
      options: { ...options, sourceMode, preset, audioForward: allowAudio, cameraFacing, cameraSize, cameraFps, cameraTorch },
      resolution: null,
      width: 0,
      height: 0,
      audioActive: Boolean(allowAudio),
      deviceName: adbCheck.serial,
      lastError: null,
      logs: [`Launched Pop-Out ${isCameraMode ? `webcam (${cameraFacing} · ${cameraSize} · ${cameraFps}fps` : `scrcpy window (${preset}`}${allowAudio ? (isCameraMode ? ', mic' : '') : ', no-audio'}) on ${adbCheck.serial}...`]
    };

    const sessionObj = { aborted: false, sourceMode, serial: adbCheck.serial, transport: popoutTransport, serverProc: null, sender };
    activeSession = sessionObj;

    let child;
    try {
      child = spawn(assets.exePath, args, {
        cwd: assets.dir,
        windowsHide: true,
        env: { ...process.env, ADB: getAdbPath() }
      });
      if (child.pid && os.constants?.priority?.PRIORITY_ABOVE_NORMAL !== undefined) {
        try {
          os.setPriority(child.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL);
        } catch {}
      }
    } catch (spawnErr) {
      setMirrorActiveState(false);
      activeSession = null;
      mirrorSessionInfo.running = false;
      mirrorSessionInfo.lastError = spawnErr.message;
      emitMirrorState(sender);
      resolve({ started: false, error: spawnErr.message, rawLogs: spawnErr.message });
      return;
    }

    sessionObj.serverProc = child;
    mirrorSessionInfo.pid = child.pid || null;
    emitMirrorState(sender);

    let settled = false;
    const startupLogs = [];
    const finishStartup = (outcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(aliveTimer);
      resolve(outcome);
    };

    const onData = (chunk) => {
      const txt = String(chunk || '');
      txt.split(/\r?\n/).forEach((line) => {
        const clean = line.trim();
        if (!clean) return;
        startupLogs.push(clean);
        appendLog(clean);
        if (/Renderer:|Initial texture:|Texture:/i.test(clean)) {
          finishStartup({ started: true });
        }
      });
      emitMirrorState(sender);
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);

    const aliveTimer = setTimeout(() => {
      finishStartup({ started: true });
    }, 1500);

    child.on('error', (err) => {
      const friendly = formatFriendlyMirrorError(err);
      if (activeSession === sessionObj) {
        setMirrorActiveState(false);
        mirrorSessionInfo.running = false;
        mirrorSessionInfo.audioActive = false;
        mirrorSessionInfo.pid = null;
        mirrorSessionInfo.lastError = friendly;
        activeSession = null;
        emitMirrorState(sender);
      }
      finishStartup({ started: false, error: friendly, rawLogs: startupLogs.join('\n') });
    });

    child.on('exit', (code) => {
      const rawOutput = startupLogs.join('\n');
      const errLine = startupLogs.find((l) => /ERROR:|WARN:|adb:|Exception|failed/i.test(l)) || startupLogs[startupLogs.length - 1] || '';
      const friendly = (code && code !== 0 && !sessionObj.aborted)
        ? (errLine ? formatFriendlyMirrorError({ message: errLine }) : `Pop-Out window closed unexpectedly (exit ${code}).`)
        : null;

      if (!settled) {
        if (activeSession === sessionObj) {
          setMirrorActiveState(false);
          mirrorSessionInfo.running = false;
          mirrorSessionInfo.audioActive = false;
          mirrorSessionInfo.pid = null;
          mirrorSessionInfo.lastError = friendly || (sessionObj.aborted ? null : 'Pop-Out scrcpy exited before opening window.');
          activeSession = null;
          emitMirrorState(sender);
        }
        finishStartup({
          started: false,
          code,
          error: mirrorSessionInfo.lastError,
          rawLogs: rawOutput
        });
        return;
      }

      if (activeSession === sessionObj) {
        setMirrorActiveState(false);
        mirrorSessionInfo.running = false;
        mirrorSessionInfo.audioActive = false;
        mirrorSessionInfo.pid = null;
        if (friendly) {
          mirrorSessionInfo.lastError = friendly;
        }
        activeSession = null;
        emitMirrorState(sender);
      }
    });
  });

  const wantAudio = isCameraMode
    ? Boolean(options.cameraMic && options.audioForward !== false)
    : (options.audioForward !== false);
  let result = await launchAttempt(wantAudio);
  if (!result.started && wantAudio && !/unauthorized|not found|offline/i.test(result.rawLogs || '')) {
    appendLog(`Retrying Pop-Out without ${isCameraMode ? 'mic audio' : 'audio forwarding'} for device compatibility...`);
    result = await launchAttempt(false, isCameraMode ? cameraFps : 60);
  }
  if (!result.started) {
    return {
      success: false,
      error: result.error || `Could not launch Pop-Out ${isCameraMode ? 'webcam' : 'scrcpy'} window on this device.`
    };
  }
  if (activeSession && !activeSession.aborted) {
    attachSessionHealthWatchdog(activeSession, sender, false);
  }
  return { success: true, ...mirrorSessionInfo };
}

function attachSessionHealthWatchdog(sessionObj, sender, checkVideoSilence = false) {
  if (!sessionObj || sessionObj.healthTimer) return;
  let probing = false;
  let lastQuietProbeAt = 0;

  sessionObj.healthTimer = setInterval(async () => {
    if (probing || activeSession !== sessionObj || sessionObj.aborted) return;
    probing = true;
    try {
      const check1 = await queryAuthorizedAdbDevice().catch(() => ({ ok: false }));
      if (activeSession !== sessionObj || sessionObj.aborted) return;

      if (!check1.ok || (sessionObj.serial && check1.serial !== sessionObj.serial)) {
        await new Promise((r) => setTimeout(r, 650));
        if (activeSession !== sessionObj || sessionObj.aborted) return;
        const check2 = await queryAuthorizedAdbDevice().catch(() => ({ ok: false }));
        if (!check2.ok || (sessionObj.serial && check2.serial !== sessionObj.serial)) {
          const dropReason = check2.reason || 'Phone USB ADB connection dropped. Unplug/replug USB cable or toggle USB Debugging.';
          mirrorSessionInfo.lastError = dropReason;
          appendLog(dropReason);
          await stopMirrorSession(sender);
          return;
        }
      }

      // Optional Screen-Lock / Sleep Guard for Phone Webcam so screen-off doesn't silently record unnoticed
      if (sessionObj.sourceMode === 'camera' && sessionObj.stopOnPhoneSleep && sessionObj.serial) {
        try {
          const adb = getAdbPath();
          const { stdout: pwrOut } = await execFilePromise(
            adb,
            ['-s', sessionObj.serial, 'shell', 'dumpsys power 2>/dev/null | grep -m1 mWakefulness='],
            { timeout: 1700, windowsHide: true }
          );
          if (activeSession !== sessionObj || sessionObj.aborted) return;
          if (/mWakefulness=(?:Asleep|Dozing)/i.test(String(pwrOut || ''))) {
            const lockMsg = 'Phone screen locked — webcam stopped automatically (Sleep Guard).';
            mirrorSessionInfo.lastError = lockMsg;
            appendLog(lockMsg);
            await stopMirrorSession(sender);
            return;
          }
        } catch {}
      }

      // Only probe over USB if video socket received zero bytes for >=12s (static screens reply in ~18ms; wedged adbd fails)
      if (checkVideoSilence && sessionObj.serial) {
        const now = Date.now();
        const silentMs = now - (sessionObj.lastVideoDataAt || now);
        if (silentMs >= 12000 && now - lastQuietProbeAt >= 12000) {
          lastQuietProbeAt = now;
          const adb = getAdbPath();
          let alive = false;
          for (let attempt = 0; attempt < 2 && !alive; attempt++) {
            try {
              await execFilePromise(adb, ['-s', sessionObj.serial, 'shell', 'true'], { timeout: 2200, windowsHide: true });
              alive = true;
            } catch {
              if (attempt === 0) {
                await new Promise((r) => setTimeout(r, 450));
              }
            }
          }
          if (activeSession !== sessionObj || sessionObj.aborted) return;
          if (alive) {
            logMirrorDiag('WATCHDOG', `video silent ${silentMs}ms but adb shell true succeeded`, { serial: sessionObj.serial });
            sessionObj.lastVideoDataAt = Date.now();
          } else {
            const stallMsg = 'Phone USB ADB stopped responding (adbd stalled). Toggle USB Debugging off & on or reconnect cable.';
            logMirrorDiag('WATCHDOG', `video silent ${silentMs}ms and adb shell true FAILED -> stopping session`, { serial: sessionObj.serial });
            mirrorSessionInfo.lastError = stallMsg;
            appendLog(stallMsg);
            await stopMirrorSession(sender);
          }
        }
      }
    } finally {
      probing = false;
    }
  }, 2500);
}

/**
 * Stop active embedded or pop-out mirror session cleanly and restore phone screen/orientation synchronously.
 */
export async function stopMirrorSession(sender = null, stopOptions = {}) {
  if (pendingStopPromise) {
    await pendingStopPromise.catch(() => {});
  }
  const preserveVirtualCam = Boolean(stopOptions?.preserveVirtualCam);

  const runStop = async () => {
    const session = activeSession;
    const targetSender = sender || session?.sender || null;
    logMirrorDiag('STOP', `stopMirrorSession invoked`, {
      hadSession: Boolean(session),
      serial: session?.serial || null,
      lastError: mirrorSessionInfo.lastError || null
    });
    activeSession = null;
    setMirrorActiveState(false);

    const pendingState = readPendingPhoneState();
    const cleanupTasks = [];
    let restoreAttempted = false;

    if (session) {
      // Finalize active recording first so unexpected disconnect or manual Stop still saves a valid .mp4
      if (session.recorder && session.recorder.state !== 'idle') {
        try {
          const autoRecRes = session.recorder.stop();
          emitRecordingState(targetSender, null);
          if (autoRecRes?.success && targetSender && !targetSender.isDestroyed()) {
            targetSender.send('mirror:recording-finished', { ...autoRecRes, sourceMode: session.sourceMode || 'display', autoSavedOnStop: true });
          }
        } catch (recStopErr) {
          logMirrorDiag('RECORD', `auto finalize failed on stopMirrorSession`, { error: recStopErr?.message || String(recStopErr) });
        }
        session.recorder = null;
      }

      if (session.healthTimer) {
        clearInterval(session.healthTimer);
        session.healthTimer = null;
      }
      session.aborted = true;

      const hadScreenOff = Boolean(mirrorSessionInfo.options?.turnScreenOff || pendingState?.turnScreenOff);
      if (session.controlSocket && !session.controlSocket.destroyed && hadScreenOff) {
        cleanupTasks.push(new Promise((resolve) => {
          try {
            session.controlSocket.write(Buffer.from([MSG_TYPE_SET_DISPLAY_POWER, 1]), () => {
              setTimeout(resolve, 60);
            });
            setTimeout(resolve, 140);
          } catch {
            resolve();
          }
        }));
      }

      // Shut down DriverHubCamHost cleanly first; during lens/transport switch preserve live frame instead of flashing Standby
      if (session.camHostProc) {
        try {
          writeCamHostPacket(
            session.camHostProc,
            preserveVirtualCam ? VIRTUALCAM_FLAG_DETACH : VIRTUALCAM_FLAG_STOP,
            0,
            null
          );
          session.camHostProc.stdin?.end();
        } catch {}
        const hostRef = session.camHostProc;
        session.camHostProc = null;
        cleanupTasks.push(new Promise((resolve) => {
          const timer = setTimeout(() => {
            try { hostRef.kill(); } catch {}
            resolve();
          }, 260);
          hostRef.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        }));
      }

      // Destroy sockets first so scrcpy-server / scrcpy.exe can begin clean socket EOF shutdown before process termination
      try { session?.controlSocket?.destroy(); } catch {}
      try { session?.audioSocket?.destroy(); } catch {}
      try { session?.videoSocket?.destroy(); } catch {}

      for (const proc of [session.serverProc]) {
        if (proc && proc.pid) {
          try { proc.kill(); } catch {}
          if (process.platform === 'win32') {
            cleanupTasks.push(
              execFilePromise('taskkill', ['/F', '/PID', String(proc.pid)], {
                timeout: 2000,
                windowsHide: true
              }).catch(() => {})
            );
          }
        }
      }

      const needRestoreRot = Boolean(session.rotationOverrideActive || pendingState?.rotationOverrideActive);
      if (session.serial && (needRestoreRot || hadScreenOff)) {
        restoreAttempted = true;
        const initRot = session.initialDisplayRotation || pendingState?.initialDisplayRotation;
        cleanupTasks.push(
          restorePhoneDisplayState(session.serial, needRestoreRot ? initRot : null, {
            wakeDisplay: hadScreenOff
          })
        );
      }

      if (session.localPort && session.serial) {
        cleanupTasks.push(
          execFilePromise(getAdbPath(), ['-s', session.serial, 'forward', '--remove', `tcp:${session.localPort}`], {
            timeout: 2000,
            windowsHide: true
          }).catch(() => {})
        );
      }

      if (session.serial && 'videoSocket' in session) {
        cleanupTasks.push(
          execFilePromise(
            getAdbPath(),
            ['-s', session.serial, 'shell', 'for p in $(pgrep -f "[c]om.genymobile.scrcpy.Server" 2>/dev/null); do kill -9 "$p" 2>/dev/null; done; true'],
            { timeout: 1100, windowsHide: true }
          ).catch(() => {})
        );
      }
    } else if (pendingState?.serial) {
      restoreAttempted = true;
      cleanupTasks.push(
        restorePhoneDisplayState(
          pendingState.serial,
          pendingState.rotationOverrideActive ? pendingState.initialDisplayRotation : null,
          { wakeDisplay: Boolean(pendingState.turnScreenOff) }
        )
      );
    }

    if (cleanupTasks.length > 0) {
      await Promise.allSettled(cleanupTasks);
    }

    try { session?.controlSocket?.destroy(); } catch {}
    try { session?.audioSocket?.destroy(); } catch {}
    try { session?.videoSocket?.destroy(); } catch {}
    if (!restoreAttempted) {
      clearPendingPhoneState();
    }

    mirrorSessionInfo.running = false;
    mirrorSessionInfo.sourceMode = 'display';
    mirrorSessionInfo.transport = null;
    mirrorSessionInfo.audioActive = false;
    mirrorSessionInfo.audioAvailable = false;
    mirrorSessionInfo.recording = null;
    mirrorSessionInfo.pid = null;
    mirrorSessionInfo.startedAt = null;
    emitMirrorState(targetSender);
    return {
      success: true,
      ...mirrorSessionInfo,
      virtualCamActive: false
    };
  };

  pendingStopPromise = runStop();
  try {
    return await pendingStopPromise;
  } finally {
    pendingStopPromise = null;
  }
}

/**
 * Inject touch down/move/up binary packet directly into scrcpy control socket (0ms ADB overhead).
 */
export function sendTouchInput({ action = 0, x = 0, y = 0, width = 1, height = 1, pointerId = -1n, pressure = 1 }) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const px = Math.max(0, Math.min(w - 1, Math.round(x)));
  const py = Math.max(0, Math.min(h - 1, Math.round(y)));
  const buf = Buffer.alloc(32);

  buf.writeUInt8(MSG_TYPE_INJECT_TOUCH, 0);
  buf.writeUInt8(action & 0xff, 1);
  buf.writeBigInt64BE(BigInt(pointerId), 2);
  buf.writeInt32BE(px, 10);
  buf.writeInt32BE(py, 14);
  buf.writeUInt16BE(w, 18);
  buf.writeUInt16BE(h, 20);
  buf.writeUInt16BE(action === 1 ? 0 : Math.min(0xffff, Math.max(0, Math.round(pressure * 0xffff))), 22);
  buf.writeUInt32BE(action === 1 ? 0 : 1, 24);
  buf.writeUInt32BE(action === 1 ? 0 : 1, 28);

  return writeControlPacket(buf);
}

/**
 * Inject mouse scroll wheel event into scrcpy control socket.
 */
export function sendScrollInput({ x = 0, y = 0, width = 1, height = 1, hScroll = 0, vScroll = 0 }) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const px = Math.max(0, Math.min(w - 1, Math.round(x)));
  const py = Math.max(0, Math.min(h - 1, Math.round(y)));

  const encodeFixed16 = (val) => {
    const clamped = Math.max(-1, Math.min(1, val / 16));
    const fixed = Math.round(clamped * 0x7fff);
    return Math.max(-0x8000, Math.min(0x7fff, fixed));
  };

  const buf = Buffer.alloc(21);
  buf.writeUInt8(MSG_TYPE_INJECT_SCROLL, 0);
  buf.writeInt32BE(px, 1);
  buf.writeInt32BE(py, 5);
  buf.writeUInt16BE(w, 9);
  buf.writeUInt16BE(h, 11);
  buf.writeInt16BE(encodeFixed16(hScroll), 13);
  buf.writeInt16BE(encodeFixed16(vScroll), 15);
  buf.writeUInt32BE(0, 17);

  return writeControlPacket(buf);
}

/**
 * Inject UTF-8 text string cleanly into scrcpy control socket.
 */
export function sendTextInput(text) {
  const clean = String(text || '');
  if (!clean) return false;
  const textBytes = Buffer.from(clean, 'utf8');
  const buf = Buffer.alloc(5 + textBytes.length);
  buf.writeUInt8(MSG_TYPE_INJECT_TEXT, 0);
  buf.writeUInt32BE(textBytes.length, 1);
  textBytes.copy(buf, 5);
  return writeControlPacket(buf);
}

function buildKeycodeMessage(action, keycode, repeat = 0, metaState = 0) {
  const buf = Buffer.alloc(14);
  buf.writeUInt8(MSG_TYPE_INJECT_KEYCODE, 0);
  buf.writeUInt8(action, 1);
  buf.writeInt32BE(keycode, 2);
  buf.writeInt32BE(repeat, 6);
  buf.writeInt32BE(metaState, 10);
  return buf;
}

/**
 * Inject single Android keycode press + release directly into control socket.
 */
export function sendKeycodePacket(keycode, metaState = 0) {
  return writeControlPacket(
    Buffer.concat([
      buildKeycodeMessage(0, keycode, 0, metaState),
      buildKeycodeMessage(1, keycode, 0, metaState)
    ])
  );
}

/**
 * Send two simultaneous hardware keys via scrcpy control socket (single TCP frame so downTimes match).
 */
async function sendScrcpyKeyChord(keyA, keyB, holdMs = 480) {
  if (!activeSession?.controlSocket || activeSession.controlSocket.destroyed) return false;
  const downOk = writeControlPacket(
    Buffer.concat([buildKeycodeMessage(0, keyA), buildKeycodeMessage(0, keyB)])
  );
  if (!downOk) return false;
  await new Promise((r) => setTimeout(r, holdMs));
  return writeControlPacket(
    Buffer.concat([buildKeycodeMessage(1, keyB), buildKeycodeMessage(1, keyA)])
  );
}

const verifiedPowerMenuMode = new Map(); // serial -> 'longpress_power' | 'combo_volup' | 'samsung_combo_voldown'

/**
 * Resolve the right hardware key strategy to open Android's Power Menu without triggering
 * Gemini / Google Assistant / Bixby across legacy, OPLUS/OnePlus/OPPO/Realme, Xiaomi, Samsung, and Pixel devices.
 */
export function resolvePowerMenuStrategy(probeOutput) {
  const out = String(probeOutput || '');
  const sdk = parseInt((out.match(/sdk=(\d+)/) || [])[1] || '0', 10);
  const mfg = ((out.match(/mfg=([^\r\n]+)/) || [])[1] || '').trim().toLowerCase();
  const brand = ((out.match(/brand=([^\r\n]+)/) || [])[1] || '').trim().toLowerCase();
  const pbl = ((out.match(/pbl=([^\r\n]+)/) || [])[1] || '').trim().toLowerCase();
  const sam = ((out.match(/sam=([^\r\n]+)/) || [])[1] || '').trim().toLowerCase();
  const quickAssist = ((out.match(/qassist=([^\r\n]+)/) || [])[1] || '').trim().toLowerCase();
  const miuiPower = ((out.match(/miui=([^\r\n]+)/) || [])[1] || '').trim().toLowerCase();
  const policyLong = ((out.match(/policy=([^\r\n]+)/) || [])[1] || '').trim().toUpperCase();
  const oemTag = `${mfg} ${brand}`.trim();

  // Legacy Android (<= 11): Power Menu is always bound to long-pressing Power
  if (sdk > 0 && sdk < 31) {
    return { mode: 'longpress_power', sdk, mfg };
  }

  // Samsung One UI (Android 12+): Side key setting '1' maps hold-Power to Power off menu;
  // otherwise Power + Volume Down held (~720ms) bypasses Bixby/Gemini.
  if (oemTag.includes('samsung')) {
    if (sam === '1') {
      return { mode: 'longpress_power', sdk, mfg };
    }
    return { mode: 'samsung_combo_voldown', sdk, mfg };
  }

  // OnePlus / OPPO / Realme (OxygenOS / ColorOS): uses quick_turn_on_voice_assistant ('0' = Power Menu, '1' = Assistant)
  if (/(oneplus|oppo|realme|oplus)/.test(oemTag)) {
    if (quickAssist.includes('1') || ['2', '3', '4', '5'].includes(pbl)) {
      return { mode: 'combo_volup', sdk, mfg };
    }
    return { mode: 'longpress_power', sdk, mfg };
  }

  // Xiaomi / Redmi / POCO (MIUI / HyperOS)
  if (/(xiaomi|redmi|poco)/.test(oemTag)) {
    if (/(voice|assist|gemini|google|xiaoai)/.test(miuiPower) || ['2', '3', '4', '5'].includes(pbl)) {
      return { mode: 'combo_volup', sdk, mfg };
    }
    return { mode: 'longpress_power', sdk, mfg };
  }

  // Pixel / Motorola / Nothing / AOSP Android 12+:
  // Explicit power_button_long_press: '1' -> Power Menu; '2'/'3'/'4'/'5' -> Assistant/Gemini (use Power + Vol Up).
  if (pbl === '1') {
    return { mode: 'longpress_power', sdk, mfg };
  }
  if (['2', '3', '4', '5'].includes(pbl)) {
    return { mode: 'combo_volup', sdk, mfg };
  }
  if (policyLong.includes('LONG_PRESS_POWER_GLOBAL_ACTIONS')) {
    return { mode: 'longpress_power', sdk, mfg };
  }
  if (policyLong.includes('LONG_PRESS_POWER_ASSISTANT') && /(google|pixel|nothing|motorola)/.test(oemTag)) {
    return { mode: 'combo_volup', sdk, mfg };
  }
  return { mode: 'longpress_power', sdk, mfg };
}

async function probeDevicePowerMenuStrategy(adb, serialArgs) {
  try {
    const cmd = [
      'echo sdk=$(getprop ro.build.version.sdk)',
      'echo mfg=$(getprop ro.product.manufacturer)',
      'echo brand=$(getprop ro.product.brand)',
      'echo pbl=$(settings get global power_button_long_press 2>/dev/null)',
      'echo sam=$(settings get global function_key_config_longpress_type 2>/dev/null)',
      'echo qassist=$(settings get system quick_turn_on_voice_assistant 2>/dev/null)/$(settings get secure quick_turn_on_voice_assistant 2>/dev/null)',
      'echo miui=$(settings get system long_press_power_key 2>/dev/null)',
      'echo policy=$(dumpsys window policy 2>/dev/null | grep mLongPressOnPowerBehavior= | head -n 1)'
    ].join('; ');
    const { stdout } = await execFilePromise(adb, [...serialArgs, 'shell', cmd], { timeout: 3000 });
    return resolvePowerMenuStrategy(stdout);
  } catch {
    return { mode: 'longpress_power', sdk: 34, mfg: '' };
  }
}

async function inspectVisiblePowerOverlay(adb, serialArgs) {
  try {
    const { stdout } = await execFilePromise(
      adb,
      [...serialArgs, 'shell', 'dumpsys window windows 2>/dev/null | grep -E "mCurrentFocus|Window #"'],
      { timeout: 2200, maxBuffer: 512 * 1024 }
    );
    const lines = String(stdout || '').split(/\r?\n/);
    const windowLines = lines.slice(0, 14).join('\n');
    const focusLine = lines.find(l => l.includes('mCurrentFocus')) || '';
    const sample = `${focusLine}\n${windowLines}`;
    if (/(ActionsDialog|GlobalActions|PowerMenu|OplusGlobalActions|MiuiGlobalActions|PowerOffDialog|Shutdown|Restart|PowerDialog|GlobalAction)/i.test(sample)) {
      return 'power_menu';
    }
    if (/(googlequicksearchbox|AssistantActivity|GsaVoiceInteraction|VoiceInteraction|Gemini|Bixby|robin|DigitalAssistant|SpeechRecognizer)/i.test(sample)) {
      return 'assistant';
    }
  } catch {}
  return 'unknown';
}

async function executePowerStrategyOnce(adb, serialArgs, mode) {
  if (mode === 'longpress_power') {
    await execFilePromise(adb, [...serialArgs, 'shell', 'input', 'keyevent', '--longpress', '26'], { timeout: 5000 });
    return 'longpress_power';
  }
  const isSamsung = mode === 'samsung_combo_voldown';
  const secondaryKey = isSamsung ? 25 : 24;
  const holdMs = isSamsung ? 720 : 650;
  try {
    await execFilePromise(
      adb,
      [...serialArgs, 'shell', 'input', 'keycombination', '-t', String(holdMs), '26', String(secondaryKey)],
      { timeout: 5000 }
    );
    return isSamsung ? 'adb-combo-samsung-voldown' : 'adb-combo-volup';
  } catch {
    const chordOk = await sendScrcpyKeyChord(26, secondaryKey, holdMs);
    if (chordOk) {
      return isSamsung ? 'scrcpy-combo-samsung-voldown' : 'scrcpy-combo-volup';
    }
    throw new Error('Could not send power chord');
  }
}

/**
 * Toggle physical phone OLED screen power live while mirroring continues.
 */
export function sendDisplayPower(on) {
  if (mirrorSessionInfo.options) {
    mirrorSessionInfo.options.turnScreenOff = !on;
  }
  if (activeSession?.serial) {
    savePendingPhoneState({ serial: activeSession.serial, turnScreenOff: !on });
  }
  return writeControlPacket(Buffer.from([MSG_TYPE_SET_DISPLAY_POWER, on ? 1 : 0]));
}

/**
 * Toggle screen orientation cleanly between Portrait and Landscape — uses lightweight settings queries
 * instead of heavy dumpsys window displays (preventing OEM adbd deadlocks) and persists pending state for exit recovery.
 */
async function performSendRotateDevice() {
  const adb = getAdbPath();
  let serial = activeSession?.serial || null;
  if (!serial) {
    const adbCheck = await queryAuthorizedAdbDevice().catch(() => ({ ok: false }));
    if (adbCheck.ok) serial = adbCheck.serial;
  }
  if (!serial) {
    const ok = writeControlPacket(Buffer.from([MSG_TYPE_ROTATE_DEVICE]));
    return { success: ok, landscape: null, via: 'scrcpy' };
  }

  try {
    const { stdout } = await execFilePromise(
      adb,
      [
        '-s', serial, 'shell',
        'echo acc=$(settings get system accelerometer_rotation 2>/dev/null); echo urot=$(settings get system user_rotation 2>/dev/null)'
      ],
      { timeout: 2200, windowsHide: true }
    );
    const out = String(stdout || '');
    const acc = (out.match(/acc=([^\r\n]+)/) || [])[1]?.trim() || '0';
    const urot = (out.match(/urot=([^\r\n]+)/) || [])[1]?.trim() || '0';

    const hasSessionOrientation = typeof activeSession?.lastLandscape === 'boolean';
    const hasStreamDims = Boolean(mirrorSessionInfo.running && mirrorSessionInfo.width > 0 && mirrorSessionInfo.height > 0);
    const isLandscapeNow = hasSessionOrientation
      ? activeSession.lastLandscape
      : hasStreamDims
        ? mirrorSessionInfo.width > mirrorSessionInfo.height
        : (urot === '1' || urot === '3');

    if (activeSession && !activeSession.initialDisplayRotation) {
      activeSession.initialDisplayRotation = { acc, urot };
    }

    if (!isLandscapeNow) {
      if (activeSession) {
        activeSession.rotationOverrideActive = true;
        activeSession.lastLandscape = true;
      }
      savePendingPhoneState({
        serial,
        rotationOverrideActive: true,
        initialDisplayRotation: activeSession?.initialDisplayRotation || { acc, urot },
        turnScreenOff: Boolean(mirrorSessionInfo.options?.turnScreenOff)
      });
      await execFilePromise(
        adb,
        [
          '-s', serial, 'shell',
          'wm fixed-to-user-rotation enabled 2>/dev/null; wm set-ignore-orientation-request true 2>/dev/null; wm user-rotation lock 1'
        ],
        { timeout: 2500, windowsHide: true }
      );
      logMirrorDiag('ROTATE', 'switched to landscape via adb-wm', { serial, acc, urot });
      return { success: true, landscape: true, rotation: 1, via: 'adb-wm-landscape' };
    }

    if (activeSession) activeSession.lastLandscape = false;
    if (activeSession?.rotationOverrideActive) {
      const initRot = activeSession?.initialDisplayRotation;
      activeSession.rotationOverrideActive = false;
      await execFilePromise(
        adb,
        ['-s', serial, 'shell', buildRotationRestoreShellCmd(initRot)],
        { timeout: 2500, windowsHide: true }
      );
      if (mirrorSessionInfo.options?.turnScreenOff) {
        savePendingPhoneState({ serial, rotationOverrideActive: false, turnScreenOff: true });
      } else {
        clearPendingPhoneState();
      }
    } else {
      if (activeSession) activeSession.rotationOverrideActive = true;
      savePendingPhoneState({
        serial,
        rotationOverrideActive: true,
        initialDisplayRotation: activeSession?.initialDisplayRotation || { acc, urot },
        turnScreenOff: Boolean(mirrorSessionInfo.options?.turnScreenOff)
      });
      await execFilePromise(
        adb,
        [
          '-s', serial, 'shell',
          'wm fixed-to-user-rotation enabled 2>/dev/null; wm set-ignore-orientation-request true 2>/dev/null; wm user-rotation lock 0'
        ],
        { timeout: 2500, windowsHide: true }
      );
    }
    logMirrorDiag('ROTATE', 'switched to portrait via adb-wm', { serial, acc, urot });
    return { success: true, landscape: false, rotation: 0, via: 'adb-wm-portrait' };
  } catch (err) {
    const ok = writeControlPacket(Buffer.from([MSG_TYPE_ROTATE_DEVICE]));
    logMirrorDiag('ROTATE', 'adb-wm failed, used scrcpy fallback', { serial, ok, error: err?.message || String(err) });
    return { success: ok, landscape: null, via: 'scrcpy-fallback' };
  }
}

export function sendRotateDevice() {
  const next = rotatePromiseLock.then(
    () => performSendRotateDevice(),
    () => performSendRotateDevice()
  );
  rotatePromiseLock = next.catch(() => {});
  return next;
}

/**
 * Send hardware navigation/volume/power key via scrcpy control socket when active, or ADB fallback.
 */
export async function sendMirrorKey(keyName) {
  const cleanKey = String(keyName || '').toLowerCase();
  if (cleanKey === 'power_long') {
    try {
      const adb = getAdbPath();
      let serial = activeSession?.serial || null;
      if (!serial) {
        const adbCheck = await queryAuthorizedAdbDevice().catch(() => ({ ok: false }));
        if (adbCheck.ok) serial = adbCheck.serial;
      }
      const serialArgs = serial ? ['-s', serial] : [];

      const cachedMode = serial ? verifiedPowerMenuMode.get(serial) : null;
      const strategy = cachedMode
        ? { mode: cachedMode, mfg: '' }
        : await probeDevicePowerMenuStrategy(adb, serialArgs);

      const via = await executePowerStrategyOnce(adb, serialArgs, strategy.mode);

      // Runtime self-healing verification on first unverified attempt:
      // Ensure Power Menu actually opened cleanly, or dismiss Gemini/Assistant and auto-switch to Boot/Power chord
      if (!cachedMode) {
        await new Promise(r => setTimeout(r, 520));
        const overlay = await inspectVisiblePowerOverlay(adb, serialArgs);
        if (overlay === 'power_menu') {
          if (serial) verifiedPowerMenuMode.set(serial, strategy.mode);
          return { success: true, key: cleanKey, via };
        }
        if (overlay === 'assistant') {
          await execFilePromise(adb, [...serialArgs, 'shell', 'input', 'keyevent', '4'], { timeout: 2500 }).catch(() => {});
          await new Promise(r => setTimeout(r, 260));
          const fallbackCombo = strategy.mfg?.includes('samsung') ? 'samsung_combo_voldown' : 'combo_volup';
          const comboVia = await executePowerStrategyOnce(adb, serialArgs, fallbackCombo).catch(() => null);
          if (comboVia) {
            await new Promise(r => setTimeout(r, 450));
            const verifyAfter = await inspectVisiblePowerOverlay(adb, serialArgs);
            if (verifyAfter === 'power_menu' && serial) {
              verifiedPowerMenuMode.set(serial, fallbackCombo);
            }
            return { success: true, key: cleanKey, via: `${comboVia}-auto-healed` };
          }
        } else if (strategy.mode !== 'longpress_power' && overlay === 'unknown') {
          await new Promise(r => setTimeout(r, 260));
          await executePowerStrategyOnce(adb, serialArgs, 'longpress_power');
          await new Promise(r => setTimeout(r, 520));
          const verifyLong = await inspectVisiblePowerOverlay(adb, serialArgs);
          if (verifyLong === 'power_menu' && serial) {
            verifiedPowerMenuMode.set(serial, 'longpress_power');
          }
          return { success: true, key: cleanKey, via: 'longpress_power-auto-healed' };
        }
      }

      return { success: true, key: cleanKey, via };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  const keyCode = KEY_CODE_MAP[cleanKey];
  if (!keyCode) {
    return { success: false, error: `Unsupported key: ${keyName}` };
  }

  if (activeSession?.controlSocket && !activeSession.controlSocket.destroyed) {
    const ok = sendKeycodePacket(keyCode);
    if (ok) return { success: true, key: keyName, via: 'scrcpy' };
  }

  try {
    const adb = getAdbPath();
    let targetSerial = activeSession?.serial || null;
    if (!targetSerial) {
      const adbCheck = await queryAuthorizedAdbDevice().catch(() => ({ ok: false }));
      if (!adbCheck.ok) return { success: false, error: adbCheck.reason || 'No ADB device connected.' };
      targetSerial = adbCheck.serial;
    }
    await execFilePromise(adb, ['-s', targetSerial, 'shell', 'input', 'keyevent', String(keyCode)], { timeout: 4000 });
    return { success: true, key: keyName, via: 'adb' };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

const WIN_CLIPBOARD_WORKER_SCRIPT = [
  "$ProgressPreference = 'SilentlyContinue'",
  'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
  'while ($null -ne ($line = [Console]::In.ReadLine())) {',
  '  $trimmed = $line.Trim()',
  '  if (-not $trimmed) { continue }',
  '  $img = $null; $ms = $null; $pngStream = $null; $dropEffect = $null',
  '  try {',
  '    $p = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($trimmed))',
  '    $bytes = [System.IO.File]::ReadAllBytes($p)',
  '    $ms = New-Object System.IO.MemoryStream(,$bytes)',
  '    $img = [System.Drawing.Image]::FromStream($ms)',
  '    $pngStream = New-Object System.IO.MemoryStream(,$bytes)',
  '    $dropEffect = New-Object System.IO.MemoryStream(,([byte[]](1, 0, 0, 0)))',
  '    $data = New-Object System.Windows.Forms.DataObject',
  '    $data.SetImage($img)',
  "    $data.SetData('PNG', $false, $pngStream)",
  '    $files = New-Object System.Collections.Specialized.StringCollection',
  '    [void]$files.Add($p)',
  '    $data.SetFileDropList($files)',
  "    $data.SetData('Preferred DropEffect', $false, $dropEffect)",
  '    [System.Windows.Forms.Clipboard]::SetDataObject($data, $true, 5, 40)',
  "    [Console]::Out.WriteLine('OK')",
  '  } catch {',
  "    [Console]::Out.WriteLine('ERR:' + $_.Exception.Message)",
  '  } finally {',
  '    if ($dropEffect) { $dropEffect.Dispose() }',
  '    if ($pngStream) { $pngStream.Dispose() }',
  '    if ($img) { $img.Dispose() }',
  '    if ($ms) { $ms.Dispose() }',
  '  }',
  '}'
].join('\n');

let clipboardWorkerState = null;
let clipboardQueueTail = Promise.resolve();
let clipboardQuitHooked = false;
let clipboardAppQuitHooked = false;

function disposeWindowsClipboardWorker() {
  const st = clipboardWorkerState;
  clipboardWorkerState = null;
  if (!st) return;
  if (st.idleTimer) {
    clearTimeout(st.idleTimer);
    st.idleTimer = null;
  }
  const err = new Error('Clipboard worker disposed.');
  while (st.waiters.length > 0) {
    const w = st.waiters.shift();
    clearTimeout(w.timer);
    w.reject(err);
  }
  try { st.proc.stdin?.end(); } catch {}
  try {
    if (!st.proc.killed) st.proc.kill();
  } catch {}
}

function getWindowsClipboardWorker() {
  if (clipboardWorkerState?.proc && !clipboardWorkerState.proc.killed && clipboardWorkerState.proc.exitCode === null) {
    return clipboardWorkerState;
  }
  disposeWindowsClipboardWorker();

  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const psCandidate = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const psExe = fs.existsSync(psCandidate) ? psCandidate : 'powershell.exe';
  const encoded = Buffer.from(WIN_CLIPBOARD_WORKER_SCRIPT, 'utf16le').toString('base64');

  const proc = spawn(
    psExe,
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-STA', '-EncodedCommand', encoded],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
  );

  const st = { proc, lineBuf: '', waiters: [], idleTimer: null };
  clipboardWorkerState = st;

  const resetIdle = () => {
    if (st.idleTimer) clearTimeout(st.idleTimer);
    st.idleTimer = setTimeout(() => {
      if (clipboardWorkerState === st && st.waiters.length === 0) {
        disposeWindowsClipboardWorker();
      }
    }, 90000);
    st.idleTimer.unref?.();
  };
  st.resetIdle = resetIdle;
  resetIdle();

  proc.stdout.on('data', (chunk) => {
    st.lineBuf += chunk.toString('utf8');
    let idx;
    while ((idx = st.lineBuf.indexOf('\n')) !== -1) {
      const rawLine = st.lineBuf.slice(0, idx).trim();
      st.lineBuf = st.lineBuf.slice(idx + 1);
      if (!rawLine) continue;
      const waiter = st.waiters.shift();
      if (!waiter) continue;
      clearTimeout(waiter.timer);
      if (rawLine === 'OK') waiter.resolve(true);
      else waiter.reject(new Error(rawLine.replace(/^ERR:/, '') || 'Windows clipboard worker failed.'));
    }
  });

  const handleClose = () => {
    if (clipboardWorkerState === st) {
      disposeWindowsClipboardWorker();
    }
  };
  proc.on('error', handleClose);
  proc.on('exit', handleClose);

  if (!clipboardQuitHooked) {
    clipboardQuitHooked = true;
    process.once('exit', disposeWindowsClipboardWorker);
  }
  return st;
}

function writeFileAndBitmapViaWindowsWorker(filePath) {
  const runTask = () => new Promise((resolve, reject) => {
    if (process.platform !== 'win32' || !filePath || !fs.existsSync(filePath)) {
      reject(new Error('Clipboard file unavailable.'));
      return;
    }
    const st = getWindowsClipboardWorker();
    st.resetIdle?.();
    const timer = setTimeout(() => {
      const idx = st.waiters.findIndex((w) => w.timer === timer);
      if (idx !== -1) st.waiters.splice(idx, 1);
      disposeWindowsClipboardWorker();
      reject(new Error('Windows clipboard helper timed out.'));
    }, 4500);

    st.waiters.push({ resolve, reject, timer });
    try {
      const b64Path = Buffer.from(filePath, 'utf8').toString('base64');
      st.proc.stdin.write(`${b64Path}\n`, 'utf8');
    } catch (err) {
      const idx = st.waiters.findIndex((w) => w.timer === timer);
      if (idx !== -1) st.waiters.splice(idx, 1);
      clearTimeout(timer);
      disposeWindowsClipboardWorker();
      reject(err);
    }
  });

  const next = clipboardQueueTail.then(runTask, runTask);
  clipboardQueueTail = next.catch(() => {});
  return next;
}

async function writePngToSystemClipboard(pngBuffer, filePath = null) {
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length === 0) {
    return { ok: false, error: 'Empty image buffer.' };
  }
  try {
    const electronMod = await import('electron');
    const { app: electronApp, clipboard, nativeImage } = electronMod;
    if (electronApp?.once && !clipboardAppQuitHooked) {
      try {
        electronApp.once('before-quit', disposeWindowsClipboardWorker);
        clipboardAppQuitHooked = true;
      } catch {}
    }

    const img = nativeImage.createFromBuffer(pngBuffer);
    if (!img || img.isEmpty()) {
      return { ok: false, error: 'Decoded image was empty.' };
    }
    const sz = img.getSize();

    // On Windows, populate Image + PNG + CF_HDROP (FileDrop) together so Ctrl+V / Paste
    // works both inside image/chat apps (Paint, WhatsApp, Discord) AND Windows Explorer / Desktop.
    if (process.platform === 'win32' && filePath && fs.existsSync(filePath)) {
      try {
        const startMs = Date.now();
        await writeFileAndBitmapViaWindowsWorker(filePath);
        logMirrorDiag('SHOT', `clipboard image+filedrop ready (${Date.now() - startMs}ms)`, {
          width: sz?.width || 0,
          height: sz?.height || 0
        });
        return { ok: true, width: sz?.width || 0, height: sz?.height || 0, hasFileDrop: true };
      } catch (winErr) {
        logMirrorDiag('SHOT', 'STA clipboard helper fallback to Electron image-only', {
          error: winErr?.message || String(winErr)
        });
      }
    }

    clipboard.writeImage(img);
    return { ok: true, width: sz?.width || 0, height: sz?.height || 0, hasFileDrop: false };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * Copy a PNG data URL or an existing capture file inside CAPTURES_DIR to the Windows clipboard.
 */
export async function copyMirrorImageToClipboard(imageSource) {
  let pngBuffer = null;
  let safeFilePath = null;
  if (typeof imageSource === 'string' && imageSource.startsWith('data:image/png;base64,')) {
    const b64 = imageSource.slice('data:image/png;base64,'.length);
    const decoded = Buffer.from(b64, 'base64');
    if (decoded.length > 32) pngBuffer = decoded;
  } else if (typeof imageSource === 'string') {
    const safePath = resolveSafeCapturePath(imageSource);
    if (safePath && /\.png$/i.test(safePath)) {
      safeFilePath = safePath;
      pngBuffer = fs.readFileSync(safePath);
    }
  }
  if (!pngBuffer) {
    return { success: false, error: 'Valid PNG image not found to copy.' };
  }
  const clipRes = await writePngToSystemClipboard(pngBuffer, safeFilePath);
  if (!clipRes.ok) {
    return { success: false, error: clipRes.error || 'Could not write image to clipboard.' };
  }
  return { success: true, width: clipRes.width, height: clipRes.height, sizeBytes: pngBuffer.length };
}

/**
 * Capture full native lossless display resolution PNG via `adb -s <serial> exec-out screencap -p` first,
 * falling back seamlessly to live embedded <canvas> PNG only if ADB screenshot fails/times out,
 * and copying cleanly to the Windows clipboard when requested.
 */
export async function captureMirrorScreenshot(canvasDataUrl = null, options = {}) {
  const wantClipboard = options?.copyToClipboard !== false;
  try {
    let pngBuffer = null;
    let outputDataUrl = null;
    let adbErr = null;
    let usedWifi = false;

    try {
      const adb = getAdbPath();
      let serial = activeSession?.serial || null;
      if (!serial) {
        const adbCheck = await queryAuthorizedAdbDevice().catch(() => ({ ok: false }));
        if (adbCheck.ok) serial = adbCheck.serial;
      }
      if (!serial) {
        throw new Error('No authorized ADB device detected.');
      }
      usedWifi = isWirelessSerial(serial);
      const hasCanvasFallback = typeof canvasDataUrl === 'string' && canvasDataUrl.startsWith('data:image/png;base64,');
      const screencapStart = Date.now();
      const { stdout } = await execFilePromise(adb, ['-s', serial, 'exec-out', 'screencap', '-p'], {
        encoding: 'buffer',
        maxBuffer: 25 * 1024 * 1024,
        timeout: activeSession && hasCanvasFallback
          ? (usedWifi ? 5200 : 3600)
          : (usedWifi ? 7500 : 5500),
        windowsHide: true
      });
      logMirrorDiag('SHOT', `adb screencap succeeded (${Date.now() - screencapStart}ms)`, {
        serial,
        bytes: stdout?.length || 0,
        liveMirror: Boolean(activeSession)
      });
      if (!stdout || stdout.length < 100) {
        throw new Error('Empty screenshot buffer returned by device.');
      }
      pngBuffer = stdout;
      outputDataUrl = `data:image/png;base64,${stdout.toString('base64')}`;
    } catch (err) {
      adbErr = err;
      logMirrorDiag('SHOT', `adb screencap failed -> fallback canvas=${typeof canvasDataUrl === 'string'}`, {
        error: err?.message || String(err),
        liveMirror: Boolean(activeSession)
      });
    }

    if (!pngBuffer && typeof canvasDataUrl === 'string' && canvasDataUrl.startsWith('data:image/png;base64,')) {
      const b64 = canvasDataUrl.slice('data:image/png;base64,'.length);
      const decoded = Buffer.from(b64, 'base64');
      if (decoded.length > 100) {
        pngBuffer = decoded;
        outputDataUrl = canvasDataUrl;
      }
    }

    if (!pngBuffer) {
      throw adbErr || new Error('Could not capture device screenshot.');
    }

    if (!fs.existsSync(CAPTURES_DIR)) {
      fs.mkdirSync(CAPTURES_DIR, { recursive: true });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filePath = path.join(CAPTURES_DIR, `driverhub-capture-${stamp}.png`);
    fs.writeFileSync(filePath, pngBuffer);

    let copiedToClipboard = false;
    let clipboardWidth = 0;
    let clipboardHeight = 0;
    if (wantClipboard) {
      const clipRes = await writePngToSystemClipboard(pngBuffer, filePath);
      copiedToClipboard = Boolean(clipRes.ok);
      clipboardWidth = clipRes.width || 0;
      clipboardHeight = clipRes.height || 0;
      if (!clipRes.ok) {
        logMirrorDiag('SHOT', 'clipboard write skipped/failed', { error: clipRes.error });
      }
    }

    return {
      success: true,
      filePath,
      sizeBytes: pngBuffer.length,
      dataUrl: outputDataUrl,
      copiedToClipboard,
      width: clipboardWidth,
      height: clipboardHeight
    };
  } catch (err) {
    return { success: false, error: formatFriendlyMirrorError(err, false) };
  }
}

function shellQuoteAndroid(str) {
  return `'${String(str || '').replace(/'/g, "'\\''")}'`;
}

export function cancelMirrorTransfer() {
  if (!activeTransferState) return { success: false };
  activeTransferState.cancelled = true;
  const proc = activeTransferState.proc;
  if (proc && proc.pid) {
    try { proc.kill(); } catch {}
    if (process.platform === 'win32') {
      execFile('taskkill', ['/F', '/PID', String(proc.pid)], { timeout: 2000, windowsHide: true }, () => {});
    }
  }
  return { success: true };
}

/**
 * Handle files dragged & dropped onto Screen Mirror:
 * - `.apk` files install cleanly onto the device (`adb install -r`)
 * - All other files push directly into `/sdcard/Download/` with live byte/speed telemetry and MediaScanner scan
 */
export async function handleDroppedMirrorFiles(filePaths = [], sender = null) {
  const sendDropProgress = (payload) => {
    if (sender && !sender.isDestroyed()) {
      try {
        sender.send('mirror:drop-progress', payload);
      } catch {}
    }
  };

  const transferState = { cancelled: false, proc: null };
  activeTransferState = transferState;

  try {
    const cleanPaths = (Array.isArray(filePaths) ? filePaths : [filePaths])
      .map(p => String(p || '').trim())
      .filter((p) => {
        if (!p) return false;
        try {
          return fs.statSync(p).isFile();
        } catch {
          return false;
        }
      });

    if (cleanPaths.length === 0) {
      return { success: false, error: 'Drop valid .apk or regular files onto the mirror display.' };
    }

    const adbCheck = await queryAuthorizedAdbDevice().catch((err) => ({ ok: false, reason: err.message }));
    if (!adbCheck.ok) {
      return { success: false, error: adbCheck.reason };
    }

    const adb = getAdbPath();
    const results = [];
    let installedCount = 0;
    let pushedCount = 0;

    for (let i = 0; i < cleanPaths.length; i++) {
      if (transferState.cancelled) break;
      const fp = cleanPaths[i];
      const base = path.basename(fp);
      const isApk = /\.apk$/i.test(base);
      let totalBytes = 0;
      try {
        totalBytes = fs.statSync(fp).size || 0;
      } catch {}

      const emitFileProgress = (patch = {}) => {
        sendDropProgress({
          active: true,
          current: i + 1,
          total: cleanPaths.length,
          fileName: base,
          kind: isApk ? 'apk' : 'file',
          totalBytes,
          transferredBytes: 0,
          percent: 0,
          speedBps: 0,
          etaSeconds: null,
          statusText: isApk ? `Installing ${base}...` : `Sending to Downloads...`,
          ...patch
        });
      };

      emitFileProgress();

      if (isApk) {
        try {
          const startedAt = Date.now();
          const { stdout, stderr } = await new Promise((resolve, reject) => {
            const proc = spawn(adb, ['-s', adbCheck.serial, 'install', '-r', fp], { windowsHide: true });
            transferState.proc = proc;
            let outBuf = '';
            let errBuf = '';
            let done = false;
            const apkTimer = setInterval(() => {
              if (done || transferState.cancelled) return;
              const elapsedSec = Math.max(0.2, (Date.now() - startedAt) / 1000);
              const pct = Math.min(92, Math.round(15 + Math.min(1, elapsedSec / 10) * 75));
              emitFileProgress({ percent: pct, statusText: 'Installing APK on phone...' });
            }, 400);
            proc.stdout?.on('data', (d) => { outBuf += d.toString(); });
            proc.stderr?.on('data', (d) => { errBuf += d.toString(); });
            proc.on('error', (err) => {
              if (done) return;
              done = true;
              clearInterval(apkTimer);
              reject(err);
            });
            proc.on('close', (code) => {
              if (done) return;
              done = true;
              clearInterval(apkTimer);
              transferState.proc = null;
              if (transferState.cancelled) {
                return reject(new Error('Transfer cancelled by user.'));
              }
              if (code === 0 || /success/i.test(outBuf + errBuf)) {
                resolve({ stdout: outBuf, stderr: errBuf });
              } else {
                reject(new Error(`${errBuf || outBuf || `adb install exited with code ${code}`}`.trim()));
              }
            });
          });
          emitFileProgress({ transferredBytes: totalBytes, percent: 100 });
          const combined = `${stdout || ''} ${stderr || ''}`.trim();
          const ok = /success/i.test(combined);
          if (ok) {
            installedCount++;
            appendLog(`Installed APK via drag & drop: ${base}`);
          } else {
            appendLog(`APK install failed (${base}): ${combined}`);
          }
          results.push({ fileName: base, kind: 'apk', success: ok, message: combined || (ok ? 'Installed' : 'Install failed') });
        } catch (err) {
          const msg = formatFriendlyMirrorError(err);
          appendLog(`APK install error (${base}): ${msg}`);
          results.push({ fileName: base, kind: 'apk', success: false, message: msg });
        }
      } else {
        const safeRemoteName = base.replace(/[\r\n]/g, '_');
        const remotePath = `/sdcard/Download/${safeRemoteName}`;
        const quotedRemote = shellQuoteAndroid(remotePath);
        try {
          const startedAt = Date.now();
          let lastSampleAt = startedAt;
          let lastSampleBytes = 0;
          let smoothSpeedBps = 0;
          let statPending = false;

          const { stdout, stderr } = await new Promise((resolve, reject) => {
            const proc = spawn(adb, ['-s', adbCheck.serial, 'push', fp, remotePath], { windowsHide: true });
            transferState.proc = proc;
            let outBuf = '';
            let errBuf = '';
            let done = false;

            const statTimer = setInterval(() => {
              if (done || transferState.cancelled || statPending || Date.now() - startedAt < 280) return;
              statPending = true;
              execFile(
                adb,
                ['-s', adbCheck.serial, 'shell', `stat -c %s ${quotedRemote} 2>/dev/null || wc -c < ${quotedRemote} 2>/dev/null`],
                { timeout: 1400, windowsHide: true },
                (err, statOut) => {
                  statPending = false;
                  if (done || transferState.cancelled || err || !statOut) return;
                  const written = parseInt(String(statOut).trim(), 10);
                  if (!Number.isFinite(written) || written < 0) return;
                  const now = Date.now();
                  const cappedWritten = totalBytes > 0 ? Math.min(totalBytes, written) : written;
                  const dt = Math.max(0.05, (now - lastSampleAt) / 1000);
                  const dBytes = Math.max(0, cappedWritten - lastSampleBytes);
                  const instantBps = dBytes / dt;
                  const avgBps = cappedWritten / Math.max(0.1, (now - startedAt) / 1000);
                  smoothSpeedBps = smoothSpeedBps > 0
                    ? (smoothSpeedBps * 0.45 + (instantBps > 0 ? instantBps : avgBps) * 0.55)
                    : (instantBps > 0 ? instantBps : avgBps);
                  lastSampleAt = now;
                  lastSampleBytes = cappedWritten;

                  const pct = totalBytes > 0 ? Math.min(99, Math.round((cappedWritten / totalBytes) * 100)) : 0;
                  const remainingBytes = totalBytes > 0 ? Math.max(0, totalBytes - cappedWritten) : 0;
                  const etaSeconds = smoothSpeedBps > 1024 && remainingBytes > 0
                    ? Math.max(1, Math.ceil(remainingBytes / smoothSpeedBps))
                    : null;

                  emitFileProgress({
                    transferredBytes: cappedWritten,
                    percent: pct,
                    speedBps: Math.round(smoothSpeedBps),
                    etaSeconds
                  });
                }
              );
            }, 350);

            proc.stdout?.on('data', (d) => { outBuf += d.toString(); });
            proc.stderr?.on('data', (d) => { errBuf += d.toString(); });
            proc.on('error', (err) => {
              if (done) return;
              done = true;
              clearInterval(statTimer);
              transferState.proc = null;
              reject(err);
            });
            proc.on('close', (code) => {
              if (done) return;
              done = true;
              clearInterval(statTimer);
              transferState.proc = null;
              if (transferState.cancelled) {
                execFilePromise(adb, ['-s', adbCheck.serial, 'shell', `rm -f ${quotedRemote} 2>/dev/null || true`], { timeout: 2000, windowsHide: true }).catch(() => {});
                return reject(new Error('Transfer cancelled by user.'));
              }
              if (code === 0) {
                resolve({ stdout: outBuf, stderr: errBuf });
              } else {
                reject(new Error(`${errBuf || outBuf || `adb push exited with code ${code}`}`.trim()));
              }
            });
          });

          const totalSec = Math.max(0.01, (Date.now() - startedAt) / 1000);
          emitFileProgress({
            transferredBytes: totalBytes,
            percent: 100,
            speedBps: totalBytes > 0 ? Math.round(totalBytes / totalSec) : 0,
            etaSeconds: 0
          });

          try {
            const quotedUri = shellQuoteAndroid(`file://${remotePath}`);
            await execFilePromise(
              adb,
              ['-s', adbCheck.serial, 'shell', `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d ${quotedUri}`],
              { timeout: 5000, windowsHide: true }
            );
          } catch {}
          pushedCount++;
          appendLog(`Sent file to ${remotePath}`);
          results.push({ fileName: base, kind: 'file', success: true, remotePath, message: `${stdout || stderr || 'Sent cleanly'}`.trim() });
        } catch (err) {
          const msg = formatFriendlyMirrorError(err);
          appendLog(`File push error (${base}): ${msg}`);
          results.push({ fileName: base, kind: 'file', success: false, message: msg });
        }
      }
    }

    emitMirrorState(sender);
    sendDropProgress({ active: false });

    const anyOk = results.some(r => r.success);
    return {
      success: anyOk,
      cancelled: Boolean(transferState.cancelled),
      total: results.length,
      installedCount,
      pushedCount,
      results,
      error: anyOk ? null : (results[0]?.message || 'Transfer failed.')
    };
  } catch (err) {
    sendDropProgress({ active: false });
    return { success: false, error: err.message };
  } finally {
    if (activeTransferState === transferState) {
      activeTransferState = null;
    }
  }
}

/**
 * Sync scrcpy runtime prioritizing DriverHub's curated GitHub manifest (`aniketlab/DriverHub`),
 * falling back cleanly to pinned mirror/Genymobile asset only when needed.
 */
export async function syncScrcpyOnline(sender = null) {
  const sendProgress = (pct, message) => {
    if (sender && !sender.isDestroyed()) {
      try {
        sender.send('mirror:download-progress', { percent: pct, message });
      } catch {}
    }
  };

  try {
    sendProgress(5, 'Checking DriverHub GitHub manifest...');
    let downloadUrl = FALLBACK_SCRCPY_URL;
    let fallbackUrl = FALLBACK_SCRCPY_URL;
    let latestVersion = '5.0.1';
    let expectedSha256 = null;
    let manifestSource = 'DriverHub-GitHub';

    try {
      const mRes = await fetch(`${DRIVERHUB_MANIFEST_URL}?t=${Date.now()}`, {
        headers: { 'User-Agent': 'DriverHub-Desktop' }
      });
      if (mRes.ok) {
        const manifest = await mRes.json();
        if (manifest?.scrcpy?.version) {
          latestVersion = String(manifest.scrcpy.version).replace(/^v/i, '');
        }
        if (manifest?.scrcpy?.downloadUrl) {
          downloadUrl = manifest.scrcpy.downloadUrl;
        }
        if (manifest?.scrcpy?.fallbackUrl) {
          fallbackUrl = manifest.scrcpy.fallbackUrl;
        }
        if (manifest?.scrcpy?.sha256) {
          expectedSha256 = String(manifest.scrcpy.sha256).trim().toLowerCase();
        }
      }
    } catch {}

    // Fallback check against Genymobile/scrcpy only if manifest provided neither URL
    if (!downloadUrl) {
      try {
        const res = await fetch(GITHUB_SCRCPY_LATEST, { headers: { 'User-Agent': 'DriverHub-Desktop' } });
        if (res.ok) {
          const rel = await res.json();
          const asset = (rel.assets || []).find(a => /scrcpy-win64-.*\.zip$/i.test(a.name));
          if (asset?.browser_download_url) {
            downloadUrl = asset.browser_download_url;
            latestVersion = String(rel.tag_name || latestVersion).replace(/^v/i, '');
            manifestSource = 'Genymobile/scrcpy';
          }
        }
      } catch {}
    }

    sendProgress(20, `Downloading scrcpy v${latestVersion}...`);
    const scrcpyUrls = Array.from(new Set([downloadUrl, fallbackUrl].filter(Boolean)));
    let buf = null;
    let lastScrcpyErr = null;
    for (let idx = 0; idx < scrcpyUrls.length; idx++) {
      const candidateUrl = scrcpyUrls[idx];
      try {
        const dl = await fetch(candidateUrl, { headers: { 'User-Agent': 'DriverHub-Desktop' } });
        if (!dl.ok) {
          throw new Error(`HTTP ${dl.status} downloading scrcpy`);
        }
        const candidateBuf = Buffer.from(await dl.arrayBuffer());
        if (expectedSha256) {
          const actualHash = crypto.createHash('sha256').update(candidateBuf).digest('hex').toLowerCase();
          if (actualHash !== expectedSha256) {
            throw new Error('scrcpy archive SHA-256 verification mismatch.');
          }
        }
        buf = candidateBuf;
        if (idx > 0) manifestSource = `${manifestSource} (fallback)`;
        break;
      } catch (dlErr) {
        lastScrcpyErr = dlErr;
      }
    }
    if (!buf) {
      throw lastScrcpyErr || new Error('Failed to download scrcpy archive.');
    }

    const tmpZip = path.join(os.tmpdir(), `driverhub-scrcpy-${Date.now()}.zip`);
    const tmpDir = path.join(os.tmpdir(), `driverhub-scrcpy-dir-${Date.now()}`);
    fs.writeFileSync(tmpZip, buf);

    sendProgress(65, 'Extracting scrcpy runtime...');
    if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
    await execFilePromise('powershell', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -Path '${tmpZip.replace(/'/g, "''")}' -DestinationPath '${tmpDir.replace(/'/g, "''")}' -Force`
    ], { timeout: 30000 });

    const sub = fs.readdirSync(tmpDir).find(n => fs.statSync(path.join(tmpDir, n)).isDirectory());
    const srcDir = sub ? path.join(tmpDir, sub) : tmpDir;

    if (!fs.existsSync(SCRCPY_CACHE_DIR)) fs.mkdirSync(SCRCPY_CACHE_DIR, { recursive: true });
    for (const file of fs.readdirSync(srcDir)) {
      if (/^(adb\.exe|AdbWinApi\.dll|AdbWinUsbApi\.dll)$/i.test(file)) continue;
      fs.copyFileSync(path.join(srcDir, file), path.join(SCRCPY_CACHE_DIR, file));
    }
    fs.writeFileSync(
      path.join(SCRCPY_CACHE_DIR, 'version.json'),
      JSON.stringify({ version: latestVersion, source: manifestSource, syncedAt: new Date().toISOString() }, null, 2),
      'utf8'
    );

    fs.rmSync(tmpZip, { force: true });
    fs.rmSync(tmpDir, { recursive: true, force: true });
    sendProgress(100, `scrcpy v${latestVersion} ready`);

    return {
      success: true,
      ...(await getScrcpyStatus())
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * Start zero-reencode 60 FPS MP4 recording with synchronized phone AAC audio inside CAPTURES_DIR.
 */
export function startMirrorRecording(options = {}, sender = null) {
  if (!activeSession || activeSession.aborted || mirrorSessionInfo.mode !== 'embedded') {
    return { success: false, error: 'Start In-App Screen Mirror before recording.' };
  }
  if (activeSession.recorder && activeSession.recorder.state !== 'idle') {
    return { success: true, ...activeSession.recorder.getPublicState() };
  }

  const targetSender = sender || activeSession.sender || null;
  const includeAudio = options.includeAudio !== false;
  const composedMode = Boolean(options.composedMode);
  const recWidth = Number(options.width) || mirrorSessionInfo.width || 0;
  const recHeight = Number(options.height) || mirrorSessionInfo.height || 0;
  const recorder = new MirrorMp4Recorder({
    outputDir: CAPTURES_DIR,
    includeAudio,
    composedMode,
    width: recWidth,
    height: recHeight,
    avcConfig: composedMode ? null : activeSession.latestAvcConfig,
    cachedGop: composedMode ? [] : activeSession.latestVideoGop,
    audioAvailable: activeSession.audioAvailable,
    audioConfig: activeSession.latestAudioConfig,
    audioMeta: activeSession.audioMeta,
    onStateChanged: (recState) => {
      emitRecordingState(targetSender, recState?.active ? recState : null);
    },
    onSplitSegment: (splitInfo) => {
      appendLog(`Orientation changed during recording -> saved ${splitInfo.finishedFile.fileName}, starting part ${splitInfo.nextSegmentIndex}.`);
      if (targetSender && !targetSender.isDestroyed()) {
        try {
          targetSender.send('mirror:recording-split', {
            ...splitInfo,
            sourceMode: activeSession?.sourceMode || mirrorSessionInfo.sourceMode || 'display'
          });
        } catch {}
      }
    }
  });

  activeSession.recorder = recorder;
  const state = recorder.start();
  emitRecordingState(targetSender, state);
  appendLog(`Recording started (${composedMode ? 'Single MP4 · Auto-fit' : 'H.264'}, ${includeAudio && activeSession.audioAvailable ? 'AAC Audio' : 'Video Only'}) -> ${CAPTURES_DIR}`);
  logMirrorDiag('RECORD', 'recording started', {
    includeAudio,
    composedMode,
    audioAvailable: Boolean(activeSession.audioAvailable),
    width: recWidth,
    height: recHeight
  });
  return { success: true, ...state };
}

export function pushRecordedVideoChunk(payload) {
  if (!activeSession?.recorder || !payload) return { success: false };
  activeSession.recorder.onComposedAvccChunk(payload);
  return { success: true };
}

export function pauseMirrorRecording(sender = null) {
  if (!activeSession?.recorder) {
    return { success: false, error: 'No active screen recording.' };
  }
  const targetSender = sender || activeSession.sender || null;
  const state = activeSession.recorder.pause();
  emitRecordingState(targetSender, state);
  appendLog('Recording paused.');
  return { success: true, ...state };
}

export function resumeMirrorRecording(sender = null) {
  if (!activeSession?.recorder) {
    return { success: false, error: 'No paused screen recording.' };
  }
  const targetSender = sender || activeSession.sender || null;
  const state = activeSession.recorder.resume();
  emitRecordingState(targetSender, state);
  appendLog('Recording resumed.');
  return { success: true, ...state };
}

export function stopMirrorRecording(sender = null) {
  if (!activeSession?.recorder) {
    return { success: false, error: 'No active screen recording.' };
  }
  const targetSender = sender || activeSession.sender || null;
  const recorder = activeSession.recorder;
  activeSession.recorder = null;
  const res = recorder.stop();
  emitRecordingState(targetSender, null);
  if (res?.success) {
    appendLog(`Saved MP4 recording (${(res.sizeBytes / (1024 * 1024)).toFixed(1)} MB) -> ${res.filePath}`);
    logMirrorDiag('RECORD', 'recording finalized cleanly', {
      filePath: res.filePath,
      sizeBytes: res.sizeBytes,
      durationMs: res.durationMs,
      videoFrames: res.videoFrames,
      audioFrames: res.audioFrames,
      approxFps: res.approxFps
    });
    if (targetSender && !targetSender.isDestroyed()) {
      try {
        targetSender.send('mirror:recording-finished', {
          ...res,
          sourceMode: activeSession?.sourceMode || mirrorSessionInfo.sourceMode || 'display',
          autoSavedOnStop: false
        });
      } catch {}
    }
  }
  return res;
}

export function resolveSafeCapturePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return null;
  const resolvedRoot = path.resolve(CAPTURES_DIR);
  const resolvedTarget = path.resolve(filePath);
  const lowerRoot = resolvedRoot.toLowerCase();
  const lowerTarget = resolvedTarget.toLowerCase();
  if (!lowerTarget.startsWith(lowerRoot + path.sep)) return null;
  if (!/\.(mp4|png)$/i.test(resolvedTarget)) return null;
  if (!fs.existsSync(resolvedTarget)) return null;
  return resolvedTarget;
}

async function connectAdbTargetAndVerify(adb, target, attempts = 1, settleMs = 700) {
  let lastMsg = '';
  for (let i = 0; i < attempts; i++) {
    try {
      const { stdout, stderr } = await execFilePromise(adb, ['connect', target], { timeout: 6500, windowsHide: true });
      const out = `${stdout || ''} ${stderr || ''}`.trim();
      lastMsg = out;
      if (/connected to|already connected to/i.test(out) && !/cannot|unable|failed/i.test(out)) {
        const verify = await execFilePromise(adb, ['devices', '-l'], { timeout: 4000, windowsHide: true });
        const parsed = parseAdbDevicesOutput(verify.stdout);
        const found = parsed.entries.find((e) => e.serial === target && e.state === 'device');
        if (found) {
          return { ok: true, output: out, entry: found };
        }
      }
    } catch (err) {
      lastMsg = String(err?.stderr || err?.stdout || err?.message || '');
    }
    if (i < attempts - 1) {
      await new Promise((r) => setTimeout(r, settleMs));
    }
  }
  return { ok: false, message: lastMsg };
}

export function notifyMirrorTransportUpdated(sender = null) {
  emitMirrorState(sender);
}

/**
 * Enable `adb tcpip 5555` over USB, detect phone Wi-Fi IP, connect wirelessly, and keep mirroring active.
 */
export async function enableWirelessMirror(sender = null) {
  if (activeSession?.recorder) {
    return { success: false, error: 'Stop the active screen recording before switching to Wireless Wi-Fi Mirror.' };
  }

  const adb = getAdbPath();
  const adbState = await queryAuthorizedAdbDevice({ allowReconnect: true }).catch((err) => ({ ok: false, reason: formatFriendlyMirrorError(err) }));
  const usbEntry = adbState.parsed?.usbOnline || null;
  const wifiEntry = adbState.parsed?.wifiOnline || null;

  if (!usbEntry) {
    if (wifiEntry) {
      const ipOnly = wifiEntry.serial.includes(':') ? wifiEntry.serial.split(':')[0] : wifiEntry.serial;
      setPreferredTransport('wifi');
      saveWirelessDevice({ ip: ipOnly, port: 5555, target: wifiEntry.serial, model: wifiEntry.rawModel || null });
      await checkConnectedDevices({ allowColdAdbSpawn: false }).catch(() => {});
      emitMirrorState(sender);
      return { success: true, alreadyWireless: true, target: wifiEntry.serial, ip: ipOnly, port: 5555 };
    }
    return {
      success: false,
      error: adbState.reason || 'Plug your phone via USB once (with USB Debugging on) to switch to Wireless Wi-Fi Mirror.'
    };
  }

  const usbSerial = usbEntry.serial;
  let wifiIp = null;
  try {
    const { stdout: ipOut } = await execFilePromise(
      adb,
      ['-s', usbSerial, 'shell', 'ip -f inet addr show wlan0 2>/dev/null; echo ---; ip route 2>/dev/null; echo ---; getprop dhcp.wlan0.ipaddress 2>/dev/null'],
      { timeout: 4500, windowsHide: true }
    );
    wifiIp = parseDeviceWifiIp(ipOut);
  } catch (ipErr) {
    return { success: false, error: formatFriendlyMirrorError(ipErr, false) };
  }

  if (!wifiIp) {
    return {
      success: false,
      error: 'Phone Wi-Fi appears disconnected. Connect both phone and PC to the same Wi-Fi network, then click Go Wireless.'
    };
  }

  const wasRunning = Boolean(mirrorSessionInfo.running);
  const wasEmbedded = mirrorSessionInfo.mode !== 'popout';
  const prevOptions = mirrorSessionInfo.options ? { ...mirrorSessionInfo.options } : null;

  if (wasRunning) {
    await stopMirrorSession(sender);
  }

  try {
    await execFilePromise(adb, ['-s', usbSerial, 'tcpip', '5555'], { timeout: 8000, windowsHide: true });
  } catch (tcpErr) {
    return { success: false, error: formatFriendlyMirrorError(tcpErr, false) };
  }

  // Android restarts adbd briefly when switching to TCP/IP mode (~900ms-1800ms)
  await new Promise((r) => setTimeout(r, 950));
  const target = `${wifiIp}:5555`;
  const conn = await connectAdbTargetAndVerify(adb, target, 5, 700);
  if (!conn.ok) {
    const lower = String(conn.message || '').toLowerCase();
    const hint = /refused|10061|10060|unreachable|timed out/i.test(lower)
      ? `Cannot reach ${target} over Wi-Fi. Keep phone and PC on the same Wi-Fi subnet and allow adb.exe through Windows Firewall.`
      : `Could not complete Wireless ADB connection to ${target}. Try clicking Go Wireless again.`;
    return { success: false, error: hint };
  }

  setPreferredTransport('wifi');
  saveWirelessDevice({
    ip: wifiIp,
    port: 5555,
    target,
    model: usbEntry.rawModel || conn.entry?.rawModel || null,
    usbSerial
  });
  appendLog(`Wireless Wi-Fi ADB connected at ${target} — safe to unplug USB cable.`);
  await checkConnectedDevices({ allowColdAdbSpawn: false }).catch(() => {});
  emitMirrorState(sender);

  if (wasRunning && wasEmbedded && prevOptions) {
    const startRes = await startMirrorSession({ ...prevOptions, transport: 'wifi' }, sender);
    return {
      success: true,
      target,
      ip: wifiIp,
      port: 5555,
      usbSerial,
      restartedMirror: Boolean(startRes?.success),
      restartError: startRes?.success ? null : (startRes?.error || null)
    };
  }

  return { success: true, target, ip: wifiIp, port: 5555, usbSerial, restartedMirror: false };
}

/**
 * Connect (or reconnect) to a saved or user-entered wireless ADB IP:port target without USB cable.
 */
export async function connectWirelessMirror(targetInput = null, sender = null) {
  if (activeSession?.recorder) {
    return { success: false, error: 'Stop the active screen recording before changing wireless connection.' };
  }
  const saved = readSavedWirelessDevice();
  const raw = targetInput ? String(targetInput).trim() : (saved?.target || saved?.ip || '');
  const norm = normalizeWirelessTarget(raw, 5555);
  if (!norm.ok) {
    return { success: false, error: norm.error };
  }

  const adb = getAdbPath();
  await execFilePromise(adb, ['start-server'], { timeout: 10000, windowsHide: true }).catch(() => {});
  const conn = await connectAdbTargetAndVerify(adb, norm.target, 2, 600);
  if (!conn.ok) {
    const hint = /refused|10061/i.test(conn.message || '')
      ? `Phone refused ${norm.target}. After a phone reboot Android turns off TCP/IP 5555 — connect USB once and click Go Wireless.`
      : `Could not reach ${norm.target}. Verify phone IP and ensure phone & PC share the same Wi-Fi.`;
    return { success: false, error: hint };
  }

  setPreferredTransport('wifi');
  saveWirelessDevice({
    ip: norm.ip,
    port: norm.port,
    target: norm.target,
    model: conn.entry?.rawModel || saved?.model || null
  });
  appendLog(`Wireless Wi-Fi ADB reconnected at ${norm.target}.`);
  await checkConnectedDevices({ allowColdAdbSpawn: false }).catch(() => {});
  emitMirrorState(sender);
  return { success: true, target: norm.target, ip: norm.ip, port: norm.port };
}

/**
 * Disconnect wireless ADB endpoints cleanly (both ip:port and mDNS TLS serials)
 * while keeping any physical USB connection untouched.
 */
export async function disconnectWirelessMirror(targetInput = null, sender = null) {
  if (activeSession?.recorder) {
    return { success: false, error: 'Stop the active screen recording before disconnecting Wireless ADB.' };
  }
  const adb = getAdbPath();
  const statusNow = await queryAuthorizedAdbDevice().catch(() => ({ ok: false, parsed: null }));
  const explicitTarget = targetInput ? String(targetInput).trim() : null;

  if (activeSession?.serial && isWirelessSerial(activeSession.serial)) {
    await stopMirrorSession(sender);
  }

  const disconnectedTargets = [];
  if (explicitTarget) {
    await execFilePromise(adb, ['disconnect', explicitTarget], { timeout: 4000, windowsHide: true }).catch(() => {});
    disconnectedTargets.push(explicitTarget);
  } else {
    const wirelessEntries = (statusNow.parsed?.entries || []).filter((e) => e.isWireless);
    const targets = [...new Set(wirelessEntries.map((e) => e.serial).filter(Boolean))];
    if (statusNow.wifiSerial && !targets.includes(statusNow.wifiSerial)) {
      targets.push(statusNow.wifiSerial);
    }

    for (const tgt of targets) {
      await execFilePromise(adb, ['disconnect', tgt], { timeout: 4000, windowsHide: true }).catch(() => {});
      disconnectedTargets.push(tgt);
    }

    // Verify no stale mDNS/duplicate wireless handles remain; `adb disconnect` (no args) closes only TCP/TLS transports
    const verifyAfter = await execFilePromise(adb, ['devices', '-l'], { timeout: 3000, windowsHide: true }).catch(() => ({ stdout: '' }));
    const leftoverWireless = parseAdbDevicesOutput(verifyAfter.stdout).entries.some((e) => e.isWireless);
    if (leftoverWireless || targets.length === 0) {
      await execFilePromise(adb, ['disconnect'], { timeout: 4000, windowsHide: true }).catch(() => {});
    }
  }

  setPreferredTransport('auto');
  appendLog(
    disconnectedTargets.length > 0
      ? `Disconnected Wireless ADB (${disconnectedTargets.join(', ')}).`
      : 'Disconnected Wireless ADB.'
  );
  await checkConnectedDevices({ forceImmediateDisconnect: true, allowColdAdbSpawn: false }).catch(() => {});
  emitMirrorState(sender);
  return { success: true, disconnectedTarget: disconnectedTargets[0] || explicitTarget || null, disconnectedTargets };
}

/**
 * Switch preferred transport between USB cable and Wireless Wi-Fi when both are connected.
 */
export async function setMirrorTransportPreference(mode = 'auto', sender = null) {
  if (activeSession?.recorder) {
    return { success: false, error: 'Stop the active screen recording before switching USB / Wi-Fi.' };
  }
  const cleanMode = mode === 'wifi' || mode === 'usb' ? mode : 'auto';
  const adbCheck = await queryAuthorizedAdbDevice({ preferredMode: cleanMode }).catch(() => ({ ok: false }));
  if (cleanMode === 'wifi' && !adbCheck.wifiSerial) {
    return { success: false, error: 'No Wireless Wi-Fi ADB connection active. Click Go Wireless first.' };
  }
  if (cleanMode === 'usb' && !adbCheck.usbSerial) {
    return { success: false, error: 'No USB ADB connection detected. Plug in the USB cable to switch to USB.' };
  }

  const wasRunning = Boolean(mirrorSessionInfo.running);
  const wasEmbedded = mirrorSessionInfo.mode !== 'popout';
  const prevOptions = mirrorSessionInfo.options ? { ...mirrorSessionInfo.options } : null;
  const activeWasWifi = activeSession?.serial ? isWirelessSerial(activeSession.serial) : false;

  setPreferredTransport(cleanMode);
  await checkConnectedDevices({ allowColdAdbSpawn: false }).catch(() => {});

  const needRestart = wasRunning && wasEmbedded && ((cleanMode === 'wifi' && !activeWasWifi) || (cleanMode === 'usb' && activeWasWifi));
  if (needRestart && prevOptions) {
    const isCamSwitch = Boolean(prevOptions.sourceMode === 'camera' && activeSession?.camHostProc);
    await stopMirrorSession(sender, { preserveVirtualCam: isCamSwitch });
    const startRes = await startMirrorSession({ ...prevOptions, transport: cleanMode, preserveVirtualCam: isCamSwitch }, sender);
    return { success: true, preferredTransport: cleanMode, restartedMirror: Boolean(startRes?.success) };
  }

  emitMirrorState(sender);
  return { success: true, preferredTransport: cleanMode, restartedMirror: false };
}

const TELEMETRY_THERMAL_LABELS = [
  'Normal',
  'Light',
  'Moderate',
  'Severe',
  'Critical',
  'Emergency',
  'Shutdown'
];

const TELEMETRY_BATTERY_STATUS = {
  1: 'Unknown',
  2: 'Charging',
  3: 'Discharging',
  4: 'Not charging',
  5: 'Full'
};

const KNOWN_APP_LABELS = {
  'com.google.android.apps.nexuslauncher': 'Pixel Launcher',
  'com.android.launcher3': 'Home Launcher',
  'com.sec.android.app.launcher': 'One UI Home',
  'com.oneplus.launcher': 'OnePlus Launcher',
  'com.oppo.launcher': 'System Launcher',
  'com.miui.home': 'MIUI Home',
  'com.android.settings': 'Settings',
  'com.google.android.youtube': 'YouTube',
  'com.whatsapp': 'WhatsApp',
  'com.whatsapp.w4b': 'WhatsApp Business',
  'com.android.chrome': 'Chrome',
  'org.telegram.messenger': 'Telegram',
  'com.discord': 'Discord',
  'com.pubg.imobile': 'BGMI',
  'com.krafton.bgmilite': 'BGMI Lite',
  'com.tencent.ig': 'PUBG Mobile',
  'com.tencent.iglite': 'PUBG Mobile Lite',
  'com.activision.callofduty.shooter': 'COD Mobile',
  'com.garena.game.codm': 'COD Mobile',
  'com.dts.freefireth': 'Free Fire',
  'com.dts.freefiremax': 'Free Fire MAX',
  'com.miHoYo.GenshinImpact': 'Genshin Impact',
  'com.mobile.legends': 'Mobile Legends',
  'com.supercell.clashofclans': 'Clash of Clans',
  'com.supercell.brawlstars': 'Brawl Stars',
  'com.roblox.client': 'Roblox',
  'com.instagram.android': 'Instagram',
  'com.spotify.music': 'Spotify',
  'com.android.vending': 'Play Store',
  'com.google.android.apps.youtube.music': 'YouTube Music',
  'com.google.android.GoogleCamera': 'Camera',
  'com.google.android.apps.photos': 'Photos',
  'com.google.android.apps.maps': 'Maps',
  'com.google.android.gm': 'Gmail',
  'com.google.android.apps.docs': 'Google Drive',
  'com.google.android.apps.docs.editors.docs': 'Google Docs',
  'com.google.android.apps.messaging': 'Messages',
  'com.google.android.dialer': 'Phone',
  'com.google.android.contacts': 'Contacts',
  'com.google.android.deskclock': 'Clock',
  'com.google.android.calculator': 'Calculator',
  'com.google.android.calendar': 'Calendar',
  'com.google.android.apps.nbu.files': 'Files',
  'com.google.android.apps.nbu.paisa.user': 'Google Pay',
  'in.org.npci.upiapp': 'BHIM',
  'com.phonepe.app': 'PhonePe',
  'net.one97.paytm': 'Paytm',
  'com.google.android.apps.tachyon': 'Google Meet',
  'com.google.android.videos': 'Google TV',
  'com.google.android.apps.recorder': 'Recorder',
  'com.google.android.apps.weather': 'Weather',
  'com.google.android.googlequicksearchbox': 'Google',
  'com.google.android.apps.chromecast.app': 'Google Home',
  'com.google.android.apps.subscriptions.red': 'Google One',
  'com.aurora.store': 'Aurora Store',
  'com.ghostlock.app.fork': 'GhostLock',
  'com.joeykrim.rootcheck': 'Root Checker',
  'org.frknkrc44.hma_oss': 'HMA OSS',
  'com.kreditbee.android': 'KreditBee',
  'com.flipkart.android': 'Flipkart',
  'com.amazon.mShop.android.shopping': 'Amazon',
  'com.application.zomato': 'Zomato',
  'in.swiggy.android': 'Swiggy',
  'com.truecaller': 'Truecaller',
  'com.netflix.mediaclient': 'Netflix',
  'com.facebook.katana': 'Facebook',
  'com.twitter.android': 'X (Twitter)',
  'com.snapchat.android': 'Snapchat',
  'com.zhiliaoapp.musically': 'TikTok'
};

const APP_ACRONYM_MAP = {
  bgmi: 'BGMI',
  pubg: 'PUBG',
  cod: 'COD',
  apk: 'APK',
  ui: 'UI',
  tv: 'TV',
  upi: 'UPI',
  oss: 'OSS'
};

const GENERIC_PKG_TAILS = new Set([
  'android', 'app', 'apps', 'mobile', 'client', 'user', 'main', 'free', 'pro',
  'lite', 'plus', 'global', 'in', 'intl', 'fork', 'official', 'home', 'launcher', 'release'
]);

const GENERIC_PKG_HEADS = new Set(['com', 'org', 'net', 'io', 'in', 'co', 'me', 'app', 'dev', 'tv', 'ai', 'xyz']);

async function resolveActiveMirrorTarget(fallbackError = 'Connect an authorized ADB phone.') {
  let targetSerial = activeSession?.serial || null;
  let transport = targetSerial ? (isWirelessSerial(targetSerial) ? 'wifi' : 'usb') : null;
  if (!targetSerial) {
    const adbCheck = await queryAuthorizedAdbDevice().catch(() => ({ ok: false }));
    if (!adbCheck.ok || !adbCheck.serial) {
      return { ok: false, error: adbCheck.reason || fallbackError };
    }
    targetSerial = adbCheck.serial;
    transport = adbCheck.transport || (isWirelessSerial(targetSerial) ? 'wifi' : 'usb');
  }
  return {
    ok: true,
    serial: targetSerial,
    transport,
    timeout: transport === 'wifi' ? 5200 : 3500
  };
}

function splitTelemetrySection(text, tag, nextTag) {
  const startMarker = `===START_${tag}===`;
  const startIdx = text.indexOf(startMarker);
  if (startIdx === -1) return '';
  const from = startIdx + startMarker.length;
  if (!nextTag) return text.slice(from).trim();
  const endMarker = `===START_${nextTag}===`;
  const endIdx = text.indexOf(endMarker, from);
  return (endIdx === -1 ? text.slice(from) : text.slice(from, endIdx)).trim();
}

function formatAndroidAppLabel(pkgName) {
  const clean = String(pkgName || '').trim();
  if (!clean) return 'Idle / Unknown';
  if (KNOWN_APP_LABELS[clean]) return KNOWN_APP_LABELS[clean];
  const parts = clean.split('.').filter(Boolean);
  let tail = parts[parts.length - 1] || clean;
  for (let i = parts.length - 1; i >= 0; i--) {
    const seg = parts[i].toLowerCase();
    if (!GENERIC_PKG_TAILS.has(seg) && (i === 0 || !GENERIC_PKG_HEADS.has(seg))) {
      tail = parts[i];
      break;
    }
  }
  const spaced = tail
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!spaced) return clean;
  return spaced
    .split(/\s+/)
    .map((w) => APP_ACRONYM_MAP[w.toLowerCase()] || (w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

function parseThermalHalBlock(thermText) {
  if (!thermText) return { statusCode: null, statusLabel: 'Unknown', skinTempC: null, cpuTempC: null, halBattTempC: null };
  const statusMatch = thermText.match(/Thermal Status:\s*(\d+)/i);
  const statusCode = statusMatch ? parseInt(statusMatch[1], 10) : null;
  const statusLabel = Number.isFinite(statusCode)
    ? (TELEMETRY_THERMAL_LABELS[statusCode] || `Level ${statusCode}`)
    : 'Unknown';

  // Prefer live HAL readings over stale Cached temperatures whenever available
  const halMarker = 'Current temperatures from HAL:';
  const halIdx = thermText.indexOf(halMarker);
  const scopeText = halIdx !== -1 ? thermText.slice(halIdx + halMarker.length) : thermText;
  const endIdx = scopeText.search(/\n(?:Current cooling devices|Temperature static thresholds|HAL connection)/i);
  const slice = endIdx !== -1 ? scopeText.slice(0, endIdx) : scopeText;

  let skinTempC = null;
  let cpuTempC = null;
  let halBattTempC = null;

  const lineRegex = /Temperature\{mValue=([-.\d]+),\s*mType=(-?\d+),\s*mName=([^,}]+)/g;
  let match;
  while ((match = lineRegex.exec(slice)) !== null) {
    const val = parseFloat(match[1]);
    const type = parseInt(match[2], 10);
    const name = String(match[3] || '').trim();
    if (!Number.isFinite(val) || val <= 0 || val > 120) continue;
    if ((type === 3 || /virtual-skin|skin_therm/i.test(name)) && skinTempC === null) {
      skinTempC = Number(val.toFixed(1));
    } else if ((type === 0 || /^(cpu|soc|ap|tsens)/i.test(name)) && cpuTempC === null) {
      cpuTempC = Number(val.toFixed(1));
    } else if ((type === 2 || /^battery$/i.test(name)) && halBattTempC === null) {
      halBattTempC = Number(val.toFixed(1));
    }
  }

  return { statusCode, statusLabel, skinTempC, cpuTempC, halBattTempC };
}

function parseForegroundActivity(focusText, winText) {
  const combined = `${focusText || ''}\n${winText || ''}`;
  const recMatch = combined.match(/(?:topResumedActivity|mResumedActivity|ResumedActivity|mCurrentFocus|mFocusedApp)[^\r\n]*?\b([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\/([^\s}]+)/);
  if (!recMatch) {
    const pkgOnly = combined.match(/\bu0\s+([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\b/);
    if (!pkgOnly) return { packageName: null, activityName: null, appLabel: 'Home / Screen' };
    return {
      packageName: pkgOnly[1],
      activityName: null,
      appLabel: formatAndroidAppLabel(pkgOnly[1])
    };
  }
  const packageName = recMatch[1];
  const rawAct = recMatch[2];
  const shortAct = rawAct.startsWith('.') ? rawAct.slice(1) : rawAct.split('.').pop();
  return {
    packageName,
    activityName: shortAct || null,
    appLabel: formatAndroidAppLabel(packageName)
  };
}

/**
 * Sample live battery power draw (W/mA), thermals, RAM allocation, and foreground app
 * in one low-overhead batched `adb shell` call targeting the active mirror transport.
 */
export async function getMirrorTelemetry() {
  const startedAt = Date.now();
  const adb = getAdbPath();
  try {
    const target = await resolveActiveMirrorTarget('Connect an authorized ADB phone to sample live telemetry.');
    if (!target.ok) {
      return { connected: false, error: target.error };
    }
    const targetSerial = target.serial;
    const transport = target.transport;

    const shellScript = [
      'echo ===START_BATT===',
      'dumpsys battery 2>/dev/null',
      'echo ===START_SYS===',
      'cat /sys/class/power_supply/battery/current_now /sys/class/power_supply/bms/current_now /sys/class/power_supply/battery/batt_current_ua_now 2>/dev/null | head -n 1',
      'echo ===START_VOLT===',
      'cat /sys/class/power_supply/battery/voltage_now /sys/class/power_supply/bms/voltage_now /sys/class/power_supply/battery/batt_vol 2>/dev/null | head -n 1',
      'echo ===START_MEM===',
      'head -n 5 /proc/meminfo 2>/dev/null',
      'echo ===START_THERM===',
      'dumpsys thermalservice 2>/dev/null | head -n 75',
      'echo ===START_FOCUS===',
      'dumpsys activity activities 2>/dev/null | grep -m2 -E "topResumedActivity=|mResumedActivity=|ResumedActivity:" || true',
      'echo ===START_WIN===',
      'dumpsys window displays 2>/dev/null | grep -m2 -E "mCurrentFocus=|mFocusedApp=" || true'
    ].join('; ');

    const { stdout } = await execFilePromise(adb, ['-s', targetSerial, 'shell', shellScript], {
      timeout: transport === 'wifi' ? 5200 : 3500,
      maxBuffer: 256 * 1024,
      windowsHide: true
    });

    const raw = String(stdout || '');
    const battText = splitTelemetrySection(raw, 'BATT', 'SYS');
    const sysText = splitTelemetrySection(raw, 'SYS', 'VOLT');
    const voltText = splitTelemetrySection(raw, 'VOLT', 'MEM');
    const memText = splitTelemetrySection(raw, 'MEM', 'THERM');
    const thermText = splitTelemetrySection(raw, 'THERM', 'FOCUS');
    const focusText = splitTelemetrySection(raw, 'FOCUS', 'WIN');
    const winText = splitTelemetrySection(raw, 'WIN', null);

    const getBattVal = (key) => {
      const m = battText.match(new RegExp(`^\\s*${key}:\\s*(.+)$`, 'mi'));
      return m ? m[1].trim() : null;
    };

    const level = parseInt(getBattVal('level'), 10);
    const scale = parseInt(getBattVal('scale') || '100', 10) || 100;
    const statusCode = parseInt(getBattVal('status'), 10);
    const rawBattTemp = parseInt(getBattVal('temperature'), 10);
    const battDumpVolt = parseInt(getBattVal('voltage'), 10);
    const maxChgUa = parseInt(getBattVal('Max charging current'), 10);

    const isAc = getBattVal('AC powered') === 'true';
    const isUsb = getBattVal('USB powered') === 'true';
    const isWl = getBattVal('Wireless powered') === 'true';
    const powerSource = isAc ? 'AC Fast' : isWl ? 'Wireless' : isUsb ? 'USB' : 'Battery';

    const rawSysVolt = parseInt(voltText.split(/\r?\n/)[0] || '', 10);
    let voltageMv = null;
    if (Number.isFinite(rawSysVolt) && rawSysVolt > 0) {
      voltageMv = rawSysVolt > 100000 ? Math.round(rawSysVolt / 1000) : rawSysVolt;
    } else if (Number.isFinite(battDumpVolt) && battDumpVolt > 0) {
      voltageMv = battDumpVolt > 10000 ? Math.round(battDumpVolt / 1000) : battDumpVolt;
    }

    const rawCurr = parseInt(sysText.split(/\r?\n/)[0] || '', 10);
    let signedCurrentMa = null;
    let powerWatts = null;
    if (Number.isFinite(rawCurr) && rawCurr !== 0) {
      const deviceUsesMicroAmps = Math.abs(rawCurr) >= 15000 || (Number.isFinite(maxChgUa) && maxChgUa >= 50000);
      const absMa = deviceUsesMicroAmps ? Math.abs(rawCurr) / 1000 : Math.abs(rawCurr);
      const sign = statusCode === 2 ? 1 : statusCode === 3 ? -1 : (rawCurr >= 0 ? 1 : -1);
      signedCurrentMa = Math.round(absMa) * sign;
      if (voltageMv && voltageMv > 0) {
        const wattsAbs = (absMa / 1000) * (voltageMv / 1000);
        powerWatts = Number((wattsAbs * sign).toFixed(1));
      }
    }

    const thermal = parseThermalHalBlock(thermText);
    const battTempC = Number.isFinite(rawBattTemp) && rawBattTemp > -200 && rawBattTemp < 950
      ? Number((rawBattTemp / 10).toFixed(1))
      : thermal.halBattTempC;

    const parseMemKb = (label) => {
      const m = memText.match(new RegExp(`${label}:\\s*(\\d+)`, 'i'));
      return m ? parseInt(m[1], 10) : null;
    };
    const memTotalKb = parseMemKb('MemTotal');
    const memAvailKb = parseMemKb('MemAvailable') ?? parseMemKb('MemFree');
    const memUsedKb = memTotalKb && memAvailKb !== null ? Math.max(0, memTotalKb - memAvailKb) : null;
    const toGb = (kb) => (Number.isFinite(kb) && kb > 0 ? Number((kb / (1024 * 1024)).toFixed(1)) : null);

    const foreground = parseForegroundActivity(focusText, winText);

    return {
      connected: true,
      serial: targetSerial,
      transport,
      timestamp: Date.now(),
      probeMs: Date.now() - startedAt,
      battery: {
        level: Number.isFinite(level) ? Math.min(100, Math.max(0, Math.round((level / scale) * 100))) : null,
        status: TELEMETRY_BATTERY_STATUS[statusCode] || 'Unknown',
        statusCode: Number.isFinite(statusCode) ? statusCode : null,
        powerSource,
        tempC: battTempC,
        voltageMv,
        currentMa: signedCurrentMa,
        watts: powerWatts
      },
      thermal: {
        statusCode: thermal.statusCode,
        statusLabel: thermal.statusLabel,
        skinTempC: thermal.skinTempC,
        cpuTempC: thermal.cpuTempC
      },
      ram: {
        totalGb: toGb(memTotalKb),
        usedGb: toGb(memUsedKb),
        freeGb: toGb(memAvailKb),
        percent: memTotalKb && memUsedKb !== null ? Math.round((memUsedKb / memTotalKb) * 100) : null
      },
      foreground
    };
  } catch (err) {
    return {
      connected: false,
      error: formatFriendlyMirrorError(err, false)
    };
  }
}

let cachedCameraProbe = null;

function parseScrcpyCameraList(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  const cameras = [];
  let current = null;
  let inHighSpeedBlock = false;

  for (const rawLine of lines) {
    const camMatch = rawLine.match(/--camera-id=(\d+)\s+\(([^)]+)\)/);
    if (camMatch) {
      const id = camMatch[1];
      const meta = camMatch[2];
      const facingMatch = meta.match(/\b(front|back|external)\b/i);
      const maxResMatch = meta.match(/\b(\d{3,4})x(\d{3,4})\b/);
      const fpsMatch = meta.match(/fps=\{([^}]+)\}/i);
      const fpsList = fpsMatch
        ? fpsMatch[1].split(',').map((n) => parseInt(n.trim(), 10)).filter((n) => Number.isFinite(n) && n > 0)
        : [30];
      current = {
        id,
        facing: facingMatch ? facingMatch[1].toLowerCase() : 'back',
        maxResolution: maxResMatch ? `${maxResMatch[1]}x${maxResMatch[2]}` : null,
        maxWidth: maxResMatch ? parseInt(maxResMatch[1], 10) : 0,
        maxHeight: maxResMatch ? parseInt(maxResMatch[2], 10) : 0,
        fps: fpsList.length > 0 ? fpsList : [30],
        sizes: []
      };
      cameras.push(current);
      inHighSpeedBlock = false;
      continue;
    }

    if (!current) continue;
    if (/High speed capture/i.test(rawLine)) {
      inHighSpeedBlock = true;
      continue;
    }
    if (inHighSpeedBlock) continue;

    const sizeMatch = rawLine.match(/^\s*-\s+(\d{3,4}x\d{3,4})\s*$/);
    if (sizeMatch && !current.sizes.includes(sizeMatch[1])) {
      current.sizes.push(sizeMatch[1]);
    }
  }

  return cameras;
}

/**
 * Query Android 12+ physical cameras (facing, max sensor size, supported FPS & resolutions) via scrcpy-server.
 */
export async function listPhoneCameras(options = {}) {
  const force = Boolean(options.force);
  const assets = resolveScrcpyAssets();
  if (!assets?.serverPath) {
    return {
      success: false,
      supported: false,
      cameras: [],
      error: 'scrcpy-server binary is missing. Check for scrcpy updates in Mirror or Webcam Settings.'
    };
  }

  const adb = getAdbPath();
  const adbCheck = await queryAuthorizedAdbDevice({
    allowReconnect: true,
    preferredMode: options.transport || null,
    serialOverride: activeSession?.serial || null
  }).catch((err) => ({ ok: false, reason: formatFriendlyMirrorError(err) }));

  if (!adbCheck.ok || !adbCheck.serial) {
    return {
      success: false,
      supported: false,
      cameras: [],
      error: adbCheck.reason || 'Connect an authorized Android 12+ phone via USB or Wi-Fi ADB.'
    };
  }

  const serial = adbCheck.serial;
  const transport = adbCheck.transport || (isWirelessSerial(serial) ? 'wifi' : 'usb');
  if (!force && cachedCameraProbe && cachedCameraProbe.serial === serial && cachedCameraProbe.cameras.length > 0) {
    return {
      success: true,
      supported: true,
      cached: true,
      serial,
      transport,
      androidSdk: cachedCameraProbe.androidSdk,
      cameras: cachedCameraProbe.cameras
    };
  }

  try {
    const isWifi = transport === 'wifi';
    const { stdout: sdkOut } = await execFilePromise(
      adb,
      ['-s', serial, 'shell', 'getprop ro.build.version.sdk'],
      { timeout: isWifi ? 4200 : 2200, windowsHide: true }
    );
    const parsedSdk = parseInt(String(sdkOut || '').trim(), 10);
    const androidSdk = Number.isFinite(parsedSdk) && parsedSdk > 0 ? parsedSdk : null;
    if (androidSdk !== null && androidSdk < 31) {
      return {
        success: true,
        supported: false,
        serial,
        transport,
        androidSdk,
        cameras: [],
        error: `Phone Webcam requires Android 12+ (detected API ${androidSdk}).`
      };
    }

    await pushScrcpyServerWithRecovery(adb, serial, assets.serverPath, null);
    const serverVersion = readLocalScrcpyVersion(assets.dir);
    const shellCmd = `CLASSPATH=/data/local/tmp/scrcpy-server.jar app_process / com.genymobile.scrcpy.Server ${serverVersion} list_camera_sizes=true cleanup=false 2>&1`;
    const { stdout } = await execFilePromise(adb, ['-s', serial, 'shell', shellCmd], {
      timeout: isWifi ? 9000 : 6500,
      maxBuffer: 256 * 1024,
      windowsHide: true
    });

    const cameras = parseScrcpyCameraList(stdout);
    if (cameras.length > 0) {
      cachedCameraProbe = { serial, androidSdk, cameras, ts: Date.now() };
    }
    return {
      success: true,
      supported: cameras.length > 0,
      serial,
      transport,
      androidSdk,
      cameras
    };
  } catch (err) {
    return {
      success: false,
      supported: false,
      serial,
      transport,
      cameras: [],
      error: formatFriendlyMirrorError(err, transport === 'wifi')
    };
  }
}

async function queryRegInprocServerPath(regKeyPath, viewFlag = null) {
  try {
    const args = ['query', regKeyPath, '/ve'];
    if (viewFlag) args.push('/reg:' + viewFlag);
    const { stdout } = await execFilePromise('reg.exe', args, { timeout: 2200, windowsHide: true });
    const match = String(stdout || '').match(/REG_SZ\s+(.+)\s*$/mi);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

function stageVirtualCamBinary(srcPath, destDir, fileName) {
  if (!srcPath || !fs.existsSync(srcPath)) return null;
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }
  const destPath = path.join(destDir, fileName);

  // Best-effort cleanup of stale renamed backups from prior locked upgrades
  try {
    for (const entry of fs.readdirSync(destDir)) {
      if (entry.startsWith(`${fileName}.old.`)) {
        try { fs.unlinkSync(path.join(destDir, entry)); } catch {}
      }
    }
  } catch {}

  try {
    const srcStat = fs.statSync(srcPath);
    if (fs.existsSync(destPath)) {
      const dstStat = fs.statSync(destPath);
      if (dstStat.size === srcStat.size && Math.abs(dstStat.mtimeMs - srcStat.mtimeMs) < 1500) {
        return destPath;
      }
    }
  } catch {}

  try {
    fs.copyFileSync(srcPath, destPath);
    return destPath;
  } catch {
    // If Chrome/Zoom has the existing DLL mapped, rename it aside (allowed on Windows) and place updated DLL cleanly
    try {
      if (fs.existsSync(destPath)) {
        fs.renameSync(destPath, path.join(destDir, `${fileName}.old.${Date.now()}`));
      }
      fs.copyFileSync(srcPath, destPath);
      return destPath;
    } catch {
      return fs.existsSync(destPath) ? destPath : null;
    }
  }
}

function isWindows11OrNewer() {
  try {
    const parts = os.release().split('.');
    const build = parseInt(parts[2] || '0', 10);
    return Number.isFinite(build) && build >= 22000;
  } catch {
    return false;
  }
}

function resolveVirtualCamInstallDir() {
  try {
    if (!fs.existsSync(VIRTUALCAM_PROGRAMDATA_DIR)) {
      fs.mkdirSync(VIRTUALCAM_PROGRAMDATA_DIR, { recursive: true });
    }
    const probeFile = path.join(VIRTUALCAM_PROGRAMDATA_DIR, `.write-test-${process.pid}`);
    fs.writeFileSync(probeFile, '');
    fs.unlinkSync(probeFile);
    return VIRTUALCAM_PROGRAMDATA_DIR;
  } catch {
    return VIRTUALCAM_LEGACY_DIR;
  }
}

async function grantVirtualCamDirectoryAcls(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  const grants = [
    '*S-1-5-32-545:(OI)(CI)(RX)', // BUILTIN\Users
    '*S-1-15-2-1:(OI)(CI)(RX)',   // ALL APPLICATION PACKAGES (WhatsApp / Store / Chrome sandbox)
    '*S-1-15-2-2:(OI)(CI)(RX)',   // ALL RESTRICTED APPLICATION PACKAGES (Chrome LPAC)
    '*S-1-5-19:(OI)(CI)(RX)'      // NT AUTHORITY\LOCAL SERVICE (Windows 11 FrameServer)
  ];
  try {
    const args = [dirPath];
    for (const g of grants) args.push('/grant', g);
    await execFilePromise('icacls.exe', args, { timeout: 4000, windowsHide: true });
  } catch {
    for (const g of grants) {
      await execFilePromise('icacls.exe', [dirPath, '/grant', g], { timeout: 2500, windowsHide: true }).catch(() => {});
    }
  }
}

export async function getVirtualCamStatus() {
  const assets = resolveVirtualCamAssets();
  const binariesReady = Boolean(assets?.dll64Path && assets?.hostExePath);

  const [hklmPath, hkcuPath, wow64Path, mfHklmPath, mfHkcuPath] = await Promise.all([
    queryRegInprocServerPath(`HKLM\\SOFTWARE\\Classes\\CLSID\\${VIRTUALCAM_CLSID}\\InprocServer32`, '64'),
    queryRegInprocServerPath(`HKCU\\Software\\Classes\\CLSID\\${VIRTUALCAM_CLSID}\\InprocServer32`, '64'),
    queryRegInprocServerPath(`HKLM\\SOFTWARE\\Classes\\WOW6432Node\\CLSID\\${VIRTUALCAM_CLSID}\\InprocServer32`, '32'),
    queryRegInprocServerPath(`HKLM\\SOFTWARE\\Classes\\CLSID\\${VIRTUALCAM_MF_CLSID}\\InprocServer32`, '64'),
    queryRegInprocServerPath(`HKCU\\Software\\Classes\\CLSID\\${VIRTUALCAM_MF_CLSID}\\InprocServer32`, '64')
  ]);

  const installedPath = hklmPath || hkcuPath || null;
  const pathExists = Boolean(installedPath && fs.existsSync(installedPath));
  const systemRegistered = Boolean(hklmPath && pathExists);
  const userRegistered = Boolean(hkcuPath && pathExists);
  const mfSystemRegistered = Boolean(mfHklmPath && fs.existsSync(mfHklmPath));
  const mfUserRegistered = Boolean(mfHkcuPath && fs.existsSync(mfHkcuPath));
  const win11 = isWindows11OrNewer();
  const admin = isUserAdmin();

  let needsUpdate = false;
  if (binariesReady && pathExists && installedPath) {
    try {
      const srcSz = fs.statSync(assets.dll64Path).size;
      const dstSz = fs.statSync(installedPath).size;
      needsUpdate = srcSz !== dstSz;
    } catch {}

    if (!needsUpdate) {
      const preferredDir = path.normalize(resolveVirtualCamInstallDir()).toLowerCase();
      const actualDir = path.normalize(path.dirname(installedPath)).toLowerCase();
      if (actualDir !== preferredDir) {
        needsUpdate = true;
      }
    }

    if (!needsUpdate && admin && win11 && !mfSystemRegistered) {
      needsUpdate = true;
    }
  }

  return {
    binariesReady,
    installed: systemRegistered || userRegistered,
    scope: systemRegistered ? 'system' : (userRegistered ? 'user' : 'none'),
    systemRegistered,
    userRegistered,
    system32Registered: Boolean(wow64Path && fs.existsSync(wow64Path)),
    mfReady: mfSystemRegistered,
    mfUserRegistered,
    win11MfSupported: win11,
    isAdmin: admin,
    installedPath,
    needsUpdate,
    deviceName: mfSystemRegistered && win11 ? 'DriverHub PhoneWebcam (Win11)' : 'DriverHub PhoneWebcam',
    streamingToVirtualCam: Boolean(activeSession?.camHostProc && !activeSession.camHostProc.killed)
  };
}

export async function installVirtualCamDriver() {
  const assets = resolveVirtualCamAssets();
  if (!assets?.dll64Path || !assets?.hostExePath) {
    return {
      success: false,
      error: 'Virtual Camera native files are missing from Driver Hub installation.'
    };
  }

  const installDir = resolveVirtualCamInstallDir();
  const staged64 = stageVirtualCamBinary(assets.dll64Path, installDir, 'DriverHubVirtualCam64.dll');
  if (!staged64) {
    return { success: false, error: `Could not stage DriverHubVirtualCam64.dll into ${installDir}.` };
  }
  const staged32 = assets.dll32Path
    ? stageVirtualCamBinary(assets.dll32Path, installDir, 'DriverHubVirtualCam32.dll')
    : null;

  await grantVirtualCamDirectoryAcls(installDir);

  try {
    // Runs DllRegisterServer: registers system-wide HKLM (DirectShow + Win11 MF FrameServer, removing HKCU dupes) if Admin, or cleanly HKCU if non-Admin
    await execFilePromise('regsvr32.exe', ['/s', staged64], { timeout: 8000, windowsHide: true });
    if (staged32) {
      const sysWowRegsvr = path.join(process.env.SystemRoot || 'C:\\Windows', 'SysWOW64', 'regsvr32.exe');
      if (fs.existsSync(sysWowRegsvr)) {
        await execFilePromise(sysWowRegsvr, ['/s', staged32], { timeout: 8000, windowsHide: true }).catch(() => {});
      }
    }

    if (path.normalize(installDir).toLowerCase() !== path.normalize(VIRTUALCAM_LEGACY_DIR).toLowerCase()) {
      for (const oldName of ['DriverHubVirtualCam64.dll', 'DriverHubVirtualCam32.dll']) {
        try {
          const legacyFile = path.join(VIRTUALCAM_LEGACY_DIR, oldName);
          if (fs.existsSync(legacyFile)) fs.unlinkSync(legacyFile);
        } catch {}
      }
    }

    const status = await getVirtualCamStatus();
    if (!status.installed) {
      return {
        success: false,
        ...status,
        error: 'COM registration did not persist in Windows registry.'
      };
    }
    const modeNote = status.mfReady ? 'System HKLM + Win11 FrameServer' : (status.scope === 'system' ? 'System HKLM' : 'User HKCU');
    appendLog(`Registered "${status.deviceName}" (${modeNote}).`);
    return { success: true, ...status };
  } catch (err) {
    const status = await getVirtualCamStatus();
    return {
      success: false,
      ...status,
      error: err?.stderr?.trim() || err?.message || 'Could not register Virtual Camera DLL.'
    };
  }
}

export async function uninstallVirtualCamDriver() {
  const status = await getVirtualCamStatus();
  const sysWowRegsvr = path.join(process.env.SystemRoot || 'C:\\Windows', 'SysWOW64', 'regsvr32.exe');

  const candidate64 = Array.from(new Set([
    path.join(VIRTUALCAM_PROGRAMDATA_DIR, 'DriverHubVirtualCam64.dll'),
    path.join(VIRTUALCAM_LEGACY_DIR, 'DriverHubVirtualCam64.dll'),
    status.installedPath
  ].filter(Boolean)));

  for (const dll64 of candidate64) {
    if (fs.existsSync(dll64)) {
      await execFilePromise('regsvr32.exe', ['/u', '/s', dll64], { timeout: 6000, windowsHide: true }).catch(() => {});
    }
  }

  if (fs.existsSync(sysWowRegsvr)) {
    for (const dir of [VIRTUALCAM_PROGRAMDATA_DIR, VIRTUALCAM_LEGACY_DIR]) {
      const dll32 = path.join(dir, 'DriverHubVirtualCam32.dll');
      if (fs.existsSync(dll32)) {
        await execFilePromise(sysWowRegsvr, ['/u', '/s', dll32], { timeout: 6000, windowsHide: true }).catch(() => {});
      }
    }
  }

  // Fallback cleanup if DLL was deleted manually before unregistering
  for (const key of [
    `HKCU\\Software\\Classes\\CLSID\\${VIRTUALCAM_CLSID}`,
    `HKCU\\Software\\Classes\\CLSID\\${VIRTUALCAM_MF_CLSID}`,
    `HKCU\\Software\\Classes\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\${VIRTUALCAM_CLSID}`,
    `HKLM\\SOFTWARE\\Classes\\CLSID\\${VIRTUALCAM_CLSID}`,
    `HKLM\\SOFTWARE\\Classes\\CLSID\\${VIRTUALCAM_MF_CLSID}`,
    `HKLM\\SOFTWARE\\Classes\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\${VIRTUALCAM_CLSID}`,
    `HKLM\\SOFTWARE\\Classes\\WOW6432Node\\CLSID\\${VIRTUALCAM_CLSID}`,
    `HKLM\\SOFTWARE\\Classes\\WOW6432Node\\CLSID\\${VIRTUALCAM_MF_CLSID}`,
    `HKLM\\SOFTWARE\\Classes\\WOW6432Node\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\${VIRTUALCAM_CLSID}`
  ]) {
    await execFilePromise('reg.exe', ['delete', key, '/f'], { timeout: 2500, windowsHide: true }).catch(() => {});
  }

  for (const dir of [VIRTUALCAM_PROGRAMDATA_DIR, VIRTUALCAM_LEGACY_DIR]) {
    for (const fileName of ['DriverHubVirtualCam64.dll', 'DriverHubVirtualCam32.dll']) {
      try {
        const f = path.join(dir, fileName);
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {}
    }
  }

  const nextStatus = await getVirtualCamStatus();
  appendLog('Removed DriverHub PhoneWebcam Virtual Camera registration.');
  return { success: !nextStatus.installed, ...nextStatus };
}

export function setWebcamMirrorFlip(enabled) {
  const next = Boolean(enabled);
  if (mirrorSessionInfo.options) {
    mirrorSessionInfo.options.mirrorFlip = next;
  }
  if (activeSession && !activeSession.aborted) {
    activeSession.camHostMirrorFlip = next;
    if (activeSession.camHostProc) {
      writeCamHostPacket(activeSession.camHostProc, VIRTUALCAM_FLAG_HB | (next ? VIRTUALCAM_FLAG_FLIP : 0), 0, null);
    }
  }
  return { success: true, mirrorFlip: next };
}

export function setWebcamSleepGuard(enabled) {
  const next = Boolean(enabled);
  if (mirrorSessionInfo.options) {
    mirrorSessionInfo.options.stopOnPhoneSleep = next;
  }
  if (activeSession && !activeSession.aborted && activeSession.sourceMode === 'camera') {
    activeSession.stopOnPhoneSleep = next;
  }
  return { success: true, stopOnPhoneSleep: next };
}
