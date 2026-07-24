import { NextResponse } from "next/server";
import { demoState, isDemoMode } from "@/lib/demo-store";
import { createAdminSupabase } from "@/lib/supabase";

export async function GET() {
  try {
    if (isDemoMode()) return NextResponse.json(await demoState());
    const supabase = createAdminSupabase();
    const { data: state, error } = await supabase
      .from("draw_state")
      .select("phase, sequence, prize_id, winner_id, winner_ids")
      .eq("id", true)
      .single();
    if (error) throw error;

    const winnerIds: string[] = state.winner_ids?.length
      ? state.winner_ids
      : state.winner_id ? [state.winner_id] : [];
    let winners: {
      id: string;
      employee_id: string;
      prize_id: string;
      won_at: string;
      employee_code: string;
      title: string;
      full_name: string;
      department: string;
      prize_name: string;
      status: "awarded" | "forfeited";
    }[] = [];
    if (winnerIds.length) {
      const { data, error: winnerError } = await supabase
        .from("winners")
        .select("id, employee_id, prize_id, won_at, status, employees(employee_code, title, full_name, department), prizes(name)")
        .in("id", winnerIds);
      if (winnerError) throw winnerError;
      winners = winnerIds.flatMap((id) => {
        const row = data.find((item) => item.id === id);
        if (!row || (row.status ?? "awarded") === "forfeited") return [];
        const employee = Array.isArray(row.employees) ? row.employees[0] : row.employees;
        const prize = Array.isArray(row.prizes) ? row.prizes[0] : row.prizes;
        const emp = employee as {
          employee_code?: string;
          title?: string;
          full_name?: string;
          department?: string;
        } | null;
        const prz = prize as { name?: string } | null;
        return [{
          id: row.id,
          employee_id: row.employee_id,
          prize_id: row.prize_id,
          won_at: row.won_at,
          employee_code: emp?.employee_code ?? "",
          title: emp?.title ?? "",
          full_name: emp?.full_name ?? "",
          department: emp?.department ?? "",
          prize_name: prz?.name ?? "",
          status: "awarded" as const,
        }];
      });
    }
    let prizeName: string | null = winners[0]?.prize_name ?? null;
    if (!prizeName && state.prize_id) {
      const { data: prize, error: prizeError } = await supabase
        .from("prizes")
        .select("name")
        .eq("id", state.prize_id)
        .maybeSingle();
      if (prizeError) throw prizeError;
      prizeName = prize?.name ?? null;
    }

    return NextResponse.json({
      ...state,
      prize_name: prizeName,
      winner_ids: winners.map((winner) => winner.id),
      winner: winners[0] ?? null,
      winners,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Không tải được trạng thái" },
      { status: 500 },
    );
  }
}
