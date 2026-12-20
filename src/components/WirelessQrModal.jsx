import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  QrCode,
  Wifi,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertTriangle
} from 'pulsoicon-react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { FluidDialog } from './FluidMotion';
import { AdaptiveButton, AdaptiveTabs } from './clear-glass';
import { haptic } from '../utils/soundEffects';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function WirelessQrModal({
  isOpen,
  onOpenChange,
  onConnected,
  onNotifyToast,
  addLog,
  toastPrefix = 'mirror'
}) {
  const [mode, setMode] = useState('qr'); // 'qr' | 'code'
  const [qrState, setQrState] = useState({
    loading: false,
    sessionId: null,
    qrDataUrl: null,
    mdnsAvailable: true,
    status: 'idle', // 'idle' | 'listening' | 'pairing' | 'connecting' | 'paired_need_connect' | 'connected' | 'expired' | 'error'
    message: '',
    pairedIp: ''
  });

  // 6-digit pairing fallback fields + optional post-pair connect target
  const [pairTarget, setPairTarget] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [connectTarget, setConnectTarget] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeFeedback, setCodeFeedback] = useState(null); // { type: 'error' | 'info' | 'success', text }
  const [manualFinishTarget, setManualFinishTarget] = useState('');
  const [manualFinishBusy, setManualFinishBusy] = useState(false);

  const sessionIdRef = useRef(null);
  useEffect(() => {
    sessionIdRef.current = qrState.sessionId;
  }, [qrState.sessionId]);

  const stopQrWatcher = useCallback(() => {
    window.electronAPI?.stopWirelessQrPairing?.().catch?.(() => {});
  }, []);

  const startQrSession = useCallback(async () => {
    setQrState((prev) => ({
      ...prev,
      loading: true,
      status: 'listening',
      message: 'Starting mDNS listener & QR session...',
      pairedIp: ''
    }));
    try {
      const res = await window.electronAPI?.startWirelessQrPairing?.();
      if (!res?.success || !res?.qrDataUrl) {
        setQrState({
          loading: false,
          sessionId: null,
          qrDataUrl: null,
          mdnsAvailable: false,
          status: 'error',
          message: 'Could not initialize Wireless QR pairing. Try 6-Digit Code mode.',
          pairedIp: ''
        });
        return;
      }
      setQrState({
        loading: false,
        sessionId: res.sessionId,
        qrDataUrl: res.qrDataUrl,
        mdnsAvailable: Boolean(res.mdnsAvailable),
        status: 'listening',
        message: res.mdnsAvailable
          ? 'Waiting for phone camera scan via Wi-Fi mDNS...'
          : 'mDNS check warned unavailable — if scan does not trigger, use 6-Digit Code tab.',
        pairedIp: ''
      });
    } catch (err) {
      setQrState({
        loading: false,
        sessionId: null,
        qrDataUrl: null,
        mdnsAvailable: false,
        status: 'error',
        message: err?.message || 'Could not start QR pairing session.',
        pairedIp: ''
      });
    }
  }, []);

  // Listen to live mDNS / pairing events while open
  useEffect(() => {
    if (!isOpen) return undefined;
    const api = window.electronAPI;
    const unsub = api?.onWirelessPairingEvent?.((evt) => {
      if (!evt) return;
      if (evt.sessionId && sessionIdRef.current && evt.sessionId !== sessionIdRef.current) {
        return;
      }

      if (evt.status === 'connected') {
        haptic.success();
        setQrState((prev) => ({
          ...prev,
          status: 'connected',
          message: evt.message || `Connected to ${evt.target}`
        }));
        addLog?.('success', `Wireless QR paired & connected (${evt.target}).`);
        onNotifyToast?.({
          uniqueID: `${toastPrefix}-wifi-qr-ok`,
          type: 'success',
          body: `Wireless Wi-Fi connected (${evt.target})`
        });
        void onConnected?.(evt);
        setTimeout(() => {
          onOpenChange?.(false);
        }, 600);
        return;
      }

      if (evt.status === 'paired_need_connect') {
        setQrState((prev) => ({
          ...prev,
          status: 'paired_need_connect',
          pairedIp: evt.ip || '',
          message: evt.message || 'Paired! Enter Wireless Debugging IP:Port to finish connecting.'
        }));
        if (evt.ip) {
          setManualFinishTarget(`${evt.ip}:`);
        }
        return;
      }

      setQrState((prev) => ({
        ...prev,
        status: evt.status || prev.status,
        message: evt.message || prev.message
      }));
    });

    return () => {
      unsub?.();
    };
  }, [isOpen, onConnected, onNotifyToast, addLog, toastPrefix, onOpenChange]);

  // Start/stop QR watcher automatically with modal open + mode === 'qr'
  useEffect(() => {
    if (!isOpen) {
      stopQrWatcher();
      return undefined;
    }
    if (mode === 'qr') {
      const t = setTimeout(() => {
        void startQrSession();
      }, 0);
      return () => {
        clearTimeout(t);
        stopQrWatcher();
      };
    }
    stopQrWatcher();
    return undefined;
  }, [isOpen, mode, startQrSession, stopQrWatcher]);

  const handleDialogOpenChange = useCallback((nextOpen) => {
    if (!nextOpen) {
      stopQrWatcher();
      setCodeFeedback(null);
    }
    onOpenChange?.(nextOpen);
  }, [stopQrWatcher, onOpenChange]);

  const handleFinishManualConnect = async () => {
    const clean = manualFinishTarget.trim();
    if (!clean || manualFinishBusy) return;
    haptic.tick();
    setManualFinishBusy(true);
    try {
      const res = await window.electronAPI?.connectWirelessMirror?.(clean);
      if (res?.success) {
        haptic.success();
        addLog?.('success', `Connected to Wireless ADB (${res.target}).`);
        onNotifyToast?.({
          uniqueID: `${toastPrefix}-wifi-qr-ok`,
          type: 'success',
          body: `Wireless Wi-Fi connected (${res.target})`
        });
        await onConnected?.(res);
        handleDialogOpenChange(false);
      } else {
        setQrState((prev) => ({
          ...prev,
          message: res?.error || 'Could not reach that IP:Port. Double check Wireless Debugging screen.'
        }));
      }
    } finally {
      setManualFinishBusy(false);
    }
  };

  const handlePairWithCode = async () => {
    if (codeBusy) return;
    haptic.tick();
    setCodeBusy(true);
    setCodeFeedback(null);
    try {
      const res = await window.electronAPI?.pairWirelessWithCode?.({
        pairTarget: pairTarget.trim(),
        pairingCode: pairingCode.trim(),
        connectTarget: connectTarget.trim()
      });
      if (res?.success && res?.stage === 'connected') {
        haptic.success();
        addLog?.('success', `Wireless ADB paired & connected (${res.target}).`);
        onNotifyToast?.({
          uniqueID: `${toastPrefix}-wifi-code-ok`,
          type: 'success',
          body: `Wireless Wi-Fi connected (${res.target})`
        });
        await onConnected?.(res);
        handleDialogOpenChange(false);
      } else if (res?.success && res?.stage === 'paired_need_connect') {
        haptic.tick();
        if (res.ip && !connectTarget.trim()) {
          setConnectTarget(`${res.ip}:`);
        }
        setCodeFeedback({
          type: 'info',
          text: res.message || 'Paired! Enter the Connect IP:Port shown on phone above and click Connect.'
        });
      } else {
        setCodeFeedback({
          type: 'error',
          text: res?.error || 'Could not pair with that IP:Port and code.'
        });
      }
    } catch (err) {
      setCodeFeedback({
        type: 'error',
        text: err?.message || 'Wireless pairing failed.'
      });
    } finally {
      setCodeBusy(false);
    }
  };

  return (
    <FluidDialog
      isOpen={isOpen}
      onOpenChange={handleDialogOpenChange}
      width={460}
      title="Wireless Pairing (No USB Cable)"
      subtitle="Android 11+ Wireless Debugging via QR scan or 6-digit pairing code"
      startContent={
        <div className="w-9 h-9 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
          <QrCode className="w-4 h-4 stroke-[1.8]" />
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-neutral-500 dark:text-[#85858b] truncate">
            Keep phone &amp; PC on the same Wi-Fi network
          </span>
          <AdaptiveButton
            variant="secondary"
            size="sm"
            onClick={() => handleDialogOpenChange(false)}
            label="Close"
            className="h-8 px-3.5 rounded-lg text-xs"
          />
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex justify-center">
          <AdaptiveTabs
            ariaLabel="Wireless pairing method"
            size="sm"
            value={mode}
            onChange={(val) => {
              if (val !== mode) haptic.tab();
              setMode(val);
            }}
            options={[
              { value: 'qr', label: 'Scan QR Code' },
              { value: 'code', label: '6-Digit Code' }
            ]}
          />
        </div>

        {mode === 'qr' ? (
          <div className="flex flex-col items-center gap-3.5">
            {/* Pure white quiet-zone container guarantees fast Android camera QR detection in dark mode */}
            <div className="relative p-3.5 rounded-2xl bg-white border border-black/[0.08] shadow-sm w-[224px] h-[224px] flex items-center justify-center">
              {qrState.loading ? (
                <div className="flex flex-col items-center gap-2 text-neutral-500">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
                  <span className="text-[11px]">Generating QR...</span>
                </div>
              ) : qrState.qrDataUrl ? (
                <img
                  src={qrState.qrDataUrl}
                  alt="Android Wireless Debugging QR code"
                  className={cn(
                    'w-full h-full object-contain rounded-lg transition-opacity duration-200',
                    (qrState.status === 'expired' || qrState.status === 'error') && 'opacity-30'
                  )}
                />
              ) : (
                <span className="text-xs text-neutral-500 text-center">QR unavailable</span>
              )}

              {(qrState.status === 'expired' || qrState.status === 'error') && !qrState.loading && (
                <button
                  type="button"
                  onClick={() => {
                    haptic.tick();
                    void startQrSession();
                  }}
                  className="absolute inset-x-6 bottom-4 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 shadow cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Regenerate QR</span>
                </button>
              )}
            </div>

            {/* Live mDNS / Handshake status banner */}
            <div
              className={cn(
                'w-full rounded-xl px-3 py-2.5 border text-xs flex items-center gap-2.5',
                qrState.status === 'connected'
                  ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : qrState.status === 'error' || qrState.status === 'expired'
                    ? 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
                    : qrState.status === 'paired_need_connect'
                      ? 'bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-300'
                      : 'bg-black/[0.03] dark:bg-white/[0.04] border-black/[0.07] dark:border-white/[0.08] text-neutral-700 dark:text-[#d4d4d8]'
              )}
            >
              {qrState.status === 'connected' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : qrState.status === 'pairing' || qrState.status === 'connecting' ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin text-emerald-600 dark:text-emerald-400" />
              ) : qrState.status === 'error' || qrState.status === 'expired' ? (
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              ) : (
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              )}
              <span className="min-w-0 leading-snug">{qrState.message}</span>
            </div>

            {qrState.status === 'paired_need_connect' && (
              <div className="w-full flex items-center gap-2">
                <input
                  type="text"
                  value={manualFinishTarget}
                  onChange={(e) => setManualFinishTarget(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleFinishManualConnect();
                    }
                  }}
                  placeholder="IP:Port from Wireless Debugging (e.g. 192.168.1.42:41235)"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.1] dark:border-white/[0.1] text-xs font-mono text-neutral-900 dark:text-[#ededed] focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  disabled={manualFinishBusy || !manualFinishTarget.trim()}
                  onClick={() => { void handleFinishManualConnect(); }}
                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer disabled:opacity-45 shrink-0"
                >
                  {manualFinishBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Connect'}
                </button>
              </div>
            )}

            {/* Clear phone instructions */}
            <div className="w-full rounded-xl bg-black/[0.025] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.07] p-3 text-[11.5px] text-neutral-600 dark:text-[#a1a1a6] flex flex-col gap-1.5">
              <div className="font-semibold text-neutral-800 dark:text-[#ededed] flex items-center justify-between">
                <span>On your phone (Android 11+)</span>
                {qrState.status === 'listening' && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      void startQrSession();
                    }}
                    className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>New QR</span>
                  </button>
                )}
              </div>
              <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                <li>Open <strong className="font-medium text-neutral-800 dark:text-[#d4d4d8]">Settings → Developer options → Wireless debugging</strong></li>
                <li>Tap <strong className="font-medium text-neutral-800 dark:text-[#d4d4d8]">Pair device with QR code</strong> and scan above</li>
              </ol>
              <p className="text-[10.5px] text-neutral-500 dark:text-[#85858b] pt-0.5">
                If Windows Firewall or router blocks mDNS auto-discovery, switch to the <strong className="font-medium">6-Digit Code</strong> tab.
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="rounded-xl bg-black/[0.025] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.07] p-3 text-[11.5px] text-neutral-600 dark:text-[#a1a1a6] leading-relaxed">
              On phone open <strong className="font-medium text-neutral-800 dark:text-[#ededed]">Wireless debugging → Pair device with pairing code</strong> and enter the values shown in that popup.
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-medium text-neutral-700 dark:text-[#d4d4d8]">
                IP address &amp; pairing port
              </label>
              <input
                type="text"
                value={pairTarget}
                onChange={(e) => setPairTarget(e.target.value)}
                placeholder="192.168.1.42:37891"
                className="h-9 px-3 rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.1] dark:border-white/[0.1] text-xs font-mono text-neutral-900 dark:text-[#ededed] focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-medium text-neutral-700 dark:text-[#d4d4d8]">
                  6-digit pairing code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={pairingCode}
                  onChange={(e) => setPairingCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="482910"
                  className="h-9 px-3 rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.1] dark:border-white/[0.1] text-xs font-mono tracking-widest text-neutral-900 dark:text-[#ededed] focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-medium text-neutral-700 dark:text-[#d4d4d8]">
                  Connect port (optional)
                </label>
                <input
                  type="text"
                  value={connectTarget}
                  onChange={(e) => setConnectTarget(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handlePairWithCode();
                    }
                  }}
                  placeholder="Auto via mDNS or 41235"
                  className="h-9 px-3 rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.1] dark:border-white/[0.1] text-xs font-mono text-neutral-900 dark:text-[#ededed] focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {codeFeedback && (
              <div
                className={cn(
                  'rounded-xl px-3 py-2 border text-[11.5px] leading-snug',
                  codeFeedback.type === 'error'
                    ? 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
                    : 'bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-300'
                )}
              >
                {codeFeedback.text}
              </div>
            )}

            <button
              type="button"
              disabled={codeBusy || !pairTarget.trim() || pairingCode.length !== 6}
              onClick={() => { void handlePairWithCode(); }}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors mt-1"
            >
              {codeBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wifi className="w-4 h-4 stroke-[1.75]" />
              )}
              <span>{codeBusy ? 'Pairing & Connecting...' : 'Pair & Connect Wirelessly'}</span>
            </button>
          </div>
        )}
      </div>
    </FluidDialog>
  );
}
