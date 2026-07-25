"use client";

import { useCallback, useEffect, useState } from "react";
import { Cloud, CloudOff, HardDrive, LoaderCircle, RefreshCw } from "lucide-react";

export interface DataSourceStatus {
  preferredMode: "auto" | "offline" | "supabase";
  activeSource: "offline" | "supabase";
  supabaseConfigured: boolean;
  supabaseReachable: boolean | null;
  envOfflineForced: boolean;
  canSwitchToSupabase: boolean;
  canSwitchToOffline: boolean;
  localStorageWritable: boolean;
  lastSyncedAt: string | null;
  lastSyncDirection: "pull" | "push" | null;
  lastSyncError: string | null;
}

async function requestDataSource<T>(body?: unknown): Promise<T> {
  const response = await fetch("/api/data-source", {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? "Yêu cầu thất bại");
  return payload as T;
}

function formatSyncedAt(value: string | null) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return value;
  }
}

interface Props {
  onChanged?: () => void | Promise<void>;
  onNotice?: (type: "ok" | "error", text: string) => void;
}

export function DataSourceBadge({ onChanged, onNotice }: Props) {
  const [status, setStatus] = useState<DataSourceStatus | null>(null);
  const [busy, setBusy] = useState<"switch-offline" | "switch-supabase" | "sync" | null>(null);
  const [open, setOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStatus(await requestDataSource<DataSourceStatus>());
    } catch {
      // Keep last known status if probe fails.
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(() => void refresh(), 20_000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [refresh]);

  async function switchSource(source: "offline" | "supabase") {
    setBusy(source === "offline" ? "switch-offline" : "switch-supabase");
    try {
      const result = await requestDataSource<{
        status: DataSourceStatus;
        syncWarning?: string | null;
      }>({ action: "switch", source, sync: true });
      setStatus(result.status);
      setOpen(false);
      onNotice?.(
        result.syncWarning ? "error" : "ok",
        result.syncWarning ?? (source === "offline" ? "Offline" : "Supabase"),
      );
      await onChanged?.();
    } catch (error) {
      onNotice?.("error", error instanceof Error ? error.message : "Lỗi");
    } finally {
      setBusy(null);
    }
  }

  async function syncNow() {
    setBusy("sync");
    try {
      const result = await requestDataSource<{
        status: DataSourceStatus;
        sync: { direction: string };
      }>({ action: "sync", direction: "auto" });
      setStatus(result.status);
      onNotice?.("ok", result.sync.direction === "pull" ? "Pull OK" : "Push OK");
      await onChanged?.();
    } catch (error) {
      onNotice?.("error", error instanceof Error ? error.message : "Sync lỗi");
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  if (!status) {
    return (
      <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/50">
        <LoaderCircle size={13} className="animate-spin" /> …
      </div>
    );
  }

  const isOffline = status.activeSource === "offline";
  const reachable = status.supabaseReachable;
  const cloudOnly = !status.localStorageWritable;
  const badgeTone = isOffline
    ? "border-amber-400/30 bg-amber-500/15 text-amber-100"
    : reachable === false
      ? "border-rose-400/35 bg-rose-500/15 text-rose-100"
      : "border-emerald-400/30 bg-emerald-500/15 text-emerald-100";

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-semibold transition hover:brightness-110 ${badgeTone}`}
        title={isOffline ? "Offline" : reachable === false ? "Supabase · down" : "Supabase"}
      >
        {isOffline ? <HardDrive size={13} /> : reachable === false ? <CloudOff size={13} /> : <Cloud size={13} />}
        <span>{isOffline ? "Offline" : "Supabase"}</span>
        {!isOffline && reachable === false && <span className="opacity-70">↓</span>}
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="Đóng"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-48 rounded-xl border border-white/12 bg-[#120b24] p-2 shadow-2xl shadow-black/50">
            <div className="px-2 py-1.5 text-[11px] text-white/45">
              Sync {formatSyncedAt(status.lastSyncedAt)}
              {status.lastSyncDirection ? ` · ${status.lastSyncDirection}` : ""}
            </div>
            {cloudOnly && (
              <div className="mx-1 mb-1 rounded-md bg-white/5 px-2 py-1 text-[11px] text-white/45">Cloud only</div>
            )}
            {!cloudOnly && status.envOfflineForced && (
              <div className="mx-1 mb-1 rounded-md bg-amber-500/15 px-2 py-1 text-[11px] text-amber-100">ENV lock</div>
            )}
            {!status.supabaseConfigured && (
              <div className="mx-1 mb-1 rounded-md bg-white/5 px-2 py-1 text-[11px] text-white/45">No .env</div>
            )}
            {status.lastSyncError && (
              <div className="mx-1 mb-1 rounded-md bg-rose-500/15 px-2 py-1 text-[11px] text-rose-200 line-clamp-2">
                {status.lastSyncError}
              </div>
            )}

            {!cloudOnly && (
              <div className="grid gap-0.5">
                <button
                  type="button"
                  disabled={busy !== null || isOffline || !status.canSwitchToOffline}
                  onClick={() => void switchSource("offline")}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-white/80 hover:bg-white/8 disabled:opacity-35"
                >
                  {busy === "switch-offline" ? <LoaderCircle size={14} className="animate-spin" /> : <HardDrive size={14} />}
                  Offline
                </button>
                <button
                  type="button"
                  disabled={busy !== null || !isOffline || !status.canSwitchToSupabase}
                  onClick={() => void switchSource("supabase")}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-white/80 hover:bg-white/8 disabled:opacity-35"
                >
                  {busy === "switch-supabase" ? <LoaderCircle size={14} className="animate-spin" /> : <Cloud size={14} />}
                  Supabase
                </button>
                <button
                  type="button"
                  disabled={busy !== null || !status.supabaseConfigured}
                  onClick={() => void syncNow()}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-white/80 hover:bg-white/8 disabled:opacity-35"
                >
                  {busy === "sync" ? <LoaderCircle size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  Sync
                  <span className="ml-auto text-[10px] uppercase tracking-wider text-white/35">
                    {isOffline ? "↑" : "↓"}
                  </span>
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
