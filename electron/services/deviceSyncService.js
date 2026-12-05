import zlib from 'zlib';
import { getDatabase } from '../data/deviceDatabase.js';
import { mergeOnlineCatalog, getDeviceCatalogStats } from './deviceIntelligenceService.js';

const GITHUB_MFDL_CATALOG_URL =
  'https://raw.githubusercontent.com/aniketlab/DriverHub/master/electron/data/mfdl_device_db.json';
const UPSTREAM_MFDL_URL = 'https://www.mfdl.io/';
const FALLBACK_CDN_URL = 'https://cdn.jsdelivr.net/gh/bsthen/device-models/devices.json';

async function fetchWithTimeout(url, timeoutMs = 8000, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) DriverHub/1.2.0', ...headers }
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Try decoding MFDL's DEV_DATA_B64 compressed payload if present in upstream page/bundle.
 */
export function extractMfdlDbFromHtml(htmlText) {
  if (!htmlText || typeof htmlText !== 'string') return null;
  const match = htmlText.match(
    /DEV_DATA_B64\s*[:=]\s*(?:&#x27;|&#39;|&quot;|["'])([A-Za-z0-9+/=\r\n]{120,})(?:&#x27;|&#39;|&quot;|["'])/i
  );
  if (!match) return null;

  try {
    const buf = Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
    let inflated = null;
    for (const fn of [zlib.inflateSync, zlib.inflateRawSync, zlib.gunzipSync]) {
      try {
        inflated = fn(buf).toString('utf8');
        break;
      } catch {}
    }
    if (!inflated) return null;
    const parsed = JSON.parse(inflated);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Sync smartphone catalog safely with online GitHub + upstream MFDL sources while preserving 100% offline base.
 */
export async function syncDeviceDatabase() {
  let totalAdded = 0;
  let lastSource = 'Offline Bundled DB';
  const errors = [];

  // 1. Primary Source: Official DriverHub GitHub JSON Catalog (updated continuously as devices release)
  try {
    const res = await fetchWithTimeout(GITHUB_MFDL_CATALOG_URL, 9000);
    if (res.ok) {
      const json = await res.json();
      if (json && typeof json === 'object' && Object.keys(json).length > 0) {
        const merged = mergeOnlineCatalog(json, 'DriverHub GitHub Catalog');
        totalAdded += merged.addedCount;
        lastSource = 'DriverHub GitHub Catalog';
      }
    } else {
      errors.push(`GitHub HTTP ${res.status}`);
    }
  } catch (err) {
    errors.push(err.message);
  }

  // 2. Secondary Upstream Source: MFDL live DEV_DATA_B64 feed (if reachable & extractable)
  try {
    const res = await fetchWithTimeout(UPSTREAM_MFDL_URL, 7000);
    if (res.ok) {
      const text = await res.text();
      const extracted = extractMfdlDbFromHtml(text);
      if (extracted) {
        const merged = mergeOnlineCatalog(extracted, 'MFDL Upstream + GitHub');
        totalAdded += merged.addedCount;
        lastSource = 'MFDL Upstream + GitHub';
      }
    }
  } catch {}

  // 3. Tertiary Model Map Sync (updates legacy deviceDatabase lookup only, keeping MFDL catalog clean of unverified brand tags)
  try {
    const res = await fetchWithTimeout(FALLBACK_CDN_URL, 6000);
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object') {
        const db = getDatabase();
        if (db && db.models) {
          for (const [key, item] of Object.entries(data)) {
            if (!item || !item.name) continue;
            const lowerKey = key.toLowerCase().trim();
            if (!db.models[lowerKey]) {
              db.models[lowerKey] = { b: item.brand || 'Android', m: item.name };
            }
          }
        }
      }
    }
  } catch {}

  const stats = getDeviceCatalogStats();
  const isOnlineSynced = lastSource !== 'Offline Bundled DB';

  return {
    success: isOnlineSynced,
    online: isOnlineSynced,
    offlineReady: true,
    addedCount: totalAdded,
    totalDevices: stats.totalDevices,
    totalBrands: stats.totalBrands,
    source: lastSource,
    lastSyncedAt: stats.lastSyncedAt,
    stats,
    error: !isOnlineSynced ? (errors[0] || 'Network unavailable; running offline MFDL database.') : null
  };
}
