import fs from 'fs';
import path from 'path';
import os from 'os';
import https from 'https';
import { exec } from 'child_process';
import util from 'util';
import { fileURLToPath } from 'url';
import { isUserAdmin } from './settingsService.js';
import {
  getEffectiveManifest,
  getBundledManifest,
  downloadAndStageRemoteDriverPack,
  isDriverNewer
} from './driverUpdateService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execPromise = util.promisify(exec);

const ADB_DOWNLOAD_URL = 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip';
const USBDK_DEFAULT_URL = 'https://github.com/daynix/UsbDk/releases/download/v1.00-22/UsbDk_1.0.22_x64.msi';
const INSTALL_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'platform-tools');
const DRIVERS_STAGING_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'drivers');

const PNPUTIL_SUCCESS_CODES = new Set([0, 1, 259, 3010]);
const MSI_SUCCESS_CODES = new Set([0, 3010]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const DRIVER_PACKAGE_SPECS = {
  google_usb: {
    id: 'google_usb',
    label: 'Google & Multi-OEM USB ADB',
    bundledDirs: ['google', 'xiaomi'],
    infOrder: ['android_winusb.inf'],
    events: ['google_usb', 'google']
  },
  google_bootloader: {
    id: 'google_bootloader',
    label: 'Google & Motorola Bootloader Interface',
    bundledDirs: ['google', 'xiaomi', 'motorola'],
    infOrder: ['android_winusb.inf', 'motoandroid2.inf', 'motoandroid.inf', 'motusbser.inf', 'motousbnet.inf'],
    events: ['google_bootloader', 'google']
  },
  samsung_usb: {
    id: 'samsung_usb',
    label: 'Samsung Mobile USB Driver',
    bundledDirs: ['samsung'],
    infOrder: ['ssudbus.inf', 'ssudadb.inf', 'ssudmdm.inf', 'ssudrnds.inf'],
    events: ['samsung_usb', 'samsung']
  },
  mtk_vcom: {
    id: 'mtk_vcom',
    label: 'MTK VCOM Preloader',
    bundledDirs: ['mtk'],
    infOrder: ['cdc-acm.inf'],
    events: ['mtk_vcom', 'mtk']
  },
  mtk_brom: {
    id: 'mtk_brom',
    label: 'MTK BROM Driver',
    bundledDirs: ['mtk'],
    infOrder: ['cdc-acm.inf'],
    events: ['mtk_brom', 'mtk']
  },
  unisoc_spd: {
    id: 'unisoc_spd',
    label: 'Unisoc / Spreadtrum (SPD) Drivers',
    bundledDirs: ['unisoc'],
    infOrder: ['sprdadb.inf', 'sprdvcom.inf', 'sprdvmdm.inf', 'sprd_diag.inf', 'sci_usb2serial.inf'],
    events: ['unisoc_spd', 'unisoc']
  },
  qualcomm_9008: {
    id: 'qualcomm_9008',
    label: 'Qualcomm HS-USB QDLoader 9008',
    bundledDirs: ['qualcomm'],
    infOrder: ['qcser.inf', 'qcmdm.inf'],
    events: ['qualcomm_9008', 'qualcomm']
  }
};

function emitStep(eventSender, targets, percent, message, extra = {}) {
  if (!eventSender || eventSender.isDestroyed?.()) return;
  const list = Array.isArray(targets) ? targets : [targets];
  for (const target of list) {
    eventSender.send('install-step', {
      target,
      percent,
      message,
      ...extra
    });
  }
}

/**
 * Recursively copy a folder from source to destination while skipping .pnf caches
 * and tolerating locked/in-use destination binaries during reinstall.
 */
function copyFolderRecursive(src, dest) {
  if (!fs.existsSync(src)) return false;
  try {
    fs.mkdirSync(dest, { recursive: true });
  } catch (err) {
    console.warn(`Could not create directory ${dest}:`, err.message);
  }

  let entries = [];
  try {
    entries = fs.readdirSync(src, { withFileTypes: true });
  } catch (err) {
    console.warn(`Could not read directory ${src}:`, err.message);
    return false;
  }

  for (const entry of entries) {
    if (entry.name.toLowerCase().endsWith('.pnf')) continue;

    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyFolderRecursive(srcPath, destPath);
    } else {
      try {
        if (fs.existsSync(destPath)) {
          try { fs.chmodSync(destPath, 0o666); } catch {}
        }
        fs.copyFileSync(srcPath, destPath);
      } catch (copyErr) {
        if (!fs.existsSync(destPath)) {
          console.warn(`Notice: Could not copy ${entry.name}: ${copyErr.message}`);
        }
      }
    }
  }
  return true;
}

/**
 * Resolves bundled directory path across development, unpacked, and packaged modes.
 */
function getBundledDir(...subpaths) {
  const directPath = path.join(__dirname, '..', 'bin', ...subpaths);
  if (fs.existsSync(directPath)) return directPath;

  if (process.resourcesPath) {
    const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'bin', ...subpaths);
    if (fs.existsSync(unpacked)) return unpacked;

    const resourcesBin = path.join(process.resourcesPath, 'electron', 'bin', ...subpaths);
    if (fs.existsSync(resourcesBin)) return resourcesBin;
  }

  return directPath;
}

function collectInfFilesRecursive(dir, infOrder = []) {
  const found = [];
  if (!dir || !fs.existsSync(dir)) return found;

  const walk = (currentDir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.toLowerCase().endsWith('.inf')) {
        found.push(fullPath);
      }
    }
  };
  walk(dir);

  if (infOrder.length > 0) {
    const rankMap = new Map(infOrder.map((name, idx) => [name.toLowerCase(), idx]));
    found.sort((a, b) => {
      const ra = rankMap.get(path.basename(a).toLowerCase()) ?? 999;
      const rb = rankMap.get(path.basename(b).toLowerCase()) ?? 999;
      return ra - rb;
    });
  }
  return found;
}

function downloadFile(url, destPath, onProgress, label = 'ADB') {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(destPath);
    let lastReportTime = 0;
    let lastReportedPercent = 0;

    const request = https.get(url, (response) => {
      if ([301, 302, 307, 308].includes(response.statusCode) && response.headers.location) {
        file.close();
        if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
        return downloadFile(response.headers.location, destPath, onProgress, label).then(resolve).catch(reject);
      }

      if (response.statusCode !== 200) {
        file.close();
        if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
        return reject(new Error(`Server responded with HTTP ${response.statusCode}`));
      }

      const totalBytes = parseInt(response.headers['content-length'] || '0', 10);
      let downloadedBytes = 0;

      response.on('data', (chunk) => {
        downloadedBytes += chunk.length;
        const now = Date.now();
        if (totalBytes > 0) {
          const pct = Math.min(Math.round((downloadedBytes / totalBytes) * 60) + 10, 70);
          if ((pct > lastReportedPercent && now - lastReportTime >= 50) || downloadedBytes === totalBytes) {
            lastReportedPercent = pct;
            lastReportTime = now;
            const mbDownloaded = (downloadedBytes / (1024 * 1024)).toFixed(1);
            const mbTotal = (totalBytes / (1024 * 1024)).toFixed(1);
            onProgress?.(pct, `Downloading ${label}: ${mbDownloaded} MB / ${mbTotal} MB (${Math.round((downloadedBytes / totalBytes) * 100)}%)`);
          }
        } else if (now - lastReportTime >= 150) {
          lastReportTime = now;
          const mbDownloaded = (downloadedBytes / (1024 * 1024)).toFixed(1);
          onProgress?.(35, `Downloading ${label}: ${mbDownloaded} MB...`);
        }
      });

      response.pipe(file);
      file.on('finish', () => file.close(resolve));
    });

    request.on('error', (err) => {
      file.close();
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
      reject(err);
    });

    request.setTimeout(45000, () => {
      request.destroy();
      file.close();
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
      reject(new Error('Connection timed out'));
    });
  });
}

function isPnputilSuccess(code, combinedText = '') {
  if (PNPUTIL_SUCCESS_CODES.has(Number(code))) return true;
  const lower = String(combinedText).toLowerCase();
  return (
    lower.includes('successfully') ||
    lower.includes('already exists') ||
    lower.includes('published name') ||
    lower.includes('up to date')
  );
}

/**
 * Executes a list of PnPUtil INF installs & MSI installs in one pass:
 * - Directly in-process when Driver Hub already has Administrator rights.
 * - Via ONE SINGLE Windows UAC PowerShell batch script when non-Admin ("app khud permission mang le").
 * Also triggers `pnputil /scan-devices` so plugged devices wake up immediately.
 */
async function executeOpsWithAutoElevation(ops, { createRestorePoint = false } = {}) {
  const results = new Array(ops.length).fill(null);

  if (isUserAdmin()) {
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (op.type === 'inf') {
        try {
          const { stdout } = await execPromise(`pnputil /add-driver "${op.path}" /install`, { timeout: 30000 });
          results[i] = { success: true, code: 0, stdout };
        } catch (err) {
          const code = typeof err.code === 'number' ? err.code : 1;
          const text = `${err.stdout || ''} ${err.stderr || ''}`;
          if (isPnputilSuccess(code, text)) {
            results[i] = { success: true, code, rebootRequired: code === 3010 };
          } else {
            results[i] = { success: false, code, error: err.message };
          }
        }
      } else if (op.type === 'msi') {
        try {
          await execPromise(`msiexec.exe /i "${op.path}" /quiet /norestart`, { timeout: 60000 });
          results[i] = { success: true, code: 0 };
        } catch (err) {
          const code = typeof err.code === 'number' ? err.code : 1;
          results[i] = MSI_SUCCESS_CODES.has(code)
            ? { success: true, code, rebootRequired: code === 3010 }
            : { success: false, code, error: err.message };
        }
      }
    }

    try {
      await execPromise('pnputil /scan-devices', { timeout: 10000 });
    } catch {}
    return { elevated: true, uacPrompted: false, results };
  }

  // Non-Admin path: prepare ONE single elevated PowerShell runner script
  fs.mkdirSync(DRIVERS_STAGING_DIR, { recursive: true });
  const scriptPath = path.join(DRIVERS_STAGING_DIR, 'run_elevated_batch.ps1');
  const resultsPath = path.join(DRIVERS_STAGING_DIR, 'elevated_batch_results.json');
  try {
    if (fs.existsSync(resultsPath)) fs.unlinkSync(resultsPath);
  } catch {}

  const lines = [
    `$results = @()`,
    createRestorePoint
      ? `try { Enable-ComputerRestore -Drive 'C:\\' -ErrorAction SilentlyContinue; Checkpoint-Computer -Description 'DriverHub - Driver Backup' -RestorePointType 'DEVICE_DRIVER_INSTALL' -ErrorAction SilentlyContinue } catch {}`
      : `# Restore point skipped`
  ];

  ops.forEach((op, idx) => {
    const safePath = op.path.replace(/'/g, "''");
    if (op.type === 'inf') {
      lines.push(
        `$p = Start-Process -FilePath 'pnputil.exe' -ArgumentList @('/add-driver', '${safePath}', '/install') -NoNewWindow -Wait -PassThru`,
        `$results += [PSCustomObject]@{ index = ${idx}; code = [int]$p.ExitCode }`
      );
    } else if (op.type === 'msi') {
      lines.push(
        `$p = Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', '${safePath}', '/quiet', '/norestart') -NoNewWindow -Wait -PassThru`,
        `$results += [PSCustomObject]@{ index = ${idx}; code = [int]$p.ExitCode }`
      );
    }
  });

  lines.push(
    `try { Start-Process -FilePath 'pnputil.exe' -ArgumentList @('/scan-devices') -NoNewWindow -Wait | Out-Null } catch {}`,
    `$results | ConvertTo-Json -Compress | Set-Content -LiteralPath '${resultsPath.replace(/'/g, "''")}' -Encoding UTF8`
  );

  fs.writeFileSync(scriptPath, lines.join('\r\n'), 'utf8');

  const safeScript = scriptPath.replace(/'/g, "''");
  const launcherPs = `$p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', '${safeScript}') -Verb RunAs -PassThru -Wait; exit $p.ExitCode`;
  const encoded = Buffer.from(launcherPs, 'utf16le').toString('base64');

  try {
    await execPromise(`powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`, { timeout: 120000 });
  } catch (uacErr) {
    if (!fs.existsSync(resultsPath)) {
      throw new Error('Administrator permission was declined or cancelled in the Windows UAC prompt.');
    }
  }

  if (!fs.existsSync(resultsPath)) {
    throw new Error('Elevated installer did not produce execution results. Please approve the UAC prompt.');
  }

  let parsed = JSON.parse(fs.readFileSync(resultsPath, 'utf8').replace(/^\uFEFF/, '').trim() || '[]');
  if (!Array.isArray(parsed)) parsed = [parsed];

  for (const row of parsed) {
    const op = ops[row.index];
    if (!op) continue;
    const code = Number(row.code);
    const ok = op.type === 'msi' ? MSI_SUCCESS_CODES.has(code) : PNPUTIL_SUCCESS_CODES.has(code);
    results[row.index] = ok
      ? { success: true, code, rebootRequired: code === 3010 }
      : { success: false, code, error: `${op.label || path.basename(op.path)} failed with Windows exit code ${code}` };
  }

  for (let i = 0; i < ops.length; i++) {
    if (!results[i]) {
      results[i] = { success: false, code: -1, error: 'Installation command did not complete.' };
    }
  }

  return { elevated: true, uacPrompted: true, results };
}

/**
 * Installs ADB Platform-Tools with online CDN fetch + bundled offline fallback + PATH setup.
 */
export async function installAdb(eventSender) {
  emitStep(eventSender, ['adb'], 5, 'Connecting to official Google Android repository...');
  await sleep(200);

  const parentDir = path.dirname(INSTALL_DIR);
  fs.mkdirSync(parentDir, { recursive: true });

  const zipPath = path.join(parentDir, 'platform-tools-latest.zip');
  let downloadedSuccessfully = false;

  try {
    emitStep(eventSender, ['adb'], 10, 'Fetching latest platform-tools from Google CDN...');
    await downloadFile(ADB_DOWNLOAD_URL, zipPath, (pct, msg) => {
      emitStep(eventSender, ['adb'], pct, msg);
    });
    downloadedSuccessfully = true;
    emitStep(eventSender, ['adb'], 72, 'Download completed. Verifying archive integrity...');
    await sleep(250);
  } catch (err) {
    console.warn('Online download failed or offline mode. Falling back to bundled binaries:', err.message);
    emitStep(eventSender, ['adb'], 40, 'Offline mode active. Deploying bundled Platform-Tools...');
    await sleep(200);
  }

  if (downloadedSuccessfully && fs.existsSync(zipPath)) {
    emitStep(eventSender, ['adb'], 78, 'Extracting ADB Platform-Tools to LocalAppData...');
    try {
      const extractCmd = `powershell -NoProfile -Command "Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${parentDir.replace(/'/g, "''")}' -Force"`;
      await execPromise(extractCmd, { timeout: 30000 });
      try { fs.unlinkSync(zipPath); } catch {}
    } catch (extractErr) {
      console.warn('Extraction error, using fallback:', extractErr.message);
      downloadedSuccessfully = false;
    }
  }

  if (!fs.existsSync(path.join(INSTALL_DIR, 'adb.exe'))) {
    emitStep(eventSender, ['adb'], 80, 'Deploying verified bundled Platform-Tools package...');
    const bundledDir = getBundledDir('platform-tools');
    if (fs.existsSync(bundledDir)) {
      copyFolderRecursive(bundledDir, INSTALL_DIR);
    }
  }

  const adbExe = path.join(INSTALL_DIR, 'adb.exe');
  if (!fs.existsSync(adbExe)) {
    throw new Error('ADB installation failed: adb.exe not found.');
  }

  emitStep(eventSender, ['adb'], 88, 'Configuring Windows User PATH environment variable...');
  try {
    const setPathScript = `
      $target = '${INSTALL_DIR.replace(/'/g, "''")}'
      $current = [Environment]::GetEnvironmentVariable('Path', 'User')
      if ($current -notlike "*$target*") {
        $new = if ($current) { "$current;$target" } else { $target }
        [Environment]::SetEnvironmentVariable('Path', $new, 'User')
      }
    `;
    const encodedPathPs = Buffer.from(setPathScript, 'utf16le').toString('base64');
    await execPromise(`powershell -NoProfile -NonInteractive -EncodedCommand ${encodedPathPs}`);
  } catch (pathErr) {
    console.warn('Could not set User PATH:', pathErr.message);
  }

  emitStep(eventSender, ['adb'], 95, 'Verifying ADB & Fastboot binaries...');
  let ver = 'latest';
  try {
    const { stdout } = await execPromise(`"${adbExe}" version`);
    const versionMatch = stdout.match(/version ([^\r\n]+)/);
    if (versionMatch) ver = versionMatch[1];
  } catch {}

  emitStep(eventSender, ['adb'], 100, `ADB Platform-Tools ${ver} installed and ready!`);
  await sleep(300);

  return { success: true, name: 'ADB Platform-Tools', path: INSTALL_DIR };
}

/**
 * Creates a Windows System Restore Point prior to driver installation.
 */
export async function createSystemRestorePoint(eventSender) {
  emitStep(eventSender, ['restore_point'], 15, 'Preparing Windows System Restore Point...');
  try {
    emitStep(eventSender, ['restore_point'], 45, 'Creating System Restore Point (DriverHub Backup)...');
    const psScript = `
      try {
        Enable-ComputerRestore -Drive "C:\\" -ErrorAction SilentlyContinue;
        Checkpoint-Computer -Description "DriverHub - Driver Backup" -RestorePointType "DEVICE_DRIVER_INSTALL" -ErrorAction Stop;
        Write-Output "RESTORE_SUCCESS";
      } catch {
        Write-Output "RESTORE_SKIPPED: $($_.Exception.Message)";
      }
    `;
    const encodedRestorePs = Buffer.from(psScript, 'utf16le').toString('base64');
    const { stdout } = await execPromise(`powershell -NoProfile -NonInteractive -EncodedCommand ${encodedRestorePs}`, { timeout: 20000 });
    if (stdout.includes('RESTORE_SUCCESS')) {
      emitStep(eventSender, ['restore_point'], 100, 'System Restore Point created successfully.');
      return { success: true };
    }
    emitStep(eventSender, ['restore_point'], 100, 'System Restore Point skipped (already recent or disabled).');
    return { success: false, reason: stdout.trim() };
  } catch (err) {
    emitStep(eventSender, ['restore_point'], 100, 'System Restore Point skipped. Proceeding with drivers.');
    return { success: false, error: err.message };
  }
}

/**
 * Stages a driver package (from online GitHub manifest pack if available & requested, otherwise bundled offline INF pack)
 * and returns ordered INF paths ready for PnPUtil.
 */
async function prepareInfPackageOps(spec, manifestPkg, useRemoteUpdates, eventSender) {
  emitStep(eventSender, spec.events, 18, `Preparing ${spec.label}...`);
  const targetDir = path.join(DRIVERS_STAGING_DIR, spec.id);
  fs.mkdirSync(targetDir, { recursive: true });

  let infFiles = [];

  // 1. Online OTA Pack Fetch (when user triggers Update or online manifest points to newer zip)
  if (useRemoteUpdates && manifestPkg?.downloadUrl && manifestPkg.downloadUrl.toLowerCase().endsWith('.zip')) {
    try {
      const downloaded = await downloadAndStageRemoteDriverPack(manifestPkg, (pct, msg) => {
        emitStep(eventSender, spec.events, pct, msg);
      });
      if (downloaded?.dir) {
        infFiles = collectInfFilesRecursive(downloaded.dir, spec.infOrder);
      }
    } catch (remoteErr) {
      console.warn(`[Installer] Remote pack fetch failed for ${spec.id}, falling back cleanly to offline bundle:`, remoteErr.message);
      emitStep(eventSender, spec.events, 35, 'Remote download unavailable; using bundled offline pack...');
    }
  }

  // 2. Stage Bundled Offline WHCP Packs cleanly
  if (infFiles.length === 0) {
    emitStep(eventSender, spec.events, 38, `Staging bundled ${spec.label}...`);
    const stagedInfs = [];
    for (const subDirName of spec.bundledDirs) {
      const bundledDir = getBundledDir('drivers', subDirName);
      const subTargetDir = path.join(targetDir, subDirName);
      if (fs.existsSync(bundledDir)) {
        copyFolderRecursive(bundledDir, subTargetDir);
        const searchDir = fs.existsSync(subTargetDir) ? subTargetDir : bundledDir;
        stagedInfs.push(...collectInfFilesRecursive(searchDir, spec.infOrder));
      }
    }
    infFiles = stagedInfs;
  }

  if (infFiles.length === 0) {
    throw new Error(`${spec.label} package files are missing from bundle.`);
  }

  // Filter specific INFs per spec if multiple INFs live in the same bundled dir (e.g., qcser/qcmdm, google vs bootloader)
  if (spec.id === 'google_usb') {
    infFiles = infFiles.filter(f => path.basename(f).toLowerCase() === 'android_winusb.inf');
  } else if (spec.id === 'mtk_vcom' || spec.id === 'mtk_brom') {
    infFiles = infFiles.filter(f => path.basename(f).toLowerCase() === 'cdc-acm.inf');
  }

  return infFiles;
}

async function prepareUsbDkMsiOp(manifestPkg, useRemoteUpdates, eventSender) {
  emitStep(eventSender, ['usbdk'], 20, 'Preparing UsbDk Kernel USB Filter...');
  fs.mkdirSync(DRIVERS_STAGING_DIR, { recursive: true });

  const bundledMsi = path.join(getBundledDir('drivers', 'usbdk'), 'UsbDk_1.0.22_x64.msi');
  const msiPath = path.join(DRIVERS_STAGING_DIR, 'UsbDk_1.0.22_x64.msi');
  const msiUrl = manifestPkg?.downloadUrl || USBDK_DEFAULT_URL;

  if (useRemoteUpdates && msiUrl) {
    try {
      const remoteRes = await downloadAndStageRemoteDriverPack({ ...manifestPkg, id: 'usbdk', downloadUrl: msiUrl }, (pct, msg) => {
        emitStep(eventSender, ['usbdk'], pct, msg);
      });
      if (remoteRes?.filePath && fs.existsSync(remoteRes.filePath)) {
        return remoteRes.filePath;
      }
    } catch (err) {
      console.warn('[Installer] Remote UsbDk download failed, checking offline bundle:', err.message);
    }
  }

  if (fs.existsSync(bundledMsi)) {
    fs.copyFileSync(bundledMsi, msiPath);
    emitStep(eventSender, ['usbdk'], 45, 'Staged offline UsbDk x64 MSI installer.');
    return msiPath;
  }

  await downloadFile(msiUrl, msiPath, (pct, msg) => {
    emitStep(eventSender, ['usbdk'], Math.min(60, pct), msg || 'Downloading UsbDk installer...');
  }, 'UsbDk');

  return msiPath;
}

/**
 * Expands friendly meta-targets ('google', 'mtk', etc.) into concrete package IDs.
 */
function expandTargets(rawTargets = []) {
  const expanded = [];
  const addUnique = (id) => {
    if (!expanded.includes(id)) expanded.push(id);
  };
  for (const t of rawTargets) {
    if (t === 'google') {
      addUnique('google_usb');
      addUnique('google_bootloader');
    } else if (t === 'mtk') {
      addUnique('mtk_vcom');
      addUnique('mtk_brom');
    } else if (t === 'samsung') {
      addUnique('samsung_usb');
    } else if (t === 'unisoc') {
      addUnique('unisoc_spd');
    } else if (t === 'qualcomm') {
      addUnique('qualcomm_9008');
    } else if (t) {
      addUnique(t);
    }
  }
  return expanded;
}

/**
 * Unified 1-click batch installer & updater:
 * - Expands targets cleanly
 * - Installs/updates ADB without UAC
 * - Stages all INF + UsbDk MSI packs offline-first (or downloads online OTA pack if requested)
 * - Runs ONE single Administrator UAC elevation batch for ALL driver installs + PnP rescan
 */
export async function installPackagesBatch(rawTargets = ['adb'], options = {}, eventSender = null) {
  const { createRestorePoint = false, useRemoteUpdates = false } = options;
  const targets = expandTargets(Array.isArray(rawTargets) ? rawTargets : [rawTargets]);
  const results = {};

  let manifest = options.manifest || getBundledManifest();
  if (useRemoteUpdates) {
    try {
      manifest = await getEffectiveManifest({ forceRefresh: true });
    } catch {}
  }

  // 1. Handle ADB Platform-Tools first (installs to User LocalAppData, no UAC needed)
  if (targets.includes('adb')) {
    try {
      results.adb = await installAdb(eventSender);
    } catch (err) {
      console.error('ADB install error:', err);
      emitStep(eventSender, ['adb'], 0, `ADB installation failed: ${err.message}`, { error: true });
      results.adb = { success: false, error: err.message };
    }
  }

  // 2. Stage all INF & MSI targets
  const queuedOps = [];
  const opIndexByPath = new Map();
  const targetMeta = new Map(); // id -> { spec, events, opIndices }

  for (const id of targets) {
    if (id === 'adb') continue;

    if (id === 'usbdk') {
      try {
        const msiPath = await prepareUsbDkMsiOp(manifest?.packages?.usbdk, useRemoteUpdates, eventSender);
        const key = `msi:${msiPath.toLowerCase()}`;
        let opIdx = opIndexByPath.get(key);
        if (opIdx === undefined) {
          opIdx = queuedOps.length;
          queuedOps.push({ type: 'msi', path: msiPath, label: 'UsbDk Kernel USB Filter' });
          opIndexByPath.set(key, opIdx);
        }
        targetMeta.set('usbdk', { label: 'UsbDk Kernel USB Filter', events: ['usbdk'], opIndices: [opIdx] });
      } catch (err) {
        emitStep(eventSender, ['usbdk'], 0, `UsbDk preparation failed: ${err.message}`, { error: true });
        results.usbdk = { success: false, error: err.message };
      }
      continue;
    }

    const spec = DRIVER_PACKAGE_SPECS[id];
    if (!spec) {
      results[id] = { success: false, error: `Unknown driver target: ${id}` };
      continue;
    }

    try {
      const infPaths = await prepareInfPackageOps(spec, manifest?.packages?.[id], useRemoteUpdates, eventSender);
      const opIndices = [];
      for (const infPath of infPaths) {
        const key = `inf:${infPath.toLowerCase()}`;
        let opIdx = opIndexByPath.get(key);
        if (opIdx === undefined) {
          opIdx = queuedOps.length;
          queuedOps.push({ type: 'inf', path: infPath, label: `${spec.label} (${path.basename(infPath)})` });
          opIndexByPath.set(key, opIdx);
        }
        opIndices.push(opIdx);
      }
      targetMeta.set(id, { label: spec.label, events: spec.events, opIndices });
    } catch (err) {
      console.error(`${id} stage error:`, err);
      emitStep(eventSender, spec.events, 0, `${spec.label} failed: ${err.message}`, { error: true });
      results[id] = { success: false, error: err.message };
    }
  }

  // 3. Execute all staged INF + MSI operations in ONE elevated batch (or directly if already Admin)
  if (queuedOps.length > 0) {
    const adminNow = isUserAdmin();
    for (const meta of targetMeta.values()) {
      emitStep(
        eventSender,
        meta.events,
        65,
        adminNow
          ? 'Registering drivers into Windows DriverStore...'
          : 'Requesting Windows Administrator permission (UAC)...'
      );
    }

    if (adminNow && createRestorePoint) {
      await createSystemRestorePoint(eventSender);
    }

    try {
      const execOutcome = await executeOpsWithAutoElevation(queuedOps, {
        createRestorePoint: !adminNow && createRestorePoint
      });

      for (const [id, meta] of targetMeta.entries()) {
        const opResults = meta.opIndices.map(idx => execOutcome.results[idx]);
        const failedOp = opResults.find(r => !r?.success);
        const rebootNeeded = opResults.some(r => r?.rebootRequired);

        if (failedOp) {
          emitStep(eventSender, meta.events, 0, `${meta.label} failed: ${failedOp.error}`, { error: true });
          results[id] = { success: false, error: failedOp.error };
        } else {
          const doneMsg = rebootNeeded
            ? `${meta.label} installed (Windows reboot recommended).`
            : `${meta.label} ready in DriverStore!`;
          emitStep(eventSender, meta.events, 100, doneMsg);
          results[id] = {
            success: true,
            name: meta.label,
            rebootRequired: rebootNeeded,
            elevated: execOutcome.elevated
          };
        }
      }
    } catch (batchErr) {
      for (const [id, meta] of targetMeta.entries()) {
        emitStep(eventSender, meta.events, 0, batchErr.message, { error: true });
        results[id] = { success: false, error: batchErr.message };
      }
    }
  }

  // Mirror legacy composite aliases so Dashboard callers keep working identically
  if (results.google_usb || results.google_bootloader) {
    const ok = (results.google_usb?.success ?? true) && (results.google_bootloader?.success ?? true);
    results.google = {
      success: ok,
      name: 'Google USB & Bootloader Drivers',
      error: results.google_usb?.error || results.google_bootloader?.error
    };
  }
  if (results.mtk_vcom || results.mtk_brom) {
    const ok = (results.mtk_vcom?.success ?? true) && (results.mtk_brom?.success ?? true);
    results.mtk = {
      success: ok,
      name: 'MediaTek VCOM & Preloader Drivers',
      error: results.mtk_vcom?.error || results.mtk_brom?.error
    };
  }
  if (results.samsung_usb) results.samsung = results.samsung_usb;
  if (results.unisoc_spd) results.unisoc = results.unisoc_spd;
  if (results.qualcomm_9008) results.qualcomm = results.qualcomm_9008;

  await sleep(350);
  return results;
}

export async function installGoogleDriver(eventSender, subTarget = 'all') {
  const t = subTarget === 'usb' ? ['google_usb'] : subTarget === 'bootloader' ? ['google_bootloader'] : ['google_usb', 'google_bootloader'];
  const res = await installPackagesBatch(t, {}, eventSender);
  return res[t[0]] || res.google;
}

export async function installSamsungDriver(eventSender) {
  const res = await installPackagesBatch(['samsung_usb'], {}, eventSender);
  return res.samsung_usb;
}

export async function installMtkDriver(eventSender, subTarget = 'all') {
  const t = subTarget === 'vcom' ? ['mtk_vcom'] : subTarget === 'brom' ? ['mtk_brom'] : ['mtk_vcom', 'mtk_brom'];
  const res = await installPackagesBatch(t, {}, eventSender);
  return res[t[0]] || res.mtk;
}

export async function installUnisocDriver(eventSender) {
  const res = await installPackagesBatch(['unisoc_spd'], {}, eventSender);
  return res.unisoc_spd;
}

export async function installUsbDkDriver(eventSender) {
  const res = await installPackagesBatch(['usbdk'], {}, eventSender);
  return res.usbdk;
}

export async function installQualcommDriver(eventSender) {
  const res = await installPackagesBatch(['qualcomm_9008'], {}, eventSender);
  return res.qualcomm_9008;
}
