import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_DATA_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub');
const CACHE_DATA_DIR = path.join(APP_DATA_DIR, 'data');
const CACHE_DB_PATH = path.join(CACHE_DATA_DIR, 'mfdl_device_db_cache.json');
const SYNC_META_PATH = path.join(CACHE_DATA_DIR, 'mfdl_sync_meta.json');

let isLoaded = false;
let rawDb = null;
const modelIndex = new Map();       // normalized model number -> record
const nameIndex = new Map();        // normalized device marketing name -> record
const brandIndex = new Map();       // brand slug -> { name, items }
let allRecords = [];                // deduplicated flat array for fast Explorer filtering
let brandSummaryList = [];          // sorted [{ slug, name, count }]
let vendorCountsCache = null;
let syncMeta = {
  lastSyncedAt: null,
  lastSyncSource: 'Bundled MFDL DB',
  addedCount: 0
};

export function normalizeKey(str) {
  if (!str) return '';
  return String(str).toLowerCase().replace(/[\s\-_]/g, '').trim();
}

/**
 * Classify chip vendor from chip marketing name or code.
 */
export function classifyChipVendor(chipName, chipCode) {
  const text = `${chipName || ''} ${chipCode || ''}`.toLowerCase();
  if (!text.trim()) return 'generic';

  if (text.includes('dimensity') || text.includes('helio') || text.includes('mt6') || text.includes('mt8') || text.includes('mediatek') || text.includes('mtk')) {
    return 'mediatek';
  }
  if (text.includes('snapdragon') || text.includes('qualcomm') || text.includes('qcom') || /\bsm\d/i.test(text) || /\bmsm\d/i.test(text) || /\bsdm\d/i.test(text)) {
    return 'qualcomm';
  }
  if (
    text.includes('unisoc') ||
    text.includes('spreadtrum') ||
    text.includes('sprd') ||
    text.includes('spd') ||
    /\bsc\d/i.test(text) ||
    /\bt6\d\d/i.test(text) ||
    /\bt7\d\d/i.test(text) ||
    /\bt8\d\d/i.test(text) ||
    /\bt107\b/i.test(text) ||
    /\bt117\b/i.test(text) ||
    /\bt127\b/i.test(text) ||
    /\b6531/i.test(text)
  ) {
    return 'unisoc';
  }
  if (text.includes('exynos')) {
    return 'samsung';
  }
  if (text.includes('tensor')) {
    return 'google';
  }
  if (text.includes('kirin') || text.includes('hisilicon')) {
    return 'huawei';
  }
  if (text.includes('allwinner')) {
    return 'allwinner';
  }
  if (text.includes('rockchip')) {
    return 'rockchip';
  }
  return 'generic';
}

/**
 * Determine recommended Driver Hub packages (mapped to real installer/scanner IDs) for a chip vendor.
 */
export function getRecommendedDrivers(chipVendor, brandSlug = '') {
  const isSamsungBrand = String(brandSlug || '').toLowerCase().includes('samsung');

  if (isSamsungBrand) {
    if (chipVendor === 'qualcomm') {
      return [
        { id: 'samsung_usb', dashboardKey: 'samsung', name: 'Samsung Mobile USB Driver', priority: 'critical', mode: 'ADB & Odin Download' },
        { id: 'qualcomm_9008', dashboardKey: 'qualcomm', name: 'Qualcomm HS-USB QDLoader 9008', priority: 'critical', mode: 'Emergency EDL' },
        { id: 'google_usb', dashboardKey: 'google', name: 'Google USB Driver', priority: 'standard', mode: 'ADB Debugging' }
      ];
    }
    return [
      { id: 'samsung_usb', dashboardKey: 'samsung', name: 'Samsung Mobile USB Driver', priority: 'critical', mode: 'ADB & Odin Download' },
      { id: 'google_usb', dashboardKey: 'google', name: 'Google USB Driver', priority: 'recommended', mode: 'Universal ADB / WinUSB' },
      { id: 'adb', dashboardKey: 'adb', name: 'ADB Platform-Tools', priority: 'standard', mode: 'CLI & USB Telemetry' }
    ];
  }

  switch (chipVendor) {
    case 'mediatek':
      return [
        { id: 'mtk_brom', dashboardKey: 'mtk', name: 'MTK BROM Driver', priority: 'critical', mode: 'BootROM / Unbrick' },
        { id: 'mtk_vcom', dashboardKey: 'mtk', name: 'MTK VCOM Preloader', priority: 'critical', mode: 'PreLoader / Flash' },
        { id: 'usbdk', dashboardKey: 'mtk', name: 'UsbDk USB Development Kit', priority: 'recommended', mode: 'BROM Filter' },
        { id: 'google_usb', dashboardKey: 'google', name: 'Google USB Driver', priority: 'standard', mode: 'ADB Debugging' }
      ];
    case 'qualcomm':
      return [
        { id: 'qualcomm_9008', dashboardKey: 'qualcomm', name: 'Qualcomm HS-USB QDLoader 9008', priority: 'critical', mode: 'Emergency EDL' },
        { id: 'google_usb', dashboardKey: 'google', name: 'Google USB Driver', priority: 'critical', mode: 'ADB Debugging' },
        { id: 'google_bootloader', dashboardKey: 'google', name: 'Google Bootloader Interface', priority: 'recommended', mode: 'Fastboot Mode' }
      ];
    case 'unisoc':
      return [
        { id: 'unisoc_spd', dashboardKey: 'unisoc', name: 'Unisoc / Spreadtrum (SPD) Drivers', priority: 'critical', mode: 'SPRD Diag / Flash' },
        { id: 'google_usb', dashboardKey: 'google', name: 'Google USB Driver', priority: 'standard', mode: 'ADB Debugging' }
      ];
    default:
      return [
        { id: 'google_usb', dashboardKey: 'google', name: 'Google USB Driver', priority: 'critical', mode: 'Universal ADB / WinUSB' },
        { id: 'google_bootloader', dashboardKey: 'google', name: 'Google Bootloader Interface', priority: 'recommended', mode: 'Fastboot Mode' },
        { id: 'adb', dashboardKey: 'adb', name: 'ADB Platform-Tools', priority: 'standard', mode: 'CLI & USB Telemetry' }
      ];
  }
}

function scoreItemRichness(item) {
  const [, chipName, chipCode, year, modelNo] = item;
  return (chipName ? 2 : 0) + (chipCode ? 2 : 0) + (year ? 1 : 0) + (modelNo ? 2 : 0);
}

function buildRecord(brandSlug, brandName, item, source = 'bundled') {
  const [devName, chipName, chipCode, year, modelNo] = item;
  const vendor = classifyChipVendor(chipName, chipCode);
  return {
    id: `${brandSlug}::${devName || ''}::${modelNo || ''}::${chipCode || ''}`,
    brandSlug,
    brand: brandName,
    marketingName: devName || 'Unknown Device',
    chipset: chipName || 'Unknown SoC',
    chipCode: chipCode || '',
    chipVendor: vendor,
    releaseYear: year || '',
    modelNumber: modelNo || '',
    source,
    recommendedDrivers: getRecommendedDrivers(vendor, brandSlug),
    searchBlob: normalizeKey(`${brandName} ${devName} ${modelNo} ${chipName} ${chipCode} ${year}`),
    _richness: scoreItemRichness(item)
  };
}

function indexRecordLookup(record, brandName) {
  if (record.modelNumber) {
    const normModel = normalizeKey(record.modelNumber);
    const existing = modelIndex.get(normModel);
    if (normModel && (!existing || record._richness > existing._richness)) {
      modelIndex.set(normModel, record);
    }
  }
  if (record.marketingName) {
    const normName = normalizeKey(record.marketingName);
    const existing = nameIndex.get(normName);
    if (normName && (!existing || record._richness > existing._richness)) {
      nameIndex.set(normName, record);
    }
    const lowerName = record.marketingName.toLowerCase();
    const lowerBrand = (brandName || '').toLowerCase();
    const withoutBrand = lowerBrand && lowerName.startsWith(lowerBrand)
      ? record.marketingName.slice(brandName.length).trim()
      : record.marketingName;
    const normWithoutBrand = normalizeKey(withoutBrand);
    const existingShort = nameIndex.get(normWithoutBrand);
    if (normWithoutBrand && (!existingShort || record._richness > existingShort._richness)) {
      nameIndex.set(normWithoutBrand, record);
    }
  }
}

function rebuildIndexes(bundledDb, cloudCacheDb) {
  modelIndex.clear();
  nameIndex.clear();
  brandIndex.clear();

  const records = [];
  const keyToIdx = new Map();
  const vCounts = { all: 0, qualcomm: 0, mediatek: 0, unisoc: 0, samsung: 0, google: 0, other: 0 };

  const ingestBrandMap = (dbObj, sourceLabel) => {
    if (!dbObj || typeof dbObj !== 'object') return;
    for (const [rawSlug, brandData] of Object.entries(dbObj)) {
      if (!brandData || !Array.isArray(brandData.i)) continue;
      const brandSlug = String(rawSlug).toLowerCase().trim();
      const brandName = brandData.n || rawSlug;
      const existingBrand = brandIndex.get(brandSlug) || { name: brandName, items: [] };

      for (const item of brandData.i) {
        if (!Array.isArray(item) || !item[0]) continue;
        const [devName, , chipCode, , modelNo] = item;
        const dedupKey = normalizeKey(`${brandSlug}:${devName}:${modelNo || ''}:${chipCode || ''}`);
        const record = buildRecord(brandSlug, existingBrand.name, item, sourceLabel);

        if (keyToIdx.has(dedupKey)) {
          const idx = keyToIdx.get(dedupKey);
          const prev = records[idx];
          if (record._richness > prev._richness) {
            records[idx] = { ...record, source: prev.source === 'cloud' ? 'cloud' : record.source };
            indexRecordLookup(records[idx], existingBrand.name);
          }
          continue;
        }

        keyToIdx.set(dedupKey, records.length);
        existingBrand.items.push(item);
        records.push(record);
        indexRecordLookup(record, existingBrand.name);
      }

      brandIndex.set(brandSlug, existingBrand);
    }
  };

  // Cloud items ingested first so newly synced models stay prioritized, with stub upgrade support
  ingestBrandMap(cloudCacheDb, 'cloud');
  ingestBrandMap(bundledDb, 'bundled');

  for (const r of records) {
    vCounts.all++;
    if (vCounts[r.chipVendor] !== undefined) {
      vCounts[r.chipVendor]++;
    } else {
      vCounts.other++;
    }
  }

  allRecords = records;
  vendorCountsCache = vCounts;
  brandSummaryList = Array.from(brandIndex.entries())
    .map(([slug, data]) => ({ slug, name: data.name, count: data.items.length }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function loadJsonSafe(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (err) {
    console.warn('[DeviceIntelligence] Could not read JSON:', filePath, err.message);
  }
  return null;
}

/**
 * Lazy initialize the in-memory lookup index from bundled offline DB + any persisted online sync cache.
 */
export function initDeviceIntelligence() {
  if (isLoaded) return;
  try {
    const dbPath = path.resolve(__dirname, '../data/mfdl_device_db.json');
    rawDb = loadJsonSafe(dbPath) || {};
    const cloudDb = loadJsonSafe(CACHE_DB_PATH);
    const savedMeta = loadJsonSafe(SYNC_META_PATH);
    if (savedMeta && typeof savedMeta === 'object') {
      syncMeta = { ...syncMeta, ...savedMeta };
    }

    try {
      rebuildIndexes(rawDb, cloudDb);
    } catch (cloudErr) {
      console.warn('[DeviceIntelligence] Cloud cache load failed, falling back cleanly to offline bundled DB:', cloudErr.message);
      rebuildIndexes(rawDb, null);
    }
    isLoaded = true;
    console.log(`[DeviceIntelligence] Ready with ${allRecords.length} devices across ${brandSummaryList.length} brands.`);
  } catch (err) {
    console.error('[DeviceIntelligence] Initialization error:', err);
  }
}

/**
 * Merge newly fetched remote MFDL-schema catalog cleanly into local persistent cache & hot-reload in-memory index.
 */
export function mergeOnlineCatalog(remoteDb, sourceLabel = 'GitHub Catalog') {
  if (!isLoaded) initDeviceIntelligence();
  if (!remoteDb || typeof remoteDb !== 'object') {
    return { addedCount: 0, totalDevices: allRecords.length, totalBrands: brandSummaryList.length };
  }

  const existingBundledKeys = new Set();
  for (const [slug, data] of Object.entries(rawDb || {})) {
    for (const item of (data?.i || [])) {
      existingBundledKeys.add(normalizeKey(`${slug}:${item[0]}:${item[4] || ''}:${item[2] || ''}`));
    }
  }

  const cachedCloud = loadJsonSafe(CACHE_DB_PATH) || {};
  const existingCloudKeys = new Set();
  for (const [slug, data] of Object.entries(cachedCloud)) {
    for (const item of (data?.i || [])) {
      existingCloudKeys.add(normalizeKey(`${slug}:${item[0]}:${item[4] || ''}:${item[2] || ''}`));
    }
  }

  let addedCount = 0;
  for (const [rawSlug, brandData] of Object.entries(remoteDb)) {
    if (!brandData || !Array.isArray(brandData.i)) continue;
    const slug = String(rawSlug).toLowerCase().trim();
    const brandName = brandData.n || rawSlug;

    for (const item of brandData.i) {
      if (!Array.isArray(item) || !item[0]) continue;
      const key = normalizeKey(`${slug}:${item[0]}:${item[4] || ''}:${item[2] || ''}`);
      if (!existingBundledKeys.has(key) && !existingCloudKeys.has(key)) {
        if (!cachedCloud[slug]) {
          cachedCloud[slug] = { n: brandName, i: [] };
        }
        cachedCloud[slug].i.push(item);
        existingCloudKeys.add(key);
        addedCount++;
      }
    }
  }

  const nowIso = new Date().toISOString();
  if (addedCount > 0) {
    try {
      fs.mkdirSync(CACHE_DATA_DIR, { recursive: true });
      fs.writeFileSync(CACHE_DB_PATH, JSON.stringify(cachedCloud), 'utf8');
    } catch (err) {
      console.warn('[DeviceIntelligence] Could not persist cloud cache:', err.message);
    }
    rebuildIndexes(rawDb, cachedCloud);
  }

  syncMeta = {
    lastSyncedAt: nowIso,
    lastSyncSource: sourceLabel,
    addedCount
  };
  try {
    fs.mkdirSync(CACHE_DATA_DIR, { recursive: true });
    fs.writeFileSync(SYNC_META_PATH, JSON.stringify(syncMeta), 'utf8');
  } catch {}

  return {
    addedCount,
    totalDevices: allRecords.length,
    totalBrands: brandSummaryList.length,
    lastSyncedAt: nowIso,
    lastSyncSource: sourceLabel
  };
}

/**
 * Return high-level catalog counts, brand directory, and cloud sync status.
 */
export function getDeviceCatalogStats() {
  if (!isLoaded) initDeviceIntelligence();
  const syncedDevicesCount = allRecords.filter(r => r.source === 'cloud').length;
  return {
    totalDevices: allRecords.length,
    totalBrands: brandSummaryList.length,
    syncedDevicesCount,
    brands: brandSummaryList,
    vendorCounts: vendorCountsCache || { all: 0, qualcomm: 0, mediatek: 0, unisoc: 0, samsung: 0, google: 0, other: 0 },
    lastSyncedAt: syncMeta.lastSyncedAt,
    lastSyncSource: syncMeta.lastSyncSource
  };
}

/**
 * Enrich a detected USB device object with chipset, marketing name, and recommended drivers.
 */
export function enrichDevice(device) {
  if (!device) return device;
  if (!isLoaded) initDeviceIntelligence();

  const rawModel = device.rawModel || device.model || '';
  const normModel = normalizeKey(rawModel);
  const normName = normalizeKey(device.model || '');

  // 1. Exact Model Number lookup (e.g., SM-A276E, XT2509-1, 26067PC09G, HD1901)
  let found = modelIndex.get(normModel);

  // 2. Device Marketing Name lookup
  if (!found) {
    found = nameIndex.get(normName) || nameIndex.get(normModel);
  }

  // 3. Fallback prefix matching for regional variants
  if (!found && normModel.length >= 5) {
    for (const [k, v] of modelIndex.entries()) {
      if (k.startsWith(normModel) || normModel.startsWith(k)) {
        found = v;
        break;
      }
    }
  }

  if (found) {
    return {
      ...device,
      brand: found.brand || device.brand,
      model: found.marketingName || device.model,
      chipset: found.chipset,
      chipCode: found.chipCode,
      chipVendor: found.chipVendor,
      releaseYear: found.releaseYear,
      modelNumber: found.modelNumber || rawModel,
      recommendedDrivers: found.recommendedDrivers
    };
  }

  const vendor = classifyChipVendor(rawModel, device.model);
  const guessedBrandSlug = String(device.brand || '').toLowerCase().trim();
  return {
    ...device,
    chipset: device.chipset || null,
    chipCode: device.chipCode || null,
    chipVendor: vendor !== 'generic' ? vendor : (device.chipVendor || null),
    releaseYear: device.releaseYear || null,
    recommendedDrivers: getRecommendedDrivers(vendor, guessedBrandSlug)
  };
}

/**
 * Search and paginate the full offline + synced device catalog for Device Explorer.
 */
export function browseDevices({ query = '', brand = 'all', vendor = 'all', limit = 60, offset = 0 } = {}) {
  if (!isLoaded) initDeviceIntelligence();

  const q = normalizeKey(query);
  const bSlug = brand && brand !== 'all' ? String(brand).toLowerCase().trim() : null;
  const vFilter = vendor && vendor !== 'all' ? String(vendor).toLowerCase().trim() : null;

  const matched = [];
  for (let i = 0; i < allRecords.length; i++) {
    const r = allRecords[i];
    if (bSlug && r.brandSlug !== bSlug) continue;
    if (vFilter && r.chipVendor !== vFilter) continue;
    if (q && !r.searchBlob.includes(q)) continue;
    matched.push(r);
  }

  const safeOffset = Math.max(0, Number(offset) || 0);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 60));
  const items = matched.slice(safeOffset, safeOffset + safeLimit).map(({ searchBlob, ...rest }) => rest);

  return {
    items,
    total: matched.length,
    offset: safeOffset,
    hasMore: safeOffset + items.length < matched.length
  };
}

/**
 * Legacy simple search helper preserved for callers.
 */
export function searchDevices(query, limit = 30) {
  if (!query || !query.trim()) return [];
  return browseDevices({ query, limit, offset: 0 }).items;
}
