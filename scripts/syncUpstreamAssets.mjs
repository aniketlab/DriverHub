#!/usr/bin/env node
/**
 * Driver Hub — Automated Single-Source GitHub Asset Synchronizer
 *
 * Syncs upstream binaries & bundled WHCP driver packs into this repository's
 * persistent `engine-assets` GitHub prerelease and updates `electron/data/drivers_manifest.json`
 * (plus optional MFDL smartphone database sync).
 *
 * Zero external npm dependencies; runs identically on Windows and Linux (GitHub Actions).
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const REPO = process.env.GITHUB_REPOSITORY || 'aniketlab/DriverHub';
const ASSET_RELEASE_TAG = 'engine-assets';
const MANIFEST_PATH = path.join(ROOT_DIR, 'electron', 'data', 'drivers_manifest.json');
const MFDL_DB_PATH = path.join(ROOT_DIR, 'electron', 'data', 'mfdl_device_db.json');
const DRIVERS_BIN_DIR = path.join(ROOT_DIR, 'electron', 'bin', 'drivers');

const PLATFORM_TOOLS_UPSTREAM_URL =
  'https://dl.google.com/android/repository/platform-tools-latest-windows.zip';

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const FORCE_UPLOAD = args.has('--force-upload');
const ALLOW_SCRCPY_MAJOR = args.has('--allow-scrcpy-major');
const SYNC_MFDL = args.has('--sync-mfdl');

const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'driverhub-sync-'));

// ---------------------------------------------------------------------------
// Minimal Pure-Node CRC-32 + Deterministic ZIP Writer & Central-Dir Reader
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds a deterministic standard ZIP buffer (Deflate level 9, fixed DOS timestamp 1980-01-01).
 */
export function buildDeterministicZip(entries) {
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  // Fixed DOS time=00:00:00 (0), DOS date=1980-01-01 (0x0021) for byte-exact reproducible hashes
  const dosTime = 0x0000;
  const dosDate = 0x0021;

  for (const entry of sorted) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = compressed.length < raw.length;
    const payload = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed 2.0
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 bit
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(sorted.length, 8);
  eocd.writeUInt16LE(sorted.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

/**
 * Extracts a single matching entry from a ZIP buffer without spawning external tools.
 */
export function readZipEntry(zipBuf, entryMatcher) {
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP buffer: EOCD not found.');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  let ptr = zipBuf.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < totalEntries; i++) {
    if (zipBuf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = zipBuf.readUInt16LE(ptr + 10);
    const compSize = zipBuf.readUInt32LE(ptr + 20);
    const nameLen = zipBuf.readUInt16LE(ptr + 28);
    const extraLen = zipBuf.readUInt16LE(ptr + 30);
    const commentLen = zipBuf.readUInt16LE(ptr + 32);
    const localOffset = zipBuf.readUInt32LE(ptr + 42);
    const fileName = zipBuf.slice(ptr + 46, ptr + 46 + nameLen).toString('utf8');

    const matches =
      typeof entryMatcher === 'string'
        ? fileName.toLowerCase() === entryMatcher.toLowerCase()
        : entryMatcher.test(fileName);

    if (matches) {
      const localNameLen = zipBuf.readUInt16LE(localOffset + 26);
      const localExtraLen = zipBuf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      const compData = zipBuf.slice(dataStart, dataStart + compSize);
      if (method === 0) return compData;
      if (method === 8) return zlib.inflateRawSync(compData);
      throw new Error(`Unsupported ZIP compression method ${method} for ${fileName}`);
    }

    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
}

function semverParts(v) {
  return String(v || '')
    .replace(/^v/i, '')
    .split(/[.-]/)
    .map((p) => parseInt(p, 10))
    .map((n) => (Number.isFinite(n) ? n : 0));
}

function compareSemver(a, b) {
  const pa = semverParts(a);
  const pb = semverParts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function fetchWithRetry(url, { headers = {}, timeoutMs = 45000 } = {}, retries = 3) {
  let lastErr;
  const reqHeaders = { 'User-Agent': 'DriverHub-Sync-Bot', ...headers };
  if (url.startsWith('https://api.github.com/') && process.env.GITHUB_TOKEN) {
    reqHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  for (let attempt = 1; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: reqHeaders });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} (${res.statusText}) for ${url}`);
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1200 * attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function fetchJson(url, opts) {
  const res = await fetchWithRetry(url, {
    headers: { Accept: 'application/vnd.github.v3+json' },
    ...opts
  });
  return res.json();
}

async function fetchBuffer(url, opts) {
  const res = await fetchWithRetry(url, { timeoutMs: 90000, ...opts });
  return Buffer.from(await res.arrayBuffer());
}

function buildEngineAssetUrl(assetName) {
  return `https://github.com/${REPO}/releases/download/${ASSET_RELEASE_TAG}/${encodeURIComponent(assetName)}`;
}

async function getExistingEngineAssets() {
  const map = new Map();
  try {
    const rel = await fetchJson(`https://api.github.com/repos/${REPO}/releases/tags/${ASSET_RELEASE_TAG}`);
    for (const a of rel.assets || []) {
      map.set(a.name, {
        size: a.size,
        digest: a.digest || null,
        url: a.browser_download_url
      });
    }
    return { exists: true, assets: map };
  } catch (err) {
    if (String(err.message).includes('HTTP 404')) {
      return { exists: false, assets: map };
    }
    throw err;
  }
}

function decodeTextAuto(buf) {
  if (!Buffer.isBuffer(buf)) return String(buf || '');
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.slice(2).toString('utf16le');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.slice(2)).swap16();
    return swapped.toString('utf16le');
  }
  return buf.toString('utf8');
}

function parseInfVersion(infBufferOrText) {
  const infContent = Buffer.isBuffer(infBufferOrText) ? decodeTextAuto(infBufferOrText) : String(infBufferOrText || '');
  const m = infContent.match(/^\s*DriverVer\s*=\s*([0-9]{1,2}\/[0-9]{1,2}\/[0-9]{4})\s*,\s*([0-9.]+)/im);
  if (!m) return null;
  const driverDate = m[1];
  const rawVer = m[2];
  // Normalize leading zeros per Windows PnPUtil convention (11.0.0000.00000 -> 11.0.0.0)
  const normalizedVer = rawVer
    .split('.')
    .map((seg) => String(parseInt(seg, 10)))
    .join('.');
  return { driverDate, version: normalizedVer };
}

function collectFilesForDirs(subDirs) {
  const entries = [];
  for (const dirName of subDirs) {
    const baseDir = path.join(DRIVERS_BIN_DIR, dirName);
    if (!fs.existsSync(baseDir)) continue;
    const walk = (cur) => {
      const items = fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const item of items) {
        const full = path.join(cur, item.name);
        if (item.isDirectory()) {
          walk(full);
        } else if (item.isFile() && !item.name.toLowerCase().endsWith('.pnf')) {
          const rel = path.relative(DRIVERS_BIN_DIR, full).replace(/\\/g, '/');
          let data = fs.readFileSync(full);
          // Git checks UTF-8/ASCII .inf files out with LF on Linux and CRLF on Windows.
          // Normalize non-UTF16 .inf files to Windows CRLF so hashes match identically across OSes
          // and WHQL catalog signatures see native CRLF line endings.
          if (
            item.name.toLowerCase().endsWith('.inf') &&
            !(data.length >= 2 && ((data[0] === 0xff && data[1] === 0xfe) || (data[0] === 0xfe && data[1] === 0xff)))
          ) {
            data = Buffer.from(data.toString('utf8').replace(/\r?\n/g, '\r\n'), 'utf8');
          }
          entries.push({ name: rel, data });
        }
      }
    };
    walk(baseDir);
  }
  return entries;
}

function stageLocalFile(assetName, buf) {
  const dest = path.join(WORK_DIR, assetName);
  fs.writeFileSync(dest, buf);
  return dest;
}

// ---------------------------------------------------------------------------
// Upstream Sync Tasks
// ---------------------------------------------------------------------------
async function syncScrcpy(manifest, existingAssets, summaryRows, warnings) {
  const cur = manifest.scrcpy || {};
  const majorSeries = Number(cur.majorSeries || 5);
  const releases = await fetchJson('https://api.github.com/repos/Genymobile/scrcpy/releases?per_page=15');
  const stable = (Array.isArray(releases) ? releases : []).filter((r) => !r.draft && !r.prerelease);

  const withWin64 = stable
    .map((r) => {
      const ver = String(r.tag_name || '').replace(/^v/i, '');
      const major = semverParts(ver)[0];
      const asset = (r.assets || []).find((a) => /^scrcpy-win64-.*\.zip$/i.test(a.name));
      const sumsAsset = (r.assets || []).find((a) => /^SHA256SUMS\.txt$/i.test(a.name));
      return asset ? { ver, major, asset, sumsAsset } : null;
    })
    .filter(Boolean);

  const highestOverall = [...withWin64].sort((a, b) => compareSemver(b.ver, a.ver))[0];
  if (highestOverall && highestOverall.major > majorSeries && !ALLOW_SCRCPY_MAJOR) {
    warnings.push(
      `Upstream scrcpy v${highestOverall.ver} skipped automatically because major series is pinned to v${majorSeries}.x (pass --allow-scrcpy-major after testing WebCodecs compatibility).`
    );
  }

  const target = withWin64
    .filter((r) => ALLOW_SCRCPY_MAJOR || r.major === majorSeries)
    .sort((a, b) => compareSemver(b.ver, a.ver))[0];

  if (!target) {
    throw new Error(`No scrcpy-win64 release found for major series v${majorSeries}.x`);
  }

  const assetName = target.asset.name;
  const fallbackUrl = target.asset.browser_download_url;
  const desiredDownloadUrl = buildEngineAssetUrl(assetName);
  const alreadyHosted = existingAssets.has(assetName);
  const versionChanged = compareSemver(target.ver, cur.version || '0.0.0') !== 0;

  let sha256 = cur.sha256 || null;
  let stagedPath = null;
  let action = 'Up-to-date';

  if (versionChanged || !sha256 || !alreadyHosted || FORCE_UPLOAD) {
    console.log(`[scrcpy] Fetching ${assetName} (${target.ver})...`);
    const buf = await fetchBuffer(fallbackUrl);
    sha256 = sha256Buffer(buf);

    if (target.sumsAsset) {
      const sumsText = (await fetchBuffer(target.sumsAsset.browser_download_url)).toString('utf8');
      const expectedLine = sumsText
        .split(/\r?\n/)
        .find((l) => l.trim().endsWith(assetName));
      if (expectedLine) {
        const expected = expectedLine.trim().split(/\s+/)[0].toLowerCase();
        if (expected && expected !== sha256) {
          throw new Error(`Upstream scrcpy SHA256SUMS mismatch for ${assetName}`);
        }
      }
    }

    stagedPath = stageLocalFile(assetName, buf);
    action = versionChanged ? `Updated ${cur.version || 'none'} -> ${target.ver}` : 'Mirrored to engine-assets';
  }

  const next = {
    version: target.ver,
    majorSeries: target.major,
    assetName,
    downloadUrl: desiredDownloadUrl,
    fallbackUrl,
    sha256,
    notes: cur.notes || 'Verified with Driver Hub WebCodecs H.264 mirror protocol'
  };

  const changed = JSON.stringify(cur) !== JSON.stringify(next);
  manifest.scrcpy = next;
  summaryRows.push(['`scrcpy`', `v${next.version}`, 'Genymobile/scrcpy', assetName, sha256.slice(0, 12), action]);
  return { changed, stagedPath, assetName };
}

async function syncAdbPlatformTools(manifest, existingAssets, summaryRows) {
  const cur = manifest.packages?.adb || {};
  console.log('[adb] Checking Google Platform-Tools upstream ZIP...');
  const buf = await fetchBuffer(PLATFORM_TOOLS_UPSTREAM_URL);
  const sha256 = sha256Buffer(buf);

  const propsBuf = readZipEntry(buf, /(?:^|\/)platform-tools\/source\.properties$/i);
  if (!propsBuf) {
    throw new Error('Could not locate platform-tools/source.properties inside upstream ZIP.');
  }
  const revMatch = propsBuf.toString('utf8').match(/Pkg\.Revision\s*=\s*([0-9.]+)/i);
  if (!revMatch) {
    throw new Error('Could not parse Pkg.Revision from Platform-Tools source.properties.');
  }

  const version = revMatch[1];
  const assetName = `platform-tools-v${version}-windows.zip`;
  const desiredDownloadUrl = buildEngineAssetUrl(assetName);
  const alreadyHosted = existingAssets.has(assetName);
  const versionChanged = version !== cur.latestVersion;
  const hashChanged = sha256 !== (cur.sha256 || '').toLowerCase();

  let stagedPath = null;
  let action = 'Up-to-date';
  if (versionChanged || hashChanged || !alreadyHosted || FORCE_UPLOAD) {
    stagedPath = stageLocalFile(assetName, buf);
    action = versionChanged ? `Updated ${cur.latestVersion || 'none'} -> ${version}` : 'Mirrored to engine-assets';
  }

  const next = {
    id: 'adb',
    name: cur.name || 'ADB Platform-Tools',
    latestVersion: version,
    driverDate: versionChanged || hashChanged ? new Date().toISOString().slice(0, 10) : cur.driverDate || new Date().toISOString().slice(0, 10),
    bundled: true,
    assetName,
    downloadUrl: desiredDownloadUrl,
    fallbackUrl: PLATFORM_TOOLS_UPSTREAM_URL,
    sha256,
    changelog: cur.changelog || 'Android SDK Platform-Tools (ADB & Fastboot CLI binaries) with bundled offline fallback.'
  };

  const changed = JSON.stringify(cur) !== JSON.stringify(next);
  manifest.packages.adb = next;
  summaryRows.push(['`adb`', version, 'Google dl.google.com', assetName, sha256.slice(0, 12), action]);
  return { changed, stagedPath, assetName };
}

async function syncUsbDk(manifest, existingAssets, summaryRows) {
  const cur = manifest.packages?.usbdk || {};
  const rel = await fetchJson('https://api.github.com/repos/daynix/UsbDk/releases/latest');
  const asset = (rel.assets || []).find((a) => /^UsbDk_.*_x64\.msi$/i.test(a.name));
  if (!asset) {
    throw new Error('Could not find UsbDk x64 MSI asset in daynix/UsbDk latest release.');
  }

  const assetName = asset.name;
  const verMatch = assetName.match(/UsbDk_([0-9.]+)_x64\.msi/i);
  const version = verMatch ? verMatch[1] : String(rel.tag_name || '').replace(/^v/i, '').replace('-', '.');
  const fallbackUrl = asset.browser_download_url;
  const desiredDownloadUrl = buildEngineAssetUrl(assetName);
  const alreadyHosted = existingAssets.has(assetName);
  const versionChanged = compareSemver(version, cur.latestVersion || '0.0.0') !== 0;

  let sha256 = cur.sha256 || null;
  let stagedPath = null;
  let action = 'Up-to-date';
  if (versionChanged || !sha256 || !alreadyHosted || FORCE_UPLOAD) {
    console.log(`[usbdk] Fetching ${assetName}...`);
    const buf = await fetchBuffer(fallbackUrl);
    sha256 = sha256Buffer(buf);
    stagedPath = stageLocalFile(assetName, buf);
    action = versionChanged ? `Updated ${cur.latestVersion || 'none'} -> ${version}` : 'Mirrored to engine-assets';
  }

  const next = {
    id: 'usbdk',
    name: cur.name || 'UsbDk Kernel USB Filter',
    latestVersion: version,
    driverDate: cur.driverDate || '01/01/2022',
    bundled: true,
    assetName,
    downloadUrl: desiredDownloadUrl,
    fallbackUrl,
    sha256,
    changelog: cur.changelog || 'Signed UsbDk x64 MSI filter for MTKClient and BROM auth bypass with offline bundle.'
  };

  const changed = JSON.stringify(cur) !== JSON.stringify(next);
  manifest.packages.usbdk = next;
  summaryRows.push(['`usbdk`', version, 'daynix/UsbDk', assetName, sha256.slice(0, 12), action]);
  return { changed, stagedPath, assetName };
}

async function syncBundledDriverPacks(manifest, existingAssets, summaryRows) {
  const specs = [
    {
      id: 'google_usb',
      zipName: 'driverhub-google_usb.zip',
      dirs: ['google', 'xiaomi'],
      primaryInf: 'google/android_winusb.inf'
    },
    {
      id: 'google_bootloader',
      zipName: 'driverhub-google_bootloader.zip',
      dirs: ['google', 'xiaomi', 'motorola'],
      primaryInf: 'google/android_winusb.inf'
    },
    {
      id: 'samsung_usb',
      zipName: 'driverhub-samsung_usb.zip',
      dirs: ['samsung'],
      primaryInf: 'samsung/adb/ssudadb.inf'
    },
    {
      id: 'mtk_vcom',
      zipName: 'driverhub-mtk.zip',
      dirs: ['mtk'],
      primaryInf: 'mtk/cdc-acm.inf'
    },
    {
      id: 'mtk_brom',
      zipName: 'driverhub-mtk.zip',
      dirs: ['mtk'],
      primaryInf: 'mtk/cdc-acm.inf'
    },
    {
      id: 'unisoc_spd',
      zipName: 'driverhub-unisoc_spd.zip',
      dirs: ['unisoc'],
      primaryInf: 'unisoc/adb/sprdadb.inf'
    },
    {
      id: 'qualcomm_9008',
      zipName: 'driverhub-qualcomm_9008.zip',
      dirs: ['qualcomm'],
      primaryInf: 'qualcomm/qcser.inf'
    }
  ];

  const builtByZip = new Map();
  const staged = [];
  let anyChanged = false;

  for (const spec of specs) {
    const cur = manifest.packages?.[spec.id];
    if (!cur) continue;

    let packInfo = builtByZip.get(spec.zipName);
    if (!packInfo) {
      const files = collectFilesForDirs(spec.dirs);
      if (files.length === 0) continue;
      const zipBuf = buildDeterministicZip(files);
      const sha256 = sha256Buffer(zipBuf);

      const primaryPath = path.join(DRIVERS_BIN_DIR, spec.primaryInf);
      const parsedInf = fs.existsSync(primaryPath) ? parseInfVersion(fs.readFileSync(primaryPath)) : null;
      packInfo = { zipBuf, sha256, parsedInf };
      builtByZip.set(spec.zipName, packInfo);
    }

    const { zipBuf, sha256, parsedInf } = packInfo;
    const latestVersion = parsedInf?.version || cur.latestVersion;
    const driverDate = parsedInf?.driverDate || cur.driverDate;
    const desiredDownloadUrl = buildEngineAssetUrl(spec.zipName);
    const alreadyHosted = existingAssets.has(spec.zipName);
    const hashChanged = sha256 !== (cur.sha256 || '').toLowerCase();

    let action = 'Up-to-date';
    if (hashChanged || !alreadyHosted || FORCE_UPLOAD) {
      if (!staged.some((s) => s.assetName === spec.zipName)) {
        const localPath = stageLocalFile(spec.zipName, zipBuf);
        staged.push({ assetName: spec.zipName, filePath: localPath });
      }
      action = hashChanged ? 'Pack updated -> mirrored' : 'Mirrored to engine-assets';
    }

    const next = {
      id: spec.id,
      name: cur.name,
      latestVersion,
      driverDate,
      bundled: true,
      assetName: spec.zipName,
      downloadUrl: desiredDownloadUrl,
      sha256,
      changelog: cur.changelog
    };

    if (JSON.stringify(cur) !== JSON.stringify(next)) {
      anyChanged = true;
    }
    manifest.packages[spec.id] = next;
    summaryRows.push([`\`${spec.id}\``, latestVersion, 'DriverHub INF Repo', spec.zipName, sha256.slice(0, 12), action]);
  }

  return { changed: anyChanged, staged };
}

export function countMfdlModels(db) {
  let count = 0;
  for (const entry of Object.values(db || {})) {
    if (Array.isArray(entry)) {
      count += entry.length;
    } else if (entry && Array.isArray(entry.i)) {
      count += entry.i.length;
    }
  }
  return count;
}

export function shouldAcceptMfdlUpdate(currentDb, nextDb) {
  const curBrands = Object.keys(currentDb || {}).length;
  const curModels = countMfdlModels(currentDb);
  if (!nextDb || typeof nextDb !== 'object') {
    return { accept: false, curBrands, curModels, nextBrands: 0, nextModels: 0 };
  }
  const nextBrands = Object.keys(nextDb).length;
  const nextModels = countMfdlModels(nextDb);

  if (nextBrands < curBrands || nextModels < curModels) {
    return { accept: false, curBrands, curModels, nextBrands, nextModels };
  }

  const hasAdditions = nextBrands > curBrands || nextModels > curModels;
  const hasEnrichments = nextModels > 0 && JSON.stringify(nextDb) !== JSON.stringify(currentDb);
  return {
    accept: hasAdditions || hasEnrichments,
    curBrands,
    curModels,
    nextBrands,
    nextModels
  };
}

async function syncMfdlCatalogBestEffort(warnings) {
  if (!SYNC_MFDL || !fs.existsSync(MFDL_DB_PATH)) return false;
  try {
    const currentDb = JSON.parse(fs.readFileSync(MFDL_DB_PATH, 'utf8'));

    const res = await fetchWithRetry('https://www.mfdl.io/', { timeoutMs: 12000 }, 2);
    const html = await res.text();
    const m = html.match(/DEV_DATA_B64\s*[:=]\s*(?:&#x27;|&#39;|&quot;|["'])([A-Za-z0-9+/=\r\n]{120,})(?:&#x27;|&#39;|&quot;|["'])/i);
    if (!m) return false;

    const rawBuf = Buffer.from(m[1].replace(/\s+/g, ''), 'base64');
    let inflated = null;
    for (const fn of [zlib.inflateSync, zlib.inflateRawSync, zlib.gunzipSync]) {
      try {
        inflated = fn(rawBuf).toString('utf8');
        break;
      } catch {}
    }
    if (!inflated) return false;
    const parsed = JSON.parse(inflated);
    if (!parsed || typeof parsed !== 'object') return false;

    const check = shouldAcceptMfdlUpdate(currentDb, parsed);
    if (check.accept) {
      if (!DRY_RUN) {
        fs.writeFileSync(MFDL_DB_PATH, JSON.stringify(parsed));
      }
      console.log(`[mfdl] Catalog updated: ${check.curModels} -> ${check.nextModels} models across ${check.nextBrands} brands.`);
      return true;
    }
    console.log(`[mfdl] Catalog already up to date (${check.curModels} models across ${check.curBrands} brands).`);
  } catch (err) {
    warnings.push(`MFDL upstream sync skipped cleanly (${err.message})`);
  }
  return false;
}

function uploadEngineAssets(stagedFiles, releaseExists) {
  if (stagedFiles.length === 0) {
    console.log('[release] No new or changed assets to upload.');
    return;
  }
  if (DRY_RUN) {
    console.log('[dry-run] Would upload assets to engine-assets:', stagedFiles.map((f) => f.assetName).join(', '));
    return;
  }

  if (!releaseExists) {
    console.log(`[release] Creating persistent prerelease tag '${ASSET_RELEASE_TAG}' on ${REPO}...`);
    execFileSync(
      'gh',
      [
        'release',
        'create',
        ASSET_RELEASE_TAG,
        '--repo',
        REPO,
        '--title',
        'Driver Hub Managed Engine & Driver Assets',
        '--notes',
        'Automated single-source GitHub mirror of verified scrcpy, ADB Platform-Tools, UsbDk, and WHCP driver archives referenced by drivers_manifest.json. Marked as prerelease so app auto-updater keeps targeting stable v* releases.',
        '--prerelease'
      ],
      { stdio: 'inherit' }
    );
  }

  console.log(`[release] Uploading ${stagedFiles.length} asset(s) to ${ASSET_RELEASE_TAG}...`);
  execFileSync(
    'gh',
    [
      'release',
      'upload',
      ASSET_RELEASE_TAG,
      ...stagedFiles.map((f) => f.filePath),
      '--clobber',
      '--repo',
      REPO
    ],
    { stdio: 'inherit' }
  );
}

function writeJobSummary(summaryRows, warnings, manifestChanged, mfdlChanged) {
  const lines = [
    '### Driver Hub Single-Source Asset Sync',
    '',
    '| Package | Version | Upstream Source | Hosted Asset | SHA-256 | Status |',
    '| :--- | :--- | :--- | :--- | :--- | :--- |',
    ...summaryRows.map((r) => `| ${r.join(' | ')} |`),
    ''
  ];

  if (warnings.length > 0) {
    lines.push('**Notices:**', ...warnings.map((w) => `- ${w}`), '');
  }

  lines.push(`- Manifest updated: \`${manifestChanged}\``);
  if (SYNC_MFDL) lines.push(`- MFDL DB updated: \`${mfdlChanged}\``);
  if (DRY_RUN) lines.push('- Mode: `--dry-run` (no files or releases modified)');

  const text = lines.join('\n');
  console.log('\n' + text + '\n');

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n', 'utf8');
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  try {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    if (!manifest.packages) manifest.packages = {};

    const { exists: releaseExists, assets: existingAssets } = await getExistingEngineAssets();
    const summaryRows = [];
    const warnings = [];
    const stagedFiles = [];

    const scrcpyRes = await syncScrcpy(manifest, existingAssets, summaryRows, warnings);
    if (scrcpyRes.stagedPath) stagedFiles.push({ assetName: scrcpyRes.assetName, filePath: scrcpyRes.stagedPath });

    const adbRes = await syncAdbPlatformTools(manifest, existingAssets, summaryRows);
    if (adbRes.stagedPath) stagedFiles.push({ assetName: adbRes.assetName, filePath: adbRes.stagedPath });

    const usbdkRes = await syncUsbDk(manifest, existingAssets, summaryRows);
    if (usbdkRes.stagedPath) stagedFiles.push({ assetName: usbdkRes.assetName, filePath: usbdkRes.stagedPath });

    const packRes = await syncBundledDriverPacks(manifest, existingAssets, summaryRows);
    stagedFiles.push(...packRes.staged);

    uploadEngineAssets(stagedFiles, releaseExists);

    const anyManifestChange = scrcpyRes.changed || adbRes.changed || usbdkRes.changed || packRes.changed;
    if (anyManifestChange) {
      manifest.updatedAt = new Date().toISOString();
      if (!DRY_RUN) {
        fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
        console.log(`[manifest] Updated ${MANIFEST_PATH}`);
      } else {
        console.log('[dry-run] Manifest changes detected; skipping write.');
      }
    } else {
      console.log('[manifest] No manifest changes.');
    }

    const mfdlChanged = await syncMfdlCatalogBestEffort(warnings);
    writeJobSummary(summaryRows, warnings, anyManifestChange, mfdlChanged);
  } finally {
    try {
      fs.rmSync(WORK_DIR, { recursive: true, force: true });
    } catch {}
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isEntrypoint) {
  main().catch((err) => {
    console.error('[sync] Fatal error:', err);
    process.exit(1);
  });
}
