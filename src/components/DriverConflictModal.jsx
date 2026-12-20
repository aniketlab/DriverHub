import React from 'react';
import {
  Wrench,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  RefreshCw,
  Loader2,
  Trash2,
  ExternalLink
} from 'pulsoicon-react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { FluidDialog } from './FluidMotion';
import { AdaptiveButton } from './clear-glass';
import { haptic } from '../utils/soundEffects';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

function getSeverityMeta(severity) {
  if (severity === 'critical') {
    return {
      badge: 'Critical',
      cardCls: 'bg-rose-500/[0.07] dark:bg-rose-500/[0.09] border-rose-500/25',
      pillCls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25',
      btnCls: 'bg-rose-600 hover:bg-rose-700 text-white'
    };
  }
  if (severity === 'warning') {
    return {
      badge: 'Conflict / Clutter',
      cardCls: 'bg-amber-500/[0.06] dark:bg-amber-500/[0.08] border-amber-500/25',
      pillCls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25',
      btnCls: 'bg-amber-600 hover:bg-amber-700 text-white'
    };
  }
  return {
    badge: 'Cleanup',
    cardCls: 'bg-black/[0.025] dark:bg-white/[0.03] border-black/[0.08] dark:border-white/[0.08]',
    pillCls: 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-[#d4d4d8] border-black/[0.08] dark:border-white/[0.1]',
    btnCls: 'bg-emerald-600 hover:bg-emerald-700 text-white'
  };
}

export function DriverConflictModal({
  isOpen,
  onOpenChange,
  report,
  isScanning,
  resolvingId,
  onRescan,
  onResolveIssue
}) {
  const issues = report?.issues || [];
  const summary = report?.summary || { total: 0, critical: 0, warning: 0, info: 0, healthy: true };
  const hasPortIssue = issues.some((i) => i.category === 'port');
  const hasPnpIssue = issues.some((i) => i.category === 'pnp');
  const hasStoreIssue = issues.some((i) => i.category === 'driverstore');
  const hasGhostIssue = issues.some((i) => i.category === 'ghost');

  const statusChips = [
    { label: 'ADB Port 5037', bad: hasPortIssue, okText: 'Clean', badText: 'Conflict' },
    { label: 'USB PnP Errors', bad: hasPnpIssue, okText: 'Healthy', badText: 'Error Found' },
    { label: 'DriverStore INFs', bad: hasStoreIssue, okText: 'Unique', badText: 'Duplicates' },
    { label: 'Stale COM Nodes', bad: hasGhostIssue, okText: 'Clean', badText: 'Prunable' }
  ];

  return (
    <FluidDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width={600}
      title="Driver Conflict Resolver"
      subtitle="Diagnoses ADB port 5037 locks, broken Windows USB bindings, duplicate OEM INFs, and phantom nodes"
      startContent={
        <div
          className={cn(
            'w-9 h-9 rounded-xl border flex items-center justify-center shrink-0',
            summary.critical > 0
              ? 'bg-rose-500/12 border-rose-500/25 text-rose-600 dark:text-rose-400'
              : issues.length > 0
                ? 'bg-amber-500/12 border-amber-500/25 text-amber-600 dark:text-amber-400'
                : 'bg-emerald-500/12 border-emerald-500/25 text-emerald-600 dark:text-emerald-400'
          )}
        >
          <Wrench className="w-4 h-4 stroke-[1.8]" />
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => {
              haptic.tick();
              window.electronAPI?.openDeviceManager?.();
            }}
            className="h-8 px-2.5 rounded-lg bg-black/[0.04] hover:bg-black/[0.08] dark:bg-white/[0.05] dark:hover:bg-white/[0.1] border border-black/[0.07] dark:border-white/[0.08] text-[11.5px] font-medium text-neutral-600 dark:text-[#a1a1a6] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 stroke-[1.75]" />
            <span>Device Manager</span>
          </button>

          <div className="flex items-center gap-2">
            <AdaptiveButton
              variant="secondary"
              size="sm"
              disabled={isScanning || Boolean(resolvingId)}
              onClick={() => {
                haptic.tick();
                onRescan?.();
              }}
              icon={<RefreshCw className={cn('w-3.5 h-3.5 stroke-[1.75]', isScanning && 'animate-spin')} />}
              label={isScanning ? 'Scanning...' : 'Re-scan'}
              className="h-8 px-3 rounded-lg text-xs"
            />
            <AdaptiveButton
              variant="primary"
              size="sm"
              onClick={() => onOpenChange?.(false)}
              label="Done"
              className="h-8 px-3.5 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
            />
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5">
        {/* 4-Check Diagnostic Overview Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {statusChips.map((chip) => (
            <div
              key={chip.label}
              className="rounded-xl px-3 py-2 border border-black/[0.07] dark:border-white/[0.08] bg-black/[0.025] dark:bg-white/[0.03]"
            >
              <div className="text-[10.5px] text-neutral-500 dark:text-[#85858b] truncate">
                {chip.label}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold">
                <span
                  className={cn(
                    'w-1.5 h-1.5 rounded-full shrink-0',
                    isScanning
                      ? 'bg-neutral-400 animate-pulse'
                      : chip.bad
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  )}
                />
                <span className={cn(
                  isScanning
                    ? 'text-neutral-500 dark:text-[#a1a1a6]'
                    : chip.bad
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-400'
                )}>
                  {isScanning ? 'Checking' : chip.bad ? chip.badText : chip.okText}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Scanning Skeleton vs Results */}
        {isScanning && !report ? (
          <div className="rounded-2xl border border-black/[0.07] dark:border-white/[0.08] py-10 px-4 flex flex-col items-center justify-center text-center gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-600 dark:text-emerald-400" />
            <div className="text-xs font-medium text-neutral-800 dark:text-[#ededed]">
              Inspecting Windows PnP tree, TCP 5037 &amp; DriverStore...
            </div>
            <div className="text-[11px] text-neutral-500 dark:text-[#85858b]">
              Non-destructive diagnostic pass
            </div>
          </div>
        ) : issues.length === 0 ? (
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08] py-8 px-5 flex flex-col items-center text-center gap-2">
            <div className="w-10 h-10 rounded-full bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-5 h-5 stroke-[1.8]" />
            </div>
            <div className="text-sm font-semibold text-neutral-900 dark:text-[#ededed]">
              No driver or ADB port conflicts detected
            </div>
            <p className="text-xs text-neutral-600 dark:text-[#a1a1a6] max-w-md leading-relaxed">
              Port 5037 is clear, no plugged Android interfaces show Windows Device Manager error codes, and no duplicate INF packages are colliding.
            </p>
            {report?.expectedAdb && (
              <div className="mt-1 px-2.5 py-1 rounded-md bg-black/[0.04] dark:bg-white/[0.05] text-[10.5px] font-mono text-neutral-500 dark:text-[#85858b] max-w-full truncate">
                Active ADB: {report.expectedAdb}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {issues.map((issue) => {
              const meta = getSeverityMeta(issue.severity);
              const isBusy = resolvingId === issue.id;
              return (
                <div
                  key={issue.id}
                  className={cn(
                    'rounded-xl border p-3.5 flex flex-col gap-2.5 transition-colors',
                    meta.cardCls
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-0.5 shrink-0">
                        {issue.severity === 'critical' ? (
                          <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                        ) : issue.category === 'ghost' ? (
                          <Trash2 className="w-4 h-4 text-neutral-500 dark:text-[#a1a1a6]" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                            {issue.title}
                          </span>
                          <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded border', meta.pillCls)}>
                            {meta.badge}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-neutral-600 dark:text-[#a1a1a6] mt-1 leading-relaxed break-words">
                          {issue.detail}
                        </p>
                      </div>
                    </div>

                    {issue.fixAction && (
                      <button
                        type="button"
                        disabled={Boolean(resolvingId) || isScanning}
                        onClick={() => {
                          haptic.tick();
                          onResolveIssue?.(issue);
                        }}
                        className={cn(
                          'shrink-0 h-8 px-3 rounded-lg text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]',
                          meta.btnCls
                        )}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wrench className="w-3.5 h-3.5 stroke-[1.75]" />
                        )}
                        <span>{isBusy ? 'Fixing...' : issue.fixAction.label}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </FluidDialog>
  );
}
