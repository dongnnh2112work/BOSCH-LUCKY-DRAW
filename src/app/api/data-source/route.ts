import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  buildDataSourceStatus,
  isLocalStorageWritable,
  setDataSourcePreference,
} from "@/lib/data-source";
import {
  probeSupabase,
  pullSupabaseToOffline,
  pushOfflineToSupabase,
} from "@/lib/sync-store";

function failure(error: unknown, status = 400) {
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Có lỗi xảy ra" },
    { status },
  );
}

export async function GET() {
  try {
    const supabaseReachable = await probeSupabase();
    return NextResponse.json(buildDataSourceStatus({ supabaseReachable }));
  } catch (error) {
    return failure(error, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = z.discriminatedUnion("action", [
      z.object({
        action: z.literal("switch"),
        source: z.enum(["offline", "supabase"]),
        sync: z.boolean().default(true),
      }),
      z.object({
        action: z.literal("sync"),
        direction: z.enum(["pull", "push", "auto"]).default("auto"),
      }),
      z.object({ action: z.literal("probe") }),
    ]).parse(await request.json());

    if (body.action === "probe") {
      const supabaseReachable = await probeSupabase();
      return NextResponse.json(buildDataSourceStatus({ supabaseReachable }));
    }

    if (!isLocalStorageWritable()) {
      throw new Error("Bản deploy không hỗ trợ Offline/Sync — chỉ chạy Supabase.");
    }

    if (body.action === "sync") {
      const status = buildDataSourceStatus();
      if (!status.supabaseConfigured) {
        throw new Error("Chưa cấu hình Supabase — không thể đồng bộ.");
      }
      const reachable = await probeSupabase();
      if (!reachable) {
        throw new Error("Không kết nối được Supabase. Kiểm tra mạng rồi thử lại.");
      }

      let direction = body.direction;
      if (direction === "auto") {
        direction = status.activeSource === "offline" ? "push" : "pull";
      }

      const sync =
        direction === "pull"
          ? await pullSupabaseToOffline()
          : await pushOfflineToSupabase();

      return NextResponse.json({
        ok: true,
        sync,
        status: buildDataSourceStatus({ supabaseReachable: true }),
      });
    }

    // switch
    const current = buildDataSourceStatus();
    if (body.source === "offline") {
      if (!current.canSwitchToOffline) {
        throw new Error("Đang bị khóa offline bởi LUCKY_DRAW_OFFLINE.");
      }

      let sync = null;
      let syncWarning: string | null = null;
      if (body.sync && current.supabaseConfigured) {
        const reachable = await probeSupabase();
        if (reachable) {
          try {
            sync = await pullSupabaseToOffline();
          } catch (error) {
            syncWarning =
              error instanceof Error
                ? error.message
                : "Không kéo được bản mới từ Supabase";
            setDataSourcePreference({ lastSyncError: syncWarning });
          }
        } else {
          syncWarning = "Supabase không phản hồi — dùng bản offline hiện có.";
        }
      }

      setDataSourcePreference({ mode: "offline" });
      return NextResponse.json({
        ok: true,
        switchedTo: "offline",
        sync,
        syncWarning,
        status: buildDataSourceStatus({
          supabaseReachable: sync ? true : current.supabaseConfigured ? await probeSupabase() : false,
        }),
      });
    }

    if (!current.canSwitchToSupabase) {
      throw new Error(
        current.envOfflineForced
          ? "Đang chạy npm run offline — tắt LUCKY_DRAW_OFFLINE để dùng Supabase."
          : "Chưa cấu hình đủ biến môi trường Supabase (.env.local).",
      );
    }

    const reachable = await probeSupabase();
    if (!reachable) {
      throw new Error("Không kết nối được Supabase. Giữ Offline hoặc kiểm tra mạng.");
    }

    let sync = null;
    if (body.sync) {
      sync = await pushOfflineToSupabase();
    }

    setDataSourcePreference({ mode: "supabase" });
    return NextResponse.json({
      ok: true,
      switchedTo: "supabase",
      sync,
      syncWarning: null,
      status: buildDataSourceStatus({ supabaseReachable: true }),
    });
  } catch (error) {
    return failure(error);
  }
}
