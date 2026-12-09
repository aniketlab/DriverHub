import { exec } from 'child_process';
import util from 'util';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  compareVersions,
  parseDriverDate,
  isDriverNewer,
  getBundledManifest
} from './driverUpdateService.js';

const execPromise = util.promisify(exec);

/**
 * Sorts drivers list by date descending, then version descending,
 * returning the latest active driver in Windows DriverStore.
 */
function pickLatestDriver(drivers) {
  if (!drivers || drivers.length === 0) return null;
  return [...drivers].sort((a, b) => {
    const dDiff = parseDriverDate(b.date) - parseDriverDate(a.date);
    if (dDiff !== 0) return dDiff;
    return compareVersions(b.ver, a.ver);
  })[0];
}

function buildPackageStatus(id, fallbackName, bestEntry, manifest, fallbackVer, extra = {}) {
  const pkgManifest = manifest?.packages?.[id] || null;
  const installed = extra.forceInstalled !== undefined ? Boolean(extra.forceInstalled) : Boolean(bestEntry);
  const installedVer = bestEntry?.ver || (installed ? fallbackVer : null);
  const installedDate = bestEntry?.date || extra.driverDate || null;
  const updateAvailable = installed && pkgManifest
    ? isDriverNewer(pkgManifest, installedVer, installedDate)
    : false;

  return {
    installed,
    version: installed ? installedVer : (pkgManifest?.latestVersion || fallbackVer),
    driverDate: installedDate,
    latestVersion: pkgManifest?.latestVersion || installedVer || fallbackVer,
    latestDriverDate: pkgManifest?.driverDate || null,
    changelog: pkgManifest?.changelog || null,
    updateSource: pkgManifest?.downloadUrl ? 'online' : 'bundled',
    updateAvailable,
    name: pkgManifest?.name || fallbackName
  };
}

/**
 * Checks ADB Platform-Tools status, true release version, and manifest update status.
 */
export async function checkAdbStatus(manifest = null) {
  console.log('--- Scanner: Checking ADB Status ---');
  const effManifest = manifest || getBundledManifest();
  const adbManifest = effManifest?.packages?.adb || null;
  const targetLatestAdb = adbManifest?.latestVersion || '37.0.1';

  let adbExe = null;
  let adbDir = null;
  let version = null;

  // 1. Check custom install directory in LocalAppData first
  const customPath = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'platform-tools', 'adb.exe');
  const customPropPath = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'platform-tools', 'source.properties');

  if (fs.existsSync(customPath)) {
    adbExe = customPath;
    adbDir = path.dirname(customPath);
    if (fs.existsSync(customPropPath)) {
      try {
        const propContent = fs.readFileSync(customPropPath, 'utf8');
        const revMatch = propContent.match(/Pkg\.Revision\s*=\s*([0-9.]+)/i);
        if (revMatch) version = revMatch[1];
      } catch {}
    }
  }

  // 2. If not found in LocalAppData, check system PATH
  if (!adbExe) {
    try {
      const { stdout } = await execPromise('where adb', { timeout: 2000 });
      const firstLine = stdout.split('\r\n')[0].trim();
      if (firstLine && fs.existsSync(firstLine)) {
        adbExe = firstLine;
        adbDir = path.dirname(firstLine);
        const sysPropPath = path.join(adbDir, 'source.properties');
        if (fs.existsSync(sysPropPath)) {
          try {
            const propContent = fs.readFileSync(sysPropPath, 'utf8');
            const revMatch = propContent.match(/Pkg\.Revision\s*=\s*([0-9.]+)/i);
            if (revMatch) version = revMatch[1];
          } catch {}
        }
      }
    } catch {}
  }

  // 3. Fallback: query binary version directly via adb version
  if (adbExe && !version) {
    try {
      const { stdout: verOut } = await execPromise(`"${adbExe}" version`, { timeout: 2500 });
      const matchRelease = verOut.match(/Version\s+([0-9.]+)-?/i);
      const matchProto = verOut.match(/version\s+([0-9.]+)/i);
      if (matchRelease) version = matchRelease[1];
      else if (matchProto) version = matchProto[1];
    } catch {}
  }

  if (!adbExe || !fs.existsSync(adbExe)) {
    return {
      installed: false,
      path: null,
      version: targetLatestAdb,
      latestVersion: targetLatestAdb,
      changelog: adbManifest?.changelog || null,
      updateSource: 'online',
      updateAvailable: false
    };
  }

  const installedVer = version || '35.0.2';
  const updateAvailable = compareVersions(installedVer, targetLatestAdb) < 0;

  console.log(`Scanner: ADB found at -> ${adbDir}, version: ${installedVer}, latest: ${targetLatestAdb}, updateAvailable: ${updateAvailable}`);
  return {
    installed: true,
    path: adbDir,
    version: installedVer,
    latestVersion: targetLatestAdb,
    changelog: adbManifest?.changelog || null,
    updateSource: 'online',
    updateAvailable
  };
}

let cachedUsbDkVersion = null;
let cachedDriverStoreSnapshot = null;
let cachedDriverStoreAt = 0;

/**
 * Queries UsbDk installed version from Windows Uninstall registry keys if service exists.
 */
async function detectUsbDkStatus() {
  let usbdkInstalled = false;
  let version = '1.0.22';

  try {
    const { stdout: scOut } = await execPromise('sc.exe query UsbDk', { timeout: 2500 });
    if (scOut.includes('RUNNING') || scOut.includes('STATE')) {
      usbdkInstalled = true;
    }
  } catch {}

  if (!usbdkInstalled) {
    cachedUsbDkVersion = null;
    return { installed: false, version };
  }

  if (cachedUsbDkVersion) {
    return { installed: true, version: cachedUsbDkVersion };
  }

  try {
    const { stdout: regOut } = await execPromise(
      'reg query "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall" /s /f "UsbDk" /d',
      { timeout: 3000 }
    );
    const keyMatch = (regOut || '').match(/^(HKEY_LOCAL_MACHINE\\[^\r\n]+)/m);
    if (keyMatch) {
      const { stdout: keyDump } = await execPromise(`reg query "${keyMatch[1].trim()}" /v DisplayVersion`, { timeout: 2000 });
      const parsed = (keyDump || '').match(/DisplayVersion\s+REG_SZ\s+([0-9]+(?:\.[0-9]+)+)/i);
      if (parsed) {
        version = parsed[1];
        cachedUsbDkVersion = version;
      }
    }
  } catch {}

  if (!cachedUsbDkVersion) cachedUsbDkVersion = version;
  return { installed: usbdkInstalled, version };
}

/**
 * Queries Windows DriverStore (PnPUtil) and accurately detects the latest
 * installed drivers, versions, and manifest update availability.
 */
export async function checkDriverStore(manifest = null, { forceRefresh = false } = {}) {
  const now = Date.now();
  const manifestUpd = manifest?.updatedAt ?? null;
  if (
    !forceRefresh &&
    cachedDriverStoreSnapshot &&
    now - cachedDriverStoreAt < 25000 &&
    (!manifest || cachedDriverStoreSnapshot.manifestMeta?.updatedAt === manifestUpd)
  ) {
    return cachedDriverStoreSnapshot;
  }

  console.log('--- Scanner: Checking Windows DriverStore (PnPUtil) ---');
  const effManifest = manifest || getBundledManifest();

  try {
    const { stdout } = await execPromise('pnputil /enum-drivers', { timeout: 10000 });
    const blocks = stdout.split(/Published Name:\s*/i).slice(1);

    const googleUsbList = [];
    const bootloaderList = [];
    const samsungList = [];
    const mtkVcomList = [];
    const mtkBromList = [];
    const unisocList = [];
    const qualcommList = [];

    for (const block of blocks) {
      const lower = block.toLowerCase();

      const vMatch = block.match(/Driver Version:\s*([0-9/]+)?\s*([0-9.]+)?/i);
      const driverDate = vMatch ? vMatch[1] : null;
      const driverVer = vMatch ? vMatch[2] : null;
      const pubMatch = block.match(/^([^\r\n]+)/);
      const pubName = pubMatch ? pubMatch[1].trim() : '';

      const driverEntry = {
        pub: pubName,
        ver: driverVer,
        date: driverDate
      };

      // 0. Samsung Official Mobile USB Suite (Bus / ADB / Modem / RNDIS)
      const isSamsung =
        lower.includes('ssudadb.inf') ||
        lower.includes('ssudbus.inf') ||
        lower.includes('ssudmdm.inf') ||
        lower.includes('ssudrnds.inf') ||
        (lower.includes('samsung electronics') && lower.includes('androidusbdeviceclass'));

      if (isSamsung && driverVer) {
        samsungList.push(driverEntry);
      }

      // 1. Android ADB USB Driver (Google / Multi-OEM WinUSB, excluding Samsung/Unisoc INFs)
      const isExcludedFromGoogle = isSamsung || lower.includes('sprdadb.inf');
      const isUsbAdb =
        !isExcludedFromGoogle &&
        (lower.includes('android_winusb.inf') ||
          lower.includes('androidusbdeviceclass') ||
          (lower.includes('class name:         usb') && lower.includes('adb')));

      if (isUsbAdb && driverVer) {
        googleUsbList.push(driverEntry);
      }

      // 2. Android Bootloader / Fastboot interface (android_winusb.inf bundles SingleBootLoaderInterface alongside ADB + Motorola suite)
      const isBootloader =
        lower.includes('android bootloader interface') ||
        lower.includes('motoandroid2.inf') ||
        lower.includes('motoandroid.inf') ||
        lower.includes('motusbser.inf') ||
        lower.includes('motousbnet.inf') ||
        (!isExcludedFromGoogle && lower.includes('android_winusb.inf'));

      if (isBootloader && driverVer) {
        bootloaderList.push(driverEntry);
      }

      // 3. MediaTek VCOM / Preloader (bundled cdc-acm.inf covers VID_0E8D&PID_2000 Preloader VCOM & PID_0003 BootROM)
      const isVcomPreloader =
        lower.includes('oppo_preloader.inf') ||
        lower.includes('preloader') ||
        (lower.includes('cdc-acm.inf') && lower.includes('mediatek'));

      if (isVcomPreloader && driverVer) {
        mtkVcomList.push(driverEntry);
      }

      // 4. MediaTek BROM Driver (CDC-ACM ports / USB2SER)
      const isBrom =
        lower.includes('cdc-acm.inf') ||
        lower.includes('usb2ser.inf') ||
        (lower.includes('ports') && lower.includes('mediatek'));

      if (isBrom && driverVer) {
        mtkBromList.push(driverEntry);
      }

      // 5. Unisoc / Spreadtrum Drivers
      const isUnisoc =
        lower.includes('sprd') ||
        lower.includes('unisoc') ||
        lower.includes('spreadtrum') ||
        lower.includes('sci_usb2serial');

      if (isUnisoc && driverVer) {
        unisocList.push(driverEntry);
      }

      // 6. Qualcomm HS-USB QDLoader 9008 & Diag Modem Drivers
      const isQualcomm =
        lower.includes('qcser.inf') ||
        lower.includes('qcmdm.inf') ||
        lower.includes('qdloader 9008') ||
        (lower.includes('qualcomm') && (lower.includes('9008') || lower.includes('ports') || lower.includes('modem')));

      if (isQualcomm && driverVer) {
        qualcommList.push(driverEntry);
      }
    }

    const bestGoogleUsb = pickLatestDriver(googleUsbList);
    const bestBootloader = pickLatestDriver(bootloaderList);
    const bestSamsung = pickLatestDriver(samsungList);
    const bestMtkVcom = pickLatestDriver(mtkVcomList);
    const bestMtkBrom = pickLatestDriver(mtkBromList);
    const bestUnisoc = pickLatestDriver(unisocList);
    const bestQualcomm = pickLatestDriver(qualcommList);

    const usbdkInfo = await detectUsbDkStatus();

    const packages = {
      google_usb: buildPackageStatus('google_usb', 'Google USB Driver', bestGoogleUsb, effManifest, '11.0.0.0'),
      google_bootloader: buildPackageStatus('google_bootloader', 'Google Bootloader Interface', bestBootloader, effManifest, '11.0.0.0'),
      samsung_usb: buildPackageStatus('samsung_usb', 'Samsung Mobile USB Driver', bestSamsung, effManifest, '2.21.4.0'),
      mtk_vcom: buildPackageStatus('mtk_vcom', 'MTK VCOM Preloader', bestMtkVcom, effManifest, '3.0.1512.0'),
      mtk_brom: buildPackageStatus('mtk_brom', 'MTK BROM Driver', bestMtkBrom, effManifest, '3.0.1512.0'),
      unisoc_spd: buildPackageStatus('unisoc_spd', 'Unisoc / Spreadtrum (SPD) Drivers', bestUnisoc, effManifest, '4.19.38.134'),
      qualcomm_9008: buildPackageStatus('qualcomm_9008', 'Qualcomm HS-USB QDLoader 9008', bestQualcomm, effManifest, '2.1.5.2'),
      usbdk: buildPackageStatus(
        'usbdk',
        'UsbDk Kernel USB Filter',
        usbdkInfo.installed ? { ver: usbdkInfo.version, date: null } : null,
        effManifest,
        '1.0.22',
        { forceInstalled: usbdkInfo.installed }
      )
    };

    console.log(
      `Scanner: DriverStore results -> Google:${packages.google_usb.installed}(${packages.google_usb.version}) Samsung:${packages.samsung_usb.installed}(${packages.samsung_usb.version}) MTK:${packages.mtk_brom.installed}(${packages.mtk_brom.version}) Unisoc:${packages.unisoc_spd.installed} QC:${packages.qualcomm_9008.installed} UsbDk:${packages.usbdk.installed}`
    );

    const result = {
      google: {
        installed: Boolean(bestGoogleUsb || bestBootloader),
        name: 'Google USB Driver'
      },
      samsung: {
        installed: Boolean(bestSamsung),
        name: 'Samsung Mobile USB Driver'
      },
      mtk: {
        installed: Boolean(bestMtkVcom || bestMtkBrom),
        name: 'MediaTek USB VCOM / Preloader Driver'
      },
      unisoc: {
        installed: Boolean(bestUnisoc),
        name: 'Unisoc / Spreadtrum USB Driver'
      },
      qualcomm: {
        installed: Boolean(bestQualcomm),
        name: 'Qualcomm HS-USB QDLoader 9008 Driver'
      },
      usbdk: {
        installed: usbdkInfo.installed,
        name: 'UsbDk Kernel USB Filter'
      },
      packages,
      manifestMeta: {
        updatedAt: effManifest?.updatedAt || null,
        checkedAt: effManifest?.checkedAt || null,
        online: Boolean(effManifest?.online),
        source: effManifest?.source || 'Offline Bundled Manifest'
      }
    };
    cachedDriverStoreSnapshot = result;
    cachedDriverStoreAt = Date.now();
    return result;
  } catch (err) {
    console.error('Scanner: Error querying DriverStore:', err);
    return {
      google: { installed: false },
      samsung: { installed: false },
      mtk: { installed: false },
      unisoc: { installed: false },
      qualcomm: { installed: false },
      usbdk: { installed: false },
      packages: {
        google_usb: { installed: false, updateAvailable: false },
        google_bootloader: { installed: false, updateAvailable: false },
        samsung_usb: { installed: false, updateAvailable: false },
        mtk_vcom: { installed: false, updateAvailable: false },
        mtk_brom: { installed: false, updateAvailable: false },
        unisoc_spd: { installed: false, updateAvailable: false },
        qualcomm_9008: { installed: false, updateAvailable: false },
        usbdk: { installed: false, updateAvailable: false }
      },
      manifestMeta: { updatedAt: null, checkedAt: null, online: false, source: 'Offline Bundled Manifest' }
    };
  }
}
