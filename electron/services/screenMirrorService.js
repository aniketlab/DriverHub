import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile, spawn } from 'child_process';
import util from 'util';
import { fileURLToPath } from 'url';
import { getAdbExecutable } from './deviceActionService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execFilePromise = util.promisify(execFile);

const APP_DATA_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub');
const SCRCPY_CACHE_DIR = path.join(APP_DATA_DIR, 'scrcpy');
const CAPTURES_DIR = path.join(APP_DATA_DIR, 'captures');
const GITHUB_SCRCPY_LATEST = 'https://api.github.com/repos/Genymobile/scrcpy/releases/latest';
const FALLBACK_SCRCPY_URL = 'https://github.com/Genymobile/scrcpy/releases/download/v5.0.1/scrcpy-win64-v5.0.1.zip';

const KEY_CODE_MAP = {
  back: '4',
  home: '3',
  recents: '187',
  volume_up: '24',
  volume_down: '25',
  power: '26'
};

let mirrorProc = null;
let mirrorSessionInfo = {
  running: false,
  pid: null,
  startedAt: null,
  options: null,
  resolution: null,
  lastError: null,
  logs: []
};

function stripQuotes(cmd) {
  return String(cmd || '').replace(/^"|"$/g, '').trim();
}

function getAdbPath() {
  const raw = stripQuotes(getAdbExecutable());
  return raw || 'adb';
}

function resolveScrcpyBinary() {
  const candidates = [
    { path: path.join(SCRCPY_CACHE_DIR, 'scrcpy.exe'), source: 'online-cache' },
    { path: path.join(__dirname, '..', 'bin', 'scrcpy', 'scrcpy.exe'), source: 'offline-bundle' }
  ];

  if (process.resourcesPath) {
    candidates.splice(1, 0,
      { path: path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'bin', 'scrcpy', 'scrcpy.exe'), source: 'offline-bundle' },
      { path: path.join(process.resourcesPath, 'electron', 'bin', 'scrcpy', 'scrcpy.exe'), source: 'offline-bundle' }
    );
  }

  for (const item of candidates) {
    if (fs.existsSync(item.path)) {
      return item;
    }
  }
  return null;
}

function readLocalScrcpyVersion(exePath) {
  try {
    const verJson = path.join(path.dirname(exePath), 'version.json');
    if (fs.existsSync(verJson)) {
      const parsed = JSON.parse(fs.readFileSync(verJson, 'utf8'));
      if (parsed?.version) return String(parsed.version);
    }
  } catch {}
  return null;
}

async function queryAuthorizedAdbDevice() {
  const adb = getAdbPath();
  const { stdout } = await execFilePromise(adb, ['devices', '-l'], { timeout: 4000 });
  const lines = String(stdout || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('List of devices'));

  const online = lines.find(l => /\s+device(\s|$)/.test(l));
  if (!online) {
    const unauthorized = lines.find(l => /\s+unauthorized(\s|$)/.test(l));
    if (unauthorized) {
      return { ok: false, reason: 'USB Debugging prompt pending on your phone screen — tap Allow.' };
    }
    return { ok: false, reason: 'No authorized ADB device detected. Enable USB Debugging and connect via USB.' };
  }
  const serial = online.split(/\s+/)[0];
  return { ok: true, serial };
}

function appendLog(line) {
  const clean = String(line || '').trim();
  if (!clean) return;
  mirrorSessionInfo.logs = [...mirrorSessionInfo.logs.slice(-39), clean];
  const dimMatch = clean.match(/(\d{3,4}x\d{3,4})/);
  if (dimMatch) {
    mirrorSessionInfo.resolution = dimMatch[1];
  }
}

function emitMirrorState(sender) {
  if (sender && !sender.isDestroyed()) {
    try {
      sender.send('mirror:state-changed', { ...mirrorSessionInfo });
    } catch {}
  }
}

/**
 * Inspect bundled / cached scrcpy engine version and current session state.
 */
export async function getScrcpyStatus() {
  const found = resolveScrcpyBinary();
  let version = found ? readLocalScrcpyVersion(found.path) : null;

  if (found && !version) {
    try {
      const { stdout } = await execFilePromise(found.path, ['--version'], {
        timeout: 3500,
        env: { ...process.env, ADB: getAdbPath() }
      });
      const m = String(stdout || '').match(/scrcpy\s+([\d.]+)/i);
      if (m) version = m[1];
    } catch {}
  }

  return {
    ready: Boolean(found),
    path: found?.path || SCRCPY_CACHE_DIR,
    source: found?.source || 'missing',
    version: version || (found ? '5.0.1' : null),
    capturesDir: CAPTURES_DIR,
    ...mirrorSessionInfo
  };
}

/**
 * Start a live scrcpy display mirror session over ADB.
 */
export async function startMirrorSession(options = {}, sender = null) {
  const found = resolveScrcpyBinary();
  if (!found) {
    return { success: false, error: 'scrcpy engine is not installed. Click Download / Sync Engine to fetch it.' };
  }

  const adbCheck = await queryAuthorizedAdbDevice().catch((err) => ({ ok: false, reason: err.message }));
  if (!adbCheck.ok) {
    return { success: false, error: adbCheck.reason };
  }

  if (mirrorProc) {
    await stopMirrorSession(sender);
  }

  const preset = options.preset || 'hd';
  const args = [
    '--window-title',
    'Driver Hub — Screen Mirror',
    '--shortcut-mod=lctrl,rctrl'
  ];

  if (preset === 'fast') {
    args.push('--max-size=1280', '--video-bit-rate=6M', '--max-fps=60');
  } else if (preset === 'original') {
    args.push('--video-bit-rate=20M', '--max-fps=60');
  } else {
    args.push('--max-size=1920', '--video-bit-rate=12M', '--max-fps=60');
  }

  if (options.turnScreenOff) args.push('--turn-screen-off');
  if (options.stayAwake !== false) args.push('--stay-awake');
  if (!options.audioForward) args.push('--no-audio');
  if (options.alwaysOnTop) args.push('--always-on-top');
  if (options.borderless) args.push('--window-borderless');
  if (adbCheck.serial) args.push('--serial', adbCheck.serial);

  mirrorSessionInfo = {
    running: true,
    pid: null,
    startedAt: Date.now(),
    options: { ...options, preset },
    resolution: null,
    lastError: null,
    logs: [`Launching scrcpy ${readLocalScrcpyVersion(found.path) || ''} (${preset}) on ${adbCheck.serial}...`]
  };

  try {
    const child = spawn(found.path, args, {
      cwd: path.dirname(found.path),
      windowsHide: true,
      env: { ...process.env, ADB: getAdbPath() }
    });

    mirrorProc = child;
    mirrorSessionInfo.pid = child.pid || null;
    emitMirrorState(sender);

    const onData = (chunk) => {
      const text = chunk.toString();
      text.split(/\r?\n/).forEach(appendLog);
      emitMirrorState(sender);
    };

    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);

    child.on('error', (err) => {
      mirrorSessionInfo.lastError = err.message;
      mirrorSessionInfo.running = false;
      mirrorSessionInfo.pid = null;
      mirrorProc = null;
      appendLog(`Error: ${err.message}`);
      emitMirrorState(sender);
    });

    child.on('exit', (code) => {
      const wasExpectedStop = !mirrorSessionInfo.running;
      mirrorSessionInfo.running = false;
      mirrorSessionInfo.pid = null;
      mirrorProc = null;
      if (!wasExpectedStop && code !== 0 && code !== null) {
        mirrorSessionInfo.lastError = `scrcpy exited (code ${code})`;
      }
      appendLog(`Mirror session ended (code ${code ?? 0}).`);
      emitMirrorState(sender);
    });

    return { success: true, ...mirrorSessionInfo };
  } catch (err) {
    mirrorProc = null;
    mirrorSessionInfo.running = false;
    mirrorSessionInfo.lastError = err.message;
    emitMirrorState(sender);
    return { success: false, error: err.message };
  }
}

/**
 * Stop the active scrcpy mirror process cleanly.
 */
export async function stopMirrorSession(sender = null) {
  const proc = mirrorProc;
  mirrorSessionInfo.running = false;
  mirrorSessionInfo.pid = null;
  mirrorProc = null;

  if (proc && proc.pid) {
    try {
      proc.kill();
    } catch {}
    if (process.platform === 'win32') {
      execFile('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { timeout: 3000 }, () => {});
    }
  }

  emitMirrorState(sender);
  return { success: true, ...mirrorSessionInfo };
}

/**
 * Send hardware navigation or volume key event over ADB.
 */
export async function sendMirrorKey(keyName) {
  const keyCode = KEY_CODE_MAP[String(keyName || '').toLowerCase()];
  if (!keyCode) {
    return { success: false, error: `Unsupported key: ${keyName}` };
  }
  try {
    const adb = getAdbPath();
    await execFilePromise(adb, ['shell', 'input', 'keyevent', keyCode], { timeout: 4000 });
    return { success: true, key: keyName };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * Capture a PNG frame from the connected Android display over ADB and return base64 preview + file path.
 */
export async function captureMirrorScreenshot() {
  try {
    const adb = getAdbPath();
    const { stdout } = await execFilePromise(adb, ['exec-out', 'screencap', '-p'], {
      encoding: 'buffer',
      maxBuffer: 25 * 1024 * 1024,
      timeout: 8000
    });

    if (!stdout || stdout.length < 100) {
      throw new Error('Empty screenshot buffer returned by device.');
    }

    if (!fs.existsSync(CAPTURES_DIR)) {
      fs.mkdirSync(CAPTURES_DIR, { recursive: true });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filePath = path.join(CAPTURES_DIR, `driverhub-capture-${stamp}.png`);
    fs.writeFileSync(filePath, stdout);

    return {
      success: true,
      filePath,
      sizeBytes: stdout.length,
      dataUrl: `data:image/png;base64,${stdout.toString('base64')}`
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * Download or update the official Genymobile scrcpy Windows zip into AppData cache.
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
    sendProgress(5, 'Checking latest Genymobile/scrcpy release...');
    let downloadUrl = FALLBACK_SCRCPY_URL;
    let latestVersion = '5.0.1';

    try {
      const res = await fetch(GITHUB_SCRCPY_LATEST, {
        headers: { 'User-Agent': 'DriverHub-Desktop' }
      });
      if (res.ok) {
        const rel = await res.json();
        const asset = (rel.assets || []).find(a => /scrcpy-win64-.*\.zip$/i.test(a.name));
        if (asset?.browser_download_url) {
          downloadUrl = asset.browser_download_url;
          latestVersion = String(rel.tag_name || latestVersion).replace(/^v/i, '');
        }
      }
    } catch {}

    sendProgress(20, `Downloading scrcpy v${latestVersion}...`);
    const dl = await fetch(downloadUrl, { headers: { 'User-Agent': 'DriverHub-Desktop' } });
    if (!dl.ok) {
      throw new Error(`HTTP ${dl.status} downloading scrcpy`);
    }
    const buf = Buffer.from(await dl.arrayBuffer());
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
      JSON.stringify({ version: latestVersion, source: 'Genymobile/scrcpy', syncedAt: new Date().toISOString() }, null, 2),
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
