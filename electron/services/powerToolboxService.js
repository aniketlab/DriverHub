import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import util from 'util';
import { getAdbExecutable } from './deviceActionService.js';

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

export const PROTECTED_PACKAGES = new Set([
  'android',
  'com.android.systemui',
  'com.android.phone',
  'com.android.settings',
  'com.android.vending',
  'com.google.android.gms',
  'com.google.android.gsf',
  'com.android.providers.settings',
  'com.android.providers.telephony',
  'com.android.providers.contacts',
  'com.android.inputmethod.latin'
]);

/**
 * Curated Android OEM bloatware and system package reference catalog.
 * Only Safe and Advanced tiers can be modified; Protected entries stay locked.
 */
const DEBLOAT_CATALOG = [
  // Safe tier (Green)
  { packageName: 'com.facebook.system', label: 'Facebook App Installer', vendor: 'Meta', tier: 'safe', desc: 'OEM background app installer stub' },
  { packageName: 'com.facebook.appmanager', label: 'Facebook App Manager', vendor: 'Meta', tier: 'safe', desc: 'Silent background updater for Meta apps' },
  { packageName: 'com.facebook.services', label: 'Facebook Services', vendor: 'Meta', tier: 'safe', desc: 'Background notification & telemetry service' },
  { packageName: 'com.facebook.katana', label: 'Facebook Preinstall', vendor: 'Meta', tier: 'safe', desc: 'Preloaded social app (safe to remove)' },
  { packageName: 'com.miui.msa.global', label: 'MSA Ad Telemetry Daemon', vendor: 'Xiaomi / HyperOS', tier: 'safe', desc: 'MIUI System Ads recommendation service' },
  { packageName: 'com.miui.analytics', label: 'MIUI Analytics Engine', vendor: 'Xiaomi / HyperOS', tier: 'safe', desc: 'Background usage analytics collector' },
  { packageName: 'com.miui.daemon', label: 'MIUI Telemetry Daemon', vendor: 'Xiaomi / HyperOS', tier: 'safe', desc: 'Persistent OEM logging background process' },
  { packageName: 'com.xiaomi.joyose', label: 'Xiaomi Joyose Ad/Game Helper', vendor: 'Xiaomi / HyperOS', tier: 'safe', desc: 'Advertising & promotional push helper' },
  { packageName: 'com.xiaomi.mipicks', label: 'GetApps Store', vendor: 'Xiaomi / HyperOS', tier: 'safe', desc: 'Redundant OEM app marketplace' },
  { packageName: 'com.netflix.mediaclient', label: 'Netflix Preinstall', vendor: 'Partner', tier: 'safe', desc: 'Bundled streaming client (reinstallable from Play)' },
  { packageName: 'com.netflix.partner.activation', label: 'Netflix Partner Stub', vendor: 'Partner', tier: 'safe', desc: 'Preload activation listener' },
  { packageName: 'com.microsoft.appmanager', label: 'Link to Windows Preload', vendor: 'Microsoft', tier: 'safe', desc: 'OEM companion preload service' },
  { packageName: 'com.samsung.android.bixby.agent', label: 'Bixby Voice Assistant', vendor: 'Samsung One UI', tier: 'safe', desc: 'Bixby wake listener and assistant overlay' },
  { packageName: 'com.samsung.android.app.spage', label: 'Samsung Free / Upday', vendor: 'Samsung One UI', tier: 'safe', desc: 'Homescreen -1 advertising feed' },
  { packageName: 'com.samsung.android.game.gos', label: 'Samsung Game Optimizing Service', vendor: 'Samsung One UI', tier: 'safe', desc: 'Background thermal throttling & telemetry service' },
  { packageName: 'com.samsung.android.mapsagent', label: 'Samsung App Recommendations', vendor: 'Samsung One UI', tier: 'safe', desc: 'Setup app recommendation push agent' },
  { packageName: 'com.heytap.market', label: 'App Market (ColorOS / RealmeUI)', vendor: 'OPPO / Realme', tier: 'safe', desc: 'OEM promotional app market' },
  { packageName: 'com.oppo.quicksearchbox', label: 'ColorOS Global Search Ads', vendor: 'OPPO / Realme', tier: 'safe', desc: 'Search suggestions & ad cards' },
  { packageName: 'com.glance.internet', label: 'Glance Lockscreen Magazine', vendor: 'OEM', tier: 'safe', desc: 'Lockscreen rotating ads & news stories' },
  { packageName: 'com.transsion.phoenix', label: 'Phoenix Browser Preload', vendor: 'Transsion / Infinix / Tecno', tier: 'safe', desc: 'Preinstalled browser with push notifications' },
  { packageName: 'com.aura.oobe.motorola', label: 'Motorola App Box (Aura)', vendor: 'Motorola', tier: 'safe', desc: 'App setup prompt & sponsored suggestions' },

  // Advanced tier (Amber — optional OEM tools)
  { packageName: 'com.miui.videoplayer', label: 'Mi Video Player', vendor: 'Xiaomi / HyperOS', tier: 'advanced', desc: 'Default video player with online feed' },
  { packageName: 'com.miui.player', label: 'Mi Music Player', vendor: 'Xiaomi / HyperOS', tier: 'advanced', desc: 'Default music app with ads' },
  { packageName: 'com.miui.weather2', label: 'MIUI Weather', vendor: 'Xiaomi / HyperOS', tier: 'advanced', desc: 'System weather app (needed for weather widget)' },
  { packageName: 'com.google.android.apps.tachyon', label: 'Google Meet / Duo', vendor: 'Google', tier: 'advanced', desc: 'Bundled video calling client' },
  { packageName: 'com.google.android.videos', label: 'Google TV / Play Movies', vendor: 'Google', tier: 'advanced', desc: 'Preloaded Google TV client' },
  { packageName: 'com.samsung.android.aremoji', label: 'Samsung AR Emoji', vendor: 'Samsung One UI', tier: 'advanced', desc: 'Camera AR avatar sticker module' },
  { packageName: 'com.samsung.android.arzone', label: 'Samsung AR Zone', vendor: 'Samsung One UI', tier: 'advanced', desc: 'AR doodle & deco pic launcher' },
  { packageName: 'com.samsung.android.oneconnect', label: 'SmartThings Preload', vendor: 'Samsung One UI', tier: 'advanced', desc: 'IoT device companion framework' },
  { packageName: 'com.heytap.cloud', label: 'HeyTap Cloud Sync', vendor: 'OPPO / Realme', tier: 'advanced', desc: 'OEM cloud backup client (keep if using HeyTap)' },

  // Protected tier (Red — locked to prevent bootloop)
  { packageName: 'com.android.systemui', label: 'Android System UI', vendor: 'AOSP Core', tier: 'protected', desc: 'Locked — status bar, lockscreen & navigation UI' },
  { packageName: 'com.google.android.gms', label: 'Google Play Services', vendor: 'Google Core', tier: 'protected', desc: 'Locked — required by Play Store & banking apps' },
  { packageName: 'com.android.vending', label: 'Google Play Store', vendor: 'Google Core', tier: 'protected', desc: 'Locked — primary app installer store' },
  { packageName: 'com.android.phone', label: 'Phone / Cellular Stack', vendor: 'AOSP Core', tier: 'protected', desc: 'Locked — calls, SIM, and mobile radio service' },
  { packageName: 'com.android.settings', label: 'System Settings', vendor: 'AOSP Core', tier: 'protected', desc: 'Locked — critical OS configuration interface' }
];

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
    const { stdout: devOut } = await execFilePromise(adb, ['devices'], { timeout: 3500 });
    const hasDevice = /\s+device(\r?\n|$)/.test(String(devOut || ''));
    if (!hasDevice) {
      return {
        connected: false,
        error: 'Connect an authorized ADB device via USB to read live hardware telemetry.'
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

    const { stdout } = await execFilePromise(adb, ['shell', shellScript], { timeout: 6500 });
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
 * Scan connected ADB device packages and cross-reference against the safe debloater catalog.
 */
export async function scanDebloatPackages() {
  const adb = getAdbPath();
  const history = new Set(readDebloatHistory());

  try {
    const { stdout: devOut } = await execFilePromise(adb, ['devices'], { timeout: 3500 });
    const hasDevice = /\s+device(\r?\n|$)/.test(String(devOut || ''));
    if (!hasDevice) {
      return {
        connected: false,
        packages: DEBLOAT_CATALOG.map(p => ({ ...p, status: p.tier === 'protected' ? 'protected' : 'preview' }))
      };
    }

    const [{ stdout: activeOut }, { stdout: allUsersOut }] = await Promise.all([
      execFilePromise(adb, ['shell', 'pm', 'list', 'packages'], { timeout: 6000 }),
      execFilePromise(adb, ['shell', 'pm', 'list', 'packages', '-u'], { timeout: 6000 })
    ]);

    const parseList = (txt) =>
      new Set(
        String(txt || '')
          .split(/\r?\n/)
          .map(l => l.trim().replace(/^package:/, ''))
          .filter(Boolean)
      );

    const activeSet = parseList(activeOut);
    const allKnownSet = parseList(allUsersOut);

    const resolved = DEBLOAT_CATALOG.map((entry) => {
      const isInstalled = activeSet.has(entry.packageName);
      const isKnownUninstalled = !isInstalled && (allKnownSet.has(entry.packageName) || history.has(entry.packageName));
      return {
        ...entry,
        status: isInstalled ? 'installed' : isKnownUninstalled ? 'removed' : 'not_present'
      };
    });

    // Prioritize items installed or previously removed on this device first
    resolved.sort((a, b) => {
      const rank = (s) => (s === 'installed' ? 0 : s === 'removed' ? 1 : 2);
      return rank(a.status) - rank(b.status);
    });

    return {
      connected: true,
      packages: resolved,
      historyCount: history.size
    };
  } catch (err) {
    return {
      connected: false,
      error: err.message,
      packages: DEBLOAT_CATALOG.map(p => ({ ...p, status: 'preview' }))
    };
  }
}

/**
 * Safely uninstall selected non-root packages for user 0 over ADB (`pm uninstall -k --user 0`).
 */
export async function uninstallBloatPackages(packageNames = []) {
  const adb = getAdbPath();
  const list = Array.isArray(packageNames) ? packageNames : [packageNames];
  const history = new Set(readDebloatHistory());
  const results = [];

  for (const pkg of list) {
    const clean = String(pkg || '').trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(clean)) {
      results.push({ packageName: clean, success: false, message: 'Invalid package identifier' });
      continue;
    }
    if (PROTECTED_PACKAGES.has(clean)) {
      results.push({ packageName: clean, success: false, message: 'Blocked: Core Android package is protected' });
      continue;
    }

    try {
      const { stdout, stderr } = await execFilePromise(
        adb,
        ['shell', 'pm', 'uninstall', '-k', '--user', '0', clean],
        { timeout: 8000 }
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
 * Restore previously removed bloatware packages for user 0 (`cmd package install-existing`).
 */
export async function restoreBloatPackages(packageNames = []) {
  const adb = getAdbPath();
  const history = new Set(readDebloatHistory());
  const list = (Array.isArray(packageNames) && packageNames.length > 0)
    ? packageNames
    : Array.from(history);

  const results = [];
  for (const pkg of list) {
    const clean = String(pkg || '').trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(clean)) continue;
    try {
      const { stdout, stderr } = await execFilePromise(
        adb,
        ['shell', 'cmd', 'package', 'install-existing', clean],
        { timeout: 8000 }
      );
      const out = `${stdout || ''} ${stderr || ''}`.trim();
      const ok = /installed for user/i.test(out) || /success/i.test(out);
      if (ok) history.delete(clean);
      results.push({ packageName: clean, success: ok, message: out || (ok ? 'Restored' : 'Failed') });
    } catch (err) {
      results.push({ packageName: clean, success: false, message: err.message });
    }
  }

  saveDebloatHistory(Array.from(history));
  return { success: results.some(r => r.success), results };
}
