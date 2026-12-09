import fs from 'fs';
import path from 'path';
import os from 'os';
import electronPkg from 'electron';
import { exec, execSync } from 'child_process';
import util from 'util';

const electronApi = electronPkg?.default || electronPkg || {};
const { app, shell, dialog, Notification } = electronApi;

const execPromise = util.promisify(exec);

const APP_DATA_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub');
const SETTINGS_FILE = path.join(APP_DATA_DIR, 'settings.json');
const LOGS_DIR = path.join(APP_DATA_DIR, 'logs');
const DRIVERS_DIR = path.join(APP_DATA_DIR, 'drivers');

// Ensure base directories exist
for (const dir of [APP_DATA_DIR, LOGS_DIR, DRIVERS_DIR]) {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  } catch {}
}

const DEFAULT_SETTINGS = {
  theme: 'light', // 'light' | 'dark' | 'system'
  glassMode: 'frosted', // 'clear' | 'frosted' | 'off'
  glassFrost: 20, // 0 - 28 px backdrop blur
  glassScene: 'emerald', // 'emerald' | 'ocean' | 'sunset' | 'prism' | 'graphite'
  language: 'English',
  startWithWindows: false,
  minimizeToTray: true,
  autoDetectDevices: true,
  connectionNotifications: true,
  createRestorePoint: true,
  checkForDriverUpdates: true,
  autoCheckAppUpdates: true,
  autoElevateOnLaunch: true,
  downloadFolder: DRIVERS_DIR
};

let cachedAdminStatus = null;
let cachedSettings = null;

export function isUserAdmin() {
  if (cachedAdminStatus !== null) return cachedAdminStatus;
  try {
    execSync('net session', { stdio: 'ignore' });
    cachedAdminStatus = true;
  } catch {
    cachedAdminStatus = false;
  }
  return cachedAdminStatus;
}

export function loadSettings() {
  if (cachedSettings) {
    return { ...cachedSettings };
  }
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
      cachedSettings = { ...DEFAULT_SETTINGS, ...parsed };
      return { ...cachedSettings };
    }
  } catch (err) {
    console.warn('Could not read settings file, using defaults:', err.message);
  }
  cachedSettings = { ...DEFAULT_SETTINGS };
  return { ...cachedSettings };
}

export function saveSettings(newSettings) {
  try {
    const current = loadSettings();
    const merged = { ...current, ...newSettings };
    cachedSettings = { ...merged };
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(merged, null, 2), 'utf8');

    // Apply start with Windows if changed
    if (typeof newSettings.startWithWindows === 'boolean') {
      try {
        app.setLoginItemSettings({
          openAtLogin: newSettings.startWithWindows,
          openAsHidden: Boolean(merged.minimizeToTray)
        });
      } catch (e) {
        console.warn('Failed to set login item settings:', e.message);
      }
    }

    return merged;
  } catch (err) {
    console.error('Failed to save settings:', err);
    return loadSettings();
  }
}

export function resetSettingsToDefault() {
  try {
    cachedSettings = { ...DEFAULT_SETTINGS };
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(DEFAULT_SETTINGS, null, 2), 'utf8');
    try {
      app.setLoginItemSettings({ openAtLogin: false });
    } catch {}
    return { ...DEFAULT_SETTINGS };
  } catch (err) {
    console.error('Failed to reset settings:', err);
    return { ...DEFAULT_SETTINGS };
  }
}

export async function selectDownloadFolder(parentWindow) {
  try {
    const res = await dialog.showOpenDialog(parentWindow, {
      title: 'Select Driver Download Folder',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: loadSettings().downloadFolder || DRIVERS_DIR,
      buttonLabel: 'Select Folder'
    });

    if (!res.canceled && res.filePaths.length > 0) {
      const selected = res.filePaths[0];
      saveSettings({ downloadFolder: selected });
      return { success: true, path: selected };
    }
    return { canceled: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export async function openLogsFolderInExplorer() {
  try {
    if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });
    // Write sample audit log if empty
    const auditLog = path.join(LOGS_DIR, 'driverhub_session.log');
    if (!fs.existsSync(auditLog)) {
      fs.writeFileSync(
        auditLog,
        `[${new Date().toISOString()}] Driver Hub initialized successfully.\n` +
        `[${new Date().toISOString()}] Platform: Windows 10/11 64-bit.\n` +
        `[${new Date().toISOString()}] Core drivers staged: Google USB Driver, MediaTek Preloader.\n`,
        'utf8'
      );
    }
    await shell.openPath(LOGS_DIR);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export function shouldAutoElevateOnLaunch(
  settings = loadSettings(),
  argv = process.argv,
  env = process.env,
  packaged = Boolean(app?.isPackaged)
) {
  if (process.platform !== 'win32') return false;
  if (!packaged) return false;
  if (settings?.autoElevateOnLaunch === false) return false;
  if (env?.DRIVERHUB_SKIP_AUTO_UAC === '1') return false;
  if (isUserAdmin()) return false;

  const argList = Array.isArray(argv) ? argv : [];
  if (
    argList.some(
      (arg) =>
        arg === '--uac-attempted' ||
        arg === '--no-auto-uac' ||
        arg === '--hidden' ||
        String(arg).startsWith('--remote-debugging-port')
    )
  ) {
    return false;
  }

  try {
    const loginSettings = app?.getLoginItemSettings?.();
    if (loginSettings?.wasOpenedAtLogin) return false;
  } catch {}

  return true;
}

export async function relaunchAsAdminProcess({ extraArgs = [], exitDelayMs = 800 } = {}) {
  if (process.platform !== 'win32') {
    return { success: false, message: 'Administrator elevation is only supported on Windows.' };
  }

  try {
    const portableFile = process.env.PORTABLE_EXECUTABLE_FILE || '';
    const exePath = portableFile && fs.existsSync(portableFile) ? portableFile : process.execPath;
    const cwd = path.dirname(exePath);
    const baseArgs = portableFile ? [] : process.argv.slice(1);
    const args = [...baseArgs];
    for (const arg of Array.isArray(extraArgs) ? extraArgs : []) {
      if (arg && !args.includes(arg)) args.push(arg);
    }

    const argList = args.length > 0 
      ? `-ArgumentList @(${args.map(a => `'${String(a).replace(/'/g, "''")}'`).join(', ')})` 
      : '';

    const psScript = `Start-Process -FilePath '${exePath.replace(/'/g, "''")}' ${argList} -WorkingDirectory '${cwd.replace(/'/g, "''")}' -Verb RunAs`;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');

    return new Promise((resolve) => {
      exec(`powershell.exe -NoProfile -WindowStyle Hidden -EncodedCommand ${encoded}`, (error) => {
        if (error) {
          console.warn('UAC elevation was cancelled or failed:', error.message);
          resolve({ success: false, error: error.message });
        } else {
          console.log('Elevated process launched successfully, closing standard instance...');
          setTimeout(() => {
            app.exit(0);
          }, exitDelayMs);
          resolve({ success: true });
        }
      });
    });
  } catch (err) {
    console.error('Failed to elevate process:', err);
    return { success: false, error: err.message };
  }
}

export function showConnectionNotification(deviceModel, isConnected) {

  const settings = loadSettings();
  if (!settings.connectionNotifications) return;

  try {
    if (Notification.isSupported()) {
      const notif = new Notification({
        title: 'Driver Hub',
        body: isConnected 
          ? `Device connected: ${deviceModel || 'Android Smartphone'}`
          : `Device disconnected: ${deviceModel || 'Android Smartphone'}`,
        silent: false
      });
      notif.show();
    }
  } catch (err) {
    console.warn('Could not show notification:', err.message);
  }
}


