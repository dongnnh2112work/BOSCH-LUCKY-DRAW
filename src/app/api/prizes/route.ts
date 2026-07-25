import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { demoDeletePrize, demoPrizes, demoSavePrize, isDemoMode } from "@/lib/demo-store";
import { createAdminSupabase } from "@/lib/supabase";
import { scheduleOfflineMirror } from "@/lib/sync-store";

const prizeSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).default(""),
  quantity: z.coerce.number().int().min(1).max(1000),
  sort_order: z.coerce.number().int().default(0),
  is_active: z.boolean().default(true),
});

function failure(error: unknown, status = 400) {
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Có lỗi xảy ra" },
    { status },
  );
}

export async function GET() {
  try {
    if (isDemoMode()) return NextResponse.json(await demoPrizes());
    const supabase = createAdminSupabase();
    const [{ data: prizes, error }, { data: winners }] = await Promise.all([
      supabase.from("prizes").select("*").order("sort_order"),
      supabase.from("winners").select("prize_id, status"),
    ]);
    if (error) throw error;
    const counts = (winners ?? []).reduce<Record<string, number>>((acc, row) => {
      if ((row.status ?? "awarded") !== "awarded") return acc;
      acc[row.prize_id] = (acc[row.prize_id] ?? 0) + 1;
      return acc;
    }, {});
    return NextResponse.json((prizes ?? []).map((prize) => ({
      ...prize,
      awarded: counts[prize.id] ?? 0,
    })));
  } catch (error) {
    return failure(error, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const input = prizeSchema.parse(await request.json());
    const { id, ...values } = input;
    if (isDemoMode()) {
      const data = await demoSavePrize({ id, ...values });
      return NextResponse.json(data, { status: id ? 200 : 201 });
    }
    const supabase = createAdminSupabase();
    const query = id
      ? supabase.from("prizes").update(values).eq("id", id)
      : supabase.from("prizes").insert(values);
    const { data, error } = await query.select().single();
    if (error) throw error;
    scheduleOfflineMirror();
    return NextResponse.json(data, { status: id ? 200 : 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { id } = z.object({ id: z.string().uuid() }).parse(await request.json());
    if (isDemoMode()) {
      await demoDeletePrize(id);
      return NextResponse.json({ ok: true });
    }
    const supabase = createAdminSupabase();
    const { error } = await supabase.from("prizes").delete().eq("id", id);
    if (error) throw error;
    scheduleOfflineMirror();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
