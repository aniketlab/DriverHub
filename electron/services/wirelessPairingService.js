import crypto from 'crypto';
import { execFile } from 'child_process';
import util from 'util';
import QRCode from 'qrcode';
import { getAdbExecutable } from './deviceActionService.js';
import {
  normalizeWirelessTarget,
  parseAdbDevicesOutput,
  saveWirelessDevice,
  setPreferredTransport
} from './adbTransportStore.js';

const execFilePromise = util.promisify(execFile);

const QR_SESSION_TTL_MS = 180000;
const QR_POLL_INTERVAL_MS = 950;
const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

let activeQrSession = null;

function getAdbPath() {
  return String(getAdbExecutable() || 'adb').replace(/^"|"$/g, '').trim() || 'adb';
}

function generateRandomToken(len, prefix = '') {
  let out = prefix;
  for (let i = 0; i < len; i++) {
    out += ALNUM[crypto.randomInt(0, ALNUM.length)];
  }
  return out;
}

function emitPairingEvent(sender, payload) {
  try {
    if (sender && !sender.isDestroyed?.()) {
      sender.send('wireless:pairing-event', payload);
    }
  } catch {}
}

/**
 * Parse `adb mdns services` stdout into structured TLS pairing / connect endpoints.
 */
export function parseMdnsServicesOutput(stdout) {
  const results = [];
  const lines = String(stdout || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^list of discovered/i.test(trimmed) || trimmed.startsWith('*')) continue;

    // Columns are usually tab-separated: `<instance>\t<serviceType>\t<ip:port>`
    const match = trimmed.match(/^([^\s]+)\s+(_adb-tls-(?:pairing|connect)\._tcp(?:\.local)?\.?)\s+([^\s]+)$/i);
    if (!match) continue;

    const instance = match[1].trim();
    const serviceType = match[2].trim().toLowerCase();
    const hostPort = match[3].trim();

    let ip = null;
    let port = null;
    const ipv4Match = hostPort.match(/^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/);
    if (ipv4Match) {
      ip = ipv4Match[1];
      port = parseInt(ipv4Match[2], 10);
    } else {
      const ipv6Match = hostPort.match(/^\[([^\]]+)\]:(\d{1,5})$/);
      if (ipv6Match) {
        ip = ipv6Match[1];
        port = parseInt(ipv6Match[2], 10);
      }
    }

    if (!hostPort || !port) continue;
    results.push({
      instance,
      serviceType,
      hostPort,
      ip,
      port,
      isPairing: serviceType.includes('_adb-tls-pairing'),
      isConnect: serviceType.includes('_adb-tls-connect')
    });
  }
  return results;
}

async function queryMdnsServices(adb) {
  try {
    const { stdout } = await execFilePromise(adb, ['mdns', 'services'], {
      timeout: 3000,
      windowsHide: true
    });
    return parseMdnsServicesOutput(stdout);
  } catch {
    return [];
  }
}

async function checkMdnsAvailability(adb) {
  try {
    const { stdout, stderr } = await execFilePromise(adb, ['mdns', 'check'], {
      timeout: 4500,
      windowsHide: true
    });
    const text = `${stdout || ''} ${stderr || ''}`.toLowerCase();
    const ok = text.includes('mdns daemon version') && !text.includes('disabled') && !text.includes('error');
    return { available: ok, detail: `${stdout || ''}`.trim() };
  } catch (err) {
    return { available: false, detail: err?.message || 'mDNS check failed' };
  }
}

/**
 * After `adb pair` succeeds, wait briefly for Android's `_adb-tls-connect._tcp` mDNS broadcast
 * (or ADB_MDNS_AUTO_CONNECT) and verify an authorized `device` entry.
 */
async function connectPairedDeviceByIp(adb, targetIp, explicitConnectTarget = null) {
  // 1. If user explicitly supplied connect IP:port (or just port), try it immediately
  if (explicitConnectTarget) {
    const raw = String(explicitConnectTarget).trim();
    const candidate = /^\d{1,5}$/.test(raw) && targetIp ? `${targetIp}:${raw}` : raw;
    const norm = normalizeWirelessTarget(candidate, 5555);
    if (norm.ok) {
      await execFilePromise(adb, ['connect', norm.target], { timeout: 6000, windowsHide: true }).catch(() => {});
      const devCheck = await execFilePromise(adb, ['devices', '-l'], { timeout: 3500, windowsHide: true }).catch(() => ({ stdout: '' }));
      const parsed = parseAdbDevicesOutput(devCheck.stdout);
      const found = parsed.entries.find((e) => e.state === 'device' && e.serial === norm.target) || parsed.wifiOnline;
      if (found) {
        return { ok: true, target: found.serial, ip: norm.ip, port: norm.port, entry: found };
      }
    }
  }

  // 2. Poll mDNS `_adb-tls-connect._tcp` and `adb devices -l` for ~6 seconds
  // Wait briefly first so ADB's native ADB_MDNS_AUTO_CONNECT can attach without racing a second connection
  await new Promise((r) => setTimeout(r, 450));

  for (let attempt = 0; attempt < 12; attempt++) {
    const [devCheck, services] = await Promise.all([
      execFilePromise(adb, ['devices', '-l'], { timeout: 3000, windowsHide: true }).catch(() => ({ stdout: '' })),
      queryMdnsServices(adb)
    ]);
    const parsed = parseAdbDevicesOutput(devCheck.stdout);

    const connectSvc =
      services.find((s) => s.isConnect && (!targetIp || s.ip === targetIp) && s.ip && !s.ip.includes(':')) ||
      services.find((s) => s.isConnect && (!targetIp || s.ip === targetIp));

    // Check if mDNS auto-connected on that IP or TLS mDNS serial already
    const existingWifi = parsed.entries.find((e) =>
      e.state === 'device' &&
      e.isWireless &&
      (!targetIp || e.serial.startsWith(`${targetIp}:`) || e.serial.includes('_adb-tls-connect._tcp'))
    );
    if (existingWifi) {
      const m = existingWifi.serial.match(/^(\d{1,3}(?:\.\d{1,3}){3}):(\d+)$/);
      const resolvedIp = (m ? m[1] : null) || connectSvc?.ip || targetIp || existingWifi.serial;
      const resolvedPort = (m ? parseInt(m[2], 10) : null) || connectSvc?.port || null;
      return {
        ok: true,
        target: connectSvc?.hostPort || existingWifi.serial,
        serial: existingWifi.serial,
        ip: resolvedIp,
        port: resolvedPort,
        entry: existingWifi
      };
    }

    // Give ADB_MDNS_AUTO_CONNECT one extra poll cycle when service just appeared to avoid duplicate transport handles
    if (connectSvc && attempt >= 1) {
      await execFilePromise(adb, ['connect', connectSvc.hostPort], { timeout: 5000, windowsHide: true }).catch(() => {});
      const after = await execFilePromise(adb, ['devices', '-l'], { timeout: 3000, windowsHide: true }).catch(() => ({ stdout: '' }));
      const parsedAfter = parseAdbDevicesOutput(after.stdout);
      const matchEntry = parsedAfter.entries.find((e) =>
        e.state === 'device' &&
        (e.serial === connectSvc.hostPort || (targetIp && e.serial.startsWith(`${targetIp}:`)))
      ) || parsedAfter.wifiOnline;
      if (matchEntry) {
        return {
          ok: true,
          target: connectSvc.hostPort || matchEntry.serial,
          serial: matchEntry.serial,
          ip: connectSvc.ip || targetIp,
          port: connectSvc.port,
          entry: matchEntry
        };
      }
    }

    await new Promise((r) => setTimeout(r, 500));
  }

  return { ok: false, ip: targetIp };
}

function formatFriendlyPairError(err) {
  const raw = `${err?.stderr || ''} ${err?.stdout || ''} ${err?.message || ''}`.trim();
  const lower = raw.toLowerCase();
  if (lower.includes('wrong password') || lower.includes('protocol fault') || lower.includes('failed: wrong')) {
    return 'Incorrect pairing code or QR expired. Generate a fresh code on your phone and retry.';
  }
  if (lower.includes('10061') || lower.includes('refused')) {
    return 'Connection refused by phone. Keep the Wireless Debugging pairing popup open until pairing finishes.';
  }
  if (lower.includes('timed out') || lower.includes('10060') || lower.includes('unreachable')) {
    return 'Timed out reaching phone over Wi-Fi. Keep phone and PC on the same Wi-Fi network (and disable client isolation / VPN).';
  }
  return raw ? raw.split(/\r?\n/)[0].slice(0, 180) : 'Wireless pairing failed.';
}

/**
 * Stop any running QR mDNS discovery session cleanly.
 */
export function stopWirelessQrSession() {
  if (activeQrSession) {
    activeQrSession.cancelled = true;
    if (activeQrSession.timer) {
      clearInterval(activeQrSession.timer);
      activeQrSession.timer = null;
    }
    const stoppedId = activeQrSession.sessionId;
    activeQrSession = null;
    return { success: true, stoppedSessionId: stoppedId };
  }
  return { success: true, stoppedSessionId: null };
}

/**
 * Generate Android 11+ Wireless Debugging QR (`WIFI:T:ADB;S:...;P:...;;`) and watch mDNS for pairing.
 */
export async function startWirelessQrSession(sender = null, { onConnected = null } = {}) {
  stopWirelessQrSession();

  const adb = getAdbPath();
  await execFilePromise(adb, ['start-server'], { timeout: 10000, windowsHide: true }).catch(() => {});
  const mdnsStatus = await checkMdnsAvailability(adb);

  const sessionId = crypto.randomBytes(8).toString('hex');
  const serviceName = generateRandomToken(8, 'ADB_WIFI_DH_');
  const password = generateRandomToken(12);
  const qrPayload = `WIFI:T:ADB;S:${serviceName};P:${password};;`;

  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#09090b',
      light: '#ffffff'
    }
  });

  // Snapshot already-visible pairing endpoints so we prefer newly scanned / matching QR sessions
  const baselineServices = await queryMdnsServices(adb);
  const baselineEndpoints = new Set(baselineServices.filter((s) => s.isPairing).map((s) => s.hostPort));

  const session = {
    sessionId,
    serviceName,
    password,
    startedAt: Date.now(),
    expiresAt: Date.now() + QR_SESSION_TTL_MS,
    cancelled: false,
    tickRunning: false,
    attemptedEndpoints: new Set(),
    timer: null
  };
  activeQrSession = session;

  session.timer = setInterval(async () => {
    if (session.cancelled || activeQrSession !== session) return;
    if (sender?.isDestroyed?.()) {
      stopWirelessQrSession();
      return;
    }

    if (Date.now() >= session.expiresAt) {
      stopWirelessQrSession();
      emitPairingEvent(sender, {
        sessionId,
        status: 'expired',
        message: 'QR pairing session expired after 3 minutes. Click Regenerate QR to scan again.'
      });
      return;
    }

    if (session.tickRunning) return;
    session.tickRunning = true;

    try {
      const services = await queryMdnsServices(adb);
      const pairingServices = services.filter((s) => s.isPairing);
      if (pairingServices.length === 0) return;

      // Prefer IPv4 endpoints over IPv6 link-local (Windows ADB often fails link-local without interface index)
      const isIpv4 = (s) => Boolean(s?.ip && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(s.ip));
      const exactMatch =
        pairingServices.find((s) => s.instance.toLowerCase() === serviceName.toLowerCase() && isIpv4(s)) ||
        pairingServices.find((s) => s.instance.toLowerCase() === serviceName.toLowerCase());
      const newMatch =
        pairingServices.find((s) => !baselineEndpoints.has(s.hostPort) && isIpv4(s)) ||
        pairingServices.find((s) => !baselineEndpoints.has(s.hostPort));
      const candidate = exactMatch || newMatch || null;

      if (!candidate || session.attemptedEndpoints.has(candidate.hostPort)) return;
      session.attemptedEndpoints.add(candidate.hostPort);

      emitPairingEvent(sender, {
        sessionId,
        status: 'pairing',
        target: candidate.hostPort,
        message: `Phone detected at ${candidate.hostPort} — pairing...`
      });

      try {
        const { stdout, stderr } = await execFilePromise(
          adb,
          ['pair', candidate.hostPort, password],
          { timeout: 12000, windowsHide: true }
        );
        const out = `${stdout || ''} ${stderr || ''}`.trim();
        if (!/successfully paired/i.test(out)) {
          throw new Error(out || 'Pairing did not confirm success.');
        }
      } catch (pairErr) {
        if (session.cancelled) return;
        const msg = formatFriendlyPairError(pairErr);
        // Stop waiting only if it matched our exact QR service name; if a different phone happened to pop up, allow retry
        if (exactMatch) {
          stopWirelessQrSession();
          emitPairingEvent(sender, {
            sessionId,
            status: 'error',
            message: msg
          });
        } else {
          emitPairingEvent(sender, {
            sessionId,
            status: 'listening',
            message: `${msg} Still watching for QR scan...`
          });
        }
        return;
      }

      if (session.cancelled) return;
      emitPairingEvent(sender, {
        sessionId,
        status: 'connecting',
        message: `Paired with ${candidate.ip || candidate.hostPort} — establishing Wireless ADB tunnel...`
      });

      const conn = await connectPairedDeviceByIp(adb, candidate.ip);
      if (session.cancelled) return;

      stopWirelessQrSession();

      if (!conn.ok) {
        emitPairingEvent(sender, {
          sessionId,
          status: 'paired_need_connect',
          ip: candidate.ip,
          message: `Paired! Enter the IP & Port shown on your phone's Wireless Debugging screen to finish connecting.`
        });
        return;
      }

      setPreferredTransport('wifi');
      saveWirelessDevice({
        ip: conn.ip,
        port: conn.port || 5555,
        target: conn.target,
        model: conn.entry?.rawModel || null,
        tlsPaired: true
      });

      if (typeof onConnected === 'function') {
        await onConnected(conn).catch(() => {});
      }

      emitPairingEvent(sender, {
        sessionId,
        status: 'connected',
        target: conn.target,
        ip: conn.ip,
        port: conn.port,
        model: conn.entry?.rawModel || null,
        message: `Wireless ADB connected at ${conn.target}`
      });
    } finally {
      session.tickRunning = false;
    }
  }, QR_POLL_INTERVAL_MS);

  return {
    success: true,
    sessionId,
    serviceName,
    qrPayload,
    qrDataUrl,
    expiresAt: session.expiresAt,
    mdnsAvailable: mdnsStatus.available
  };
}

/**
 * Fallback pairing for Android 11+ using IP:PairingPort + 6-digit pairing code (works even if mDNS QR is blocked).
 */
export async function pairWirelessWithCode(
  { pairTarget, pairingCode, connectTarget = '' } = {},
  sender = null,
  { onConnected = null } = {}
) {
  const normPair = normalizeWirelessTarget(pairTarget, 0);
  if (!normPair.ok || !/:(\d{1,5})$/.test(String(pairTarget || '').trim())) {
    return {
      success: false,
      error: 'Enter the exact IP:Pairing Port shown on your phone (e.g. 192.168.1.42:37891).'
    };
  }

  const cleanCode = String(pairingCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return {
      success: false,
      error: 'Enter the 6-digit Wi-Fi pairing code from your phone.'
    };
  }

  const adb = getAdbPath();
  await execFilePromise(adb, ['start-server'], { timeout: 10000, windowsHide: true }).catch(() => {});

  try {
    const { stdout, stderr } = await execFilePromise(
      adb,
      ['pair', normPair.target, cleanCode],
      { timeout: 14000, windowsHide: true }
    );
    const combined = `${stdout || ''} ${stderr || ''}`.trim();
    if (!/successfully paired/i.test(combined)) {
      return {
        success: false,
        error: combined || 'Device rejected the pairing attempt.'
      };
    }
  } catch (err) {
    return {
      success: false,
      error: formatFriendlyPairError(err)
    };
  }

  const conn = await connectPairedDeviceByIp(adb, normPair.ip, connectTarget);
  if (!conn.ok) {
    return {
      success: true,
      stage: 'paired_need_connect',
      ip: normPair.ip,
      message: 'Paired! Your network blocked automatic port discovery — enter the main Wireless Debugging IP:Port below to connect.'
    };
  }

  setPreferredTransport('wifi');
  saveWirelessDevice({
    ip: conn.ip,
    port: conn.port || 5555,
    target: conn.target,
    model: conn.entry?.rawModel || null,
    tlsPaired: true
  });

  if (typeof onConnected === 'function') {
    await onConnected(conn).catch(() => {});
  }

  emitPairingEvent(sender, {
    status: 'connected',
    target: conn.target,
    ip: conn.ip,
    port: conn.port,
    model: conn.entry?.rawModel || null,
    message: `Wireless ADB connected at ${conn.target}`
  });

  return {
    success: true,
    stage: 'connected',
    target: conn.target,
    ip: conn.ip,
    port: conn.port,
    model: conn.entry?.rawModel || null
  };
}
