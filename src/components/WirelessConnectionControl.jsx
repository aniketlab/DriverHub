import React, { useState } from 'react';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  Loader2,
  QrCode
} from 'pulsoicon-react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CleanTooltip } from './CleanTooltip';
import { AdaptiveTabs } from './clear-glass';
import { WirelessQrModal } from './WirelessQrModal';
import { haptic } from '../utils/soundEffects';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

function formatWifiSubtitle(wifiSerial, activeWifiIp) {
  if (wifiSerial) {
    if (wifiSerial.includes(':')) return wifiSerial;
    if (wifiSerial.includes('._adb-tls-')) {
      return activeWifiIp ? `${activeWifiIp} (TLS)` : 'Wi-Fi TLS';
    }
    return `${wifiSerial}:5555`;
  }
  return activeWifiIp ? `${activeWifiIp}:5555` : 'Connected';
}

export function WirelessConnectionControl({
  hasUsbTransport,
  hasWifiTransport,
  activeTransport,
  activeWifiIp,
  wifiSerial,
  savedWireless,
  disableEnable = false,
  disableSessionChange = false,
  isActive = true,
  transportAriaLabel = 'Connection transport',
  featureLabel = 'Wireless Wi-Fi',
  toastPrefix = 'mirror',
  onRefreshStatus,
  onNotifyToast,
  addLog,
  className = ''
}) {
  const [isWirelessBusy, setIsWirelessBusy] = useState(false);
  const [showManualIp, setShowManualIp] = useState(false);
  const [manualIpInput, setManualIpInput] = useState('');
  const [qrModalOpen, setQrModalOpen] = useState(false);

  const visibleQrModalOpen = Boolean(isActive && qrModalOpen);
  const visibleManualIp = Boolean(isActive && showManualIp);

  const handleEnableWireless = async () => {
    if (isWirelessBusy || disableSessionChange) return;
    haptic.tick();
    setIsWirelessBusy(true);
    try {
      const res = await window.electronAPI?.enableWirelessMirror?.();
      await onRefreshStatus?.();
      if (res?.success) {
        const endpoint = res.target || `${res.ip}:${res.port || 5555}`;
        const msg = res.restartedMirror
          ? `${featureLabel} switched to Wi-Fi (${endpoint}) — safe to unplug USB`
          : `Wireless Wi-Fi ready (${endpoint}) — safe to unplug USB cable`;
        addLog?.('success', msg);
        onNotifyToast?.({ uniqueID: `${toastPrefix}-wifi-on`, type: 'success', body: msg });
      } else {
        onNotifyToast?.({
          uniqueID: `${toastPrefix}-wifi-err`,
          type: 'warning',
          body: res?.error || `Could not enable ${featureLabel}.`
        });
      }
    } catch (err) {
      onNotifyToast?.({
        uniqueID: `${toastPrefix}-wifi-err`,
        type: 'warning',
        body: err?.message || 'Wireless setup failed.'
      });
    } finally {
      setIsWirelessBusy(false);
    }
  };

  const handleConnectWireless = async (targetOverride = null) => {
    if (isWirelessBusy || disableSessionChange) return;
    haptic.tick();
    setIsWirelessBusy(true);
    try {
      const target = typeof targetOverride === 'string' && targetOverride.trim()
        ? targetOverride.trim()
        : manualIpInput.trim();
      const res = await window.electronAPI?.connectWirelessMirror?.(target || null);
      await onRefreshStatus?.();
      if (res?.success) {
        setShowManualIp(false);
        setManualIpInput('');
        addLog?.('success', `Connected to Wireless Wi-Fi ADB (${res.target}).`);
        onNotifyToast?.({
          uniqueID: `${toastPrefix}-wifi-on`,
          type: 'success',
          body: `Wireless Wi-Fi connected (${res.target})`
        });
      } else {
        onNotifyToast?.({
          uniqueID: `${toastPrefix}-wifi-err`,
          type: 'warning',
          body: res?.error || 'Could not connect to wireless phone IP.'
        });
      }
    } catch (err) {
      onNotifyToast?.({
        uniqueID: `${toastPrefix}-wifi-err`,
        type: 'warning',
        body: err?.message || 'Wireless connection failed.'
      });
    } finally {
      setIsWirelessBusy(false);
    }
  };

  const handleDisconnectWireless = async () => {
    if (isWirelessBusy || disableSessionChange) return;
    haptic.tick();
    setIsWirelessBusy(true);
    try {
      const res = await window.electronAPI?.disconnectWirelessMirror?.();
      await onRefreshStatus?.();
      if (res?.success) {
        addLog?.('info', 'Disconnected Wireless Wi-Fi ADB.');
        onNotifyToast?.({
          uniqueID: `${toastPrefix}-wifi-off`,
          type: 'info',
          body: 'Wireless Wi-Fi ADB disconnected'
        });
      } else if (res?.error) {
        onNotifyToast?.({ uniqueID: `${toastPrefix}-wifi-err`, type: 'warning', body: res.error });
      }
    } catch (err) {
      onNotifyToast?.({
        uniqueID: `${toastPrefix}-wifi-err`,
        type: 'warning',
        body: err?.message || 'Could not disconnect Wi-Fi ADB.'
      });
    } finally {
      setIsWirelessBusy(false);
    }
  };

  const handleSwitchTransport = async (mode) => {
    if (isWirelessBusy || disableSessionChange || !mode) return;
    haptic.tick();
    setIsWirelessBusy(true);
    try {
      const res = await window.electronAPI?.setMirrorTransport?.(mode);
      await onRefreshStatus?.();
      if (res?.success) {
        addLog?.('info', `Transport switched to ${mode === 'wifi' ? 'Wi-Fi' : 'USB'}.`);
      } else if (res?.error) {
        onNotifyToast?.({ uniqueID: `${toastPrefix}-wifi-err`, type: 'warning', body: res.error });
      }
    } catch (err) {
      onNotifyToast?.({
        uniqueID: `${toastPrefix}-wifi-err`,
        type: 'warning',
        body: err?.message || 'Could not switch transport.'
      });
    } finally {
      setIsWirelessBusy(false);
    }
  };

  return (
    <>
      <div className={cn('pb-3.5 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-col gap-2.5 overflow-visible', className)}>
        <div className="flex items-center justify-between gap-2.5 overflow-visible">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-neutral-800 dark:text-[#ededed]">
              Connection
            </div>
            <div className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-0.5 truncate">
              {hasUsbTransport && hasWifiTransport
                ? (activeTransport === 'wifi'
                  ? `Wi-Fi · ${activeWifiIp || 'Ready'} · Safe to unplug USB`
                  : `USB cable · Wi-Fi ${activeWifiIp || ''} ready`.trim())
                : hasWifiTransport
                  ? `Wi-Fi · ${formatWifiSubtitle(wifiSerial, activeWifiIp)}`
                  : hasUsbTransport
                    ? 'USB cable connected'
                    : savedWireless?.ip
                      ? `Last phone · ${savedWireless.target || savedWireless.ip}`
                      : 'Plug USB, scan QR, or enter IP'}
            </div>
          </div>

          {hasUsbTransport && !hasWifiTransport && (
            <div className="shrink-0 flex items-center gap-1.5">
              <button
                type="button"
                disabled={isWirelessBusy || disableEnable || disableSessionChange}
                onClick={() => { void handleEnableWireless(); }}
                className="h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-800 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]"
              >
                {isWirelessBusy
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-500 dark:text-[#a1a1a6]" />
                  : <Wifi className="w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#a1a1a6]" />}
                <span>Go Wireless</span>
              </button>
              <CleanTooltip content="Pair Android 11+ via QR Code" placement="above">
                <button
                  type="button"
                  aria-label="Wireless QR pairing"
                  disabled={isWirelessBusy || disableSessionChange}
                  onClick={() => {
                    haptic.tick();
                    setQrModalOpen(true);
                  }}
                  className="w-7 h-7 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6] inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.97]"
                >
                  <QrCode className="w-3.5 h-3.5 stroke-[1.75]" />
                </button>
              </CleanTooltip>
            </div>
          )}

          {hasUsbTransport && hasWifiTransport && (
            <div className="shrink-0 flex items-center gap-1.5 overflow-visible">
              <div className={cn((isWirelessBusy || disableSessionChange) && 'opacity-50 pointer-events-none')}>
                <AdaptiveTabs
                  ariaLabel={transportAriaLabel}
                  value={activeTransport === 'wifi' ? 'wifi' : 'usb'}
                  onChange={(val) => { void handleSwitchTransport(val); }}
                  size="sm"
                  options={[
                    { value: 'usb', label: 'USB' },
                    { value: 'wifi', label: 'Wi-Fi' }
                  ]}
                />
              </div>
              <CleanTooltip content="Disconnect Wi-Fi ADB" placement="above">
                <button
                  type="button"
                  aria-label="Disconnect Wi-Fi ADB"
                  disabled={isWirelessBusy || disableSessionChange}
                  onClick={() => { void handleDisconnectWireless(); }}
                  className="w-7 h-7 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6] inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.97]"
                >
                  {isWirelessBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <WifiOff className="w-3.5 h-3.5 stroke-[1.75]" />}
                </button>
              </CleanTooltip>
            </div>
          )}

          {!hasUsbTransport && hasWifiTransport && (
            <button
              type="button"
              disabled={isWirelessBusy || disableSessionChange}
              onClick={() => { void handleDisconnectWireless(); }}
              className="shrink-0 h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-800 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.98]"
            >
              {isWirelessBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <WifiOff className="w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#a1a1a6]" />}
              <span>Disconnect</span>
            </button>
          )}

          {!hasUsbTransport && !hasWifiTransport && (
            <div className="shrink-0 flex items-center gap-1.5">
              <button
                type="button"
                disabled={isWirelessBusy}
                onClick={() => {
                  haptic.tick();
                  setQrModalOpen(true);
                }}
                className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.98]"
              >
                <QrCode className="w-3.5 h-3.5 stroke-[1.75]" />
                <span>QR Pair</span>
              </button>
              {savedWireless?.ip && (
                <CleanTooltip content={`Reconnect to ${savedWireless.target || savedWireless.ip}`} placement="above">
                  <button
                    type="button"
                    aria-label="Reconnect saved Wi-Fi phone"
                    disabled={isWirelessBusy}
                    onClick={() => { void handleConnectWireless(savedWireless.target || savedWireless.ip); }}
                    className="w-7 h-7 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-neutral-800 dark:text-[#ededed] inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.98]"
                  >
                    {isWirelessBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#a1a1a6]" />}
                  </button>
                </CleanTooltip>
              )}
              <button
                type="button"
                disabled={isWirelessBusy}
                onClick={() => setShowManualIp((v) => !v)}
                className="h-7 px-2 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-700 dark:text-[#d4d4d8] cursor-pointer transition-colors"
              >
                {visibleManualIp ? 'Hide' : 'IP'}
              </button>
            </div>
          )}
        </div>

        {!hasUsbTransport && !hasWifiTransport && visibleManualIp && (
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={manualIpInput}
              onChange={(e) => setManualIpInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && manualIpInput.trim()) {
                  e.preventDefault();
                  void handleConnectWireless(manualIpInput);
                }
              }}
              placeholder="192.168.1.45 or ip:port"
              className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#f4f4f5] dark:bg-[#121214] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-neutral-900 dark:text-[#ededed] placeholder:text-neutral-400 focus:outline-none focus:border-emerald-500/50"
            />
            <button
              type="button"
              disabled={isWirelessBusy || !manualIpInput.trim()}
              onClick={() => { void handleConnectWireless(manualIpInput); }}
              className="shrink-0 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 transition-colors"
            >
              {isWirelessBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <span>Connect</span>}
            </button>
          </div>
        )}
      </div>

      <WirelessQrModal
        isOpen={visibleQrModalOpen}
        onOpenChange={setQrModalOpen}
        onConnected={onRefreshStatus}
        onNotifyToast={onNotifyToast}
        addLog={addLog}
        toastPrefix={toastPrefix}
      />
    </>
  );
}
