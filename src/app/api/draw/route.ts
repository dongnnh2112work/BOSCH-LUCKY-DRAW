import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  demoDraw,
  demoReset,
  demoSetPhase,
  demoWinners,
  isDemoMode,
} from "@/lib/demo-store";
import { createAdminSupabase } from "@/lib/supabase";

const wait = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function failure(error: unknown, status = 400) {
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Có lỗi xảy ra" },
    { status },
  );
}

export async function GET() {
  try {
    if (isDemoMode()) return NextResponse.json(await demoWinners());
    const supabase = createAdminSupabase();
    const { data, error } = await supabase
      .from("winners")
      .select("id, employee_id, prize_id, won_at, employees(employee_code, title, full_name), prizes(name)")
      .order("won_at", { ascending: false });
    if (error) throw error;
    const winners = (data ?? []).map((row) => {
      const employee = Array.isArray(row.employees) ? row.employees[0] : row.employees;
      const prize = Array.isArray(row.prizes) ? row.prizes[0] : row.prizes;
      return {
        id: row.id,
        employee_id: row.employee_id,
        prize_id: row.prize_id,
        won_at: row.won_at,
        employee_code: employee?.employee_code ?? "",
        title: employee?.title ?? "",
        full_name: employee?.full_name ?? "",
        prize_name: prize?.name ?? "",
      };
    });
    return NextResponse.json(winners);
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
      }),
      z.object({
        action: z.literal("idle"),
        prize_id: z.string().uuid().nullable().optional(),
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
      const winners = await demoDraw(body.prize_id, body.count);
      const firstWinner = winners[0];
      await wait(2800);
      await demoSetPhase("revealing", { winnerId: firstWinner.id });
      await wait(1400);
      await demoSetPhase("winner", { winnerId: firstWinner.id });
      return NextResponse.json({ winners });
    }

    const supabase = createAdminSupabase();
    if (body.action === "reset") {
      const { error } = await supabase.rpc("reset_draw");
      if (error) throw error;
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
      return NextResponse.json({ ok: true });
    }

    const { data, error } = await supabase.rpc("draw_winners", {
      selected_prize_id: body.prize_id,
      requested_count: body.count,
    });
    if (error) throw error;
    const firstWinner = data?.[0];
    if (!firstWinner) throw new Error("Không nhận được kết quả quay");

    await wait(2800);
    const { error: revealError } = await supabase
      .from("draw_state")
      .update({ phase: "revealing", updated_at: new Date().toISOString() })
      .eq("id", true)
      .eq("winner_id", firstWinner.winner_id);
    if (revealError) throw revealError;

    await wait(1400);
    const { error: winnerError } = await supabase
      .from("draw_state")
      .update({ phase: "winner", updated_at: new Date().toISOString() })
      .eq("id", true)
      .eq("winner_id", firstWinner.winner_id);
    if (winnerError) throw winnerError;

    return NextResponse.json({
      winners: data.map((winner: {
        winner_id: string;
        employee_id: string;
        employee_code: string;
        title: string;
        full_name: string;
        prize_name: string;
        won_at: string;
      }) => ({
        id: winner.winner_id,
        employee_id: winner.employee_id,
        prize_id: body.prize_id,
        employee_code: winner.employee_code,
        title: winner.title,
        full_name: winner.full_name,
        prize_name: winner.prize_name,
        won_at: winner.won_at,
      })),
    });
  } catch (error) {
    return failure(error);
  }
}
