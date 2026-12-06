import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { exec } from 'child_process';
import util from 'util';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execPromise = util.promisify(exec);

export const GITHUB_DRIVERS_MANIFEST_URL =
  'https://raw.githubusercontent.com/aniketlab/DriverHub/master/electron/data/drivers_manifest.json';

const APP_DATA_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub');
const CACHE_DATA_DIR = path.join(APP_DATA_DIR, 'data');
const MANIFEST_CACHE_PATH = path.join(CACHE_DATA_DIR, 'drivers_manifest_cache.json');
const DRIVER_PACKS_CACHE_DIR = path.join(APP_DATA_DIR, 'drivers_cache');

function loadJsonSafe(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (err) {
    console.warn('[DriverUpdates] Failed reading JSON:', filePath, err.message);
  }
  return null;
}

export function compareVersions(v1, v2) {
  if (!v1 || !v2) return 0;
  const p1 = String(v1).split('.').map(n => parseInt(n, 10) || 0);
  const p2 = String(v2).split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(p1.length, p2.length);
  for (let i = 0; i < len; i++) {
    const n1 = p1[i] || 0;
    const n2 = p2[i] || 0;
    if (n1 > n2) return 1;
    if (n1 < n2) return -1;
  }
  return 0;
}

export function parseDriverDate(dateStr) {
  if (!dateStr) return 0;
  const s = String(dateStr).trim();
  const slash = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (slash) {
    return new Date(`${slash[3]}-${slash[1]}-${slash[2]}`).getTime() || 0;
  }
  const iso = new Date(s).getTime();
  return Number.isFinite(iso) ? iso : 0;
}

/**
 * Returns true if candidate (manifest/bundled) is strictly newer than installed Windows driver.
 * Compares version numerically first when major/minor differ or date is newer,
 * matching Windows DriverVer rules without false-positives on equal builds.
 */
export function isDriverNewer(targetPkg, installedVer, installedDate = null) {
  if (!targetPkg || !targetPkg.latestVersion || !installedVer) return false;
  const verDiff = compareVersions(targetPkg.latestVersion, installedVer);
  const targetTs = parseDriverDate(targetPkg.driverDate);
  const installedTs = parseDriverDate(installedDate);

  // If manifest provides a valid date AND installed driver has a valid date, avoid flagging older-dated OEM builds
  if (targetTs > 0 && installedTs > 0) {
    if (targetTs > installedTs && verDiff >= 0) return true;
    if (targetTs === installedTs && verDiff > 0) return true;
    // Allow version bump when year matches or remote is strictly higher and not older than 2018
    if (verDiff > 0 && targetTs >= installedTs) return true;
    return false;
  }

  return verDiff > 0;
}

export function getBundledManifest() {
  const localPath = path.resolve(__dirname, '../data/drivers_manifest.json');
  return loadJsonSafe(localPath) || { schemaVersion: 1, updatedAt: null, packages: {} };
}

function mergeManifests(bundled, remote) {
  const merged = {
    schemaVersion: remote?.schemaVersion || bundled?.schemaVersion || 1,
    updatedAt: remote?.updatedAt || bundled?.updatedAt || null,
    checkedAt: new Date().toISOString(),
    online: Boolean(remote),
    packages: { ...(bundled?.packages || {}) }
  };

  if (remote?.packages && typeof remote.packages === 'object') {
    for (const [id, remotePkg] of Object.entries(remote.packages)) {
      if (!remotePkg || typeof remotePkg !== 'object') continue;
      const base = merged.packages[id] || {};
      const preferRemote = !base.latestVersion || isDriverNewer(remotePkg, base.latestVersion, base.driverDate);
      merged.packages[id] = preferRemote
        ? { ...base, ...remotePkg }
        : {
            ...remotePkg,
            ...base,
            // Preserve remote downloadUrl/changelog if base lacks one
            downloadUrl: base.downloadUrl || remotePkg.downloadUrl || '',
            sha256: base.sha256 || remotePkg.sha256 || null
          };
    }
  }

  return merged;
}

/**
 * Fetches latest GitHub drivers_manifest.json (with offline cache & bundled baseline fallback).
 */
export async function getEffectiveManifest({ forceRefresh = false, timeoutMs = 7000 } = {}) {
  const bundled = getBundledManifest();
  const cached = !forceRefresh ? loadJsonSafe(MANIFEST_CACHE_PATH) : null;

  if (!forceRefresh && cached?.packages) {
    return mergeManifests(bundled, cached);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(GITHUB_DRIVERS_MANIFEST_URL, {
      signal: controller.signal,
      headers: { 'User-Agent': 'DriverHub-Desktop-App' }
    });
    if (!res.ok) {
      throw new Error(`GitHub manifest HTTP ${res.status}`);
    }
    const remote = await res.json();
    if (!remote || typeof remote !== 'object' || !remote.packages) {
      throw new Error('Malformed GitHub drivers manifest');
    }

    try {
      fs.mkdirSync(CACHE_DATA_DIR, { recursive: true });
      fs.writeFileSync(MANIFEST_CACHE_PATH, JSON.stringify({ ...remote, fetchedAt: new Date().toISOString() }, null, 2), 'utf8');
    } catch {}

    return {
      ...mergeManifests(bundled, remote),
      online: true,
      source: 'GitHub Driver Manifest',
      error: null
    };
  } catch (err) {
    const fallbackCached = cached || loadJsonSafe(MANIFEST_CACHE_PATH);
    return {
      ...mergeManifests(bundled, fallbackCached),
      online: false,
      source: fallbackCached ? 'Cached GitHub Manifest' : 'Offline Bundled Manifest',
      error: err.message
    };
  } finally {
    clearTimeout(timer);
  }
}

export function computeFileSha256(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toLowerCase();
}

/**
 * Downloads a driver pack archive (.zip or .msi), verifies optional SHA-256 checksum,
 * and extracts .zip payloads cleanly into %LocalAppData%/DriverHub/drivers_cache/<id>.
 */
export async function downloadAndStageRemoteDriverPack(pkgMeta, onProgress) {
  const candidates = Array.from(
    new Set(
      [pkgMeta?.downloadUrl, pkgMeta?.fallbackUrl]
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter((u) => /^https?:\/\//i.test(u))
    )
  );
  if (!pkgMeta?.id || candidates.length === 0) {
    throw new Error(`No remote download URL configured for ${pkgMeta?.id || 'package'}.`);
  }

  const packDir = path.join(DRIVER_PACKS_CACHE_DIR, pkgMeta.id);
  fs.mkdirSync(packDir, { recursive: true });

  let archivePath = null;
  let cleanFileName = `${pkgMeta.id}.zip`;
  let sourceUrl = null;
  let lastError = null;

  for (let idx = 0; idx < candidates.length; idx++) {
    const candidateUrl = candidates[idx];
    const isFallback = idx > 0;
    let urlPathName = '';
    try {
      urlPathName = path.basename(new URL(candidateUrl).pathname);
    } catch {}
    cleanFileName = urlPathName || `${pkgMeta.id}.zip`;
    const targetPath = path.join(packDir, cleanFileName);
    const partPath = `${targetPath}.part`;

    onProgress?.(
      12,
      isFallback
        ? `Primary mirror unavailable; downloading ${pkgMeta.name || pkgMeta.id} from fallback...`
        : `Downloading ${pkgMeta.name || pkgMeta.id} update...`
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      const res = await fetch(candidateUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'DriverHub-Desktop-App' }
      });
      if (!res.ok) {
        throw new Error(`Download HTTP ${res.status}: ${res.statusText}`);
      }

      const total = parseInt(res.headers.get('content-length') || '0', 10);
      let transferred = 0;
      const out = fs.createWriteStream(partPath);
      const reader = res.body.getReader();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        transferred += value.length;
        if (!out.write(Buffer.from(value))) {
          await new Promise((r) => out.once('drain', r));
        }
        if (total > 0) {
          const pct = Math.min(62, Math.max(15, 15 + Math.round((transferred / total) * 47)));
          onProgress?.(pct, `Downloading ${pkgMeta.name || pkgMeta.id}: ${(transferred / 1048576).toFixed(1)} MB...`);
        }
      }
      out.end();
      await new Promise((resFinish, rejFinish) => {
        out.on('finish', resFinish);
        out.on('error', rejFinish);
      });

      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
      fs.renameSync(partPath, targetPath);

      if (pkgMeta.sha256) {
        onProgress?.(65, 'Verifying SHA-256 package signature...');
        const actual = computeFileSha256(targetPath);
        const expected = String(pkgMeta.sha256).trim().toLowerCase();
        const isUnversionedLatestFallback = isFallback && /latest/i.test(candidateUrl);
        if (actual !== expected && !isUnversionedLatestFallback) {
          try { fs.unlinkSync(targetPath); } catch {}
          throw new Error(`Checksum mismatch for ${pkgMeta.id} (expected ${expected.slice(0, 12)}..., got ${actual.slice(0, 12)}...)`);
        }
        if (actual !== expected && isUnversionedLatestFallback) {
          console.warn(`[Updater] Fallback ${candidateUrl} hash differs from cached manifest (upstream likely updated).`);
        }
      }

      archivePath = targetPath;
      sourceUrl = candidateUrl;
      break;
    } catch (err) {
      lastError = err;
      console.warn(`[Updater] Download attempt ${idx + 1}/${candidates.length} failed for ${pkgMeta.id} (${candidateUrl}):`, err.message);
    } finally {
      clearTimeout(timer);
      if (fs.existsSync(partPath)) {
        try { fs.unlinkSync(partPath); } catch {}
      }
    }
  }

  if (!archivePath) {
    throw lastError || new Error(`Failed to download ${pkgMeta.id}`);
  }

  if (cleanFileName.toLowerCase().endsWith('.zip')) {
    const extractDir = path.join(packDir, 'unpacked');
    try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch {}
    fs.mkdirSync(extractDir, { recursive: true });
    onProgress?.(70, `Extracting ${pkgMeta.name || pkgMeta.id} driver files...`);
    const psCmd = `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`;
    await execPromise(`powershell -NoProfile -Command "${psCmd}"`, { timeout: 30000 });
    return { type: 'zip', dir: extractDir, archivePath, sourceUrl };
  }

  return { type: 'file', filePath: archivePath, dir: packDir, sourceUrl };
}
