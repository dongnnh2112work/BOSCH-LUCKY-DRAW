import "server-only";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import path from "node:path";
import { isSupabaseConfigured } from "@/lib/supabase";

export type DataSourceMode = "auto" | "offline" | "supabase";
export type ActiveSource = "offline" | "supabase";
export type SyncDirection = "pull" | "push";

export interface DataSourcePreference {
  mode: DataSourceMode;
  lastSyncedAt: string | null;
  lastSyncDirection: SyncDirection | null;
  lastSyncError: string | null;
}

export interface DataSourceStatus {
  preferredMode: DataSourceMode;
  activeSource: ActiveSource;
  supabaseConfigured: boolean;
  supabaseReachable: boolean | null;
  envOfflineForced: boolean;
  canSwitchToSupabase: boolean;
  canSwitchToOffline: boolean;
  localStorageWritable: boolean;
  lastSyncedAt: string | null;
  lastSyncDirection: SyncDirection | null;
  lastSyncError: string | null;
}

const preferencePath = path.join(process.cwd(), "data", "data-source.json");

const defaultPreference: DataSourcePreference = {
  mode: "auto",
  lastSyncedAt: null,
  lastSyncDirection: null,
  lastSyncError: null,
};

let cachedPreference: DataSourcePreference | null = null;

export function isEnvOfflineForced() {
  return /^(1|true|yes)$/i.test(process.env.LUCKY_DRAW_OFFLINE ?? "");
}

/** Serverless (Vercel) chỉ có filesystem read-only → tắt offline store và backup file. */
export function isLocalStorageWritable() {
  return !process.env.VERCEL;
}

function readPreferenceFile(): DataSourcePreference {
  try {
    if (!existsSync(preferencePath)) return { ...defaultPreference };
    const parsed = JSON.parse(readFileSync(preferencePath, "utf8")) as Partial<DataSourcePreference>;
    const mode = parsed.mode;
    return {
      mode: mode === "offline" || mode === "supabase" || mode === "auto" ? mode : "auto",
      lastSyncedAt: typeof parsed.lastSyncedAt === "string" ? parsed.lastSyncedAt : null,
      lastSyncDirection:
        parsed.lastSyncDirection === "pull" || parsed.lastSyncDirection === "push"
          ? parsed.lastSyncDirection
          : null,
      lastSyncError: typeof parsed.lastSyncError === "string" ? parsed.lastSyncError : null,
    };
  } catch {
    return { ...defaultPreference };
  }
}

export function getDataSourcePreference(): DataSourcePreference {
  if (!cachedPreference) cachedPreference = readPreferenceFile();
  return cachedPreference;
}

export function setDataSourcePreference(
  updates: Partial<DataSourcePreference>,
): DataSourcePreference {
  const next: DataSourcePreference = {
    ...getDataSourcePreference(),
    ...updates,
  };
  cachedPreference = next;
  if (!isLocalStorageWritable()) return next;

  const temporaryPath = `${preferencePath}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  renameSync(temporaryPath, preferencePath);
  return next;
}

/** Effective runtime source for API handlers. */
export function resolveActiveSource(): ActiveSource {
  const configured = isSupabaseConfigured() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

  // Serverless không ghi được file: buộc dùng Supabase khi đã cấu hình.
  if (!isLocalStorageWritable()) return configured ? "supabase" : "offline";

  if (isEnvOfflineForced()) return "offline";

  const preference = getDataSourcePreference();
  if (preference.mode === "offline") return "offline";
  if (preference.mode === "supabase") return configured ? "supabase" : "offline";
  return configured ? "supabase" : "offline";
}

export function buildDataSourceStatus(options?: {
  supabaseReachable?: boolean | null;
}): DataSourceStatus {
  const preference = getDataSourcePreference();
  const envOfflineForced = isEnvOfflineForced();
  const supabaseConfigured =
    isSupabaseConfigured() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const activeSource = resolveActiveSource();
  const supabaseReachable = options?.supabaseReachable ?? null;
  const localStorageWritable = isLocalStorageWritable();

  return {
    preferredMode: preference.mode,
    activeSource,
    supabaseConfigured,
    supabaseReachable,
    envOfflineForced,
    canSwitchToSupabase: supabaseConfigured && !envOfflineForced && localStorageWritable,
    canSwitchToOffline: !envOfflineForced && localStorageWritable,
    localStorageWritable,
    lastSyncedAt: preference.lastSyncedAt,
    lastSyncDirection: preference.lastSyncDirection,
    lastSyncError: preference.lastSyncError,
  };
}
