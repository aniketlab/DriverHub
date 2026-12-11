import { execFile } from 'child_process';
import util from 'util';
import net from 'net';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import { resolveDevice } from '../data/deviceDatabase.js';
import { logMirrorDiag } from './mirrorLogger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execFilePromise = util.promisify(execFile);

function stripExeQuotes(exeCmd) {
  return String(exeCmd || '').replace(/^"|"$/g, '').trim();
}

const SCRIPT_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'scripts');
const stagedScriptPath = path.join(SCRIPT_DIR, 'detectDevices.ps1');
const CONFIG_PATH = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'config.json');

let scriptSynced = false;
function getScriptPath() {
  if (scriptSynced && fs.existsSync(stagedScriptPath)) {
    return stagedScriptPath;
  }

  const bundled = path.join(__dirname, 'detectDevices.ps1');
  try {
    if (!fs.existsSync(SCRIPT_DIR)) fs.mkdirSync(SCRIPT_DIR, { recursive: true });
    if (fs.existsSync(bundled)) {
      fs.copyFileSync(bundled, stagedScriptPath);
      scriptSynced = true;
      return stagedScriptPath;
    }
  } catch {}

  if (fs.existsSync(stagedScriptPath)) {
    scriptSynced = true;
    return stagedScriptPath;
  }

  if (process.resourcesPath) {
    const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'services', 'detectDevices.ps1');
    if (fs.existsSync(unpacked)) {
      try { 
        fs.copyFileSync(unpacked, stagedScriptPath); 
        scriptSynced = true;
        return stagedScriptPath; 
      } catch {}
      return unpacked;
    }
  }
  return bundled;
}

let inFlightCheckPromise = null;
let adbStartPromise = null;
let onAdbDaemonWokeCallback = null;
let isMirrorActive = false;
let lastKnownPhysicalDevice = null;
let lastLoggedAdbKey = '';
let cachedAdbExe = null;

function logAdbTransition(key, message, meta = null) {
  if (lastLoggedAdbKey === key) return;
  lastLoggedAdbKey = key;
  logMirrorDiag('ADB_MON', message, meta);
}
let cachedAdbExeAt = 0;
let cachedFastbootExe = null;
let cachedFastbootExeAt = 0;

export function setOnAdbDaemonWoke(callback) {
  onAdbDaemonWokeCallback = typeof callback === 'function' ? callback : null;
}

export function setMonitorMirrorActive(active) {
  const next = Boolean(active);
  if (isMirrorActive !== next) {
    logMirrorDiag('ADB_MON', `mirrorActive=${next}`);
  }
  isMirrorActive = next;
}

function triggerBackgroundAdbWake() {
  if (adbStartPromise) return adbStartPromise;
  logMirrorDiag('ADB_MON', 'triggerBackgroundAdbWake start-server');
  adbStartPromise = (async () => {
    try {
      const adbExe = stripExeQuotes(getAdbExecutable()) || 'adb';
      await execFilePromise(adbExe, ['start-server'], { timeout: 14000, windowsHide: true });
      const alive = await isAdbServerRunning(5037);
      logMirrorDiag('ADB_MON', `triggerBackgroundAdbWake finished`, { alive });
      return alive;
    } catch (err) {
      logMirrorDiag('ADB_MON', `triggerBackgroundAdbWake error: ${err?.message || err}`);
      return false;
    } finally {
      adbStartPromise = null;
      if (onAdbDaemonWokeCallback) {
        setTimeout(() => {
          try { onAdbDaemonWokeCallback(); } catch {}
        }, 120);
      }
    }
  })();
  return adbStartPromise;
}

// Caches to avoid hammering USB sockets & adbd on device
const fastbootCache = new Map(); // serial -> { product, manufacturer, unlocked, isUserspace }
const adbStaticCache = new Map(); // serial -> { androidVersion, bootloaderState }
const adbDynamicCache = new Map(); // serial -> { batteryInfo, storageInfo, lastChecked }
const adbShellCooldown = new Map(); // serial -> timestamp until next shell probe after timeout
const adbShellFailCount = new Map(); // serial -> consecutive shell timeout count for exponential backoff

function getConfiguredPlatformToolsDir() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      if (cfg?.platformToolsPath && fs.existsSync(cfg.platformToolsPath)) {
        return cfg.platformToolsPath;
      }
    }
  } catch {}
  return null;
}

function isAdbServerRunning(port = 5037) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(350);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.connect(port, '127.0.0.1');
  });
}

// Dynamically discover candidate ADB executable paths (consistent with platformToolsService to prevent server-killing conflicts)
function getAdbExecutable() {
  const now = Date.now();
  if (cachedAdbExe && now - cachedAdbExeAt < 15000) {
    return cachedAdbExe;
  }

  const customDir = getConfiguredPlatformToolsDir();
  const candidates = [
    customDir ? path.join(customDir, 'adb.exe') : null,
    path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'platform-tools', 'adb.exe'),
    path.join(__dirname, '..', 'bin', 'platform-tools', 'adb.exe'),
    'C:\\platform-tools-latest-windows\\adb.exe',
    path.join(os.homedir(), 'Downloads', 'platform-tools', 'adb.exe'),
    path.join(os.homedir(), 'Downloads', 'Programs', 'POCO M7 Plus', 'platform-tools', 'adb.exe'),
  ].filter(Boolean);

  if (process.resourcesPath) {
    candidates.splice(
      3,
      0,
      path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'bin', 'platform-tools', 'adb.exe'),
      path.join(process.resourcesPath, 'electron', 'bin', 'platform-tools', 'adb.exe')
    );
  }

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      cachedAdbExe = `"${c}"`;
      cachedAdbExeAt = now;
      return cachedAdbExe;
    }
  }
  cachedAdbExe = 'adb';
  cachedAdbExeAt = now;
  return 'adb';
}

function getFastbootExecutable() {
  const now = Date.now();
  if (cachedFastbootExe && now - cachedFastbootExeAt < 15000) {
    return cachedFastbootExe;
  }

  const customDir = getConfiguredPlatformToolsDir();
  const candidates = [
    customDir ? path.join(customDir, 'fastboot.exe') : null,
    path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'platform-tools', 'fastboot.exe'),
    path.join(__dirname, '..', 'bin', 'platform-tools', 'fastboot.exe'),
    'C:\\platform-tools-latest-windows\\fastboot.exe',
    path.join(os.homedir(), 'Downloads', 'platform-tools', 'fastboot.exe'),
    path.join(os.homedir(), 'Downloads', 'Programs', 'POCO M7 Plus', 'platform-tools', 'fastboot.exe'),
  ].filter(Boolean);

  if (process.resourcesPath) {
    candidates.splice(
      3,
      0,
      path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'bin', 'platform-tools', 'fastboot.exe'),
      path.join(process.resourcesPath, 'electron', 'bin', 'platform-tools', 'fastboot.exe')
    );
  }

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      cachedFastbootExe = `"${c}"`;
      cachedFastbootExeAt = now;
      return cachedFastbootExe;
    }
  }
  cachedFastbootExe = 'fastboot';
  cachedFastbootExeAt = now;
  return 'fastboot';
}

// Direct fastboot query (< 50ms)
async function checkFastbootDirect() {
  try {
    const fbExe = stripExeQuotes(getFastbootExecutable()) || 'fastboot';
    const { stdout, stderr } = await execFilePromise(fbExe, ['devices'], { timeout: 1100 });
    const output = ((stdout || '') + (stderr || '')).trim();
    if (!output) return null;

    const lines = output.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(/\s+/);
      if (parts.length >= 2 && parts[1].toLowerCase().includes('fastboot')) {
        const serial = parts[0];

        let product = null;
        let unlocked = null;
        let isUserspace = false;
        let manufacturer = null;

        if (fastbootCache.has(serial)) {
          const cached = fastbootCache.get(serial);
          product = cached.product;
          unlocked = cached.unlocked;
          isUserspace = cached.isUserspace;
          manufacturer = cached.manufacturer;
        } else {
          const queryVar = async (name) => {
            try {
              const { stdout: o, stderr: e } = await execFilePromise(fbExe, ['-s', serial, 'getvar', name], { timeout: 900 });
              return (o || '') + '\n' + (e || '');
            } catch (err) {
              return (err?.stdout || '') + '\n' + (err?.stderr || '');
            }
          };

          const [pOut, mOut, uOut, sOut] = await Promise.all([
            queryVar('product'),
            queryVar('manufacturer'),
            queryVar('unlocked'),
            queryVar('is-userspace')
          ]);

          const pm = pOut.match(/product:\s*([^\r\n]+)/i);
          if (pm) product = pm[1].trim();

          const mm = mOut.match(/manufacturer:\s*([^\r\n]+)/i);
          if (mm) manufacturer = mm[1].trim();

          const um = uOut.match(/unlocked:\s*([^\r\n]+)/i);
          if (um) {
            const v = um[1].trim().toLowerCase();
            unlocked = (v === 'yes' || v === 'true' || v === '1') ? 'Unlocked 🟢' : 'Locked 🔒';
          }

          if (sOut.includes('yes')) isUserspace = true;

          fastbootCache.set(serial, { product, unlocked, isUserspace, manufacturer });
        }

        let resolved = null;
        if (product) {
          resolved = resolveDevice(product, manufacturer);
        }

        // Strict physical serial comparison:
        const isSamePhysicalSerial = Boolean(
          lastKnownPhysicalDevice &&
          lastKnownPhysicalDevice.serial &&
          serial &&
          lastKnownPhysicalDevice.serial.trim().toLowerCase() === serial.trim().toLowerCase()
        );

        if (lastKnownPhysicalDevice && !isSamePhysicalSerial) {
          lastKnownPhysicalDevice = null;
        }

        if ((!resolved || resolved.model.includes('Device') || resolved.brand === 'Google') && isSamePhysicalSerial) {
          resolved = {
            brand: lastKnownPhysicalDevice.brand,
            model: lastKnownPhysicalDevice.model
          };
        } else if (!resolved) {
          resolved = { brand: manufacturer || 'Android', model: product ? `${product} (Bootloader)` : 'Android Bootloader Device' };
        }

        const storageDisplay = isSamePhysicalSerial && lastKnownPhysicalDevice?.storage
          ? (lastKnownPhysicalDevice.storage.total ? `${lastKnownPhysicalDevice.storage.total} (Protected)` : lastKnownPhysicalDevice.storage)
          : 'Device Protected';

        return {
          connected: true,
          fastboot: true,
          adb: false,
          mtk: false,
          mtp: false,
          mode: isUserspace ? 'FastbootD Mode' : 'Fastboot Mode',
          brand: resolved.brand || manufacturer || 'Android',
          model: resolved.model || (product ? `${product} (Bootloader)` : 'Android Bootloader'),
          rawModel: product ? `${product} • Fastboot` : (isSamePhysicalSerial && lastKnownPhysicalDevice?.model ? `${lastKnownPhysicalDevice.model} • Fastboot` : 'Bootloader'),
          serial: serial,
          androidVersion: isUserspace ? 'FastbootD (Userspace)' : 'Fastboot Bootloader',
          battery: 'Host USB Powered',
          bootloaderState: unlocked || 'Unlocked (Bootloader)',
          storage: storageDisplay,
          usbSpeed: 'USB 3.0',
          driverName: 'Android Bootloader Interface'
        };
      }
    }
  } catch {}
  return null;
}

// Ultra-fast direct ADB query (< 50ms warm; allows cold daemon spin-up time when needed)
async function checkAdbDirect({ timeoutMs = 1500 } = {}) {
  try {
    const adbExe = stripExeQuotes(getAdbExecutable()) || 'adb';
    const { stdout } = await execFilePromise(adbExe, ['devices', '-l'], { timeout: timeoutMs });
    const lines = String(stdout || '').split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('List of') || trimmed.startsWith('*')) continue;

      const match = trimmed.match(/^(.+?)\s+(device|unauthorized|offline)(?:\s+(.*))?$/);
      if (!match) continue;

      const rawSerial = match[1].trim();
      const state = match[2];
      const metaRest = match[3] || '';

      // If adbd handshake stalled into "(no serial number) offline", let PnP Tier 2 identify the phone cleanly
      if (state === 'offline' && rawSerial.startsWith('(')) {
        logAdbTransition(`offline:${rawSerial}`, `adb devices reported stalled handle: ${trimmed}`);
        continue;
      }

      const serial = rawSerial;
      if (state === 'device' || state === 'unauthorized' || state === 'offline') {
        logAdbTransition(`${serial}:${state}:${metaRest}`, `adb devices state=${state}`, { serial, meta: metaRest });
        let rawModel = null;
        const modelMatch = metaRest.match(/model:([^\s]+)/);
        const productMatch = metaRest.match(/product:([^\s]+)/);

        if (modelMatch) {
          rawModel = modelMatch[1].replace(/_/g, ' ');
        } else if (productMatch) {
          rawModel = productMatch[1].replace(/_/g, ' ');
        }

        let brand = null;
        if (rawModel) {
          if (/redmi|xiaomi|poco/i.test(rawModel)) brand = 'Xiaomi';
          else if (/moto/i.test(rawModel)) brand = 'Motorola';
          else if (/oneplus/i.test(rawModel)) brand = 'OnePlus';
          else if (/galaxy|sm-/i.test(rawModel)) brand = 'Samsung';
          else if (/pixel/i.test(rawModel)) brand = 'Google';
        }

        const resolved = resolveDevice(rawModel || serial, brand);

        if (resolved.model && !resolved.model.includes('Device')) {
          lastKnownPhysicalDevice = {
            serial,
            brand: resolved.brand,
            model: resolved.model,
            rawModel,
            storage: null
          };
        }

        let androidVersion = null;
        let batteryInfo = { level: null, status: 'Charging', isCharging: true };
        let bootloaderState = 'Locked';
        let storageInfo = null;

        if (state === 'device') {
          const cachedStatic = adbStaticCache.get(serial);
          const now = Date.now();
          const dyn = adbDynamicCache.get(serial);
          const needStatic = !cachedStatic;
          const needDynamic = !isMirrorActive && (!dyn || now - dyn.lastChecked >= 15000);

          if (cachedStatic) {
            androidVersion = cachedStatic.androidVersion;
            bootloaderState = cachedStatic.bootloaderState;
          }
          if (dyn) {
            batteryInfo = dyn.batteryInfo;
            storageInfo = dyn.storageInfo;
          }

          const cooldownUntil = adbShellCooldown.get(serial) || 0;
          if (!isMirrorActive && (needStatic || needDynamic) && now >= cooldownUntil) {
            const shellParts = [];
            if (needStatic) {
              shellParts.push(
                'echo __DH_REL__$(getprop ro.build.version.release)',
                'echo __DH_LOCK__$(getprop ro.boot.flash.locked)'
              );
            }
            if (needDynamic) {
              shellParts.push('echo __DH_BATT__', 'dumpsys battery 2>/dev/null', 'echo __DH_DF__', 'df -h /data 2>/dev/null');
            }

            try {
              const { stdout: shOut } = await execFilePromise(
                adbExe,
                ['-s', serial, 'shell', shellParts.join('; ')],
                { timeout: 3500 }
              );
              const text = String(shOut || '');
              adbShellCooldown.delete(serial);
              adbShellFailCount.delete(serial);

              if (needStatic) {
                const relMatch = text.match(/__DH_REL__([^\r\n]*)/);
                if (relMatch && relMatch[1].trim()) {
                  androidVersion = `Android ${relMatch[1].trim()}`;
                }
                const lockMatch = text.match(/__DH_LOCK__([^\r\n]*)/);
                const lockVal = lockMatch ? lockMatch[1].trim() : '';
                if (lockVal === '1') bootloaderState = 'Locked';
                else if (lockVal === '0') bootloaderState = 'Unlocked';
                adbStaticCache.set(serial, { androidVersion, bootloaderState });
              }

              if (needDynamic) {
                const battSectionIdx = text.indexOf('__DH_BATT__');
                const dfSectionIdx = text.indexOf('__DH_DF__');
                const battBlock = battSectionIdx !== -1
                  ? text.slice(battSectionIdx, dfSectionIdx !== -1 ? dfSectionIdx : undefined)
                  : text;
                const levelMatch = battBlock.match(/level:\s*(\d+)/i);
                const statusMatch = battBlock.match(/status:\s*(\d+)/i);
                const isCharging = statusMatch && (statusMatch[1] === '2' || statusMatch[1] === '5');
                if (levelMatch) {
                  batteryInfo = {
                    level: `${levelMatch[1]}%`,
                    status: isCharging ? 'Charging' : 'On Battery',
                    isCharging: Boolean(isCharging)
                  };
                }

                if (dfSectionIdx !== -1) {
                  const dfBlock = text.slice(dfSectionIdx + '__DH_DF__'.length).trim();
                  const dLines = dfBlock.split('\n');
                  if (dLines.length > 1) {
                    const dParts = dLines[1].trim().split(/\s+/);
                    if (dParts.length >= 5) {
                      storageInfo = {
                        total: dParts[1],
                        used: dParts[2],
                        free: dParts[3],
                        percent: dParts[4]
                      };
                      if (lastKnownPhysicalDevice) {
                        lastKnownPhysicalDevice.storage = storageInfo;
                      }
                    }
                  }
                }
                adbDynamicCache.set(serial, { batteryInfo, storageInfo, lastChecked: now });
              }
            } catch (shellErr) {
              const failCount = (adbShellFailCount.get(serial) || 0) + 1;
              adbShellFailCount.set(serial, failCount);
              const backoffMs = failCount === 1 ? 10000 : failCount === 2 ? 25000 : 45000;
              adbShellCooldown.set(serial, now + backoffMs);
              logMirrorDiag('ADB_MON', `monitor shell timed out/failed -> ${Math.round(backoffMs / 1000)}s backoff`, {
                serial,
                failCount,
                error: shellErr?.message || String(shellErr)
              });
            }
          }
        }

        let batteryDisplay = null;
        if (state === 'device') {
          batteryDisplay = batteryInfo.level ? `${batteryInfo.level} • ${batteryInfo.status}` : 'Charging';
        } else {
          batteryDisplay = 'USB Powered';
        }

        const isAuthorized = state === 'device';
        const isUnauthorized = state === 'unauthorized';
        const isOffline = state === 'offline';

        const modeLabel = isAuthorized
          ? 'ADB Debugging'
          : isUnauthorized
            ? 'ADB (Authorize USB Prompt)'
            : 'ADB (Offline · Reconnect USB)';

        return {
          connected: true,
          adb: isAuthorized,
          adbAuthorized: isAuthorized,
          adbUnauthorized: isUnauthorized,
          adbOffline: isUnauthorized || isOffline,
          fastboot: false,
          mtk: false,
          mtp: false,
          mode: modeLabel,
          brand: resolved.brand || brand || 'Android',
          model: resolved.model || rawModel || 'Android Device',
          rawModel: rawModel || serial,
          serial,
          androidVersion: isAuthorized
            ? (androidVersion || 'Android')
            : (isUnauthorized ? 'Tap Allow USB Debugging' : 'ADB Offline (Authorize Phone)'),
          battery: batteryDisplay,
          bootloaderState: isAuthorized ? bootloaderState : null,
          storage: isAuthorized
            ? (storageInfo ? `${storageInfo.free} free of ${storageInfo.total}` : 'Internal Storage')
            : null,
          usbSpeed: 'USB 3.0',
          driverName: 'Android Composite ADB Interface'
        };
      }
    }
  } catch (err) {
    // ADB command not found or no devices
    logAdbTransition(`checkAdbDirect:err:${err?.message || ''}`, `checkAdbDirect error`, { error: err?.message || String(err) });
  }
  logAdbTransition('none', 'checkAdbDirect found no usable serial');
  return null;
}

async function checkAdbStatusInternal() {
  let sawOffline = false;
  try {
    const adbExe = stripExeQuotes(getAdbExecutable()) || 'adb';
    const { stdout } = await execFilePromise(adbExe, ['devices', '-l'], { timeout: 1500 });
    const lines = String(stdout || '').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('List of') || trimmed.startsWith('*')) continue;
      if (/\s+offline(?:\s|$)/.test(trimmed)) {
        sawOffline = true;
      }
    }
  } catch {}
  return sawOffline;
}

async function doCheckConnectedDevices(options = {}) {
  const {
    allowColdAdbSpawn = true,
    allowPnpFallback = true
  } = options;

  let adbOfflineDetected = false;
  let adbConfirmedNotOnline = false;
  let adbStartingInBackground = false;
  try {
    // Tier 1: Only query adb.exe directly when port 5037 daemon is already awake (< 95ms).
    // Never block UI detection for 5s on cold adb fork-server start; Tier 2 PnP detects in < 900ms and wakes adb in background.
    const adbDaemonUp = await isAdbServerRunning(5037);
    let queriedAdbInTier1 = false;
    if (adbDaemonUp) {
      queriedAdbInTier1 = true;
      const directAdbResult = await checkAdbDirect({ timeoutMs: 2500 });
      if (directAdbResult) {
        return directAdbResult;
      }
      adbConfirmedNotOnline = true;
      if (allowPnpFallback) {
        adbOfflineDetected = await checkAdbStatusInternal();
      }
    }

    const wasNonAdbConnected = Boolean(lastKnownDevice?.connected && !lastKnownDevice?.adb);

    // Tier 1.5: Check native Fastboot directly (< 50ms, 100% accurate)
    if (allowPnpFallback || (wasNonAdbConnected && lastKnownDevice?.fastboot)) {
      const directFastbootResult = await checkFastbootDirect();
      if (directFastbootResult) {
        return directFastbootResult;
      }
    }

    if (!allowPnpFallback && !wasNonAdbConnected) {
      return {
        connected: false,
        adb: false,
        fastboot: false,
        mtk: false,
        mtp: false,
        brand: null,
        model: null,
        mode: null
      };
    }

    // Tier 2: Query Windows USB PnP (For Fastboot, MTK BROM, Preloader, VCOM, MTP, Charging)
    const effectiveScript = getScriptPath();
    const { stdout } = await execFilePromise(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', effectiveScript],
      { timeout: 8000, windowsHide: true }
    );
    
    const trimmed = stdout.trim();
    if (!trimmed) {
      return { 
        connected: false, 
        adb: false, 
        fastboot: false, 
        mtk: false, 
        mtp: false, 
        brand: null, 
        model: null, 
        mode: null 
      };
    }

    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { connected: false, adb: false, fastboot: false, mtk: false, mtp: false, brand: null, model: null, mode: null };
    }

    const deviceList = parsed.Devices || [];
    let hasAdb = false;
    let hasFastboot = false;
    let hasMtk = false;
    let hasQualcomm = false;
    let hasUnisoc = false;
    let hasMtp = false;
    let hasUsbPhysical = false;

    let adbDriverError = false;
    let fastbootDriverError = false;
    let mtkDriverError = false;
    let qualcommDriverError = false;
    let unisocDriverError = false;
    let genericDriverError = false;

    let problematicItem = null;

    for (const item of deviceList) {
      const name = (item.FriendlyName || '').toLowerCase();
      const id = (item.InstanceId || '').toLowerCase();
      const pnpClass = (item.PNPClass || '').toLowerCase();
      const isProblematic = (typeof item.ConfigManagerErrorCode === 'number' && item.ConfigManagerErrorCode !== 0) || (item.Status && item.Status !== 'OK');

      // 1. Check Qualcomm EDL / QDLoader 9008 (Vol Up + Down mode)
      if (name.includes('9008') || name.includes('qdloader') || name.includes('qusb') || id.includes('pid_9008') || (id.includes('vid_05c6') && (name.includes('qualcomm') || name.includes('bulk'))) || id.includes('vid_22d9&pid_0006') || id.includes('vid_22d9&pid_276c')) {
        hasQualcomm = true;
        hasUsbPhysical = true;
        if (isProblematic) {
          qualcommDriverError = true;
          if (!problematicItem) problematicItem = item;
        }
      }
      // 2. Check Fastboot / Bootloader
      else if (name.includes('bootloader') || name.includes('fastboot') || id.includes('pid_d00d') || id.includes('pid_4ee0')) {
        hasFastboot = true;
        hasUsbPhysical = true;
        if (isProblematic) {
          fastbootDriverError = true;
          if (!problematicItem) problematicItem = item;
        }
      } 
      // 3. Check MTK BROM / Preloader / VCOM
      else if (name.includes('preloader') || name.includes('vcom') || id.includes('vid_0e8d') || name.includes('mediatek')) {
        hasMtk = true;
        hasUsbPhysical = true;
        if (isProblematic) {
          mtkDriverError = true;
          if (!problematicItem) problematicItem = item;
        }
      } 
      // 4. Check Unisoc / Spreadtrum (SPD)
      else if (name.includes('sprd') || name.includes('spreadtrum') || name.includes('unisoc') || id.includes('vid_1782')) {
        hasUnisoc = true;
        hasUsbPhysical = true;
        if (isProblematic) {
          unisocDriverError = true;
          if (!problematicItem) problematicItem = item;
        }
      }
      // 5. Check ADB (ONLY if interface name actually contains 'adb' or class is AndroidUsbDeviceClass without bootloader)
      else if (name.includes('adb') || (pnpClass === 'androidusbdeviceclass' && !name.includes('bootloader') && !name.includes('fastboot'))) {
        hasAdb = true;
        hasUsbPhysical = true;
        if (isProblematic) {
          adbDriverError = true;
          if (!problematicItem) problematicItem = item;
        }
      }
      // 6. Check File Transfer / MTP (WPD class or MTP description)
      else if (pnpClass === 'wpd' || name.includes('mtp') || id.includes('ms_comp_mtp')) {
        hasMtp = true;
        hasUsbPhysical = true;
        if (isProblematic) {
          genericDriverError = true;
          if (!problematicItem) problematicItem = item;
        }
      }
      // 7. Generic physical USB phone connection (Motorola, Xiaomi, OnePlus, Samsung, Google, Vivo, Unisoc, etc.)
      else if (id.match(/vid_(22b8|2717|22d9|2a70|04e8|18d1|2b4b|19d2|2e04|12d1|0e8d|05c6|0b05|0fce|1004|0bb4|1782)/i) || name.includes('android')) {
        hasUsbPhysical = true;
        if (isProblematic) {
          genericDriverError = true;
          if (!problematicItem) problematicItem = item;
        }
      }
    }

    const hasDriverError = Boolean(qualcommDriverError || fastbootDriverError || mtkDriverError || unisocDriverError || adbDriverError || genericDriverError);
    const isConnected = hasUsbPhysical || hasAdb || hasFastboot || hasMtk || hasQualcomm || hasUnisoc || hasMtp || !!parsed.Model;

    // If PnP spotted a live healthy ADB interface:
    // - If ADB daemon is already up (or came up while PnP ran), re-query immediately (< 95ms) to catch newly switched ADB interfaces.
    // - If ADB daemon is NOT running yet, launch non-blocking `adb start-server` (14s timeout so Defender/cold init completes) so RSA prompt pops automatically!
    if (hasAdb && !adbDriverError) {
      const daemonReadyNow = await isAdbServerRunning(5037);
      if (daemonReadyNow) {
        const wakeResult = await checkAdbDirect({ timeoutMs: 2500 });
        if (wakeResult) {
          return wakeResult;
        }
        if (!adbOfflineDetected && !queriedAdbInTier1) {
          adbOfflineDetected = await checkAdbStatusInternal();
        }
      } else if (allowColdAdbSpawn || !adbStartPromise) {
        triggerBackgroundAdbWake();
        adbStartingInBackground = true;
      }
    }

    let detectedMode = 'USB Connected';
    if (hasQualcomm) {
      detectedMode = qualcommDriverError ? 'Qualcomm EDL (Driver Error ⚠️)' : 'Qualcomm EDL Mode (9008)';
    } else if (hasFastboot) {
      detectedMode = fastbootDriverError ? 'Fastboot (Driver Missing ⚠️)' : 'Fastboot Mode';
    } else if (hasMtk) {
      detectedMode = mtkDriverError ? 'MediaTek (Driver Missing ⚠️)' : 'MediaTek BROM / Preloader';
    } else if (hasUnisoc) {
      detectedMode = unisocDriverError ? 'Unisoc SPD (Driver Missing ⚠️)' : 'Unisoc Flash / Diag';
    } else if (hasAdb) {
      detectedMode = adbDriverError
        ? 'ADB (Driver Missing ⚠️)'
        : adbStartingInBackground
          ? 'ADB Interface (Starting Daemon...)'
          : adbOfflineDetected
            ? 'ADB (Offline · Re-authorize USB)'
            : 'ADB Interface (Pending Shell)';
    } else if (hasMtp) {
      detectedMode = 'File Transfer (MTP)';
    } else if (isConnected) {
      detectedMode = hasDriverError ? 'Device Connected (Driver Missing ⚠️)' : 'USB Connected';
    }

    // Compose smart dynamic fix intelligence
    let missingDriverInfo = null;
    if (hasDriverError) {
      if (qualcommDriverError || hasQualcomm) {
        missingDriverInfo = {
          driverKey: 'qualcomm',
          target: 'qualcomm_9008',
          driverTitle: 'Qualcomm HS-USB QDLoader 9008 Driver',
          chipset: 'Qualcomm Snapdragon (EDL 9008 Mode)',
          description: 'Windows detected your device in Emergency Download (EDL) mode, but the Qualcomm QDLoader 9008 driver is missing or has a digital signature error (Code 28 / 52).',
          problemName: problematicItem?.FriendlyName || 'Qualcomm HS-USB QDLoader 9008',
          errorCode: problematicItem?.ConfigManagerErrorCode || 28
        };
      } else if (mtkDriverError || hasMtk) {
        missingDriverInfo = {
          driverKey: 'mtk',
          target: 'mtk',
          driverTitle: 'MediaTek USB VCOM / Preloader Driver',
          chipset: 'MediaTek Helio / Dimensity (BROM / Preloader)',
          description: 'Phone is connected in MediaTek BROM / Preloader mode, but Windows does not have the VCOM USB driver installed in DriverStore.',
          problemName: problematicItem?.FriendlyName || 'MT65xx Preloader / VCOM',
          errorCode: problematicItem?.ConfigManagerErrorCode || 28
        };
      } else if (unisocDriverError || hasUnisoc) {
        missingDriverInfo = {
          driverKey: 'unisoc',
          target: 'unisoc_spd',
          driverTitle: 'Unisoc / Spreadtrum (SPD) Driver',
          chipset: 'Unisoc Tiger / Spreadtrum (SPRD Diag)',
          description: 'Unisoc device detected in Flash / Diag mode, but SPRD USB driver is missing from Windows DriverStore.',
          problemName: problematicItem?.FriendlyName || 'SPRD U2S Diag',
          errorCode: problematicItem?.ConfigManagerErrorCode || 28
        };
      } else if (fastbootDriverError || hasFastboot) {
        missingDriverInfo = {
          driverKey: 'google',
          target: 'google_bootloader',
          driverTitle: 'Google Android Bootloader Driver',
          chipset: 'Fastboot Bootloader Interface',
          description: 'Device connected in Fastboot mode, but Android Bootloader Interface driver is not recognized by Windows (Code 28).',
          problemName: problematicItem?.FriendlyName || 'Android Bootloader Interface',
          errorCode: problematicItem?.ConfigManagerErrorCode || 28
        };
      } else if (adbDriverError || hasAdb) {
        missingDriverInfo = {
          driverKey: 'google',
          target: 'google_usb',
          driverTitle: 'Google USB / ADB Driver',
          chipset: 'ADB Debugging Interface',
          description: 'Device connected with USB Debugging enabled, but Android Composite ADB Interface driver is not installed.',
          problemName: problematicItem?.FriendlyName || 'Android ADB Interface',
          errorCode: problematicItem?.ConfigManagerErrorCode || 28
        };
      } else {
        missingDriverInfo = {
          driverKey: 'google',
          target: 'google',
          driverTitle: 'Google USB & Bootloader Driver',
          chipset: 'Android USB Interface',
          description: 'Android device connected via USB, but Windows has no matching driver installed in Device Manager (Code 28).',
          problemName: problematicItem?.FriendlyName || 'Android Device',
          errorCode: problematicItem?.ConfigManagerErrorCode || 28
        };
      }
    }

    let rawModel = parsed.Model || null;
    let usbSerial = null;

    for (const item of deviceList) {
      const id = (item.InstanceId || '');
      const parts = id.split('\\');
      if (parts.length >= 3) {
        const lastPart = parts[parts.length - 1].trim();
        if (lastPart && !lastPart.includes('&') && lastPart.length >= 4) {
          usbSerial = lastPart;
          break;
        }
      }
    }

    // Fall back to specific device names if parsed.Model is generic or empty
    if (!rawModel || /interface|composite|controller|winusb/i.test(rawModel)) {
      for (const item of deviceList) {
        const fn = (item.FriendlyName || '').trim();
        if (fn && !/interface|composite|controller|winusb|hub/i.test(fn)) {
          rawModel = fn;
          break;
        }
      }
    }

    let resolved = resolveDevice(rawModel, parsed.Brand);

    // If real physical phone was detected (e.g. MTP or normal USB), cache it WITH its serial
    if (resolved.model && !resolved.model.includes('Device') && resolved.brand !== 'Android') {
      lastKnownPhysicalDevice = {
        serial: usbSerial || null,
        brand: resolved.brand,
        model: resolved.model,
        rawModel: rawModel,
        storage: parsed.Storage || null
      };
    }

    const isSamePhysicalSerial = Boolean(
      lastKnownPhysicalDevice &&
      lastKnownPhysicalDevice.serial &&
      usbSerial &&
      lastKnownPhysicalDevice.serial.trim().toLowerCase() === usbSerial.trim().toLowerCase()
    );

    // If a different device was plugged in, purge stale cache
    if (lastKnownPhysicalDevice && usbSerial && !isSamePhysicalSerial) {
      lastKnownPhysicalDevice = null;
    }

    // If in Fastboot mode and identity is generic "Google Device" / "Android Bootloader"
    if (hasFastboot) {
      if ((!resolved.model || resolved.model.includes('Device') || resolved.brand === 'Google') && isSamePhysicalSerial) {
        resolved = {
          brand: lastKnownPhysicalDevice.brand,
          model: lastKnownPhysicalDevice.model
        };
      }
    }

    const storageDisplay = hasFastboot
      ? (isSamePhysicalSerial && lastKnownPhysicalDevice?.storage ? (lastKnownPhysicalDevice.storage.total ? `${lastKnownPhysicalDevice.storage.total} (Protected)` : lastKnownPhysicalDevice.storage) : 'Device Protected')
      : (parsed.Storage || null);

    const adbShellPending = Boolean(hasAdb && !adbDriverError);

    return {
      connected: isConnected,
      adb: false,
      adbAuthorized: false,
      adbOffline: adbShellPending,
      adbError: adbDriverError,
      fastboot: hasFastboot && !fastbootDriverError,
      fastbootError: fastbootDriverError,
      mtk: hasMtk && !mtkDriverError,
      mtkError: mtkDriverError,
      qualcomm: hasQualcomm && !qualcommDriverError,
      qualcommError: qualcommDriverError,
      unisoc: hasUnisoc && !unisocDriverError,
      unisocError: unisocDriverError,
      mtp: hasMtp,
      mode: isConnected ? detectedMode : null,
      driverError: hasDriverError,
      missingDriverInfo: missingDriverInfo,
      brand: resolved.brand || (isConnected ? (parsed.Brand || 'Android') : null),
      model: resolved.model || parsed.Model,
      rawModel: rawModel,
      chipset: resolved.chipset || (hasQualcomm ? 'Qualcomm Snapdragon' : (hasMtk ? 'MediaTek' : (hasUnisoc ? 'Unisoc' : null))),
      releaseYear: resolved.releaseYear || null,
      usbSpeed: parsed.UsbSpeed || 'USB 2.0',
      driverName: parsed.DriverName || (hasQualcomm ? 'Qualcomm HS-USB QDLoader 9008' : (hasMtk ? 'MediaTek USB Port' : (hasUnisoc ? 'Unisoc SPRD Diag Port' : (hasMtp ? 'MTP USB Device' : (hasFastboot ? 'Android Bootloader Interface' : 'Android USB Driver'))))),
      storage: storageDisplay,
      battery: isConnected ? 'USB Powered' : null,
      androidVersion: hasFastboot ? 'Fastboot Bootloader' : (adbStartingInBackground ? 'Starting ADB Server...' : (adbShellPending ? 'ADB Offline (Authorize Phone)' : (hasMtp ? 'File Transfer (MTP)' : null))),
      bootloaderState: hasFastboot ? 'Fastboot Bootloader' : null
    };
  } catch (err) {
    console.warn('Device monitor probe delayed/warning:', err.message);
    // Retain previous connected state during transient OS query latency, unless ADB explicitly confirmed no online device
    if (lastKnownDevice && lastKnownDevice.connected) {
      if (adbConfirmedNotOnline && lastKnownDevice.adb) {
        return {
          ...lastKnownDevice,
          adb: false,
          adbAuthorized: false,
          adbOffline: true,
          mode: 'ADB (Offline · Reconnect USB)',
          androidVersion: 'ADB Offline (Authorize Phone)'
        };
      }
      return lastKnownDevice;
    }
    return { connected: false, adb: false, fastboot: false, mtk: false, mtp: false, brand: null, model: null, mode: null };
  }
}

let consecutiveDisconnects = 0;
let lastKnownDevice = null;

export async function checkConnectedDevices(options = {}) {
  if (inFlightCheckPromise) {
    return await inFlightCheckPromise;
  }

  inFlightCheckPromise = (async () => {
    const rawResult = await doCheckConnectedDevices(options);
    if (rawResult && rawResult.connected) {
      consecutiveDisconnects = 0;
      lastKnownDevice = rawResult;
      return rawResult;
    }

    // Debounce temporary connection loss during USB mode switch / plug handshake / sleep
    // Require 3 consecutive confirmed disconnect polls before broadcasting unplug (or immediate when hardware event confirmed)
    consecutiveDisconnects++;
    if (!options.forceImmediateDisconnect && consecutiveDisconnects < 3 && lastKnownDevice && lastKnownDevice.connected) {
      return lastKnownDevice;
    }

    lastKnownDevice = null;
    lastKnownPhysicalDevice = null; // Clean cache completely on true physical disconnect
    fastbootCache.clear();
    adbStaticCache.clear();
    adbDynamicCache.clear();
    adbShellCooldown.clear();
    return rawResult || { connected: false, adb: false, fastboot: false, mtk: false, mtp: false, brand: null, model: null, mode: null };
  })();

  try {
    return await inFlightCheckPromise;
  } finally {
    inFlightCheckPromise = null;
  }
}
