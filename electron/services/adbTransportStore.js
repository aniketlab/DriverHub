import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import util from 'util';

const execFilePromise = util.promisify(execFile);

const APP_DATA_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub');
const WIRELESS_STATE_FILE = path.join(APP_DATA_DIR, 'wireless_mirror.json');

let preferredTransport = 'auto'; // 'auto' | 'usb' | 'wifi'

/**
 * Determine whether an ADB serial string refers to a network TCP/IP or mDNS wireless endpoint.
 */
export function isWirelessSerial(serial) {
  const s = String(serial || '').trim();
  if (!s) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(s)) return true;
  if (/^\[[0-9a-f:]+\]:\d+$/i.test(s)) return true;
  if (/_adb-tls-(?:connect|pairing)\._tcp/i.test(s)) return true;
  return false;
}

export function getPreferredTransport() {
  return preferredTransport;
}

export function setPreferredTransport(mode = 'auto') {
  const next = mode === 'usb' || mode === 'wifi' ? mode : 'auto';
  preferredTransport = next;
  return preferredTransport;
}

/**
 * Parse `adb devices -l` stdout into normalized entries split by USB and wireless transport.
 */
export function parseAdbDevicesOutput(stdout) {
  const entries = [];
  let usbOnline = null;
  let wifiOnline = null;
  let firstUnauthorized = null;
  let firstOffline = null;

  const lines = String(stdout || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('List of') || trimmed.startsWith('*')) continue;

    const match = trimmed.match(/^(.+?)\s+(device|unauthorized|offline)(?:\s+(.*))?$/);
    if (!match) continue;

    const serial = match[1].trim();
    const state = match[2];
    const metaRest = match[3] || '';

    // Ignore stalled "(no serial number) offline" placeholder handles from broken handshakes
    if (state === 'offline' && serial.startsWith('(')) continue;

    const isWireless = isWirelessSerial(serial);
    const modelMatch = metaRest.match(/model:([^\s]+)/);
    const productMatch = metaRest.match(/product:([^\s]+)/);

    const entry = {
      serial,
      state,
      metaRest,
      isWireless,
      rawModel: modelMatch ? modelMatch[1].replace(/_/g, ' ') : (productMatch ? productMatch[1].replace(/_/g, ' ') : null),
      product: productMatch ? productMatch[1] : null
    };
    entries.push(entry);

    if (state === 'device') {
      if (isWireless && !wifiOnline) wifiOnline = entry;
      if (!isWireless && !usbOnline) usbOnline = entry;
    } else if (state === 'unauthorized' && !firstUnauthorized) {
      firstUnauthorized = entry;
    } else if (state === 'offline' && !firstOffline) {
      firstOffline = entry;
    }
  }

  return { entries, usbOnline, wifiOnline, firstUnauthorized, firstOffline };
}

/**
 * Pick the active ADB entry honoring the user's preferred transport (defaulting to USB over Wi-Fi).
 */
export function selectAdbEntry(parsed, mode = preferredTransport) {
  if (!parsed) return null;
  if (mode === 'wifi') {
    return parsed.wifiOnline || parsed.usbOnline || parsed.firstUnauthorized || parsed.firstOffline || null;
  }
  return parsed.usbOnline || parsed.wifiOnline || parsed.firstUnauthorized || parsed.firstOffline || null;
}

/**
 * Query `adb devices -l` and return the single target serial (preferring active transport)
 * so dual USB + Wi-Fi connections never trigger `more than one device/emulator`.
 */
export async function resolveAuthorizedAdbSerial(adbExe, preferredMode = null) {
  const cleanExe = String(adbExe || 'adb').replace(/^"|"$/g, '').trim() || 'adb';
  const { stdout } = await execFilePromise(cleanExe, ['devices', '-l'], { timeout: 3500, windowsHide: true });
  const parsed = parseAdbDevicesOutput(stdout);
  const picked = selectAdbEntry(parsed, preferredMode || preferredTransport);
  if (!picked || picked.state !== 'device') {
    return {
      ok: false,
      serial: null,
      isWireless: false,
      state: picked?.state || 'missing',
      parsed,
      entry: picked || null
    };
  }
  return {
    ok: true,
    serial: picked.serial,
    isWireless: Boolean(picked.isWireless),
    state: 'device',
    parsed,
    entry: picked
  };
}

/**
 * Parse a phone's non-loopback LAN IPv4 address from combined shell probe output.
 */
export function parseDeviceWifiIp(shellOutput) {
  const text = String(shellOutput || '');
  const isUsableIpv4 = (ip) => {
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) return false;
    if (ip.startsWith('127.') || ip === '0.0.0.0' || ip.startsWith('169.254.')) return false;
    const octets = ip.split('.').map(Number);
    return octets.every((n) => Number.isFinite(n) && n >= 0 && n <= 255);
  };

  // 1. Prefer `ip -f inet addr show wlan0` or `wlan*` block
  const inetRegex = /\binet\s+(\d{1,3}(?:\.\d{1,3}){3})(?:\/\d+)?\b/g;
  for (const m of text.matchAll(inetRegex)) {
    if (isUsableIpv4(m[1])) return m[1];
  }

  // 2. Fallback `ip route` `src <ip>` on wlan interface
  const routeRegex = /\bsrc\s+(\d{1,3}(?:\.\d{1,3}){3})\b/g;
  for (const m of text.matchAll(routeRegex)) {
    if (isUsableIpv4(m[1])) return m[1];
  }

  // 3. Fallback `getprop dhcp.wlan0.ipaddress` or bare line
  const lineMatch = text.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/g);
  if (lineMatch) {
    for (const candidate of lineMatch) {
      if (isUsableIpv4(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Validate and normalize an IPv4 / host:port string for safe `adb connect`.
 */
export function normalizeWirelessTarget(rawInput, defaultPort = 5555) {
  const s = String(rawInput || '').trim();
  if (!s) {
    return { ok: false, error: 'Enter the phone Wi-Fi IP address (e.g. 192.168.1.45).' };
  }
  const m = s.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/);
  if (!m) {
    return { ok: false, error: 'Invalid IPv4 format. Expected e.g. 192.168.1.45 or 192.168.1.45:5555.' };
  }
  const ip = m[1];
  const octets = ip.split('.').map(Number);
  if (!octets.every((n) => n >= 0 && n <= 255) || ip === '0.0.0.0' || ip.startsWith('127.')) {
    return { ok: false, error: 'Enter a valid local Wi-Fi IPv4 address.' };
  }
  const port = m[2] ? parseInt(m[2], 10) : defaultPort;
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    return { ok: false, error: 'TCP port must be between 1 and 65535.' };
  }
  return { ok: true, ip, port, target: `${ip}:${port}` };
}

export function readSavedWirelessDevice() {
  try {
    if (fs.existsSync(WIRELESS_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WIRELESS_STATE_FILE, 'utf8'));
      if (parsed && parsed.target) return parsed;
    }
  } catch {}
  return null;
}

export function saveWirelessDevice(info = {}) {
  try {
    if (!fs.existsSync(APP_DATA_DIR)) {
      fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    }
    const existing = readSavedWirelessDevice() || {};
    const next = {
      ...existing,
      ...info,
      updatedAt: Date.now()
    };
    fs.writeFileSync(WIRELESS_STATE_FILE, JSON.stringify(next, null, 2), 'utf8');
    return next;
  } catch {
    return null;
  }
}

export function clearSavedWirelessDevice() {
  try {
    if (fs.existsSync(WIRELESS_STATE_FILE)) {
      fs.unlinkSync(WIRELESS_STATE_FILE);
    }
  } catch {}
}
