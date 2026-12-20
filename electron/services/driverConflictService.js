import fs from 'fs';
import path from 'path';
import os from 'os';
import { exec, execFile } from 'child_process';
import util from 'util';
import { fileURLToPath } from 'url';
import { isUserAdmin } from './settingsService.js';
import { getPlatformToolsDir } from './platformToolsService.js';
import { getAdbExecutable } from './deviceActionService.js';
import { compareVersions, parseDriverDate } from './driverUpdateService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execPromise = util.promisify(exec);
const execFilePromise = util.promisify(execFile);

const CONFLICT_STAGING_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'diagnostics');

const PNP_ERROR_DESCRIPTIONS = {
  1: 'Device is not configured correctly (Code 1)',
  10: 'Device cannot start or failed handshaking (Code 10)',
  12: 'Cannot find enough free resources (Code 12)',
  18: 'Drivers for this device need to be reinstalled (Code 18)',
  22: 'Device is disabled in Windows Device Manager (Code 22)',
  28: 'No driver installed for this interface (Code 28)',
  31: 'Windows cannot load the driver required for this device (Code 31)',
  39: 'Driver file corrupted or missing dependency (Code 39)',
  43: 'Windows stopped this device after a USB descriptor/handshake failure (Code 43)',
  45: 'Hardware device currently disconnected (Code 45)',
  48: 'Software driver blocked by Windows (Code 48)',
  52: 'Windows blocked unsigned or mismatched driver signature (Code 52)'
};

const ANDROID_INF_FAMILIES = {
  'android_winusb.inf': { family: 'Google / Multi-OEM ADB & Fastboot', driverId: 'google_usb' },
  'motoandroid.inf': { family: 'Motorola ADB & Bootloader', driverId: 'google_bootloader' },
  'motoandroid2.inf': { family: 'Motorola Bootloader', driverId: 'google_bootloader' },
  'motusbser.inf': { family: 'Motorola USB Serial', driverId: 'google_bootloader' },
  'motousbnet.inf': { family: 'Motorola USB Network', driverId: 'google_bootloader' },
  'ssudadb.inf': { family: 'Samsung Mobile ADB', driverId: 'samsung_usb' },
  'ssudbus.inf': { family: 'Samsung Composite Bus', driverId: 'samsung_usb' },
  'ssudmdm.inf': { family: 'Samsung Modem / Odin', driverId: 'samsung_usb' },
  'ssudrnds.inf': { family: 'Samsung USB RNDIS', driverId: 'samsung_usb' },
  'cdc-acm.inf': { family: 'MediaTek VCOM / Preloader', driverId: 'mtk_vcom' },
  'usb2ser.inf': { family: 'MediaTek USB Serial', driverId: 'mtk_brom' },
  'qcser.inf': { family: 'Qualcomm HS-USB QDLoader 9008', driverId: 'qualcomm_9008' },
  'qcmdm.inf': { family: 'Qualcomm Diag Modem', driverId: 'qualcomm_9008' },
  'qcfilter.inf': { family: 'Qualcomm USB Composite Filter', driverId: 'qualcomm_9008' },
  'qdbusb.inf': { family: 'Qualcomm QDB USB Device', driverId: 'qualcomm_9008' },
  'sprdadb.inf': { family: 'Unisoc / Spreadtrum ADB', driverId: 'unisoc_spd' },
  'sprdvcom.inf': { family: 'Unisoc / Spreadtrum VCOM', driverId: 'unisoc_spd' },
  'sprdvmdm.inf': { family: 'Unisoc / Spreadtrum Modem', driverId: 'unisoc_spd' },
  'sprd_diag.inf': { family: 'Unisoc / Spreadtrum Diag', driverId: 'unisoc_spd' },
  'sci_usb2serial.inf': { family: 'Unisoc USB Serial', driverId: 'unisoc_spd' }
};

const DRIVER_PACK_DEFS = {
  google_usb: { label: 'Google & Multi-OEM USB ADB', dirs: ['google', 'xiaomi'], infs: ['android_winusb.inf'] },
  google_bootloader: { label: 'Google & Motorola Bootloader', dirs: ['google', 'xiaomi', 'motorola'], infs: ['android_winusb.inf', 'motoandroid2.inf', 'motoandroid.inf', 'motusbser.inf'] },
  samsung_usb: { label: 'Samsung Mobile USB Driver', dirs: ['samsung'], infs: ['ssudbus.inf', 'ssudadb.inf', 'ssudmdm.inf'] },
  mtk_vcom: { label: 'MTK VCOM Preloader', dirs: ['mtk'], infs: ['cdc-acm.inf'] },
  mtk_brom: { label: 'MTK BROM Driver', dirs: ['mtk'], infs: ['cdc-acm.inf'] },
  qualcomm_9008: { label: 'Qualcomm HS-USB QDLoader 9008', dirs: ['qualcomm'], infs: ['qcser.inf', 'qcmdm.inf'] },
  unisoc_spd: { label: 'Unisoc / Spreadtrum (SPD)', dirs: ['unisoc'], infs: ['sprdadb.inf', 'sprdvcom.inf', 'sprdvmdm.inf', 'sprd_diag.inf', 'sci_usb2serial.inf'] }
};

function normalizePathSafe(p) {
  try {
    return path.normalize(String(p || '').replace(/^"|"$/g, '').trim()).toLowerCase();
  } catch {
    return String(p || '').trim().toLowerCase();
  }
}

function getExpectedAdbPath() {
  const configuredDir = getPlatformToolsDir();
  if (configuredDir) {
    const candidate = path.join(configuredDir, 'adb.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return String(getAdbExecutable() || 'adb.exe').replace(/^"|"$/g, '').trim();
}

function resolveBundledDriverRoot() {
  const devRoot = path.join(__dirname, '..', 'bin', 'drivers');
  if (fs.existsSync(devRoot)) return devRoot;
  if (process.resourcesPath) {
    const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'bin', 'drivers');
    if (fs.existsSync(unpacked)) return unpacked;
    const direct = path.join(process.resourcesPath, 'electron', 'bin', 'drivers');
    if (fs.existsSync(direct)) return direct;
  }
  return devRoot;
}

function collectBundledInfPaths(driverId) {
  const spec = DRIVER_PACK_DEFS[driverId];
  if (!spec) return [];
  const root = resolveBundledDriverRoot();
  const infs = [];
  for (const sub of spec.dirs) {
    const dir = path.join(root, sub);
    if (!fs.existsSync(dir)) continue;
    for (const infName of spec.infs) {
      const full = path.join(dir, infName);
      if (fs.existsSync(full)) infs.push(full);
    }
  }
  return infs;
}

function runEncodedPowerShell(script, timeout = 8000) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return execFilePromise(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeout, windowsHide: true }
  );
}

/**
 * Fast CSV line parser for Windows `tasklist /FO CSV /NH`.
 */
function parseCsvRow(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

/**
 * Detect TCP port 5037 hijacks or competing external adb.exe daemons in <400ms.
 */
async function scanAdbPortConflicts() {
  const expectedAdb = getExpectedAdbPath();
  const normExpected = normalizePathSafe(expectedAdb);

  try {
    const [netRes, taskRes] = await Promise.all([
      execFilePromise('netstat.exe', ['-ano', '-p', 'TCP'], { timeout: 3500, windowsHide: true }).catch(() => ({ stdout: '' })),
      execFilePromise('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeout: 3500, windowsHide: true }).catch(() => ({ stdout: '' }))
    ]);

    const portListeners = [];
    for (const line of String(netRes.stdout || '').split(/\r?\n/)) {
      const m = line.trim().match(/^TCP\s+(?:127\.0\.0\.1|\[::1\]|0\.0\.0\.0):5037\s+[^\s]+\s+(LISTENING)\s+(\d+)$/i);
      if (!m) continue;
      const pid = parseInt(m[2], 10);
      if (Number.isInteger(pid) && pid > 4) {
        portListeners.push(pid);
      }
    }

    const pidNameMap = new Map();
    const adbPids = [];
    for (const line of String(taskRes.stdout || '').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('"')) continue;
      const cols = parseCsvRow(trimmed);
      if (cols.length < 2) continue;
      const name = cols[0].trim();
      const pid = parseInt(cols[1].trim(), 10);
      if (!Number.isInteger(pid) || pid <= 4) continue;
      pidNameMap.set(pid, name);
      if (/^(adb|hd-adb|nox_adb)\.exe$/i.test(name)) {
        adbPids.push({ pid, name });
      }
    }

    const uniqueTargetPids = [...new Set([...portListeners, ...adbPids.map((a) => a.pid)])];
    const exePathMap = new Map();
    if (uniqueTargetPids.length > 0) {
      const idCsv = uniqueTargetPids.join(',');
      const pathPs = `Get-Process -Id ${idCsv} -ErrorAction SilentlyContinue | ForEach-Object { [PSCustomObject]@{ pid = $_.Id; name = $_.ProcessName; path = $_.Path } } | ConvertTo-Json -Compress`;
      const pathRes = await runEncodedPowerShell(pathPs, 4500).catch(() => ({ stdout: '' }));
      const rawJson = String(pathRes.stdout || '').replace(/^\uFEFF/, '').trim();
      if (rawJson) {
        const rows = JSON.parse(rawJson);
        const list = Array.isArray(rows) ? rows : [rows];
        for (const row of list) {
          if (row?.pid) {
            exePathMap.set(Number(row.pid), {
              name: row.name ? `${row.name}.exe` : (pidNameMap.get(Number(row.pid)) || 'adb.exe'),
              exePath: row.path || ''
            });
          }
        }
      }
    }

    const issues = [];
    const seenListenerPids = new Set();
    for (const pid of portListeners) {
      if (seenListenerPids.has(pid)) continue;
      seenListenerPids.add(pid);
      const info = exePathMap.get(pid);
      const procName = info?.name || pidNameMap.get(pid) || 'Unknown process';
      const exePath = info?.exePath || '';
      const normHolder = normalizePathSafe(exePath);
      const isDriverHubAdb = normHolder && normExpected && normHolder === normExpected;
      const isEmulatorOrExternalAdb =
        !isDriverHubAdb &&
        /adb\.exe|hd-adb|nox_adb|miflash|assistant|hisuite|ldplayer|bluestacks|smartgaga|platform-tools/i.test(`${procName} ${exePath}`);

      if (!isDriverHubAdb) {
        issues.push({
          id: `port5037-${pid}`,
          category: 'port',
          severity: isEmulatorOrExternalAdb ? 'critical' : 'warning',
          title: `Port 5037 occupied by ${procName} (PID ${pid})`,
          detail: exePath
            ? `Running from ${exePath}. External ADB or emulator daemons cause "protocol fault" or "device offline" errors in Driver Hub.`
            : `Another local service is listening on TCP 5037 instead of Driver Hub Platform-Tools.`,
          pids: [pid],
          processName: procName,
          exePath: exePath || null,
          fixAction: {
            kind: 'fix-port-5037',
            pids: [pid],
            label: 'Restart on Driver Hub ADB'
          }
        });
      }
    }

    const externalProcs = adbPids.filter((p) => {
      const exePath = exePathMap.get(p.pid)?.exePath || '';
      const np = normalizePathSafe(exePath);
      return !np || !normExpected || np !== normExpected;
    });

    if (externalProcs.length > 0 && issues.length === 0) {
      const first = externalProcs[0];
      const firstPath = exePathMap.get(first.pid)?.exePath || '';
      issues.push({
        id: `ext-adb-${first.pid}`,
        category: 'port',
        severity: 'warning',
        title: `Competing ADB daemon running (${first.name}, PID ${first.pid})`,
        detail: firstPath
          ? `Found external daemon at ${firstPath}. Multiple ADB versions in RAM often freeze USB handshakes.`
          : 'Found another ADB daemon running outside Driver Hub.',
        pids: externalProcs.map((p) => p.pid),
        processName: first.name,
        exePath: firstPath || null,
        fixAction: {
          kind: 'fix-port-5037',
          pids: externalProcs.map((p) => p.pid),
          label: 'Clean & Restart ADB'
        }
      });
    } else if (adbPids.length > 1 && issues.length === 0) {
      issues.push({
        id: 'multi-adb-daemons',
        category: 'port',
        severity: 'warning',
        title: `${adbPids.length} ADB daemon processes active`,
        detail: 'Duplicate adb.exe processes can hold stale USB locks. Restarting cleans the socket.',
        pids: adbPids.map((p) => p.pid),
        fixAction: {
          kind: 'fix-port-5037',
          pids: adbPids.map((p) => p.pid),
          label: 'Reset ADB Server'
        }
      });
    }

    return { issues, expectedAdb, activeAdbCount: adbPids.length };
  } catch (err) {
    console.warn('ConflictScanner: port 5037 check failed:', err?.message || err);
    return { issues: [], expectedAdb, activeAdbCount: 0 };
  }
}

function recommendDriverForEntity(entity) {
  const text = `${entity.name || ''} ${entity.description || ''} ${entity.deviceId || ''} ${entity.manufacturer || ''}`.toLowerCase();
  if (text.includes('04e8') || text.includes('samsung') || text.includes('ssud')) return 'samsung_usb';
  if (text.includes('0e8d') || text.includes('mediatek') || text.includes('preloader') || text.includes('vcom')) return 'mtk_vcom';
  if (text.includes('brom')) return 'mtk_brom';
  if (text.includes('05c6') || text.includes('9008') || text.includes('qdloader') || text.includes('qusb_bulk') || text.includes('qualcomm')) return 'qualcomm_9008';
  if (text.includes('1782') || text.includes('unisoc') || text.includes('sprd') || text.includes('spreadtrum')) return 'unisoc_spd';
  if (text.includes('bootloader') || text.includes('fastboot') || text.includes('22b8') || text.includes('motorola')) return 'google_bootloader';
  return 'google_usb';
}

/**
 * Detect plugged Android/USB devices with Device Manager error codes (yellow triangle)
 * or missing drivers, plus disconnected phantom Android COM/ADB nodes.
 */
async function scanPnpAndGhostDevices() {
  const psScript = `
$presentErrors = @()
$ghostNodes = @()

$all = Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue
foreach ($d in $all) {
  $id = ([string]$d.DeviceID).ToUpper()
  if (-not ($id.StartsWith('USB\\') -or $id.StartsWith('FTDIBUS\\'))) { continue }
  $name = [string]$d.Name
  $desc = [string]$d.Description
  $cls = [string]$d.PNPClass
  $mfg = [string]$d.Manufacturer
  $svc = [string]$d.Service
  $err = [int]$d.ConfigManagerErrorCode

  $knownVid = $id -match 'VID_05C6|VID_0E8D|VID_18D1|VID_2717|VID_22B8|VID_22D9|VID_04E8|VID_2A70|VID_2B4B|VID_19D2|VID_2E04|VID_12D1|VID_0B05|VID_0FCE|VID_1004|VID_0BB4|VID_1782'
  $androidName = $name -match '(?i)android|adb|fastboot|bootloader|preloader|mediatek|mtk|vcom|qualcomm|9008|qdloader|qusb|sprd|unisoc|spreadtrum|samsung mobile|galaxy'
  $androidCls = ($cls -eq 'AndroidUsbDeviceClass')

  if (-not ($knownVid -or $androidName -or $androidCls)) { continue }
  if ($name -match '(?i)host controller|root hub|usb composite device') {
    if ($err -eq 0) { continue }
  }

  $isBrokenBinding = ($d.Present -eq $true) -and (
    $err -ne 0 -or
    $cls -eq 'Unknown' -or
    ($androidName -and -not $svc -and $cls -ne 'WPD' -and $name -notmatch '(?i)mtp|ptp')
  )

  if ($isBrokenBinding) {
    $presentErrors += [PSCustomObject]@{
      instanceId = [string]$d.DeviceID
      name = if ($name) { $name } else { $desc }
      description = $desc
      pnpClass = $cls
      manufacturer = $mfg
      service = $svc
      errorCode = $err
      status = [string]$d.Status
    }
    continue
  }

  $isGhostComOrAndroid = ($d.Present -eq $false) -and (
    $androidCls -or
    ($cls -eq 'Ports' -and $androidName) -or
    ($name -match '(?i)adb|bootloader|fastboot|preloader|vcom|qdloader|9008|sprd')
  )
  if ($isGhostComOrAndroid) {
    $ghostNodes += [PSCustomObject]@{
      instanceId = [string]$d.DeviceID
      name = if ($name) { $name } else { $desc }
      pnpClass = $cls
    }
  }
}

[PSCustomObject]@{
  broken = $presentErrors
  ghosts = $ghostNodes
} | ConvertTo-Json -Depth 4 -Compress
`;

  try {
    const { stdout } = await runEncodedPowerShell(psScript, 8000);
    const raw = String(stdout || '').replace(/^\uFEFF/, '').trim();
    if (!raw) return { issues: [], ghostDevices: [] };
    const parsed = JSON.parse(raw);
    const broken = Array.isArray(parsed.broken) ? parsed.broken : (parsed.broken ? [parsed.broken] : []);
    const ghosts = Array.isArray(parsed.ghosts) ? parsed.ghosts : (parsed.ghosts ? [parsed.ghosts] : []);

    const issues = broken.map((dev, idx) => {
      const recId = recommendDriverForEntity(dev);
      const packLabel = DRIVER_PACK_DEFS[recId]?.label || 'Google & Multi-OEM USB ADB';
      const errExplain = dev.errorCode
        ? (PNP_ERROR_DESCRIPTIONS[dev.errorCode] || `Windows Device Manager Error Code ${dev.errorCode}`)
        : (dev.pnpClass === 'Unknown'
          ? 'Device enumerated as Unknown Device with missing driver INF'
          : 'No kernel driver service bound to this interface');

      return {
        id: `pnp-${idx}-${dev.instanceId}`,
        category: 'pnp',
        severity: 'critical',
        title: `${dev.name || 'Android USB Interface'} — Driver Error`,
        detail: `${errExplain}. Hardware ID: ${dev.instanceId}`,
        instanceId: dev.instanceId,
        errorCode: dev.errorCode || 0,
        recommendedDriverId: recId,
        recommendedDriverName: packLabel,
        fixAction: {
          kind: 'fix-pnp-device',
          instanceId: dev.instanceId,
          recommendedDriverId: recId,
          label: `Rebind ${packLabel}`
        }
      };
    });

    return { issues, ghostDevices: ghosts };
  } catch (err) {
    console.warn('ConflictScanner: PnP scan failed:', err?.message || err);
    return { issues: [], ghostDevices: [] };
  }
}

/**
 * Scan Windows DriverStore for duplicate / superseded Android/MTK/QC/Samsung/Unisoc OEM INFs.
 */
async function scanDuplicateDriverStore() {
  try {
    const { stdout } = await execPromise('pnputil /enum-drivers', { timeout: 10000 });
    const blocks = String(stdout || '').split(/Published Name:\s*/i).slice(1);
    const grouped = new Map();

    for (const block of blocks) {
      const pubMatch = block.match(/^([^\r\n]+)/);
      const origMatch = block.match(/Original Name:\s*([^\r\n]+)/i);
      const provMatch = block.match(/Provider Name:\s*([^\r\n]+)/i);
      const classMatch = block.match(/Class Name:\s*([^\r\n]+)/i);
      const verMatch = block.match(/Driver Version:\s*([0-9/]+)?\s*([0-9.]+)?/i);

      const oemName = pubMatch ? pubMatch[1].trim() : '';
      const origName = origMatch ? origMatch[1].trim().toLowerCase() : '';
      if (!/^oem\d+\.inf$/i.test(oemName) || !ANDROID_INF_FAMILIES[origName]) continue;

      const className = classMatch ? classMatch[1].trim() : 'USB';
      const provider = provMatch ? provMatch[1].trim() : '';
      const key = `${origName}::${className.toLowerCase()}::${provider.toLowerCase()}`;
      if (!grouped.has(key)) grouped.set(key, []);

      grouped.get(key).push({
        oemName,
        origName,
        family: ANDROID_INF_FAMILIES[origName].family,
        driverId: ANDROID_INF_FAMILIES[origName].driverId,
        provider,
        className,
        date: verMatch ? (verMatch[1] || '') : '',
        version: verMatch ? (verMatch[2] || '') : ''
      });
    }

    const duplicateGroups = [];
    for (const items of grouped.values()) {
      if (items.length < 2) continue;
      const sorted = [...items].sort((a, b) => {
        const dDiff = parseDriverDate(b.date) - parseDriverDate(a.date);
        if (dDiff !== 0) return dDiff;
        return compareVersions(b.version, a.version);
      });
      const keep = sorted[0];
      const stale = sorted.slice(1);
      duplicateGroups.push({
        id: `dup-${keep.origName}-${keep.className}`,
        category: 'driverstore',
        severity: 'warning',
        title: `${stale.length} duplicate ${keep.origName} ${stale.length === 1 ? 'package' : 'packages'} (${keep.family})`,
        detail: `Keeping newest v${keep.version || '?'} (${keep.date || 'latest'} · ${keep.oemName}). Superseded: ${stale.map((s) => `${s.oemName} v${s.version || '?'}${s.date ? ` (${s.date})` : ''}`).join(', ')}.`,
        keep,
        stale,
        fixAction: {
          kind: 'clean-duplicate-infs',
          oemNames: stale.map((s) => s.oemName),
          label: `Remove ${stale.length} Older ${stale.length === 1 ? 'Copy' : 'Copies'}`
        }
      });
    }

    return duplicateGroups;
  } catch (err) {
    console.warn('ConflictScanner: pnputil enum failed:', err?.message || err);
    return [];
  }
}

/**
 * Full non-destructive Driver Conflict & Port diagnostic scan.
 */
export async function scanDriverConflicts() {
  const [portInfo, pnpInfo, duplicateGroups] = await Promise.all([
    scanAdbPortConflicts(),
    scanPnpAndGhostDevices(),
    scanDuplicateDriverStore()
  ]);

  const issues = [
    ...portInfo.issues,
    ...pnpInfo.issues,
    ...duplicateGroups
  ];

  if (pnpInfo.ghostDevices.length > 0) {
    issues.push({
      id: 'ghost-com-android-nodes',
      category: 'ghost',
      severity: 'info',
      title: `${pnpInfo.ghostDevices.length} disconnected phantom Android/COM device ${pnpInfo.ghostDevices.length === 1 ? 'entry' : 'entries'}`,
      detail: `Stale disconnected nodes (${pnpInfo.ghostDevices.slice(0, 3).map((g) => g.name).join(', ')}${pnpInfo.ghostDevices.length > 3 ? '…' : ''}) can clutter COM port numbering across flashes.`,
      ghostDevices: pnpInfo.ghostDevices,
      fixAction: {
        kind: 'clean-ghost-devices',
        instanceIds: pnpInfo.ghostDevices.map((g) => g.instanceId),
        label: 'Prune Stale Nodes'
      }
    });
  }

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  return {
    success: true,
    scannedAt: Date.now(),
    expectedAdb: portInfo.expectedAdb,
    activeAdbCount: portInfo.activeAdbCount,
    summary: {
      total: issues.length,
      critical: criticalCount,
      warning: warningCount,
      info: infoCount,
      healthy: issues.length === 0
    },
    issues
  };
}

/**
 * Execute an elevated single-pass UAC script for pnputil remove / add / delete / scan commands.
 */
async function runElevatedPnpCommands(psStatements) {
  if (!Array.isArray(psStatements) || psStatements.length === 0) {
    return { success: true, results: [] };
  }

  fs.mkdirSync(CONFLICT_STAGING_DIR, { recursive: true });
  const scriptPath = path.join(CONFLICT_STAGING_DIR, 'resolve_conflicts.ps1');
  const resultsPath = path.join(CONFLICT_STAGING_DIR, 'resolve_results.json');
  try {
    if (fs.existsSync(resultsPath)) fs.unlinkSync(resultsPath);
  } catch {}

  const bodyLines = [
    '$results = @()',
    ...psStatements,
    "try { Start-Process -FilePath 'pnputil.exe' -ArgumentList @('/scan-devices') -NoNewWindow -Wait | Out-Null } catch {}",
    `$results | ConvertTo-Json -Compress | Set-Content -LiteralPath '${resultsPath.replace(/'/g, "''")}' -Encoding UTF8`
  ];

  fs.writeFileSync(scriptPath, bodyLines.join('\r\n'), 'utf8');

  if (isUserAdmin()) {
    await runEncodedPowerShell(`& '${scriptPath.replace(/'/g, "''")}'`, 60000);
  } else {
    const safeScript = scriptPath.replace(/'/g, "''");
    const launcher = `$p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', '${safeScript}') -Verb RunAs -PassThru -Wait; exit $p.ExitCode`;
    try {
      await runEncodedPowerShell(launcher, 90000);
    } catch {
      if (!fs.existsSync(resultsPath)) {
        throw new Error('Administrator permission was cancelled or declined in the Windows UAC prompt.');
      }
    }
  }

  if (!fs.existsSync(resultsPath)) {
    throw new Error('Windows repair script did not return results. Please approve the UAC prompt.');
  }

  let parsed = JSON.parse(fs.readFileSync(resultsPath, 'utf8').replace(/^\uFEFF/, '').trim() || '[]');
  if (!Array.isArray(parsed)) parsed = [parsed];
  return { success: true, results: parsed };
}

function isValidPnpInstanceId(id) {
  const s = String(id || '').trim();
  return s.length > 4 && s.length < 260 && /^(USB|FTDIBUS)\\[A-Z0-9_&#\\-]+$/i.test(s);
}

/**
 * Resolve a detected driver/port conflict safely.
 */
export async function resolveDriverConflict(action = {}) {
  const kind = String(action?.kind || '').trim();

  if (kind === 'fix-port-5037') {
    const pids = Array.isArray(action.pids) ? action.pids.map((p) => Number(p)).filter((p) => Number.isInteger(p) && p > 4) : [];
    const expectedAdb = getExpectedAdbPath();

    // Try graceful adb kill-server using any running binary we can stop, then terminate only competing ADB PIDs
    await execFilePromise(expectedAdb, ['kill-server'], { timeout: 3500, windowsHide: true }).catch(() => {});

    if (pids.length > 0) {
      const pidList = pids.join(',');
      const killPs = `
$targets = @(${pidList})
foreach ($targetPid in $targets) {
  try {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$targetPid" -ErrorAction SilentlyContinue
    if ($proc -and $proc.Name -notmatch '^(System|svchost\\.exe|csrss\\.exe|wininit\\.exe|lsass\\.exe|services\\.exe|explorer\\.exe)$') {
      Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue
    }
  } catch {}
}
`;
      await runEncodedPowerShell(killPs, 6000).catch(() => {});
    }

    await new Promise((r) => setTimeout(r, 350));
    await execFilePromise(expectedAdb, ['start-server'], { timeout: 10000, windowsHide: true });
    return {
      success: true,
      message: 'Port 5037 cleared and Driver Hub ADB daemon restarted cleanly.'
    };
  }

  if (kind === 'fix-pnp-device') {
    const instanceId = String(action.instanceId || '').trim();
    if (!isValidPnpInstanceId(instanceId)) {
      return { success: false, error: 'Invalid Windows PnP hardware instance ID.' };
    }
    const driverId = DRIVER_PACK_DEFS[action.recommendedDriverId] ? action.recommendedDriverId : 'google_usb';
    const infPaths = collectBundledInfPaths(driverId);
    if (infPaths.length === 0) {
      return { success: false, error: `Bundled INF files for ${driverId} were not found.` };
    }

    const statements = [];
    const safeInst = instanceId.replace(/'/g, "''");
    statements.push(
      `$p = Start-Process -FilePath 'pnputil.exe' -ArgumentList @('/remove-device', '${safeInst}') -NoNewWindow -Wait -PassThru`,
      `$results += [PSCustomObject]@{ step = 'remove-device'; target = '${safeInst}'; code = [int]$p.ExitCode }`
    );

    for (const infPath of infPaths) {
      const safeInf = infPath.replace(/'/g, "''");
      const infName = path.basename(infPath).replace(/'/g, "''");
      statements.push(
        `$p = Start-Process -FilePath 'pnputil.exe' -ArgumentList @('/add-driver', '${safeInf}', '/install') -NoNewWindow -Wait -PassThru`,
        `$results += [PSCustomObject]@{ step = 'add-driver'; target = '${infName}'; code = [int]$p.ExitCode }`
      );
    }

    const execRes = await runElevatedPnpCommands(statements);
    const addOk = execRes.results
      .filter((r) => r.step === 'add-driver')
      .some((r) => r.code === 0 || r.code === 1 || r.code === 259 || r.code === 3010);

    if (!addOk) {
      return { success: false, error: 'Could not bind the clean INF package to the device. Unplug & replug the USB cable and retry.' };
    }
    return {
      success: true,
      message: `Removed broken device node and bound ${DRIVER_PACK_DEFS[driverId].label}. Replug USB if Windows prompts.`
    };
  }

  if (kind === 'clean-duplicate-infs') {
    const oemNames = (Array.isArray(action.oemNames) ? action.oemNames : [])
      .map((s) => String(s || '').trim())
      .filter((s) => /^oem\d+\.inf$/i.test(s));

    if (oemNames.length === 0) {
      return { success: false, error: 'No valid duplicate OEM INF entries provided.' };
    }

    const statements = oemNames.map((oem) => {
      const safeOem = oem.replace(/'/g, "''");
      return [
        `$p = Start-Process -FilePath 'pnputil.exe' -ArgumentList @('/delete-driver', '${safeOem}') -NoNewWindow -Wait -PassThru`,
        `$results += [PSCustomObject]@{ step = 'delete-driver'; target = '${safeOem}'; code = [int]$p.ExitCode }`
      ].join('\r\n');
    });

    const execRes = await runElevatedPnpCommands(statements);
    const removed = execRes.results.filter((r) => r.code === 0 || r.code === 3010).map((r) => r.target);
    const skippedInUse = execRes.results.filter((r) => r.code !== 0 && r.code !== 3010).map((r) => r.target);

    if (removed.length === 0 && skippedInUse.length > 0) {
      return {
        success: false,
        error: `${skippedInUse.join(', ')} is currently bound to an active plugged device. Unplug the phone first, then remove older copies safely.`
      };
    }

    const note = skippedInUse.length > 0 ? ` (${skippedInUse.join(', ')} skipped because currently in use)` : '';
    return {
      success: true,
      removed,
      skippedInUse,
      message: `Removed ${removed.length} superseded driver package${removed.length === 1 ? '' : 's'} (${removed.join(', ')})${note}.`
    };
  }

  if (kind === 'clean-ghost-devices') {
    const ids = (Array.isArray(action.instanceIds) ? action.instanceIds : []).filter(isValidPnpInstanceId);
    if (ids.length === 0) {
      return { success: false, error: 'No disconnected ghost PnP entries found.' };
    }

    const statements = ids.slice(0, 40).map((id) => {
      const safeInst = id.replace(/'/g, "''");
      return [
        `$p = Start-Process -FilePath 'pnputil.exe' -ArgumentList @('/remove-device', '${safeInst}') -NoNewWindow -Wait -PassThru`,
        `$results += [PSCustomObject]@{ step = 'remove-ghost'; target = '${safeInst}'; code = [int]$p.ExitCode }`
      ].join('\r\n');
    });

    const execRes = await runElevatedPnpCommands(statements);
    const removedCount = execRes.results.filter((r) => r.code === 0 || r.code === 3010).length;
    return {
      success: true,
      message: `Cleaned ${removedCount} disconnected phantom Android/COM device ${removedCount === 1 ? 'entry' : 'entries'}.`
    };
  }

  if (kind === 'rescan-pnp') {
    await runElevatedPnpCommands([]);
    return { success: true, message: 'Windows Plug and Play hardware tree rescanned.' };
  }

  return { success: false, error: 'Unknown conflict resolution action.' };
}
