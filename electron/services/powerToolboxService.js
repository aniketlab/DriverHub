import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import util from 'util';
import { getAdbExecutable } from './deviceActionService.js';
import { classifyDevicePackage, isPackageProtected } from './bloatIntelligence.js';
import { resolveAuthorizedAdbSerial } from './adbTransportStore.js';

const execFilePromise = util.promisify(execFile);
const APP_DATA_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub');
const DEBLOAT_HISTORY_PATH = path.join(APP_DATA_DIR, 'debloat_history.json');

const BATTERY_HEALTH_MAP = {
  1: 'Unknown',
  2: 'Good',
  3: 'Overheat',
  4: 'Dead',
  5: 'Over Voltage',
  6: 'Failure',
  7: 'Cold'
};

const BATTERY_STATUS_MAP = {
  1: 'Unknown',
  2: 'Charging',
  3: 'Discharging',
  4: 'Not charging',
  5: 'Full'
};

function getAdbPath() {
  return String(getAdbExecutable() || 'adb').replace(/^"|"$/g, '').trim() || 'adb';
}

function readDebloatHistory() {
  try {
    if (fs.existsSync(DEBLOAT_HISTORY_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DEBLOAT_HISTORY_PATH, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch {}
  return [];
}

function saveDebloatHistory(items) {
  try {
    if (!fs.existsSync(APP_DATA_DIR)) fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(DEBLOAT_HISTORY_PATH, JSON.stringify(items, null, 2), 'utf8');
  } catch {}
}

function formatKbToGb(kb) {
  const num = Number(kb);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Number((num / (1024 * 1024)).toFixed(1));
}

function formatUptime(secondsStr) {
  const secs = Math.floor(parseFloat(secondsStr) || 0);
  if (secs <= 0) return null;
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function splitSection(text, tag, nextTag) {
  const startMarker = `===START_${tag}===`;
  const startIdx = text.indexOf(startMarker);
  if (startIdx === -1) return '';
  const from = startIdx + startMarker.length;
  if (!nextTag) return text.slice(from).trim();
  const endMarker = `===START_${nextTag}===`;
  const endIdx = text.indexOf(endMarker, from);
  return (endIdx === -1 ? text.slice(from) : text.slice(from, endIdx)).trim();
}

/**
 * Fetch real-time battery, storage, RAM, and SoC telemetry from an authorized ADB device.
 */
export async function getHardwareDiagnostics() {
  const adb = getAdbPath();
  try {
    const dev = await resolveAuthorizedAdbSerial(adb);
    if (!dev.ok || !dev.serial) {
      return {
        connected: false,
        error: 'Connect an authorized ADB device via USB or Wi-Fi to read live hardware telemetry.'
      };
    }

    const shellScript = [
      'echo ===START_BATT===',
      'dumpsys battery 2>/dev/null',
      'echo ===START_CYC===',
      'cat /sys/class/power_supply/battery/cycle_count /sys/class/power_supply/bms/cycle_count /sys/class/power_supply/battery/charge_full_design 2>/dev/null',
      'echo ===START_STOR===',
      'df -k /data 2>/dev/null',
      'echo ===START_MEM===',
      'head -n 6 /proc/meminfo 2>/dev/null',
      'echo ===START_PROP===',
      'echo "rel=$(getprop ro.build.version.release)"',
      'echo "patch=$(getprop ro.build.version.security_patch)"',
      'echo "soc=$(getprop ro.soc.model)"',
      'echo "hw=$(getprop ro.hardware)"',
      'echo "abi=$(getprop ro.product.cpu.abi)"',
      'echo "slot=$(getprop ro.boot.slot_suffix)"',
      'echo "vb=$(getprop ro.boot.verifiedbootstate)"',
      'echo "lock=$(getprop ro.boot.flash.locked)"',
      'echo "model=$(getprop ro.product.model)"',
      'echo "uptime=$(cat /proc/uptime 2>/dev/null)"'
    ].join('; ');

    const { stdout } = await execFilePromise(adb, ['-s', dev.serial, 'shell', shellScript], { timeout: dev.isWireless ? 8500 : 6500 });
    const raw = String(stdout || '');

    // 1. Parse Battery Telemetry
    const battText = splitSection(raw, 'BATT', 'CYC');
    const getBattVal = (key) => {
      const m = battText.match(new RegExp(`^\\s*${key}:\\s*(.+)$`, 'mi'));
      return m ? m[1].trim() : null;
    };

    const level = parseInt(getBattVal('level'), 10);
    const scale = parseInt(getBattVal('scale') || '100', 10) || 100;
    const rawTemp = parseInt(getBattVal('temperature'), 10);
    const rawVolt = parseInt(getBattVal('voltage'), 10);
    const voltageMv = Number.isFinite(rawVolt) ? (rawVolt > 10000 ? Math.round(rawVolt / 1000) : rawVolt) : null;
    const healthCode = parseInt(getBattVal('health'), 10);
    const statusCode = parseInt(getBattVal('status'), 10);
    const maxCurrentUa = parseInt(getBattVal('Max charging current'), 10);
    const maxVoltUv = parseInt(getBattVal('Max charging voltage'), 10);
    let chargingWatts = null;
    if (statusCode === 2 && Number.isFinite(maxCurrentUa) && maxCurrentUa > 0) {
      const amps = maxCurrentUa > 10000 ? maxCurrentUa / 1e6 : maxCurrentUa / 1000;
      const volts = Number.isFinite(maxVoltUv) && maxVoltUv > 100000 ? maxVoltUv / 1e6 : (voltageMv ? voltageMv / 1000 : 5);
      chargingWatts = Number((amps * volts).toFixed(1));
    }

    // 2. Parse Cycle Count & Design Capacity from sysfs
    const cycLines = splitSection(raw, 'CYC', 'STOR').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const firstNum = cycLines.map(x => parseInt(x, 10)).find(n => Number.isFinite(n) && n > 0 && n < 20000);
    const designRaw = cycLines.map(x => parseInt(x, 10)).find(n => Number.isFinite(n) && n >= 100000);
    const designMah = designRaw ? Math.round(designRaw / 1000) : null;

    // 3. Parse Storage (df -k /data)
    const storLines = splitSection(raw, 'STOR', 'MEM').split(/\r?\n/).filter(l => /\s+\d+\s+\d+\s+\d+/.test(l));
    let storage = { totalGb: null, usedGb: null, freeGb: null, percent: null };
    if (storLines.length > 0) {
      const cols = storLines[storLines.length - 1].trim().split(/\s+/);
      const totKb = parseInt(cols[1], 10);
      const usedKb = parseInt(cols[2], 10);
      const availKb = parseInt(cols[3], 10);
      const pctMatch = cols.find(c => /^\d+%$/.test(c));
      storage = {
        totalGb: formatKbToGb(totKb),
        usedGb: formatKbToGb(usedKb),
        freeGb: formatKbToGb(availKb),
        percent: pctMatch ? parseInt(pctMatch, 10) : (totKb > 0 ? Math.round((usedKb / totKb) * 100) : null)
      };
    }

    // 4. Parse RAM (/proc/meminfo)
    const memText = splitSection(raw, 'MEM', 'PROP');
    const parseMemKb = (label) => {
      const m = memText.match(new RegExp(`${label}:\\s*(\\d+)`, 'i'));
      return m ? parseInt(m[1], 10) : null;
    };
    const memTotalKb = parseMemKb('MemTotal');
    const memAvailKb = parseMemKb('MemAvailable') ?? parseMemKb('MemFree');
    const memUsedKb = memTotalKb && memAvailKb !== null ? Math.max(0, memTotalKb - memAvailKb) : null;
    const ram = {
      totalGb: formatKbToGb(memTotalKb),
      usedGb: formatKbToGb(memUsedKb),
      percent: memTotalKb && memUsedKb !== null ? Math.round((memUsedKb / memTotalKb) * 100) : null
    };

    // 5. Parse Props & Uptime
    const propsText = splitSection(raw, 'PROP', null);
    const props = {};
    for (const line of propsText.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0) {
        props[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }

    return {
      connected: true,
      timestamp: Date.now(),
      battery: {
        level: Number.isFinite(level) ? Math.min(100, Math.round((level / scale) * 100)) : null,
        status: BATTERY_STATUS_MAP[statusCode] || 'Unknown',
        health: BATTERY_HEALTH_MAP[healthCode] || 'Good',
        temperatureC: Number.isFinite(rawTemp) ? Number((rawTemp / 10).toFixed(1)) : null,
        voltageMv,
        cycleCount: firstNum ?? null,
        designCapacityMah: designMah,
        chargingWatts,
        technology: getBattVal('technology') || null
      },
      storage,
      ram,
      system: {
        androidVersion: props.rel || null,
        securityPatch: props.patch || null,
        soc: props.soc || props.hw || null,
        abi: props.abi || null,
        slot: props.slot ? props.slot.replace(/^_/, 'slot_') : 'non-A/B',
        bootloaderState: props.lock === '0' ? 'Unlocked' : props.vb === 'green' ? 'Verified Locked' : (props.vb || null),
        model: props.model || null,
        uptime: formatUptime(props.uptime)
      }
    };
  } catch (err) {
    return { connected: false, error: err.message };
  }
}

/**
 * Scan ONLY the REAL packages currently installed, disabled, or restorable on the connected ADB phone.
 * Returns an empty list when no device is attached (no static mockup entries).
 */
export async function scanDebloatPackages() {
  const adb = getAdbPath();
  const history = new Set(readDebloatHistory());

  try {
    const dev = await resolveAuthorizedAdbSerial(adb);
    if (!dev.ok || !dev.serial) {
      return {
        connected: false,
        brand: null,
        model: null,
        packages: [],
        historyCount: history.size
      };
    }

    const shellScript = [
      'echo ===START_META===',
      'echo "brand=$(getprop ro.product.brand)"',
      'echo "model=$(getprop ro.product.model)"',
      'echo ===START_ACTIVE===',
      'pm list packages 2>/dev/null',
      'echo ===START_THIRD===',
      'pm list packages -3 2>/dev/null',
      'echo ===START_DISABLED===',
      'pm list packages -d 2>/dev/null',
      'echo ===START_ALL===',
      'pm list packages -u 2>/dev/null'
    ].join('; ');

    const { stdout } = await execFilePromise(adb, ['-s', dev.serial, 'shell', shellScript], {
      maxBuffer: 8 * 1024 * 1024,
      timeout: dev.isWireless ? 12000 : 8000
    });
    const raw = String(stdout || '');

    const metaText = splitSection(raw, 'META', 'ACTIVE');
    let brand = '';
    let model = '';
    for (const line of metaText.split(/\r?\n/)) {
      if (line.startsWith('brand=')) brand = line.slice(6).trim();
      if (line.startsWith('model=')) model = line.slice(6).trim();
    }

    const parseList = (txt) =>
      new Set(
        String(txt || '')
          .split(/\r?\n/)
          .map(l => l.trim().replace(/^package:/, ''))
          .filter(Boolean)
      );

    const activeSet = parseList(splitSection(raw, 'ACTIVE', 'THIRD'));
    const thirdSet = parseList(splitSection(raw, 'THIRD', 'DISABLED'));
    const disabledSet = parseList(splitSection(raw, 'DISABLED', 'ALL'));
    const allUserZeroHistorySet = parseList(splitSection(raw, 'ALL', null));

    const combined = new Set([...activeSet, ...disabledSet, ...allUserZeroHistorySet]);
    const brandDisplay = brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : '';

    const resolved = [];
    for (const pkg of combined) {
      const isThirdParty = thirdSet.has(pkg);
      const isDisabled = disabledSet.has(pkg);
      const isInstalled = activeSet.has(pkg);
      const isRemoved = !isInstalled && !isDisabled && (allUserZeroHistorySet.has(pkg) || history.has(pkg));

      const status = isRemoved ? 'removed' : isDisabled ? 'disabled' : 'installed';
      const meta = classifyDevicePackage(pkg, { isThirdParty, deviceBrand: brandDisplay });

      resolved.push({
        ...meta,
        isThirdParty,
        status,
        desc: meta.reason
      });
    }

    // Prioritize phone's detected bloatware (`safe`, then `caution`), followed by `user`, `system`, `protected`
    const tierRank = { safe: 0, caution: 1, user: 2, system: 3, protected: 4 };
    const statusRank = { installed: 0, disabled: 1, removed: 2 };
    resolved.sort((a, b) => {
      const tr = (tierRank[a.tier] ?? 9) - (tierRank[b.tier] ?? 9);
      if (tr !== 0) return tr;
      const sr = (statusRank[a.status] ?? 9) - (statusRank[b.status] ?? 9);
      if (sr !== 0) return sr;
      return a.label.localeCompare(b.label);
    });

    return {
      connected: true,
      brand: brandDisplay || null,
      model: model || null,
      packages: resolved,
      historyCount: resolved.filter(p => p.status === 'removed' || p.status === 'disabled').length
    };
  } catch (err) {
    return {
      connected: false,
      brand: null,
      model: null,
      error: err.message,
      packages: [],
      historyCount: history.size
    };
  }
}

/**
 * Safely uninstall selected non-root packages for user 0 over ADB (`pm uninstall -k --user 0`).
 */
export async function uninstallBloatPackages(packageNames = []) {
  const adb = getAdbPath();
  const dev = await resolveAuthorizedAdbSerial(adb).catch(() => ({ ok: false }));
  const list = Array.isArray(packageNames) ? packageNames : [packageNames];
  if (!dev.ok || !dev.serial) {
    return {
      success: false,
      results: list.map((pkg) => ({ packageName: String(pkg || '').trim(), success: false, message: 'No authorized ADB device connected' }))
    };
  }
  const history = new Set(readDebloatHistory());
  const results = [];

  for (const pkg of list) {
    const clean = String(pkg || '').trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(clean)) {
      results.push({ packageName: clean, success: false, message: 'Invalid package identifier' });
      continue;
    }
    if (isPackageProtected(clean)) {
      results.push({ packageName: clean, success: false, message: 'Blocked: Core Android package is protected' });
      continue;
    }

    try {
      const { stdout, stderr } = await execFilePromise(
        adb,
        ['-s', dev.serial, 'shell', 'pm', 'uninstall', '-k', '--user', '0', clean],
        { timeout: dev.isWireless ? 12000 : 8000 }
      );
      const out = `${stdout || ''} ${stderr || ''}`.trim();
      const ok = /success/i.test(out);
      if (ok) history.add(clean);
      results.push({ packageName: clean, success: ok, message: out || (ok ? 'Removed' : 'Failed') });
    } catch (err) {
      results.push({ packageName: clean, success: false, message: err.message });
    }
  }

  saveDebloatHistory(Array.from(history));
  return { success: results.some(r => r.success), results };
}

/**
 * Safely disable selected packages without removing APKs (`pm disable-user --user 0`).
 */
export async function disableBloatPackages(packageNames = []) {
  const adb = getAdbPath();
  const dev = await resolveAuthorizedAdbSerial(adb).catch(() => ({ ok: false }));
  const list = Array.isArray(packageNames) ? packageNames : [packageNames];
  if (!dev.ok || !dev.serial) {
    return {
      success: false,
      results: list.map((pkg) => ({ packageName: String(pkg || '').trim(), success: false, message: 'No authorized ADB device connected' }))
    };
  }
  const history = new Set(readDebloatHistory());
  const results = [];

  for (const pkg of list) {
    const clean = String(pkg || '').trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(clean)) {
      results.push({ packageName: clean, success: false, message: 'Invalid package identifier' });
      continue;
    }
    if (isPackageProtected(clean)) {
      results.push({ packageName: clean, success: false, message: 'Blocked: Core Android package is protected' });
      continue;
    }

    try {
      const { stdout, stderr } = await execFilePromise(
        adb,
        ['-s', dev.serial, 'shell', 'pm', 'disable-user', '--user', '0', clean],
        { timeout: dev.isWireless ? 12000 : 8000 }
      );
      const out = `${stdout || ''} ${stderr || ''}`.trim();
      const ok = /new state:\s*disabled/i.test(out) || /disabled/i.test(out);
      if (ok) history.add(clean);
      results.push({ packageName: clean, success: ok, message: out || (ok ? 'Disabled' : 'Failed') });
    } catch (err) {
      results.push({ packageName: clean, success: false, message: err.message });
    }
  }

  saveDebloatHistory(Array.from(history));
  return { success: results.some(r => r.success), results };
}

/**
 * Restore or re-enable previously removed/disabled packages (`cmd package install-existing` + `pm enable`).
 */
export async function restoreBloatPackages(packageNames = []) {
  const adb = getAdbPath();
  const dev = await resolveAuthorizedAdbSerial(adb).catch(() => ({ ok: false }));
  const history = new Set(readDebloatHistory());
  const list = (Array.isArray(packageNames) && packageNames.length > 0)
    ? packageNames
    : Array.from(history);

  if (!dev.ok || !dev.serial) {
    return {
      success: false,
      results: list.map((pkg) => ({ packageName: String(pkg || '').trim(), success: false, message: 'No authorized ADB device connected' }))
    };
  }

  const results = [];
  for (const pkg of list) {
    const clean = String(pkg || '').trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(clean)) continue;
    try {
      let out = '';
      try {
        const res1 = await execFilePromise(adb, ['-s', dev.serial, 'shell', 'cmd', 'package', 'install-existing', clean], { timeout: dev.isWireless ? 9000 : 6000 });
        out += `${res1.stdout || ''} ${res1.stderr || ''} `;
      } catch {}
      try {
        const res2 = await execFilePromise(adb, ['-s', dev.serial, 'shell', 'pm', 'enable', clean], { timeout: dev.isWireless ? 9000 : 6000 });
        out += `${res2.stdout || ''} ${res2.stderr || ''} `;
      } catch {}
      const cleanOut = out.trim();
      const ok = /installed for user|new state:\s*enabled|success/i.test(cleanOut);
      if (ok) history.delete(clean);
      results.push({ packageName: clean, success: ok, message: cleanOut || (ok ? 'Restored' : 'Failed') });
    } catch (err) {
      results.push({ packageName: clean, success: false, message: err.message });
    }
  }

  saveDebloatHistory(Array.from(history));
  return { success: results.some(r => r.success), results };
}
