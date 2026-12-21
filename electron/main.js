import { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeTheme, powerSaveBlocker } from 'electron';
import path from 'path';
import fs from 'fs';
import { execFile } from 'child_process';
import { fileURLToPath } from 'url';
import { checkAdbStatus, checkDriverStore } from './services/scannerService.js';
import { checkConnectedDevices, setOnAdbDaemonWoke } from './services/monitorService.js';
import { installPackagesBatch } from './services/installerService.js';
import { getEffectiveManifest } from './services/driverUpdateService.js';
import { logMirrorDiag } from './services/mirrorLogger.js';
import { syncDeviceDatabase } from './services/deviceSyncService.js';
import { rebootDevice, openAdbShell, openPhoneStorage } from './services/deviceActionService.js';
import { scanDriverConflicts, resolveDriverConflict } from './services/driverConflictService.js';
import {
  startWirelessQrSession,
  stopWirelessQrSession,
  pairWirelessWithCode
} from './services/wirelessPairingService.js';
import {
  probeEmergencyState,
  launchUsbOtgControl,
  stopUsbOtgControl,
  remoteUnlockAdbDevice,
  startEmergencyBackup,
  cancelEmergencyBackup
} from './services/emergencyRescueService.js';
import {
  getScrcpyStatus,
  startMirrorSession,
  stopMirrorSession,
  hasMirrorCleanupPending,
  isEmbeddedMirrorActive,
  recoverStaleMirrorPhoneState,
  sendMirrorKey,
  sendTouchInput,
  sendScrollInput,
  sendTextInput,
  sendDisplayPower,
  sendRotateDevice,
  setMirrorAudio,
  setOnMirrorActiveChanged,
  handleDroppedMirrorFiles,
  cancelMirrorTransfer,
  captureMirrorScreenshot,
  copyMirrorImageToClipboard,
  syncScrcpyOnline,
  startMirrorRecording,
  pauseMirrorRecording,
  resumeMirrorRecording,
  stopMirrorRecording,
  pushRecordedVideoChunk,
  resolveSafeCapturePath,
  enableWirelessMirror,
  connectWirelessMirror,
  disconnectWirelessMirror,
  setMirrorTransportPreference,
  getMirrorTelemetry,
  listPhoneCameras,
  getVirtualCamStatus,
  installVirtualCamDriver,
  uninstallVirtualCamDriver,
  setWebcamMirrorFlip,
  setWebcamSleepGuard,
  notifyMirrorTransportUpdated
} from './services/screenMirrorService.js';
import {
  getHardwareDiagnostics,
  scanDebloatPackages,
  uninstallBloatPackages,
  disableBloatPackages,
  restoreBloatPackages
} from './services/powerToolboxService.js';
import { 
  getPlatformToolsDetails, 
  toggleSystemPath, 
  toggleAutoUpdate, 
  setPlatformToolsDir, 
  handleAdbServerAction, 
  executeTerminalCommand 
} from './services/platformToolsService.js';
import { 
  loadSettings, 
  saveSettings, 
  resetSettingsToDefault, 
  selectDownloadFolder, 
  openLogsFolderInExplorer, 
  isUserAdmin,
  relaunchAsAdminProcess,
  shouldAutoElevateOnLaunch,
  showConnectionNotification 
} from './services/settingsService.js';
import { 
  checkForAppUpdates, 
  downloadUpdateFile, 
  getAppReleaseHistory,
  getBuildContext,
  installDownloadedUpdate 
} from './services/updateService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isDev = process.env.NODE_ENV !== 'production' && !app.isPackaged;
app.setName('Driver Hub');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.driverhub.app');
}
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
let mainWindow = null;
let mirrorPowerBlockerId = null;

function setMirrorPowerBlocker(active) {
  try {
    if (active) {
      if (mirrorPowerBlockerId === null || !powerSaveBlocker.isStarted(mirrorPowerBlockerId)) {
        mirrorPowerBlockerId = powerSaveBlocker.start('prevent-app-suspension');
      }
    } else if (mirrorPowerBlockerId !== null) {
      if (powerSaveBlocker.isStarted(mirrorPowerBlockerId)) {
        powerSaveBlocker.stop(mirrorPowerBlockerId);
      }
      mirrorPowerBlockerId = null;
    }
  } catch {
    mirrorPowerBlockerId = null;
  }
}
let monitorTimer = null;
let usbEventDebounceTimer = null;
let usbFollowupTimer = null;
let lastMonitorPayloadJson = null;
let lastMonitorProbeAt = 0;
let lastFullPnpProbeAt = 0;
let tray = null;
let isQuitting = false;
let cleanupBeforeQuitDone = false;
let lastConnectedState = false;
let lastConnectedNeedsAdbWake = false;
let lastConnectedModel = null;

function getAppIconPath() {
  const candidates = [];
  if (app.isPackaged && process.resourcesPath) {
    // Prefer real on-disk unpacked .ico/.png over app.asar virtual path so Win32 loads all native icon sizes cleanly
    candidates.push(
      path.join(process.resourcesPath, 'app.asar.unpacked', 'dist', 'logo', 'icon.ico'),
      path.join(process.resourcesPath, 'app.asar.unpacked', 'dist', 'logo', 'driverhub_app_icon_squircle.png')
    );
  }
  candidates.push(
    path.join(__dirname, '../build/icon.ico'),
    path.join(__dirname, '../public/logo/icon.ico'),
    path.join(__dirname, '../dist/logo/icon.ico'),
    path.join(__dirname, '../public/logo/driverhub_app_icon_squircle.png'),
    path.join(__dirname, '../dist/logo/driverhub_app_icon_squircle.png')
  );
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

let windowsIconCacheChecked = false;
function refreshWindowsShellIconCacheIfNeeded() {
  if (windowsIconCacheChecked || process.platform !== 'win32' || !app.isPackaged) return;
  windowsIconCacheChecked = true;
  try {
    const markerPath = path.join(app.getPath('userData'), '.icon-cache-ver');
    const currentVer = app.getVersion();
    let prevVer = '';
    try {
      prevVer = fs.readFileSync(markerPath, 'utf8').trim();
    } catch {}
    if (prevVer === currentVer) return;
    fs.mkdirSync(path.dirname(markerPath), { recursive: true });
    fs.writeFileSync(markerPath, currentVer, 'utf8');
    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    const ie4uinitPath = path.join(systemRoot, 'System32', 'ie4uinit.exe');
    if (fs.existsSync(ie4uinitPath)) {
      execFile(ie4uinitPath, ['-show'], { windowsHide: true }, () => {});
    }
  } catch {}
}

function createTray() {
  const iconPath = getAppIconPath();
  if (iconPath) {
    try {
      tray = new Tray(iconPath);
      const contextMenu = Menu.buildFromTemplate([
        { 
          label: 'Open Driver Hub', 
          click: () => { 
            if (mainWindow) {
              mainWindow.show(); 
              mainWindow.focus(); 
            }
          } 
        },
        { type: 'separator' },
        { 
          label: 'Quit', 
          click: () => { 
            isQuitting = true; 
            app.quit(); 
          } 
        }
      ]);
      tray.setToolTip('Driver Hub');
      tray.setContextMenu(contextMenu);
      tray.on('double-click', () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      });
    } catch (e) {
      console.warn('Tray init warning:', e.message);
    }
  }
}

function createWindow() {
  refreshWindowsShellIconCacheIfNeeded();
  const currentSettings = loadSettings();
  const isDark = currentSettings.theme === 'dark';
  nativeTheme.themeSource = isDark ? 'dark' : 'light';
  const appIconPath = getAppIconPath();

  mainWindow = new BrowserWindow({
    title: 'Driver Hub',
    width: 1050,
    height: 700,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: isDark ? '#141415' : '#fafafa',
    ...(appIconPath ? { icon: appIconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
    frame: false,
    autoHideMenuBar: true
  });
  if (appIconPath && process.platform === 'win32') {
    try {
      mainWindow.setIcon(appIconPath);
      mainWindow.setAppDetails({
        appId: 'com.driverhub.app',
        appIconPath,
        appIconIndex: 0,
        relaunchCommand: process.execPath,
        relaunchDisplayName: 'Driver Hub'
      });
    } catch {}
  }

  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', true);
    }
  });

  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', false);
    }
  });

  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault();
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('close', (event) => {
    const settings = loadSettings();
    if (!isQuitting && settings.minimizeToTray) {
      event.preventDefault();
      if (isEmbeddedMirrorActive()) {
        stopMirrorSession(null).catch(() => {});
      }
      mainWindow.hide();
    }
  });

  const emitWindowActivityState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('window:activity-changed', {
      visible: mainWindow.isVisible(),
      focused: mainWindow.isFocused(),
      minimized: mainWindow.isMinimized()
    });
  };

  mainWindow.on('show', () => {
    emitWindowActivityState();
    if (!hasMirrorCleanupPending()) triggerMonitorRefreshOnWake();
  });

  mainWindow.on('hide', () => {
    emitWindowActivityState();
  });

  mainWindow.on('minimize', () => {
    emitWindowActivityState();
  });

  mainWindow.on('restore', () => {
    emitWindowActivityState();
    if (!hasMirrorCleanupPending()) triggerMonitorRefreshOnWake();
  });

  mainWindow.on('focus', () => {
    emitWindowActivityState();
    if (!hasMirrorCleanupPending()) triggerMonitorRefreshOnWake();
  });

  mainWindow.on('blur', () => {
    emitWindowActivityState();
  });

  // Prevent Chromium from throttling WebCodecs / IPC video decoding or Windows app-suspension when minimized or behind another app during Screen Mirror
  setOnMirrorActiveChanged((active) => {
    setMirrorPowerBlocker(active);
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.setBackgroundThrottling(!active);
      } catch {}
    }
  });

  // Event-driven Windows USB PnP arrival/removal hook (WM_DEVICECHANGE = 0x0219)
  // Avoids continuous 2.5s PowerShell/WMI polling when system is idle, while waking ADB promptly on mode switches
  if (process.platform === 'win32' && typeof mainWindow.hookWindowMessage === 'function') {
    try {
      mainWindow.hookWindowMessage(0x0219, () => {
        if (usbEventDebounceTimer) clearTimeout(usbEventDebounceTimer);
        if (usbFollowupTimer) clearTimeout(usbFollowupTimer);
        usbEventDebounceTimer = setTimeout(() => {
          runDeviceMonitorPass({ forcePnp: true, allowColdAdbSpawn: true });
        }, 320);
        // Composite mode switches (Charging/MTP -> ADB) often finish WinUSB binding ~900-1400ms after first WM_DEVICECHANGE
        usbFollowupTimer = setTimeout(() => {
          runDeviceMonitorPass({ forcePnp: true, allowColdAdbSpawn: true });
        }, 1450);
      });
    } catch {}
  }

  mainWindow.webContents.on('did-finish-load', () => {
    lastMonitorPayloadJson = null;
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function triggerMonitorRefreshOnWake() {
  if (Date.now() - lastMonitorProbeAt < 2500) return;
  runDeviceMonitorPass({ forcePnp: true, allowColdAdbSpawn: true });
}

async function runDeviceMonitorPass({ forcePnp = false, allowColdAdbSpawn = false, forceImmediateDisconnect = false } = {}) {
  const settings = loadSettings();
  if (!settings.autoDetectDevices && !forceImmediateDisconnect) return;
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const now = Date.now();
  const isSafetyPnpDue = now - lastFullPnpProbeAt >= 30000;
  const shouldRunPnp = forcePnp || isSafetyPnpDue || Boolean(lastConnectedState);

  lastMonitorProbeAt = now;
  if (shouldRunPnp) {
    lastFullPnpProbeAt = now;
  }

  const devices = await checkConnectedDevices({
    allowColdAdbSpawn: allowColdAdbSpawn || forcePnp || Boolean(lastConnectedState),
    allowPnpFallback: shouldRunPnp,
    forceImmediateDisconnect
  });
  if (devices === null || !mainWindow || mainWindow.isDestroyed()) return;

  const payloadJson = JSON.stringify(devices);
  if (payloadJson !== lastMonitorPayloadJson) {
    lastMonitorPayloadJson = payloadJson;
    mainWindow.webContents.send('device-monitor-update', devices);
  }

  // Check for device connection transitions for notifications & auto-recover stale phone overrides
  if (devices.adb && devices.serial) {
    recoverStaleMirrorPhoneState(devices.serial).catch(() => {});
  }
  if (devices.connected && !lastConnectedState) {
    showConnectionNotification(devices.model, true);
  } else if (!devices.connected && lastConnectedState) {
    showConnectionNotification(lastConnectedModel, false);
  }
  lastConnectedState = Boolean(devices.connected);
  lastConnectedNeedsAdbWake = Boolean(devices.connected && (devices.adbOffline || devices.adbUnauthorized || devices.mtp) && !devices.adb);
  if (devices.connected && devices.model) {
    lastConnectedModel = devices.model;
  }
}

function scheduleNextMonitorTick() {
  if (monitorTimer) clearTimeout(monitorTimer);
  const delayMs = lastConnectedNeedsAdbWake ? 2000 : (lastConnectedState ? 3500 : 8000);
  monitorTimer = setTimeout(async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      // Pause passive background polling while window is minimized or hidden to tray
      if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
        await runDeviceMonitorPass({ forcePnp: false, allowColdAdbSpawn: lastConnectedNeedsAdbWake });
      }
      scheduleNextMonitorTick();
    }
  }, delayMs);
}

function startDeviceMonitoring() {
  if (monitorTimer) clearTimeout(monitorTimer);
  setOnAdbDaemonWoke(() => {
    runDeviceMonitorPass({ forcePnp: false, allowColdAdbSpawn: true });
  });
  setTimeout(() => {
    runDeviceMonitorPass({ forcePnp: true, allowColdAdbSpawn: true }).finally(() => {
      scheduleNextMonitorTick();
    });
  }, 350);
}

function setupIpc() {
  // Staggered Progressive Scan PC
  ipcMain.handle('scan-pc', async (event) => {
    console.log('Backend: Starting progressive hardware scan...');
    const sender = event.sender;
    const delay = (ms) => new Promise(r => setTimeout(r, ms));
    const manifest = await getEffectiveManifest({ forceRefresh: false }).catch(() => null);

    // Step 1: ADB Platform Tools
    sender.send('scan-step', { target: 'adb', state: 'scanning' });
    await delay(280);
    const adb = await checkAdbStatus(manifest);
    sender.send('scan-step', { target: 'adb', state: 'done', data: adb });

    // Step 2: DriverStore for Google, Samsung, MTK, Qualcomm, Unisoc, UsbDk
    sender.send('scan-step', { target: 'google', state: 'scanning' });
    sender.send('scan-step', { target: 'google_usb', state: 'scanning' });
    sender.send('scan-step', { target: 'google_bootloader', state: 'scanning' });
    sender.send('scan-step', { target: 'samsung', state: 'scanning' });
    sender.send('scan-step', { target: 'samsung_usb', state: 'scanning' });
    await delay(300);
    const driverStore = await checkDriverStore(manifest, { forceRefresh: true });
    sender.send('scan-step', { target: 'google', state: 'done', data: driverStore.google });
    sender.send('scan-step', { target: 'samsung', state: 'done', data: driverStore.samsung });
    if (driverStore.packages) {
      sender.send('scan-step', { target: 'google_usb', state: 'done', data: driverStore.packages.google_usb });
      sender.send('scan-step', { target: 'google_bootloader', state: 'done', data: driverStore.packages.google_bootloader });
      sender.send('scan-step', { target: 'samsung_usb', state: 'done', data: driverStore.packages.samsung_usb });
    }

    // Step 3: MTK drivers
    sender.send('scan-step', { target: 'mtk', state: 'scanning' });
    sender.send('scan-step', { target: 'mtk_vcom', state: 'scanning' });
    sender.send('scan-step', { target: 'mtk_brom', state: 'scanning' });
    await delay(250);
    sender.send('scan-step', { target: 'mtk', state: 'done', data: driverStore.mtk });
    if (driverStore.packages) {
      sender.send('scan-step', { target: 'mtk_vcom', state: 'done', data: driverStore.packages.mtk_vcom });
      sender.send('scan-step', { target: 'mtk_brom', state: 'done', data: driverStore.packages.mtk_brom });
    }

    // Step 4: Qualcomm Drivers
    sender.send('scan-step', { target: 'qualcomm', state: 'scanning' });
    sender.send('scan-step', { target: 'qualcomm_9008', state: 'scanning' });
    await delay(220);
    sender.send('scan-step', { target: 'qualcomm', state: 'done', data: driverStore.qualcomm });
    if (driverStore.packages) {
      sender.send('scan-step', { target: 'qualcomm_9008', state: 'done', data: driverStore.packages.qualcomm_9008 });
    }

    // Step 5: Unisoc / Spreadtrum Drivers
    sender.send('scan-step', { target: 'unisoc', state: 'scanning' });
    sender.send('scan-step', { target: 'unisoc_spd', state: 'scanning' });
    await delay(200);
    sender.send('scan-step', { target: 'unisoc', state: 'done', data: driverStore.unisoc });
    if (driverStore.packages) {
      sender.send('scan-step', { target: 'unisoc_spd', state: 'done', data: driverStore.packages.unisoc_spd });
    }

    // Step 6: UsbDk
    sender.send('scan-step', { target: 'usbdk', state: 'scanning' });
    await delay(180);
    sender.send('scan-step', { target: 'usbdk', state: 'done', data: driverStore.usbdk });

    return {
      adb,
      google: driverStore.google,
      samsung: driverStore.samsung,
      mtk: driverStore.mtk,
      qualcomm: driverStore.qualcomm,
      unisoc: driverStore.unisoc,
      usbdk: driverStore.usbdk,
      packages: driverStore.packages,
      manifestMeta: driverStore.manifestMeta
    };
  });

  // Check GitHub driver manifest for OTA driver pack updates
  ipcMain.handle('drivers:check-updates', async () => {
    try {
      const manifest = await getEffectiveManifest({ forceRefresh: true });
      const adb = await checkAdbStatus(manifest);
      const store = await checkDriverStore(manifest, { forceRefresh: true });
      const packages = { adb, ...(store.packages || {}) };
      const updatesList = Object.entries(packages)
        .filter(([, pkg]) => Boolean(pkg?.updateAvailable))
        .map(([id, pkg]) => ({
          id,
          name: pkg.name,
          currentVersion: pkg.version,
          latestVersion: pkg.latestVersion,
          driverDate: pkg.latestDriverDate,
          changelog: pkg.changelog,
          updateSource: pkg.updateSource
        }));
      return {
        success: true,
        online: Boolean(manifest?.online),
        source: manifest?.source || 'Offline Bundled Manifest',
        updatedAt: manifest?.updatedAt || null,
        checkedAt: manifest?.checkedAt || new Date().toISOString(),
        updatesAvailableCount: updatesList.length,
        updates: updatesList,
        packages,
        error: manifest?.error || null
      };
    } catch (e) {
      return { success: false, online: false, updatesAvailableCount: 0, updates: [], error: e.message };
    }
  });

  // Get current device status immediately and sync deduplication baseline
  ipcMain.handle('get-connected-devices', async () => {
    const devices = await checkConnectedDevices({ allowColdAdbSpawn: true, allowPnpFallback: true });
    if (devices && typeof devices === 'object') {
      lastMonitorPayloadJson = JSON.stringify(devices);
      lastConnectedState = Boolean(devices.connected);
      lastConnectedNeedsAdbWake = Boolean(devices.connected && (devices.adbOffline || devices.adbUnauthorized || devices.mtp) && !devices.adb);
      if (devices.connected && devices.model) {
        lastConnectedModel = devices.model;
      }
    }
    return devices;
  });

  // Open folder in Windows File Explorer
  ipcMain.handle('open-folder', async (event, folderPath) => {
    if (folderPath) {
      console.log('Backend: Opening folder ->', folderPath);
      await shell.openPath(folderPath);
    }
  });

  // Device hardware actions
  ipcMain.handle('reboot-device', async (event, mode) => {
    return await rebootDevice(mode);
  });

  ipcMain.handle('open-adb-shell', async () => {
    return await openAdbShell();
  });

  ipcMain.handle('open-device-manager', async () => {
    try {
      const { exec } = await import('child_process');
      exec('start devmgmt.msc');
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('open-phone-storage', async (event, storagePath) => {
    return await openPhoneStorage(storagePath);
  });

  ipcMain.handle('run-command', async (event, command) => {
    console.log('Running command:', command);
    return `Executed: ${command}`;
  });

  // Platform Tools Hub IPC Handlers
  ipcMain.handle('platform-tools:get-status', async () => {
    return await getPlatformToolsDetails();
  });

  ipcMain.handle('platform-tools:toggle-path', async (event, enable) => {
    return await toggleSystemPath(enable);
  });

  ipcMain.handle('platform-tools:toggle-auto-update', async (event, enable) => {
    return toggleAutoUpdate(enable);
  });

  ipcMain.handle('platform-tools:change-location', async () => {
    if (!mainWindow) return { success: false };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Android Platform-Tools Directory',
      properties: ['openDirectory'],
      buttonLabel: 'Select Folder'
    });
    if (!res.canceled && res.filePaths.length > 0) {
      return setPlatformToolsDir(res.filePaths[0]);
    }
    return { canceled: true };
  });

  ipcMain.handle('platform-tools:reinstall', async (event) => {
    const sender = event.sender;
    return await installAdb(sender);
  });

  ipcMain.handle('platform-tools:server-action', async (event, action) => {
    return await handleAdbServerAction(action);
  });

  ipcMain.handle('platform-tools:run-command', async (event, command) => {
    return await executeTerminalCommand(command);
  });

  // Settings & About Hub IPC Handlers
  ipcMain.handle('settings:get', () => {
    const settings = loadSettings();
    return {
      ...settings,
      isAdmin: isUserAdmin(),
      version: '1.0.0',
      platform: 'Windows 10 / 11, 64-bit'
    };
  });

  ipcMain.handle('settings:save', (event, newSettings) => {
    return saveSettings(newSettings);
  });

  ipcMain.handle('settings:reset', () => {
    return resetSettingsToDefault();
  });

  ipcMain.handle('settings:change-download-folder', async () => {
    return await selectDownloadFolder(mainWindow);
  });

  ipcMain.handle('settings:open-logs', async () => {
    return await openLogsFolderInExplorer();
  });

  ipcMain.handle('settings:open-external', async (event, url) => {
    if (url && typeof url === 'string') {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle('settings:set-theme', (event, theme) => {
    const isDark = theme === 'dark';
    nativeTheme.themeSource = isDark ? 'dark' : 'light';
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.setBackgroundColor(isDark ? '#141415' : '#fafafa');
      } catch {}
    }
    return { success: true };
  });

  // Custom Frameless Window Caption Controls
  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });

  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { maximized: false };
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return { maximized: mainWindow.isMaximized() };
  });

  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });

  ipcMain.handle('window:is-maximized', () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized());
  });

  ipcMain.handle('window:get-activity-state', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { visible: false, focused: false, minimized: false };
    }
    return {
      visible: mainWindow.isVisible(),
      focused: mainWindow.isFocused(),
      minimized: mainWindow.isMinimized()
    };
  });

  // Windows UAC Elevation APIs
  ipcMain.handle('app:check-admin', () => {
    return isUserAdmin();
  });

  ipcMain.handle('app:relaunch-admin', async () => {
    if (hasMirrorCleanupPending()) {
      await Promise.race([
        stopMirrorSession(null).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 3000))
      ]);
    }
    return await relaunchAsAdminProcess();
  });

  // GitHub Releases OTA Update APIs
  ipcMain.handle('app:get-build-info', () => {
    return getBuildContext();
  });

  ipcMain.handle('app:check-updates', async () => {
    return await checkForAppUpdates();
  });

  ipcMain.handle('app:get-release-history', async (_event, force = false) => {
    return await getAppReleaseHistory(Boolean(force));
  });

  ipcMain.handle('app:download-update', async (event, payload) => {
    const { downloadUrl, assetName, expectedSha256 } = payload || {};
    return await downloadUpdateFile(downloadUrl, assetName, event.sender, expectedSha256 || null);
  });

  ipcMain.handle('app:install-update', async (event, payload) => {
    if (typeof payload === 'string') {
      return await installDownloadedUpdate(payload);
    }
    const { filePath, assetKind } = payload || {};
    return await installDownloadedUpdate(filePath, assetKind);
  });

  // 1-Click Driver & Tools Installer with System Restore Support
  ipcMain.handle('install-drivers', async (event, payload = ['adb']) => {
    let targets = [];
    let createRestorePoint = false;
    let useRemoteUpdates = false;

    if (Array.isArray(payload)) {
      targets = payload;
    } else if (payload && typeof payload === 'object') {
      targets = payload.targets || [];
      createRestorePoint = Boolean(payload.createRestorePoint);
      useRemoteUpdates = Boolean(payload.useRemoteUpdates);
    }

    console.log('Backend: Starting batch driver install/update:', targets, 'restorePoint:', createRestorePoint, 'remote:', useRemoteUpdates);
    return await installPackagesBatch(targets, { createRestorePoint, useRemoteUpdates }, event.sender);
  });

  ipcMain.handle('device:search', async (_, query) => {
    try {
      const { searchDevices } = await import('./services/deviceIntelligenceService.js');
      return searchDevices(query);
    } catch (e) {
      console.warn('device:search error:', e.message);
      return [];
    }
  });

  ipcMain.handle('device:browse', async (_, options) => {
    try {
      const { browseDevices } = await import('./services/deviceIntelligenceService.js');
      return browseDevices(options || {});
    } catch (e) {
      console.warn('device:browse error:', e.message);
      return { items: [], total: 0, offset: 0, hasMore: false };
    }
  });

  ipcMain.handle('device:catalog-stats', async () => {
    try {
      const { getDeviceCatalogStats } = await import('./services/deviceIntelligenceService.js');
      return getDeviceCatalogStats();
    } catch (e) {
      console.warn('device:catalog-stats error:', e.message);
      return { totalDevices: 0, totalBrands: 0, syncedDevicesCount: 0, brands: [], vendorCounts: {} };
    }
  });

  ipcMain.handle('device:sync-catalog', async () => {
    try {
      return await syncDeviceDatabase();
    } catch (e) {
      console.warn('device:sync-catalog error:', e.message);
      return { success: false, online: false, offlineReady: true, error: e.message };
    }
  });

  // Phase 3: Screen Mirror (scrcpy) APIs
  ipcMain.handle('mirror:status', async () => {
    return await getScrcpyStatus();
  });

  ipcMain.handle('mirror:start', async (event, options) => {
    return await startMirrorSession(options, event.sender);
  });

  ipcMain.handle('mirror:stop', async (event) => {
    return await stopMirrorSession(event.sender);
  });

  ipcMain.handle('mirror:send-key', async (event, keyName) => {
    return await sendMirrorKey(keyName);
  });

  ipcMain.on('mirror:touch', (_event, payload) => {
    sendTouchInput(payload || {});
  });

  ipcMain.on('mirror:scroll', (_event, payload) => {
    sendScrollInput(payload || {});
  });

  ipcMain.handle('mirror:text', async (_event, text) => {
    return sendTextInput(text);
  });

  ipcMain.handle('mirror:display-power', async (_event, on) => {
    return sendDisplayPower(Boolean(on));
  });

  ipcMain.handle('mirror:rotate', async () => {
    return await sendRotateDevice();
  });

  ipcMain.handle('mirror:set-audio', async (event, enabled) => {
    return setMirrorAudio(Boolean(enabled), event.sender);
  });

  ipcMain.handle('mirror:drop-files', async (event, filePaths) => {
    return await handleDroppedMirrorFiles(filePaths, event.sender);
  });

  ipcMain.handle('mirror:cancel-transfer', () => {
    return cancelMirrorTransfer();
  });

  ipcMain.handle('mirror:pick-files', async (event) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { canceled: true };
    }
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select APK or Files to Send to Device',
      properties: ['openFile', 'multiSelections'],
      buttonLabel: 'Send / Install',
      filters: [
        { name: 'APK & All Files', extensions: ['*'] },
        { name: 'Android App Packages (*.apk)', extensions: ['apk'] }
      ]
    });
    if (res.canceled || !res.filePaths?.length) {
      return { canceled: true };
    }
    return await handleDroppedMirrorFiles(res.filePaths, event.sender);
  });

  ipcMain.handle('mirror:screenshot', async (_event, canvasDataUrl, options) => {
    return await captureMirrorScreenshot(canvasDataUrl || null, options || {});
  });

  ipcMain.handle('mirror:copy-image', async (_event, imageSource) => {
    return await copyMirrorImageToClipboard(imageSource);
  });

  ipcMain.handle('mirror:telemetry', async () => {
    return await getMirrorTelemetry();
  });

  ipcMain.handle('mirror:list-cameras', async () => {
    return await listPhoneCameras();
  });

  ipcMain.handle('webcam:vcam-status', async () => {
    return await getVirtualCamStatus();
  });

  ipcMain.handle('webcam:vcam-install', async () => {
    return await installVirtualCamDriver();
  });

  ipcMain.handle('webcam:vcam-uninstall', async () => {
    return await uninstallVirtualCamDriver();
  });

  ipcMain.handle('webcam:set-flip', (_event, enabled) => {
    return setWebcamMirrorFlip(Boolean(enabled));
  });

  ipcMain.handle('webcam:set-sleep-guard', (_event, enabled) => {
    return setWebcamSleepGuard(Boolean(enabled));
  });

  ipcMain.handle('mirror:rec-start', async (event, options) => {
    return startMirrorRecording(options || {}, event.sender);
  });

  ipcMain.handle('mirror:rec-pause', async (event) => {
    return pauseMirrorRecording(event.sender);
  });

  ipcMain.handle('mirror:rec-resume', async (event) => {
    return resumeMirrorRecording(event.sender);
  });

  ipcMain.handle('mirror:rec-stop', async (event) => {
    return stopMirrorRecording(event.sender);
  });

  ipcMain.handle('mirror:rec-video-chunk', async (_event, payload) => {
    return pushRecordedVideoChunk(payload);
  });

  ipcMain.handle('mirror:open-capture', async (_event, filePath) => {
    const safePath = resolveSafeCapturePath(filePath);
    if (!safePath) {
      return { success: false, error: 'Capture file not found.' };
    }
    const errStr = await shell.openPath(safePath);
    if (errStr) {
      return { success: false, error: errStr };
    }
    return { success: true, filePath: safePath };
  });

  ipcMain.handle('mirror:sync-engine', async (event) => {
    return await syncScrcpyOnline(event.sender);
  });

  ipcMain.handle('mirror:wireless-enable', async (event) => {
    const res = await enableWirelessMirror(event.sender);
    await runDeviceMonitorPass({ forcePnp: false, allowColdAdbSpawn: false }).catch(() => {});
    return res;
  });

  ipcMain.handle('mirror:wireless-connect', async (event, target) => {
    const res = await connectWirelessMirror(target, event.sender);
    await runDeviceMonitorPass({ forcePnp: false, allowColdAdbSpawn: false }).catch(() => {});
    return res;
  });

  ipcMain.handle('mirror:wireless-disconnect', async (event, target) => {
    const res = await disconnectWirelessMirror(target, event.sender);
    await runDeviceMonitorPass({ forcePnp: false, allowColdAdbSpawn: false, forceImmediateDisconnect: true }).catch(() => {});
    return res;
  });

  ipcMain.handle('mirror:set-transport', async (event, mode) => {
    const res = await setMirrorTransportPreference(mode, event.sender);
    await runDeviceMonitorPass({ forcePnp: false, allowColdAdbSpawn: false }).catch(() => {});
    return res;
  });

  // Driver Conflict Resolver & Wireless QR Pairing APIs
  ipcMain.handle('drivers:scan-conflicts', async () => {
    return await scanDriverConflicts();
  });

  ipcMain.handle('drivers:resolve-conflict', async (_event, action) => {
    const res = await resolveDriverConflict(action);
    if (res?.success) {
      await checkDriverStore(null, { forceRefresh: true }).catch(() => {});
      await runDeviceMonitorPass({ forcePnp: true, allowColdAdbSpawn: false }).catch(() => {});
    }
    return res;
  });

  ipcMain.handle('mirror:wireless-qr-start', async (event) => {
    return await startWirelessQrSession(event.sender, {
      onConnected: async () => {
        await runDeviceMonitorPass({ forcePnp: false, allowColdAdbSpawn: false }).catch(() => {});
        notifyMirrorTransportUpdated(event.sender);
      }
    });
  });

  ipcMain.handle('mirror:wireless-qr-stop', async () => {
    return stopWirelessQrSession();
  });

  ipcMain.handle('mirror:wireless-pair-code', async (event, payload) => {
    return await pairWirelessWithCode(payload, event.sender, {
      onConnected: async () => {
        await runDeviceMonitorPass({ forcePnp: false, allowColdAdbSpawn: false }).catch(() => {});
        notifyMirrorTransportUpdated(event.sender);
      }
    });
  });

  ipcMain.on('mirror:client-log', (_event, payload) => {
    logMirrorDiag('UI_MIRROR', payload?.msg || 'renderer event', payload?.meta || null);
  });

  // Phase 3: Power Toolbox (Hardware Telemetry & ADB Debloater) APIs
  ipcMain.handle('toolbox:get-diagnostics', async () => {
    return await getHardwareDiagnostics();
  });

  ipcMain.handle('toolbox:scan-debloat', async () => {
    return await scanDebloatPackages();
  });

  ipcMain.handle('toolbox:uninstall-debloat', async (event, packages) => {
    return await uninstallBloatPackages(packages);
  });

  ipcMain.handle('toolbox:disable-debloat', async (_event, packages) => {
    return await disableBloatPackages(packages);
  });

  ipcMain.handle('toolbox:restore-debloat', async (event, packages) => {
    return await restoreBloatPackages(packages);
  });

  // v1.6.0: Emergency & Broken-Display Rescue Studio APIs
  ipcMain.handle('rescue:probe', async (_event, hint) => {
    return await probeEmergencyState(hint || null);
  });

  ipcMain.handle('rescue:launch-otg', async (_event, options) => {
    return await launchUsbOtgControl(options || {});
  });

  ipcMain.handle('rescue:stop-otg', async () => {
    return stopUsbOtgControl();
  });

  ipcMain.handle('rescue:unlock', async (_event, payload) => {
    return await remoteUnlockAdbDevice(payload || {});
  });

  ipcMain.handle('rescue:pick-folder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Emergency Backup Folder',
      properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || !res.filePaths?.[0]) {
      return { canceled: true, path: null };
    }
    return { canceled: false, path: res.filePaths[0] };
  });

  ipcMain.handle('rescue:start-backup', async (event, payload) => {
    return await startEmergencyBackup(payload || {}, event.sender);
  });

  ipcMain.handle('rescue:cancel-backup', async () => {
    return cancelEmergencyBackup();
  });
}

app.whenReady().then(async () => {
  const startupSettings = loadSettings();
  if (!isDev && shouldAutoElevateOnLaunch(startupSettings)) {
    const elevatedRes = await relaunchAsAdminProcess({
      extraArgs: ['--uac-attempted'],
      exitDelayMs: 80
    });
    if (elevatedRes?.success) {
      return;
    }
  }

  setupIpc();
  createWindow();
  createTray();
  startDeviceMonitoring();

  // Background non-blocking sync for newly released smartphones & driver manifest updates
  setTimeout(async () => {
    try {
      const syncResult = await syncDeviceDatabase();
      if (syncResult?.addedCount > 0 && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('device:catalog-updated', syncResult);
      }
    } catch {}

    try {
      const settings = loadSettings();
      if (settings.checkForDriverUpdates !== false) {
        const manifest = await getEffectiveManifest({ forceRefresh: true });
        if (manifest?.online) {
          const adb = await checkAdbStatus(manifest);
          const store = await checkDriverStore(manifest);
          const packages = { adb, ...(store.packages || {}) };
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('drivers:updates-checked', {
              online: Boolean(manifest?.online),
              source: manifest?.source,
              updatedAt: manifest?.updatedAt,
              checkedAt: manifest?.checkedAt,
              packages
            });
          }
        }
      }
    } catch {}
  }, 9000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', async (event) => {
  isQuitting = true;
  stopWirelessQrSession();
  stopUsbOtgControl();
  cancelEmergencyBackup();
  setMirrorPowerBlocker(false);
  if (!cleanupBeforeQuitDone && hasMirrorCleanupPending()) {
    event.preventDefault();
    cleanupBeforeQuitDone = true;
    await Promise.race([
      stopMirrorSession(null).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 4000))
    ]);
    if (tray) {
      try { tray.destroy(); } catch {}
      tray = null;
    }
    app.exit(0);
    return;
  }
  if (tray) {
    try { tray.destroy(); } catch {}
    tray = null;
  }
});

app.on('window-all-closed', () => {
  if (monitorTimer) clearTimeout(monitorTimer);
  if (usbEventDebounceTimer) clearTimeout(usbEventDebounceTimer);
  if (usbFollowupTimer) clearTimeout(usbFollowupTimer);
  const settings = loadSettings();
  if (!settings.minimizeToTray || isQuitting) {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  }
});
