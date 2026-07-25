import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import {
  demoArmSpin,
  demoDraw,
  demoForfeitWinner,
  demoReset,
  demoSetPhase,
  demoWinners,
  isDemoMode,
} from "@/lib/demo-store";
import { createAdminSupabase } from "@/lib/supabase";
import { scheduleOfflineMirror } from "@/lib/sync-store";
import { backupWinnersSession } from "@/lib/winners-backup";

const wait = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Thời gian quay mặc định nếu Admin không chọn. */
const DEFAULT_SPIN_SECONDS = 12;
const REVEAL_DURATION_MS = 1_400;

function failure(error: unknown, status = 400) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error && "message" in error && typeof (error as { message: unknown }).message === "string"
        ? (error as { message: string }).message
        : "Có lỗi xảy ra";
  return NextResponse.json({ error: message }, { status });
}

function mapWinnerRow(row: {
  id: string;
  employee_id: string;
  prize_id: string;
  won_at: string;
  status?: string | null;
  forfeited_at?: string | null;
  employees?: unknown;
  prizes?: unknown;
}) {
  const employee = Array.isArray(row.employees) ? row.employees[0] : row.employees;
  const prize = Array.isArray(row.prizes) ? row.prizes[0] : row.prizes;
  const emp = employee as {
    employee_code?: string;
    title?: string;
    full_name?: string;
    department?: string;
  } | null;
  const prz = prize as { name?: string } | null;
  return {
    id: row.id,
    employee_id: row.employee_id,
    prize_id: row.prize_id,
    won_at: row.won_at,
    status: (row.status === "forfeited" ? "forfeited" : "awarded") as "awarded" | "forfeited",
    forfeited_at: row.forfeited_at ?? null,
    employee_code: emp?.employee_code ?? "",
    title: emp?.title ?? "",
    full_name: emp?.full_name ?? "",
    department: emp?.department ?? "",
    prize_name: prz?.name ?? "",
  };
}

export async function GET() {
  try {
    if (isDemoMode()) return NextResponse.json(await demoWinners());
    const supabase = createAdminSupabase();
    const { data, error } = await supabase
      .from("winners")
      .select("id, employee_id, prize_id, won_at, status, forfeited_at, employees(employee_code, title, full_name, department), prizes(name)")
      .order("won_at", { ascending: false });
    if (error) throw error;
    return NextResponse.json((data ?? []).map(mapWinnerRow));
  } catch (error) {
    return failure(error, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = z.discriminatedUnion("action", [
      z.object({
        action: z.literal("draw"),
        prize_id: z.string().uuid(),
        count: z.number().int().min(1).max(10).default(1),
        spin_seconds: z.number().int().min(3).max(60).default(DEFAULT_SPIN_SECONDS),
      }),
      z.object({
        action: z.literal("idle"),
        prize_id: z.string().uuid().nullable().optional(),
      }),
      z.object({
        action: z.literal("forfeit"),
        winner_id: z.string().uuid(),
      }),
      z.object({ action: z.literal("reset") }),
    ]).parse(await request.json());

    if (isDemoMode()) {
      if (body.action === "reset") {
        await demoReset();
        return NextResponse.json({ ok: true });
      }
      if (body.action === "idle") {
        await demoSetPhase("idle", { prizeId: body.prize_id ?? null });
        return NextResponse.json({ ok: true });
      }
      if (body.action === "forfeit") {
        const result = await demoForfeitWinner(body.winner_id);
        return NextResponse.json({ ok: true, ...result });
      }
      // Arm spinning ngay trước khi chọn người — Display poll thấy xoay liền.
      await demoArmSpin(body.prize_id);
      const winners = await demoDraw(body.prize_id, body.count);
      const firstWinner = winners[0];
      const spinMs = body.spin_seconds * 1000;
      // Sau khi hết thời gian quay mới chuyển sang chốt kết quả.
      after(async () => {
        await wait(spinMs);
        await demoSetPhase("revealing", { winnerId: firstWinner.id });
        await wait(REVEAL_DURATION_MS);
        await demoSetPhase("winner", { winnerId: firstWinner.id });
      });
      return NextResponse.json({ winners });
    }

    const supabase = createAdminSupabase();
    if (body.action === "reset") {
      // Prefer explicit steps with WHERE clauses — Supabase rejects DELETE/UPDATE without WHERE.
      const { data: winnerRows, error: winnersReadError } = await supabase
        .from("winners")
        .select(
          "id, employee_id, prize_id, won_at, status, forfeited_at, employees(employee_code, title, full_name, department), prizes(name)",
        )
        .order("won_at", { ascending: false });
      if (winnersReadError) throw winnersReadError;
      await backupWinnersSession((winnerRows ?? []).map(mapWinnerRow), "supabase");

      const { data: current, error: readError } = await supabase
        .from("draw_state")
        .select("sequence")
        .eq("id", true)
        .single();
      if (readError) throw readError;

      const { error: stateError } = await supabase
        .from("draw_state")
        .update({
          phase: "idle",
          prize_id: null,
          winner_id: null,
          winner_ids: [],
          sequence: (current?.sequence ?? 0) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", true);
      if (stateError) throw stateError;

      const { error: winnersError } = await supabase
        .from("winners")
        .delete()
        .not("id", "is", null);
      if (winnersError) throw winnersError;

      const { error: employeesError } = await supabase
        .from("employees")
        .update({ won_at: null })
        .not("won_at", "is", null);
      if (employeesError) throw employeesError;

      scheduleOfflineMirror();
      return NextResponse.json({ ok: true });
    }

    if (body.action === "idle") {
      const { data: current, error: readError } = await supabase
        .from("draw_state")
        .select("sequence")
        .eq("id", true)
        .single();
      if (readError) throw readError;
      const { error } = await supabase
        .from("draw_state")
        .update({
          phase: "idle",
          prize_id: body.prize_id ?? null,
          winner_id: null,
          winner_ids: [],
          sequence: (current?.sequence ?? 0) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", true);
      if (error) throw error;
      scheduleOfflineMirror();
      return NextResponse.json({ ok: true });
    }

    if (body.action === "forfeit") {
      const { data, error } = await supabase.rpc("forfeit_winner", {
        p_winner_id: body.winner_id,
      });
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as {
        out_winner_id?: string;
        winner_id?: string;
        out_prize_id?: string;
        prize_id?: string;
        remaining_awarded?: number;
        remaining_slots?: number;
      } | null;
      scheduleOfflineMirror();
      return NextResponse.json({
        ok: true,
        winner_id: row?.out_winner_id ?? row?.winner_id ?? body.winner_id,
        prize_id: row?.out_prize_id ?? row?.prize_id ?? null,
        remaining_awarded: row?.remaining_awarded ?? null,
        remaining_slots: row?.remaining_slots ?? null,
      });
    }

    // Bật spinning ngay trước RPC để Display (poll) xoay liền.
    const { data: currentSpin, error: spinReadError } = await supabase
      .from("draw_state")
      .select("sequence")
      .eq("id", true)
      .single();
    if (spinReadError) throw spinReadError;
    const { error: armError } = await supabase
      .from("draw_state")
      .update({
        phase: "spinning",
        prize_id: body.prize_id,
        winner_id: null,
        winner_ids: [],
        sequence: (currentSpin?.sequence ?? 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", true);
    if (armError) throw armError;

    const { data, error } = await supabase.rpc("draw_winners", {
      selected_prize_id: body.prize_id,
      requested_count: body.count,
    });
    if (error) throw error;
    const firstWinner = data?.[0];
    if (!firstWinner) throw new Error("Không nhận được kết quả quay");

    const winners = data.map((winner: {
      winner_id: string;
      employee_id: string;
      employee_code: string;
      title: string;
      full_name: string;
      department: string;
      prize_name: string;
      won_at: string;
    }) => ({
      id: winner.winner_id,
      employee_id: winner.employee_id,
      prize_id: body.prize_id,
      employee_code: winner.employee_code,
      title: winner.title,
      full_name: winner.full_name,
      department: winner.department ?? "",
      prize_name: winner.prize_name,
      won_at: winner.won_at,
      status: "awarded" as const,
    }));

    // Trả về ngay (phase=spinning đã set) để Display xoay liền.
    const spinMs = body.spin_seconds * 1000;
    after(async () => {
      await wait(spinMs);
      await supabase
        .from("draw_state")
        .update({ phase: "revealing", updated_at: new Date().toISOString() })
        .eq("id", true)
        .eq("winner_id", firstWinner.winner_id);
      await wait(REVEAL_DURATION_MS);
      await supabase
        .from("draw_state")
        .update({ phase: "winner", updated_at: new Date().toISOString() })
        .eq("id", true)
        .eq("winner_id", firstWinner.winner_id);
      scheduleOfflineMirror();
    });

    scheduleOfflineMirror();
    return NextResponse.json({ winners });
  } catch (error) {
    return failure(error);
  }
}
