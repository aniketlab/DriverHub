const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  scanPc: () => ipcRenderer.invoke('scan-pc'),
  onScanStep: (callback) => ipcRenderer.on('scan-step', (_event, value) => callback(value)),
  removeScanStepListener: () => ipcRenderer.removeAllListeners('scan-step'),

  installDrivers: (selectedList) => ipcRenderer.invoke('install-drivers', selectedList),
  onInstallStep: (callback) => ipcRenderer.on('install-step', (_event, value) => callback(value)),
  removeInstallStepListener: () => ipcRenderer.removeAllListeners('install-step'),
  checkDriverUpdates: () => ipcRenderer.invoke('drivers:check-updates'),
  scanDriverConflicts: () => ipcRenderer.invoke('drivers:scan-conflicts'),
  resolveDriverConflict: (action) => ipcRenderer.invoke('drivers:resolve-conflict', action),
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
  listPhoneCameras: () => ipcRenderer.invoke('mirror:list-cameras'),
  getVirtualCamStatus: () => ipcRenderer.invoke('webcam:vcam-status'),
  installVirtualCamDriver: () => ipcRenderer.invoke('webcam:vcam-install'),
  uninstallVirtualCamDriver: () => ipcRenderer.invoke('webcam:vcam-uninstall'),
  setWebcamMirrorFlip: (enabled) => ipcRenderer.invoke('webcam:set-flip', Boolean(enabled)),
  setWebcamSleepGuard: (enabled) => ipcRenderer.invoke('webcam:set-sleep-guard', Boolean(enabled)),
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
  startWirelessQrPairing: () => ipcRenderer.invoke('mirror:wireless-qr-start'),
  stopWirelessQrPairing: () => ipcRenderer.invoke('mirror:wireless-qr-stop'),
  pairWirelessWithCode: (payload) => ipcRenderer.invoke('mirror:wireless-pair-code', payload),
  onWirelessPairingEvent: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('wireless:pairing-event', fn);
    return () => ipcRenderer.removeListener('wireless:pairing-event', fn);
  },
  logMirrorClient: (msg, meta = null) => ipcRenderer.send('mirror:client-log', { msg, meta }),
  onMirrorStateChanged: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:state-changed', fn);
    return () => ipcRenderer.removeListener('mirror:state-changed', fn);
  },
  onMirrorStreamMeta: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:stream-meta', fn);
    return () => ipcRenderer.removeListener('mirror:stream-meta', fn);
  },
  onMirrorVideoChunk: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:video-chunk', fn);
    return () => ipcRenderer.removeListener('mirror:video-chunk', fn);
  },
  onMirrorAudioMeta: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:audio-meta', fn);
    return () => ipcRenderer.removeListener('mirror:audio-meta', fn);
  },
  onMirrorAudioChunk: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:audio-chunk', fn);
    return () => ipcRenderer.removeListener('mirror:audio-chunk', fn);
  },
  onMirrorRecordingState: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:recording-state', fn);
    return () => ipcRenderer.removeListener('mirror:recording-state', fn);
  },
  onMirrorRecordingFinished: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:recording-finished', fn);
    return () => ipcRenderer.removeListener('mirror:recording-finished', fn);
  },
  onMirrorRecordingSplit: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:recording-split', fn);
    return () => ipcRenderer.removeListener('mirror:recording-split', fn);
  },
  onMirrorDropProgress: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:drop-progress', fn);
    return () => ipcRenderer.removeListener('mirror:drop-progress', fn);
  },
  onMirrorDownloadProgress: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('mirror:download-progress', fn);
    return () => ipcRenderer.removeListener('mirror:download-progress', fn);
  },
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

  // v1.6.0: Emergency Rescue Studio APIs
  probeEmergencyRescue: (hint) => ipcRenderer.invoke('rescue:probe', hint),
  launchUsbOtgControl: (options) => ipcRenderer.invoke('rescue:launch-otg', options),
  stopUsbOtgControl: () => ipcRenderer.invoke('rescue:stop-otg'),
  remoteUnlockAdbDevice: (payload) => ipcRenderer.invoke('rescue:unlock', payload),
  pickRescueFolder: () => ipcRenderer.invoke('rescue:pick-folder'),
  startEmergencyBackup: (payload) => ipcRenderer.invoke('rescue:start-backup', payload),
  cancelEmergencyBackup: () => ipcRenderer.invoke('rescue:cancel-backup'),
  onRescueBackupProgress: (callback) => {
    const fn = (_e, val) => callback(val);
    ipcRenderer.on('rescue:backup-progress', fn);
    return () => ipcRenderer.removeListener('rescue:backup-progress', fn);
  },

  // Windows UAC Elevation APIs
  checkAdmin: () => ipcRenderer.invoke('app:check-admin'),
  relaunchAsAdmin: () => ipcRenderer.invoke('app:relaunch-admin'),

  // GitHub Releases OTA Update APIs
  getAppBuildInfo: () => ipcRenderer.invoke('app:get-build-info'),
  checkForUpdates: () => ipcRenderer.invoke('app:check-updates'),
  getReleaseHistory: (force = false) => ipcRenderer.invoke('app:get-release-history', Boolean(force)),
  downloadUpdate: (payload) => ipcRenderer.invoke('app:download-update', payload),
  installUpdate: (payload) => ipcRenderer.invoke('app:install-update', payload),
  onUpdateDownloadProgress: (callback) => ipcRenderer.on('update:download-progress', (_e, v) => callback(v)),
  onUpdateDownloaded: (callback) => ipcRenderer.on('update:downloaded', (_e, v) => callback(v)),
  removeUpdateListeners: () => {
    ipcRenderer.removeAllListeners('update:download-progress');
    ipcRenderer.removeAllListeners('update:downloaded');
  }
});
