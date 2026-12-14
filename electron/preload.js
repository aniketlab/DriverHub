const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  scanPc: () => ipcRenderer.invoke('scan-pc'),
  onScanStep: (callback) => ipcRenderer.on('scan-step', (_event, value) => callback(value)),
  removeScanStepListener: () => ipcRenderer.removeAllListeners('scan-step'),

  installDrivers: (selectedList) => ipcRenderer.invoke('install-drivers', selectedList),
  onInstallStep: (callback) => ipcRenderer.on('install-step', (_event, value) => callback(value)),
  removeInstallStepListener: () => ipcRenderer.removeAllListeners('install-step'),
  checkDriverUpdates: () => ipcRenderer.invoke('drivers:check-updates'),
  onDriverUpdatesChecked: (callback) => ipcRenderer.on('drivers:updates-checked', (_e, v) => callback(v)),
  removeDriverUpdatesListener: () => ipcRenderer.removeAllListeners('drivers:updates-checked'),

  onDeviceMonitorUpdate: (callback) => ipcRenderer.on('device-monitor-update', (_event, value) => callback(value)),
  removeDeviceMonitorListener: () => ipcRenderer.removeAllListeners('device-monitor-update'),
  getConnectedDevices: () => ipcRenderer.invoke('get-connected-devices'),
  searchDevices: (query) => ipcRenderer.invoke('device:search', query),
  browseDevices: (options) => ipcRenderer.invoke('device:browse', options),
  getDeviceCatalogStats: () => ipcRenderer.invoke('device:catalog-stats'),
  syncDeviceCatalog: () => ipcRenderer.invoke('device:sync-catalog'),
  onDeviceCatalogUpdated: (callback) => ipcRenderer.on('device:catalog-updated', (_e, v) => callback(v)),
  removeDeviceCatalogListener: () => ipcRenderer.removeAllListeners('device:catalog-updated'),
  openFolder: (path) => ipcRenderer.invoke('open-folder', path),
  rebootDevice: (mode) => ipcRenderer.invoke('reboot-device', mode),
  openAdbShell: () => ipcRenderer.invoke('open-adb-shell'),
  openDeviceManager: () => ipcRenderer.invoke('open-device-manager'),
  openPhoneStorage: (storagePath) => ipcRenderer.invoke('open-phone-storage', storagePath),
  runCommand: (command) => ipcRenderer.invoke('run-command', command),
  onLogMessage: (callback) => ipcRenderer.on('log-message', (_event, value) => callback(value)),

  // Platform Tools APIs
  getPlatformToolsStatus: () => ipcRenderer.invoke('platform-tools:get-status'),
  toggleSystemPath: (enable) => ipcRenderer.invoke('platform-tools:toggle-path', enable),
  toggleAutoUpdate: (enable) => ipcRenderer.invoke('platform-tools:toggle-auto-update', enable),
  changePlatformToolsLocation: () => ipcRenderer.invoke('platform-tools:change-location'),
  reinstallPlatformTools: () => ipcRenderer.invoke('platform-tools:reinstall'),
  controlAdbServer: (action) => ipcRenderer.invoke('platform-tools:server-action', action),
  runTerminalCommand: (command) => ipcRenderer.invoke('platform-tools:run-command', command),

  // Settings & About APIs
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  resetSettings: () => ipcRenderer.invoke('settings:reset'),
  changeDownloadFolder: () => ipcRenderer.invoke('settings:change-download-folder'),
  openLogsFolder: () => ipcRenderer.invoke('settings:open-logs'),
  openExternalUrl: (url) => ipcRenderer.invoke('settings:open-external', url),
  setWindowTheme: (theme) => ipcRenderer.invoke('settings:set-theme', theme),

  // Custom Window Controls
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  windowIsMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onWindowMaximizedChanged: (callback) => ipcRenderer.on('window:maximized-changed', (_e, val) => callback(Boolean(val))),
  removeWindowMaximizedListener: () => ipcRenderer.removeAllListeners('window:maximized-changed'),
  windowGetActivityState: () => ipcRenderer.invoke('window:get-activity-state'),
  onWindowActivityChanged: (callback) => {
    const handler = (_e, val) => callback(val);
    ipcRenderer.on('window:activity-changed', handler);
    return () => ipcRenderer.removeListener('window:activity-changed', handler);
  },

  // Phase 3: Screen Mirror (scrcpy) APIs
  getMirrorStatus: () => ipcRenderer.invoke('mirror:status'),
  startScreenMirror: (options) => ipcRenderer.invoke('mirror:start', options),
  stopScreenMirror: () => ipcRenderer.invoke('mirror:stop'),
  sendMirrorKey: (keyName) => ipcRenderer.invoke('mirror:send-key', keyName),
  sendMirrorTouch: (payload) => ipcRenderer.send('mirror:touch', payload),
  sendMirrorScroll: (payload) => ipcRenderer.send('mirror:scroll', payload),
  sendMirrorText: (text) => ipcRenderer.invoke('mirror:text', text),
  setMirrorDisplayPower: (on) => ipcRenderer.invoke('mirror:display-power', Boolean(on)),
  rotateMirrorDevice: () => ipcRenderer.invoke('mirror:rotate'),
  setMirrorAudio: (enabled) => ipcRenderer.invoke('mirror:set-audio', Boolean(enabled)),
  getDroppedFilePath: (file) => (webUtils && typeof webUtils.getPathForFile === 'function')
    ? webUtils.getPathForFile(file)
    : (file?.path || ''),
  dropMirrorFiles: (filePaths) => ipcRenderer.invoke('mirror:drop-files', filePaths),
  cancelMirrorTransfer: () => ipcRenderer.invoke('mirror:cancel-transfer'),
  pickMirrorFiles: () => ipcRenderer.invoke('mirror:pick-files'),
  captureMirrorScreenshot: (canvasDataUrl, options) => ipcRenderer.invoke('mirror:screenshot', canvasDataUrl, options),
  copyMirrorImage: (imageSource) => ipcRenderer.invoke('mirror:copy-image', imageSource),
  getMirrorTelemetry: () => ipcRenderer.invoke('mirror:telemetry'),
  openMirrorUrl: (url) => ipcRenderer.invoke('mirror:open-url', url),
  listMirrorApps: () => ipcRenderer.invoke('mirror:list-apps'),
  launchMirrorApp: (packageName, component = null) => ipcRenderer.invoke('mirror:launch-app', { packageName, component }),
  startMirrorRecording: (options) => ipcRenderer.invoke('mirror:rec-start', options),
  pauseMirrorRecording: () => ipcRenderer.invoke('mirror:rec-pause'),
  resumeMirrorRecording: () => ipcRenderer.invoke('mirror:rec-resume'),
  stopMirrorRecording: () => ipcRenderer.invoke('mirror:rec-stop'),
  pushMirrorRecordedVideo: (payload) => ipcRenderer.invoke('mirror:rec-video-chunk', payload),
  openMirrorCapture: (filePath) => ipcRenderer.invoke('mirror:open-capture', filePath),
  syncScrcpyEngine: () => ipcRenderer.invoke('mirror:sync-engine'),
  enableWirelessMirror: () => ipcRenderer.invoke('mirror:wireless-enable'),
  connectWirelessMirror: (target) => ipcRenderer.invoke('mirror:wireless-connect', target),
  disconnectWirelessMirror: (target) => ipcRenderer.invoke('mirror:wireless-disconnect', target),
  setMirrorTransport: (mode) => ipcRenderer.invoke('mirror:set-transport', mode),
  logMirrorClient: (msg, meta = null) => ipcRenderer.send('mirror:client-log', { msg, meta }),
  onMirrorStateChanged: (callback) => ipcRenderer.on('mirror:state-changed', (_e, val) => callback(val)),
  onMirrorStreamMeta: (callback) => ipcRenderer.on('mirror:stream-meta', (_e, val) => callback(val)),
  onMirrorVideoChunk: (callback) => ipcRenderer.on('mirror:video-chunk', (_e, val) => callback(val)),
  onMirrorAudioMeta: (callback) => ipcRenderer.on('mirror:audio-meta', (_e, val) => callback(val)),
  onMirrorAudioChunk: (callback) => ipcRenderer.on('mirror:audio-chunk', (_e, val) => callback(val)),
  onMirrorRecordingState: (callback) => ipcRenderer.on('mirror:recording-state', (_e, val) => callback(val)),
  onMirrorRecordingFinished: (callback) => ipcRenderer.on('mirror:recording-finished', (_e, val) => callback(val)),
  onMirrorRecordingSplit: (callback) => ipcRenderer.on('mirror:recording-split', (_e, val) => callback(val)),
  onMirrorDropProgress: (callback) => ipcRenderer.on('mirror:drop-progress', (_e, val) => callback(val)),
  onMirrorDownloadProgress: (callback) => ipcRenderer.on('mirror:download-progress', (_e, val) => callback(val)),
  removeMirrorListeners: () => {
    ipcRenderer.removeAllListeners('mirror:state-changed');
    ipcRenderer.removeAllListeners('mirror:stream-meta');
    ipcRenderer.removeAllListeners('mirror:video-chunk');
    ipcRenderer.removeAllListeners('mirror:audio-meta');
    ipcRenderer.removeAllListeners('mirror:audio-chunk');
    ipcRenderer.removeAllListeners('mirror:recording-state');
    ipcRenderer.removeAllListeners('mirror:recording-finished');
    ipcRenderer.removeAllListeners('mirror:recording-split');
    ipcRenderer.removeAllListeners('mirror:drop-progress');
    ipcRenderer.removeAllListeners('mirror:download-progress');
  },

  // Phase 3: Power Toolbox APIs
  getToolboxDiagnostics: () => ipcRenderer.invoke('toolbox:get-diagnostics'),
  scanDebloatPackages: () => ipcRenderer.invoke('toolbox:scan-debloat'),
  uninstallDebloatPackages: (packages) => ipcRenderer.invoke('toolbox:uninstall-debloat', packages),
  disableDebloatPackages: (packages) => ipcRenderer.invoke('toolbox:disable-debloat', packages),
  restoreDebloatPackages: (packages) => ipcRenderer.invoke('toolbox:restore-debloat', packages),

  // Windows UAC Elevation APIs
  checkAdmin: () => ipcRenderer.invoke('app:check-admin'),
  relaunchAsAdmin: () => ipcRenderer.invoke('app:relaunch-admin'),

  // GitHub Releases OTA Update APIs
  getAppBuildInfo: () => ipcRenderer.invoke('app:get-build-info'),
  checkForUpdates: () => ipcRenderer.invoke('app:check-updates'),
  downloadUpdate: (payload) => ipcRenderer.invoke('app:download-update', payload),
  installUpdate: (payload) => ipcRenderer.invoke('app:install-update', payload),
  onUpdateDownloadProgress: (callback) => ipcRenderer.on('update:download-progress', (_e, v) => callback(v)),
  onUpdateDownloaded: (callback) => ipcRenderer.on('update:downloaded', (_e, v) => callback(v)),
  removeUpdateListeners: () => {
    ipcRenderer.removeAllListeners('update:download-progress');
    ipcRenderer.removeAllListeners('update:downloaded');
  }
});
