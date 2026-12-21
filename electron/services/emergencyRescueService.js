import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile, spawn } from 'child_process';
import util from 'util';
import { fileURLToPath } from 'url';
import { getAdbExecutable, getFastbootExecutable } from './deviceActionService.js';
import { parseAdbDevicesOutput, resolveAuthorizedAdbSerial } from './adbTransportStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execFilePromise = util.promisify(execFile);

const BACKUP_CATEGORY_PATHS = {
  dcim: {
    id: 'dcim',
    label: 'Camera & Screenshots',
    adbPaths: ['/sdcard/DCIM'],
    mtpFolders: ['DCIM']
  },
  whatsapp: {
    id: 'whatsapp',
    label: 'WhatsApp Media & Backups',
    adbPaths: ['/sdcard/Android/media/com.whatsapp/WhatsApp', '/sdcard/WhatsApp'],
    mtpFolders: ['WhatsApp', 'Android\\media\\com.whatsapp\\WhatsApp']
  },
  downloads: {
    id: 'downloads',
    label: 'Downloads',
    adbPaths: ['/sdcard/Download'],
    mtpFolders: ['Download']
  },
  documents: {
    id: 'documents',
    label: 'Documents',
    adbPaths: ['/sdcard/Documents'],
    mtpFolders: ['Documents']
  },
  pictures: {
    id: 'pictures',
    label: 'Pictures',
    adbPaths: ['/sdcard/Pictures'],
    mtpFolders: ['Pictures']
  }
};

let activeOtgProc = null;
let activeBackupState = null;

function cleanExePath(raw) {
  return String(raw || '').replace(/^"|"$/g, '').trim();
}

function getAdbExe() {
  return cleanExePath(getAdbExecutable()) || 'adb';
}

function getFastbootExe() {
  return cleanExePath(getFastbootExecutable()) || 'fastboot';
}

function resolveScrcpyExe() {
  const candidates = [
    path.join(__dirname, '..', 'bin', 'scrcpy', 'scrcpy.exe'),
    path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'scrcpy', 'scrcpy.exe')
  ];
  if (process.resourcesPath) {
    candidates.unshift(
      path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'bin', 'scrcpy', 'scrcpy.exe'),
      path.join(process.resourcesPath, 'electron', 'bin', 'scrcpy', 'scrcpy.exe')
    );
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function runEncodedPs(script, timeout = 5000) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return execFilePromise(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeout, windowsHide: true }
  );
}

/**
 * Inspect local Android ADB RSA key fingerprint (`~/.android/adbkey.pub`).
 */
function readLocalAdbRsaKeyInfo() {
  const pubPath = path.join(os.homedir(), '.android', 'adbkey.pub');
  try {
    if (!fs.existsSync(pubPath)) {
      return { exists: false, path: pubPath, fingerprint: null };
    }
    const content = fs.readFileSync(pubPath, 'utf8').trim();
    const b64Part = content.split(/\s+/)[0] || '';
    const hash = crypto.createHash('sha256').update(b64Part).digest('hex').toUpperCase();
    const shortFp = hash.slice(0, 16).match(/.{1,4}/g)?.join(':') || hash.slice(0, 16);
    return { exists: Boolean(b64Part), path: pubPath, fingerprint: shortFp };
  } catch {
    return { exists: false, path: pubPath, fingerprint: null };
  }
}

/**
 * Check UsbDk Windows kernel filter installation status (needed by libusb/scrcpy --otg).
 */
async function checkUsbDkInstalled() {
  try {
    const { stdout } = await execFilePromise('sc.exe', ['query', 'UsbDk'], { timeout: 2200, windowsHide: true });
    return /RUNNING|STOPPED|STATE/i.test(String(stdout || ''));
  } catch {
    return false;
  }
}

/**
 * Read-only Fastboot hardware X-Ray (`product`, `unlocked`, `current-slot`, `battery-voltage`).
 */
async function probeFastbootXray() {
  const fastboot = getFastbootExe();
  try {
    const { stdout: listOut } = await execFilePromise(fastboot, ['devices'], { timeout: 2400, windowsHide: true });
    const firstLine = String(listOut || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => /\s+fastboot(?:d)?\b/i.test(l));
    if (!firstLine) return { active: false };

    const serial = firstLine.split(/\s+/)[0];
    const { stdout, stderr } = await execFilePromise(
      fastboot,
      ['-s', serial, 'getvar', 'all'],
      { timeout: 3500, windowsHide: true }
    ).catch((e) => ({ stdout: e?.stdout || '', stderr: e?.stderr || '' }));

    const combined = `${stderr || ''}\n${stdout || ''}`;
    const vars = {};
    for (const line of combined.split(/\r?\n/)) {
      const m = line.match(/^(?:\(bootloader\)\s*)?([a-z0-9._-]+):\s*(.+)$/i);
      if (m) vars[m[1].toLowerCase()] = m[2].trim();
    }

    let batteryVoltage = vars['battery-voltage'] || null;
    if (batteryVoltage && /^\d{3,4}$/.test(batteryVoltage)) {
      const mv = parseInt(batteryVoltage, 10);
      if (mv > 1000) batteryVoltage = `${(mv / 1000).toFixed(2)} V (${mv} mV)`;
    }

    return {
      active: true,
      serial,
      product: vars.product || vars['hw-revision'] || null,
      unlocked: vars.unlocked || null,
      secure: vars.secure || null,
      slot: vars['current-slot'] || null,
      batteryVoltage,
      batteryOk: vars['battery-soc-ok'] || null,
      isUserspace: vars['is-userspace'] === 'yes'
    };
  } catch {
    return { active: false };
  }
}

/**
 * Single fast Windows probe for:
 * - Samsung AT Modem (`AT+DEVCONINFO` read-only model/CSC/firmware without USB Debugging)
 * - EDL 9008 / MTK BROM-Preloader / Unisoc SPRD COM ports (no port opening)
 * - Unlocked WPD MTP root storage readability (bypasses need for ADB for media backup)
 */
async function probeWindowsLowLevelChannels() {
  const psScript = `
$comPorts = @()
$samsungAt = $null
$mtp = [PSCustomObject]@{ available = $false; deviceName = $null; rootName = $null; accessibleFolders = @() }

$pnp = Get-CimInstance Win32_PnPEntity -Query "Present = True AND (PNPClass = 'Ports' OR PNPClass = 'Modem' OR PNPClass = 'WPD')" -ErrorAction SilentlyContinue
$samsungComPort = $null

foreach ($d in $pnp) {
  $cls = [string]$d.PNPClass
  $name = [string]$d.Name
  $id = ([string]$d.DeviceID).ToUpper()

  if ($cls -eq 'Ports' -or $cls -eq 'Modem') {
    $comMatch = $name -match '\\((COM\\d+)\\)'
    $portName = if ($comMatch) { $matches[1] } else { $null }
    if ($name -match '(?i)samsung.*modem' -and $portName -and -not $samsungComPort) {
      $samsungComPort = $portName
    }
    if ($name -match '(?i)qualcomm|9008|qdloader|mediatek|mtk|preloader|vcom|sprd|unisoc|spreadtrum|samsung.*modem|bootloader') {
      $comPorts += [PSCustomObject]@{
        name = $name
        port = $portName
        pnpClass = $cls
        errorCode = [int]$d.ConfigManagerErrorCode
      }
    }
  }
}

# Read-only Samsung Modem AT+DEVCONINFO probe (never opens 9008/BROM/SPRD ports)
if ($samsungComPort) {
  $sp = $null
  try {
    $sp = New-Object System.IO.Ports.SerialPort($samsungComPort, 115200, 'None', 8, 'One')
    $sp.ReadTimeout = 450
    $sp.WriteTimeout = 450
    $sp.DtrEnable = $true
    $sp.RtsEnable = $true
    $sp.Open()
    $sp.DiscardInBuffer()
    $sp.Write("AT+DEVCONINFO\`r\`n")
    Start-Sleep -Milliseconds 180
    $resp = $sp.ReadExisting()
    if ($resp -and $resp -match 'MN\\(|DEVCONINFO') {
      $samsungAt = [PSCustomObject]@{ port = $samsungComPort; raw = $resp.Trim() }
    }
  } catch {} finally {
    if ($sp -and $sp.IsOpen) { try { $sp.Close() } catch {} }
    if ($sp) { try { $sp.Dispose() } catch {} }
  }
}

# WPD / MTP unlocked media visibility probe
$hasWpd = $pnp | Where-Object { $_.PNPClass -eq 'WPD' }
if ($hasWpd) {
  try {
    $shell = New-Object -ComObject Shell.Application
    $thisPC = $shell.Namespace(17)
    $portable = $thisPC.Items() | Where-Object {
      $_.Name -notmatch 'Local Disk|New Volume|Kali|CD Drive|DVD Drive|^[A-Z]:'
    } | Select-Object -First 1
    if ($portable) {
      $mtp.deviceName = [string]$portable.Name
      $rootFolder = $portable.GetFolder
      $firstStorage = $rootFolder.Items() | Select-Object -First 1
      if ($firstStorage) {
        $mtp.available = $true
        $mtp.rootName = [string]$firstStorage.Name
        $storageFolder = $firstStorage.GetFolder
        $subNames = @($storageFolder.Items() | Select-Object -First 25 | ForEach-Object { [string]$_.Name })
        $mtp.accessibleFolders = $subNames
      }
    }
  } catch {}
}

[PSCustomObject]@{
  comPorts = $comPorts
  samsungAt = $samsungAt
  mtp = $mtp
} | ConvertTo-Json -Depth 4 -Compress
`;

  try {
    const { stdout } = await runEncodedPs(psScript, 5500);
    const raw = String(stdout || '').replace(/^\uFEFF/, '').trim();
    if (!raw) return { comPorts: [], samsungInfo: null, mtp: { available: false, accessibleFolders: [] } };
    const parsed = JSON.parse(raw);

    let samsungInfo = null;
    if (parsed.samsungAt?.raw) {
      const txt = parsed.samsungAt.raw;
      const getField = (k) => {
        const m = txt.match(new RegExp(`${k}\\(([^)]+)\\)`, 'i'));
        return m ? m[1].trim() : null;
      };
      samsungInfo = {
        port: parsed.samsungAt.port,
        model: getField('MN'),
        firmware: getField('VER'),
        country: getField('PRD') || getField('CC'),
        lock: getField('LOCK'),
        uid: getField('UID')
      };
    }

    const comPorts = Array.isArray(parsed.comPorts)
      ? parsed.comPorts
      : (parsed.comPorts ? [parsed.comPorts] : []);

    const mtpFolders = Array.isArray(parsed.mtp?.accessibleFolders)
      ? parsed.mtp.accessibleFolders
      : (parsed.mtp?.accessibleFolders ? [parsed.mtp.accessibleFolders] : []);

    return {
      comPorts,
      samsungInfo,
      mtp: {
        available: Boolean(parsed.mtp?.available),
        deviceName: parsed.mtp?.deviceName || null,
        rootName: parsed.mtp?.rootName || null,
        accessibleFolders: mtpFolders
      }
    };
  } catch {
    return { comPorts: [], samsungInfo: null, mtp: { available: false, accessibleFolders: [] } };
  }
}

/**
 * Query live ADB state + storage categories + keyguard lock state (read-only).
 */
async function probeAdbEmergencyInfo() {
  const adb = getAdbExe();
  const rsaKey = readLocalAdbRsaKeyInfo();
  try {
    const { stdout } = await execFilePromise(adb, ['devices', '-l'], { timeout: 2500, windowsHide: true });
    const parsed = parseAdbDevicesOutput(stdout);
    const usb = parsed.usbOnline;
    const wifi = parsed.wifiOnline;
    const picked = usb || wifi || parsed.firstUnauthorized || parsed.firstOffline || null;

    if (!picked) {
      return { state: 'missing', rsaKey, isLocked: null, categories: {} };
    }
    if (picked.state === 'unauthorized') {
      return {
        state: 'unauthorized',
        serial: picked.serial,
        model: picked.rawModel || null,
        isWireless: picked.isWireless,
        rsaKey,
        isLocked: null,
        categories: {}
      };
    }
    if (picked.state !== 'device') {
      return {
        state: 'offline',
        serial: picked.serial,
        model: picked.rawModel || null,
        isWireless: picked.isWireless,
        rsaKey,
        isLocked: null,
        categories: {}
      };
    }

    const probeShell = [
      'echo __KG__',
      'dumpsys window policy 2>/dev/null | grep -E "mDreamingLockscreen|isStatusBarKeyguard|showing=" | head -n 4',
      'dumpsys power 2>/dev/null | grep -E "mWakefulness=|Display Power" | head -n 2',
      'echo __CATS__',
      'for p in /sdcard/DCIM /sdcard/Android/media/com.whatsapp/WhatsApp /sdcard/WhatsApp /sdcard/Download /sdcard/Documents /sdcard/Pictures; do [ -d "$p" ] && echo "OK:$p" && du -sk "$p" 2>/dev/null; done'
    ].join('; ');

    const { stdout: shOut } = await execFilePromise(
      adb,
      ['-s', picked.serial, 'shell', probeShell],
      { timeout: picked.isWireless ? 6500 : 4500, windowsHide: true }
    ).catch(() => ({ stdout: '' }));

    const raw = String(shOut || '');
    let isLocked = null;
    const kgBlock = raw.split('__CATS__')[0] || '';
    if (/mDreamingLockscreen=true|showing=true|isStatusBarKeyguard=true/i.test(kgBlock)) {
      isLocked = true;
    } else if (/mDreamingLockscreen=false|showing=false/i.test(kgBlock)) {
      isLocked = false;
    }

    const existingPaths = new Map();
    const catsBlock = raw.split('__CATS__')[1] || '';
    for (const line of catsBlock.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.startsWith('OK:')) {
        existingPaths.set(trimmed.slice(3).trim(), true);
      } else {
        const du = trimmed.match(/^(\d+)\s+(\/sdcard\/.+)$/);
        if (du) {
          existingPaths.set(du[2].trim(), Math.round(Number(du[1]) / 1024)); // MB
        }
      }
    }

    const categories = {};
    for (const [key, def] of Object.entries(BACKUP_CATEGORY_PATHS)) {
      let matched = false;
      let totalMb = 0;
      for (const p of def.adbPaths) {
        if (existingPaths.has(p)) {
          matched = true;
          const v = existingPaths.get(p);
          if (typeof v === 'number') totalMb += v;
        }
      }
      categories[key] = { available: matched, sizeMb: totalMb };
    }

    return {
      state: 'authorized',
      serial: picked.serial,
      model: picked.rawModel || null,
      isWireless: picked.isWireless,
      rsaKey,
      isLocked,
      categories
    };
  } catch {
    return { state: 'missing', rsaKey, isLocked: null, categories: {} };
  }
}

/**
 * Full on-demand Emergency & Dead-Phone X-Ray scan.
 */
export async function probeEmergencyState(deviceStatusHint = null) {
  const [adbInfo, fastbootInfo, lowLevel, usbdkReady] = await Promise.all([
    probeAdbEmergencyInfo(),
    probeFastbootXray(),
    probeWindowsLowLevelChannels(),
    checkUsbDkInstalled()
  ]);

  const scrcpyExe = resolveScrcpyExe();
  const usbSpeed = deviceStatusHint?.usbSpeed || 'Unknown';
  const brand = (deviceStatusHint?.brand || '').toLowerCase();
  const hdmiHint = /samsung|google|motorola|oneplus|asus|sony|lg/i.test(brand) && /3\./i.test(usbSpeed)
    ? 'Likely supported (USB 3.x flagship USB-C DP Alt-Mode)'
    : /2\.0/i.test(usbSpeed)
      ? 'Unlikely on USB 2.0 phones (no wired HDMI Alt-Mode)'
      : 'Flagships only (Samsung S/Note/Z, Pixel 8+, Moto Ready For)';

  return {
    success: true,
    probedAt: Date.now(),
    otgReady: Boolean(scrcpyExe),
    usbdkInstalled: usbdkReady,
    hdmiHint,
    adb: adbInfo,
    fastboot: fastbootInfo,
    samsungAt: lowLevel.samsungInfo,
    comPorts: lowLevel.comPorts,
    mtp: lowLevel.mtp
  };
}

/**
 * Launch scrcpy USB OTG HID Mouse + Keyboard mode (`scrcpy --otg`) for broken-touch phones.
 * Works WITHOUT USB Debugging / ADB when UsbDk/WinUSB lets libusb access the phone.
 */
export async function launchUsbOtgControl({ keyboardOnly = false } = {}) {
  const scrcpyExe = resolveScrcpyExe();
  if (!scrcpyExe) {
    return {
      success: false,
      error: 'Bundled scrcpy engine was not found. Sync scrcpy engine from Screen Mirror first.'
    };
  }

  const usbdkReady = await checkUsbDkInstalled();
  if (!usbdkReady) {
    return {
      success: false,
      needsUsbDk: true,
      error: 'UsbDk Kernel Filter is required on Windows for USB OTG mouse/keyboard control. Install "UsbDk USB Development Kit" from the Drivers tab first.'
    };
  }

  stopUsbOtgControl();

  const args = ['--otg', '--window-title=Driver Hub · USB OTG Mouse & Keyboard'];
  if (keyboardOnly) {
    args.push('--mouse=disabled');
  }

  return await new Promise((resolve) => {
    let settled = false;
    let errText = '';
    const proc = spawn(scrcpyExe, args, {
      cwd: path.dirname(scrcpyExe),
      windowsHide: false
    });
    activeOtgProc = proc;

    proc.stderr?.on('data', (chunk) => {
      errText += chunk.toString();
    });
    proc.stdout?.on('data', (chunk) => {
      errText += chunk.toString();
    });

    proc.on('error', (err) => {
      if (activeOtgProc === proc) activeOtgProc = null;
      if (!settled) {
        settled = true;
        resolve({ success: false, error: err?.message || 'Failed to launch OTG HID controller.' });
      }
    });

    proc.on('exit', (code) => {
      if (activeOtgProc === proc) activeOtgProc = null;
      if (!settled) {
        settled = true;
        const lower = errText.toLowerCase();
        let friendly = errText.trim().split(/\r?\n/).pop() || `OTG session exited (code ${code})`;
        if (lower.includes('could not find any usb device') || lower.includes('no usb device')) {
          friendly = 'No USB OTG-compatible phone found. Plug USB cable directly into motherboard port and wake the phone screen.';
        } else if (lower.includes('not_supported') || lower.includes('access') || lower.includes('open_device')) {
          friendly = 'Windows locked the USB interface (screen-locked phone or UsbDk reboot pending). Unlock/reboot phone or restart Windows after installing UsbDk.';
        } else if (lower.includes('aoa')) {
          friendly = 'Phone refused Android Open Accessory (AOA) HID mode. Some phones block OTG while screen-locked.';
        }
        resolve({ success: false, error: friendly });
      }
    });

    // If scrcpy --otg stays alive past 950ms, the USB HID window opened cleanly!
    setTimeout(() => {
      if (!settled && activeOtgProc === proc && !proc.killed) {
        settled = true;
        resolve({
          success: true,
          message: 'USB HID Mouse & Keyboard window open. Click inside it to control your phone (press Alt to release cursor).'
        });
      }
    }, 950);
  });
}

export function stopUsbOtgControl() {
  if (activeOtgProc) {
    try { activeOtgProc.kill(); } catch {}
    activeOtgProc = null;
  }
  return { success: true };
}

/**
 * Wake and unlock an already-authorized Android phone cleanly from PC (never logs or saves PIN).
 */
export async function remoteUnlockAdbDevice({ pinOrPassword = '' } = {}) {
  const adb = getAdbExe();
  const dev = await resolveAuthorizedAdbSerial(adb);
  if (!dev.ok || !dev.serial) {
    return { success: false, error: 'Phone must be ADB authorized to unlock remotely.' };
  }

  const secret = String(pinOrPassword || '');
  if (!secret) {
    return { success: false, error: 'Enter your phone PIN or password first.' };
  }

  try {
    // 1. Wake screen and swipe up to dismiss lockscreen shade
    await execFilePromise(adb, ['-s', dev.serial, 'shell', 'input', 'keyevent', '224'], { timeout: 3000, windowsHide: true }).catch(() => {});
    await new Promise((r) => setTimeout(r, 250));
    await execFilePromise(adb, ['-s', dev.serial, 'shell', 'input', 'swipe', '500', '1600', '500', '500', '220'], { timeout: 3000, windowsHide: true }).catch(() => {});
    await new Promise((r) => setTimeout(r, 350));

    // 2. Single-quote escape for Android /system/bin/sh (`'` -> `'\''`) and `%s` for spaces in `input text`
    const androidSafeText = secret
      .replace(/ /g, '%s')
      .replace(/'/g, "'\\''");
    await execFilePromise(adb, ['-s', dev.serial, 'shell', `input text '${androidSafeText}'`], { timeout: 3500, windowsHide: true });
    await new Promise((r) => setTimeout(r, 150));
    await execFilePromise(adb, ['-s', dev.serial, 'shell', 'input', 'keyevent', '66'], { timeout: 3000, windowsHide: true });

    await new Promise((r) => setTimeout(r, 450));
    const { stdout: kgOut } = await execFilePromise(
      adb,
      ['-s', dev.serial, 'shell', 'dumpsys window policy 2>/dev/null | grep -E "mDreamingLockscreen|showing=" | head -n 3'],
      { timeout: 3000, windowsHide: true }
    ).catch(() => ({ stdout: '' }));

    const stillLocked = /mDreamingLockscreen=true|showing=true/i.test(String(kgOut || ''));
    return {
      success: true,
      unlocked: !stillLocked,
      message: !stillLocked
        ? 'Unlock command verified — device unlocked!'
        : 'PIN sent! Check Screen Mirror or Backup if your device uses a secondary pattern/screen.'
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to send unlock input over ADB.' };
  }
}

function emitBackupProgress(sender, payload) {
  try {
    if (sender && !sender.isDestroyed?.()) {
      sender.send('rescue:backup-progress', payload);
    }
  } catch {}
}

function formatStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function cancelEmergencyBackup() {
  if (activeBackupState) {
    activeBackupState.cancelled = true;
    if (activeBackupState.proc) {
      try { activeBackupState.proc.kill(); } catch {}
    }
    return { success: true };
  }
  return { success: true };
}

/**
 * Pull selected media/document categories via ADB or Windows MTP (WPD) cleanly into destDir.
 */
export async function startEmergencyBackup({ categories = [], destDir = '', mode = 'auto' } = {}, sender = null) {
  if (activeBackupState) {
    return { success: false, error: 'An emergency backup is already running.' };
  }

  const chosenCats = (Array.isArray(categories) ? categories : [])
    .map((c) => BACKUP_CATEGORY_PATHS[c])
    .filter(Boolean);
  if (chosenCats.length === 0) {
    return { success: false, error: 'Select at least one category to rescue.' };
  }

  const baseDir = destDir && fs.existsSync(destDir)
    ? destDir
    : path.join(os.homedir(), 'Desktop');
  const targetRoot = path.join(baseDir, `DriverHub-Rescue-${formatStamp()}`);
  fs.mkdirSync(targetRoot, { recursive: true });

  const adb = getAdbExe();
  const adbDev = mode !== 'mtp' ? await resolveAuthorizedAdbSerial(adb).catch(() => ({ ok: false })) : { ok: false };

  const state = { cancelled: false, proc: null };
  activeBackupState = state;

  try {
    // 1. Authorized ADB pull path
    if (adbDev.ok && adbDev.serial) {
      let pulledCategories = 0;
      const skippedCategories = [];

      for (let i = 0; i < chosenCats.length; i++) {
        if (state.cancelled) break;
        const cat = chosenCats[i];
        emitBackupProgress(sender, {
          active: true,
          percent: Math.round((i / chosenCats.length) * 100),
          category: cat.label,
          detail: `Checking ${cat.label} on device...`
        });

        // Find existing remote paths inside this category
        const checkCmd = cat.adbPaths.map((p) => `[ -d "${p}" ] && echo "${p}"`).join('; ');
        const { stdout: foundOut } = await execFilePromise(
          adb,
          ['-s', adbDev.serial, 'shell', checkCmd],
          { timeout: 5000, windowsHide: true }
        ).catch(() => ({ stdout: '' }));
        const remoteDirs = String(foundOut || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

        if (remoteDirs.length === 0) {
          skippedCategories.push(cat.label);
          continue;
        }

        const catDest = path.join(targetRoot, cat.id);
        fs.mkdirSync(catDest, { recursive: true });

        for (const rPath of remoteDirs) {
          if (state.cancelled) break;
          await new Promise((resolve) => {
            const p = spawn(adb, ['-s', adbDev.serial, 'pull', rPath, catDest], { windowsHide: true });
            state.proc = p;
            let lastLine = '';
            const handleOut = (buf) => {
              const txt = buf.toString().trim();
              if (!txt) return;
              const lines = txt.split(/[\r\n]+/).filter(Boolean);
              const tail = lines[lines.length - 1];
              if (tail && tail !== lastLine) {
                lastLine = tail;
                emitBackupProgress(sender, {
                  active: true,
                  percent: Math.min(95, Math.round(((i + 0.5) / chosenCats.length) * 100)),
                  category: cat.label,
                  detail: tail.slice(0, 120)
                });
              }
            };
            p.stdout?.on('data', handleOut);
            p.stderr?.on('data', handleOut);
            p.on('close', () => {
              if (state.proc === p) state.proc = null;
              resolve();
            });
            p.on('error', () => {
              if (state.proc === p) state.proc = null;
              resolve();
            });
          });
        }

        if (!state.cancelled) pulledCategories++;
      }

      if (state.cancelled) {
        emitBackupProgress(sender, { active: false, cancelled: true, detail: 'Emergency backup cancelled.' });
        return { success: false, cancelled: true, outputDir: targetRoot, error: 'Emergency backup was cancelled.' };
      }

      emitBackupProgress(sender, {
        active: false,
        percent: 100,
        detail: `Saved ${pulledCategories} categories into ${targetRoot}`
      });
      return {
        success: true,
        mode: 'adb',
        outputDir: targetRoot,
        pulledCount: pulledCategories,
        skippedCategories,
        message: pulledCategories > 0
          ? `Rescued ${pulledCategories} folder group(s) to ${targetRoot}`
          : 'Selected folders were empty or absent on phone storage.'
      };
    }

    // 2. Fallback: Windows WPD/MTP folder pull (no ADB needed when phone screen unlocked)
    const targetFolders = [];
    for (const cat of chosenCats) {
      for (const fName of cat.mtpFolders) {
        targetFolders.push({ catId: cat.id, catLabel: cat.label, subPath: fName });
      }
    }
    const jsonList = JSON.stringify(targetFolders).replace(/'/g, "''");
    const safeOutRoot = targetRoot.replace(/'/g, "''");

    const mtpPs = `
$targets = '${jsonList}' | ConvertFrom-Json
$outRoot = '${safeOutRoot}'
$shell = New-Object -ComObject Shell.Application
$thisPC = $shell.Namespace(17)
$portable = $thisPC.Items() | Where-Object { $_.Name -notmatch 'Local Disk|New Volume|Kali|CD Drive|DVD Drive|^[A-Z]:' } | Select-Object -First 1
if (-not $portable) { throw 'No unlocked MTP portable device found.' }
$storage = $portable.GetFolder.Items() | Select-Object -First 1
if (-not $storage) { throw 'Phone storage is locked. Unlock phone (fingerprint/PIN) so folders show in Windows Explorer.' }

$copied = 0
foreach ($t in $targets) {
  $parts = $t.subPath -split '\\\\'
  $curFolder = $storage.GetFolder
  $foundItem = $null
  foreach ($part in $parts) {
    $match = $curFolder.Items() | Where-Object { $_.Name -ieq $part } | Select-Object -First 1
    if (-not $match) { $curFolder = $null; break }
    $foundItem = $match
    $curFolder = $match.GetFolder
  }
  if ($foundItem) {
    $destSub = Join-Path $outRoot $t.catId
    New-Item -ItemType Directory -Force -Path $destSub | Out-Null
    $destNs = $shell.Namespace($destSub)
    if ($destNs) {
      # 16 = Yes to All (unattended Windows Shell copy)
      $destNs.CopyHere($foundItem, 16)
      $copied++
    }
  }
}
[PSCustomObject]@{ copied = $copied } | ConvertTo-Json -Compress
`;

    emitBackupProgress(sender, {
      active: true,
      percent: 30,
      category: 'MTP Storage Transfer',
      detail: 'Copying unlocked phone folders via Windows Portable Device (MTP)...'
    });

    const { stdout: mtpOut } = await runEncodedPs(mtpPs, 600000);
    const parsedMtp = JSON.parse(String(mtpOut || '').replace(/^\uFEFF/, '').trim() || '{"copied":0}');
    emitBackupProgress(sender, { active: false, percent: 100, detail: `MTP Rescue saved to ${targetRoot}` });

    return {
      success: parsedMtp.copied > 0,
      mode: 'mtp',
      outputDir: targetRoot,
      pulledCount: parsedMtp.copied || 0,
      message: parsedMtp.copied > 0
        ? `Copied ${parsedMtp.copied} folder(s) via MTP to ${targetRoot}`
        : 'Selected folders were not exposed in unlocked MTP storage.',
      error: parsedMtp.copied > 0 ? null : 'Could not access those folders over MTP. Keep phone unlocked.'
    };
  } catch (err) {
    emitBackupProgress(sender, { active: false, detail: err?.message || 'Backup failed.' });
    return {
      success: false,
      outputDir: targetRoot,
      error: err?.message || 'Emergency backup failed.'
    };
  } finally {
    if (activeBackupState === state) {
      activeBackupState = null;
    }
  }
}
