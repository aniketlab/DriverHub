/**
 * Original MIT-licensed multi-brand Android bloatware classification & safety engine.
 * Classifies ONLY real packages scanned directly from a connected ADB device.
 *
 * Tiers returned:
 *  - 'safe'      : Telemetry, advertising daemons, partner stubs, and redundant preloads (safe to disable or remove)
 *  - 'caution'   : Optional OEM utility apps (removing disables that specific OEM feature)
 *  - 'user'      : Third-party apps installed by the user
 *  - 'system'    : Standard AOSP / OEM framework component (not known bloatware)
 *  - 'protected' : Boot-critical, telephony, UI shell, security, or Play core (locked against removal)
 */

export const HARD_PROTECTED_SET = new Set([
  'android',
  'com.android.systemui',
  'com.android.settings',
  'com.android.phone',
  'com.android.server.telecom',
  'com.android.shell',
  'com.android.keyguard',
  'com.android.packageinstaller',
  'com.google.android.packageinstaller',
  'com.android.permissioncontroller',
  'com.google.android.permissioncontroller',
  'com.android.providers.settings',
  'com.android.providers.telephony',
  'com.android.providers.contacts',
  'com.android.providers.media',
  'com.android.providers.downloads',
  'com.android.providers.userdictionary',
  'com.android.webview',
  'com.google.android.webview',
  'com.google.android.gms',
  'com.google.android.gsf',
  'com.android.vending',
  'com.android.inputmethod.latin',
  'com.android.networkstack',
  'com.google.android.networkstack',
  'com.android.wifi',
  'com.android.bluetooth',
  'com.android.nfc',
  'com.android.se',
  'com.android.keychain',
  'com.android.externalstorage',
  'com.android.documentsui',
  'com.google.android.documentsui',
  'com.android.certinstaller'
]);

const PROTECTED_PATTERNS = [
  /^com\.android\.server\./,
  /^com\.android\.providers\./,
  /^com\.android\.internal\./,
  /^com\.android\.modulemetadata/,
  /^com\.google\.android\.modulemetadata/,
  /^com\.google\.android\.overlay/,
  /^com\.android\.theme\./,
  /\.overlay(\.|$)/,
  /\.auto_generated_rro/,
  /^(com\.qualcomm\.qti\.telephony|org\.codeaurora\.ims|com\.mediatek\.ims)/,
  /(systemui|keyguard|packageinstaller|permissioncontroller|webview|biometric|fingerprint|faceunlock|telecom|telephony|wifi\.resources|networkstack|cellbroadcastreceiver|setupwizard|provision|launcher|inputmethod|emergency|carrierconfig|incallui|com\.android\.stk$|\.dialer$)/
];

// Known safe bloatware / telemetry / partner preloads across major Android ecosystems
const EXACT_RULES = {
  // Meta / Partner Preloads (All Brands)
  'com.facebook.system': { tier: 'safe', label: 'Meta App Installer', vendor: 'Meta', reason: 'Background OEM installer stub for Facebook' },
  'com.facebook.appmanager': { tier: 'safe', label: 'Meta App Manager', vendor: 'Meta', reason: 'Silent background updater for Meta apps' },
  'com.facebook.services': { tier: 'safe', label: 'Meta Services', vendor: 'Meta', reason: 'Background notification and telemetry service' },
  'com.facebook.katana': { tier: 'safe', label: 'Facebook Preinstall', vendor: 'Meta', reason: 'Preloaded social app (can reinstall from Play Store)' },
  'com.netflix.mediaclient': { tier: 'safe', label: 'Netflix Preinstall', vendor: 'Netflix', reason: 'Bundled streaming client (reinstallable from Play Store)' },
  'com.netflix.partner.activation': { tier: 'safe', label: 'Netflix Partner Activation', vendor: 'Netflix', reason: 'OEM promotional preload trigger' },
  'com.microsoft.appmanager': { tier: 'safe', label: 'Link to Windows Stub', vendor: 'Microsoft', reason: 'Background companion link preload' },
  'com.amazon.mShop.android.shopping': { tier: 'safe', label: 'Amazon Shopping Preload', vendor: 'Amazon', reason: 'Promotional OEM preinstall' },
  'com.amazon.appmanager': { tier: 'safe', label: 'Amazon App Manager', vendor: 'Amazon', reason: 'Background preload updater' },
  'com.glance.internet': { tier: 'safe', label: 'Glance Lockscreen Ads', vendor: 'Glance', reason: 'Lockscreen rotating promotional stories' },
  'com.glance.lockscreenM': { tier: 'safe', label: 'Glance Lockscreen', vendor: 'Glance', reason: 'Sponsored lockscreen magazine overlay' },

  // AOSP / Google Optional & Bloat
  'com.android.providers.partnerbookmarks': { tier: 'safe', label: 'Partner Bookmarks', vendor: 'AOSP', reason: 'Carrier/OEM sponsored browser bookmarks' },
  'com.android.bookmarkprovider': { tier: 'safe', label: 'Bookmark Provider', vendor: 'AOSP', reason: 'Legacy stock browser bookmark provider' },
  'com.android.egg': { tier: 'safe', label: 'Android Easter Egg', vendor: 'AOSP', reason: 'Hidden Android version Easter egg toy' },
  'com.android.dreams.basic': { tier: 'safe', label: 'Basic Screen Savers', vendor: 'AOSP', reason: 'Daydream idle screensaver addon' },
  'com.android.dreams.phototable': { tier: 'safe', label: 'Photo Screensavers', vendor: 'AOSP', reason: 'Legacy photo table daydream screensaver' },
  'com.google.android.apps.wellbeing': { tier: 'caution', label: 'Digital Wellbeing', vendor: 'Google', reason: 'Screen-time tracking & bedtime mode stats' },
  'com.google.android.apps.tachyon': { tier: 'safe', label: 'Google Meet (Duo)', vendor: 'Google', reason: 'Bundled video calling client (Play Store optional)' },
  'com.google.android.videos': { tier: 'safe', label: 'Google TV', vendor: 'Google', reason: 'Preloaded Play Movies/TV client' },
  'com.google.android.music': { tier: 'safe', label: 'Play Music Legacy', vendor: 'Google', reason: 'Deprecated legacy music preload' },
  'com.google.android.apps.magazines': { tier: 'safe', label: 'Google News', vendor: 'Google', reason: 'Preloaded news aggregator' },
  'com.google.android.apps.subscriptions.red': { tier: 'safe', label: 'Google One', vendor: 'Google', reason: 'Cloud backup subscription prompt app' },
  'com.google.android.feedback': { tier: 'safe', label: 'Google Market Feedback Agent', vendor: 'Google', reason: 'Crash & diagnostic feedback sender' },
  'com.google.ar.core': { tier: 'caution', label: 'Google Play Services for AR', vendor: 'Google', reason: 'Needed only if using AR camera apps' },
  'com.google.android.projection.gearhead': { tier: 'caution', label: 'Android Auto', vendor: 'Google', reason: 'Keep if connecting phone to car head unit' },
  'com.google.android.marvin.talkback': { tier: 'caution', label: 'Android Accessibility Suite', vendor: 'Google', reason: 'TalkBack screen reader (remove only if unused)' },

  // OnePlus / OPPO / Realme (OxygenOS / ColorOS / RealmeUI)
  'net.oneplus.forums': { tier: 'safe', label: 'OnePlus Community', vendor: 'OnePlus', reason: 'OEM community forum app' },
  'com.oneplus.community': { tier: 'safe', label: 'OnePlus Community', vendor: 'OnePlus', reason: 'OEM community forum app' },
  'com.oneplus.opbugreportlite': { tier: 'safe', label: 'OnePlus Bug Report Lite', vendor: 'OnePlus', reason: 'OEM background log upload helper' },
  'com.oneplus.opbugreport': { tier: 'safe', label: 'OnePlus Bug Reporter', vendor: 'OnePlus', reason: 'OEM diagnostic log uploader' },
  'cn.oneplus.nvbackup': { tier: 'caution', label: 'OnePlus NV Backup', vendor: 'OnePlus', reason: 'Internal modem NV backup utility (keep unless troubleshooting)' },
  'com.oneplus.brickmode': { tier: 'caution', label: 'Zen Space / Brick Mode', vendor: 'OnePlus', reason: 'OnePlus focus lock utility' },
  'net.oneplus.weather': { tier: 'caution', label: 'OnePlus Weather', vendor: 'OnePlus', reason: 'Stock OxygenOS weather widget & app' },
  'com.oneplus.backuprestore': { tier: 'caution', label: 'Clone Phone (OnePlus)', vendor: 'OnePlus', reason: 'Device-to-device migration utility' },
  'com.oneplus.account': { tier: 'caution', label: 'OnePlus Account', vendor: 'OnePlus', reason: 'Needed only for Red Cable Club / cloud sync' },
  'com.oneplus.gamespace': { tier: 'caution', label: 'OnePlus Games', vendor: 'OnePlus', reason: 'Game performance overlay & launcher' },
  'com.heytap.market': { tier: 'safe', label: 'HeyTap App Market', vendor: 'OPPO / OnePlus / Realme', reason: 'Redundant OEM store & promotional push' },
  'com.heytap.browser': { tier: 'safe', label: 'HeyTap Internet Browser', vendor: 'OPPO / OnePlus / Realme', reason: 'OEM browser with feed ads' },
  'com.heytap.pictorial': { tier: 'safe', label: 'Lockscreen Magazine', vendor: 'OPPO / OnePlus / Realme', reason: 'Lockscreen rotating promotional wallpapers' },
  'com.heytap.habit.analysis': { tier: 'safe', label: 'HeyTap Usage Analytics', vendor: 'OPPO / OnePlus / Realme', reason: 'Background behavioral analytics telemetry' },
  'com.heytap.mcs': { tier: 'safe', label: 'HeyTap Push Service', vendor: 'OPPO / OnePlus / Realme', reason: 'OEM promotional push messaging framework' },
  'com.heytap.openid': { tier: 'safe', label: 'HeyTap Advertising ID', vendor: 'OPPO / OnePlus / Realme', reason: 'Cross-app OEM advertising tracking identifier' },
  'com.heytap.cloud': { tier: 'caution', label: 'HeyTap Cloud Sync', vendor: 'OPPO / OnePlus / Realme', reason: 'OEM cloud backup (safe if using Google Photos/Drive)' },
  'com.oplus.statistics.rom': { tier: 'safe', label: 'Oplus ROM Telemetry', vendor: 'OPPO / OnePlus / Realme', reason: 'User Experience Program usage telemetry daemon' },
  'com.oplus.logkit': { tier: 'safe', label: 'Oplus LogKit', vendor: 'OPPO / OnePlus / Realme', reason: 'OEM bug logging & debug collector' },
  'com.oplus.crashbox': { tier: 'safe', label: 'Oplus CrashBox Telemetry', vendor: 'OPPO / OnePlus / Realme', reason: 'Background OEM crash dump telemetry collector' },
  'com.oplus.commercial': { tier: 'safe', label: 'Oplus Commercial Services', vendor: 'OPPO / OnePlus / Realme', reason: 'OEM commercial & promotional stub service' },
  'com.oplus.games': { tier: 'caution', label: 'Oplus Games Hub', vendor: 'OPPO / OnePlus / Realme', reason: 'Optional game overlay toolkit' },
  'com.nearme.statistics.rom': { tier: 'safe', label: 'NearMe Analytics', vendor: 'OPPO / Realme', reason: 'Legacy BBK/OPPO background telemetry daemon' },
  'com.nearme.gamecenter': { tier: 'safe', label: 'NearMe Game Center', vendor: 'OPPO / Realme', reason: 'OEM game store bloat' },
  'com.oppo.quicksearchbox': { tier: 'safe', label: 'ColorOS Global Search Ads', vendor: 'OPPO / Realme', reason: 'Homescreen search box with sponsored results' },

  // Xiaomi / Redmi / POCO (MIUI / HyperOS)
  'com.miui.systemAdSolution': { tier: 'safe', label: 'MIUI System Ad Solution', vendor: 'Xiaomi / HyperOS', reason: 'Core Xiaomi system advertising backend' },
  'com.miui.msa.global': { tier: 'safe', label: 'MSA System Ad Daemon', vendor: 'Xiaomi / HyperOS', reason: 'Primary MIUI/HyperOS system ads loader' },
  'com.miui.analytics': { tier: 'safe', label: 'MIUI Analytics', vendor: 'Xiaomi / HyperOS', reason: 'Background usage tracking & ad attribution' },
  'com.miui.daemon': { tier: 'safe', label: 'MIUI Telemetry Daemon', vendor: 'Xiaomi / HyperOS', reason: 'Persistent Xiaomi background telemetry logger' },
  'com.xiaomi.joyose': { tier: 'safe', label: 'Xiaomi Joyose Helper', vendor: 'Xiaomi / HyperOS', reason: 'Ad push & cloud game/thermal config sync' },
  'com.xiaomi.mipicks': { tier: 'safe', label: 'GetApps Store', vendor: 'Xiaomi / HyperOS', reason: 'Redundant Xiaomi app store with notifications' },
  'com.miui.yellowpage': { tier: 'safe', label: 'Mi Yellow Pages', vendor: 'Xiaomi / HyperOS', reason: 'Regional merchant spam & caller marketing directory' },
  'com.miui.bugreport': { tier: 'safe', label: 'Mi Feedback / Bug Report', vendor: 'Xiaomi / HyperOS', reason: 'Diagnostic reporter app' },
  'com.miui.hybrid': { tier: 'safe', label: 'Quick Apps Service Framework', vendor: 'Xiaomi / HyperOS', reason: 'Instant ad-card applet engine' },
  'com.miui.hybrid.accessory': { tier: 'safe', label: 'Quick Apps Accessory', vendor: 'Xiaomi / HyperOS', reason: 'Helper service for Quick Apps' },
  'com.miui.miservice': { tier: 'safe', label: 'Services & Feedback', vendor: 'Xiaomi / HyperOS', reason: 'Xiaomi support & feedback collector' },
  'com.mi.globalbrowser': { tier: 'safe', label: 'Mi Browser', vendor: 'Xiaomi / HyperOS', reason: 'Ad-heavy OEM browser (safe if Chrome/Firefox used)' },
  'com.mi.globalminusscreen': { tier: 'safe', label: 'App Vault (-1 Screen)', vendor: 'Xiaomi / HyperOS', reason: 'Left-swipe widget & ad news feed' },
  'com.miui.player': { tier: 'caution', label: 'Mi Music', vendor: 'Xiaomi / HyperOS', reason: 'Stock music player with online ads' },
  'com.miui.videoplayer': { tier: 'caution', label: 'Mi Video', vendor: 'Xiaomi / HyperOS', reason: 'Stock video player with online feed' },
  'com.miui.weather2': { tier: 'caution', label: 'Mi Weather', vendor: 'Xiaomi / HyperOS', reason: 'Stock weather app & clock widget feed' },
  'com.miui.cloudservice': { tier: 'caution', label: 'Xiaomi Cloud', vendor: 'Xiaomi / HyperOS', reason: 'Keep only if syncing backups/Find Device to Mi Cloud' },

  // Samsung (One UI)
  'com.samsung.android.bixby.agent': { tier: 'safe', label: 'Bixby Voice', vendor: 'Samsung', reason: 'Bixby assistant overlay & wake engine' },
  'com.samsung.android.bixby.wakeup': { tier: 'safe', label: 'Bixby Wakeup', vendor: 'Samsung', reason: 'Always-on Hi Bixby voice trigger' },
  'com.samsung.android.app.spage': { tier: 'safe', label: 'Samsung Free / Upday', vendor: 'Samsung', reason: 'Homescreen left-swipe ad/news feed' },
  'com.samsung.android.game.gos': { tier: 'safe', label: 'Game Optimizing Service (GOS)', vendor: 'Samsung', reason: 'Background throttling & gaming telemetry service' },
  'com.samsung.android.game.gamehome': { tier: 'caution', label: 'Samsung Gaming Hub', vendor: 'Samsung', reason: 'Optional game folder & instant plays' },
  'com.samsung.android.arzone': { tier: 'safe', label: 'Samsung AR Zone', vendor: 'Samsung', reason: 'AR stickers and doodle launcher' },
  'com.samsung.android.aremoji': { tier: 'safe', label: 'Samsung AR Emoji', vendor: 'Samsung', reason: 'Camera 3D avatar bloatware' },
  'com.samsung.android.app.tips': { tier: 'safe', label: 'Samsung Tips', vendor: 'Samsung', reason: 'One UI tutorial notifications' },
  'com.samsung.android.mapsagent': { tier: 'safe', label: 'Samsung App Recommendations', vendor: 'Samsung', reason: 'Promotional app install suggestions' },
  'com.samsung.android.kidsinstaller': { tier: 'safe', label: 'Samsung Kids Installer', vendor: 'Samsung', reason: 'Preloaded Samsung Kids stub installer' },
  'com.samsung.android.app.watchmanagerstub': { tier: 'safe', label: 'Galaxy Wearable Stub', vendor: 'Samsung', reason: 'Background wearable companion download stub' },
  'com.samsung.android.scloud': { tier: 'caution', label: 'Samsung Cloud', vendor: 'Samsung', reason: 'Keep only if using Samsung Cloud backup' },
  'com.samsung.android.oneconnect': { tier: 'caution', label: 'SmartThings', vendor: 'Samsung', reason: 'IoT smart home & Galaxy Watch/Buds hub' },
  'com.sec.android.app.sbrowser': { tier: 'caution', label: 'Samsung Internet', vendor: 'Samsung', reason: 'Stock browser (safe if Chrome/other used)' },

  // Vivo / iQOO
  'com.vivo.appstore': { tier: 'safe', label: 'V-Appstore', vendor: 'Vivo / iQOO', reason: 'OEM promotional app market' },
  'com.bbk.appstore': { tier: 'safe', label: 'BBK App Store', vendor: 'Vivo / iQOO', reason: 'OEM promotional app market' },
  'com.vivo.browser': { tier: 'safe', label: 'Vivo Browser', vendor: 'Vivo / iQOO', reason: 'Preinstalled browser with news push' },
  'com.vivo.assistant': { tier: 'safe', label: 'Jovi Assistant', vendor: 'Vivo / iQOO', reason: 'OEM smart assistant overlay' },
  'com.vivo.abe': { tier: 'safe', label: 'Vivo Behavior Engine', vendor: 'Vivo / iQOO', reason: 'Background usage analytics service' },
  'com.vivo.feedback': { tier: 'safe', label: 'Vivo Feedback', vendor: 'Vivo / iQOO', reason: 'OEM diagnostic reporter' },

  // Motorola
  'com.aura.oobe.motorola': { tier: 'safe', label: 'Moto App Box (Aura)', vendor: 'Motorola', reason: 'Sponsored app suggestions during setup & updates' },
  'com.motorola.ccc.notification': { tier: 'safe', label: 'Hello Moto Tips', vendor: 'Motorola', reason: 'Promotional Motorola notification service' },
  'com.motorola.feedback': { tier: 'safe', label: 'Motorola Feedback', vendor: 'Motorola', reason: 'Diagnostic feedback collector' },
  'com.motorola.genie': { tier: 'caution', label: 'Device Help', vendor: 'Motorola', reason: 'Motorola hardware self-diagnostics app' },

  // Transsion (Infinix / Tecno / itel)
  'com.transsion.phoenix': { tier: 'safe', label: 'Phoenix Browser', vendor: 'Transsion', reason: 'Ad-heavy preinstalled browser with push spam' },
  'com.transsion.ahagame': { tier: 'safe', label: 'AHA Games', vendor: 'Transsion', reason: 'Sponsored casual game storefront' },
  'com.transsion.kolun.assistant': { tier: 'safe', label: 'Folax / HiOS Assistant', vendor: 'Transsion', reason: 'OEM background assistant feed' },
  'com.transsnet.store': { tier: 'safe', label: 'Palm Store', vendor: 'Transsion', reason: 'Preinstalled ad-supported app store' }
};

function deriveHumanName(packageName) {
  const parts = String(packageName || '').split('.').filter(Boolean);
  if (parts.length === 0) return packageName;
  const skip = new Set(['com', 'net', 'org', 'android', 'google', 'apps', 'sec', 'oppo', 'coloros', 'oplus', 'miui', 'xiaomi', 'samsung', 'vivo', 'motorola', 'oneplus', 'transsion']);
  const meaningful = parts.filter(p => !skip.has(p.toLowerCase()));
  const chosen = meaningful.length > 0 ? meaningful.slice(-2) : parts.slice(-2);
  return chosen
    .map(w => w.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()))
    .join(' ');
}

function guessVendor(packageName, deviceBrand) {
  const p = packageName.toLowerCase();
  if (p.includes('oneplus')) return 'OnePlus';
  if (p.includes('heytap') || p.includes('oplus') || p.includes('coloros') || p.includes('oppo')) return 'OPPO / OnePlus / Realme';
  if (p.includes('miui') || p.includes('xiaomi') || p.startsWith('com.mi.')) return 'Xiaomi / HyperOS';
  if (p.includes('samsung') || p.startsWith('com.sec.')) return 'Samsung';
  if (p.includes('vivo') || p.includes('bbk') || p.includes('iqoo')) return 'Vivo / iQOO';
  if (p.includes('motorola')) return 'Motorola';
  if (p.includes('transsion') || p.includes('transsnet')) return 'Transsion';
  if (p.includes('google')) return 'Google';
  if (p.startsWith('com.android.') || p === 'android') return 'AOSP';
  if (p.includes('facebook') || p.includes('meta')) return 'Meta';
  return deviceBrand || 'App';
}

export function isPackageProtected(packageName) {
  const clean = String(packageName || '').trim().toLowerCase();
  if (!clean) return true;
  if (HARD_PROTECTED_SET.has(clean)) return true;
  return PROTECTED_PATTERNS.some(re => re.test(clean));
}

/**
 * Dynamically classify a REAL installed/disabled/removed package scanned from a device.
 */
export function classifyDevicePackage(packageName, { isThirdParty = false, deviceBrand = '' } = {}) {
  const pkg = String(packageName || '').trim();
  const exact = EXACT_RULES[pkg];

  if (isPackageProtected(pkg)) {
    return {
      packageName: pkg,
      label: exact?.label || deriveHumanName(pkg),
      vendor: guessVendor(pkg, deviceBrand),
      tier: 'protected',
      reason: 'Core Android system, telephony, UI, or security component — locked to prevent bootloop'
    };
  }

  if (exact) {
    return {
      packageName: pkg,
      label: exact.label,
      vendor: exact.vendor,
      tier: exact.tier,
      reason: exact.reason
    };
  }

  // Heuristic bloat detection for unrecognized OEM packages on new phones
  const lower = pkg.toLowerCase();
  if (!isThirdParty) {
    if (/(\.analytics|\.telemetry|\.logkit|\.bugreport|\.crashbox|\.crashreport|\.feedback|\.msa\.|\.commercial|\.userexperience|partnerbookmarks|\.adservice(?:\.|$)|hotgames|appbox|lockscreenmagazine)/i.test(lower)) {
      return {
        packageName: pkg,
        label: deriveHumanName(pkg),
        vendor: guessVendor(pkg, deviceBrand),
        tier: 'safe',
        reason: 'Detected OEM telemetry, diagnostic logger, or advertising service'
      };
    }

    if (/(\.weather|\.browser|\.gamecenter|\.gamespace|\.music|\.video|\.cloud)/i.test(lower)) {
      return {
        packageName: pkg,
        label: deriveHumanName(pkg),
        vendor: guessVendor(pkg, deviceBrand),
        tier: 'caution',
        reason: 'OEM bundled utility app — disable first to test before uninstalling'
      };
    }

    return {
      packageName: pkg,
      label: deriveHumanName(pkg),
      vendor: guessVendor(pkg, deviceBrand),
      tier: 'system',
      reason: 'Installed system or vendor package on this device'
    };
  }

  return {
    packageName: pkg,
    label: deriveHumanName(pkg),
    vendor: 'User Installed',
    tier: 'user',
    reason: 'User-installed third-party application'
  };
}
