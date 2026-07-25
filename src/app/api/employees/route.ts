import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  demoDeleteEmployee,
  demoEmployees,
  demoReplaceEmployees,
  demoUpdateEmployee,
  demoUpsertEmployees,
  isDemoMode,
} from "@/lib/demo-store";
import { createAdminSupabase } from "@/lib/supabase";
import { scheduleOfflineMirror } from "@/lib/sync-store";

const employeeSchema = z.object({
  id: z.string().uuid().optional(),
  employee_code: z.string().trim().min(1).max(50),
  full_name: z.string().trim().min(1).max(150),
  title: z.string().trim().max(50).default(""),
  department: z.string().trim().max(150).default(""),
  is_active: z.boolean().default(true),
});

const importPayloadSchema = z.object({
  mode: z.enum(["merge", "replace"]).default("merge"),
  employees: z.array(employeeSchema).min(1),
});

function failure(error: unknown, status = 400) {
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Có lỗi xảy ra" },
    { status },
  );
}

function mapEmployeeRows(items: z.infer<typeof employeeSchema>[]) {
  return items.map((item) => ({
    employee_code: item.employee_code,
    title: item.title ?? "",
    full_name: item.full_name,
    department: item.department ?? "",
    is_active: item.is_active,
  }));
}

export async function GET() {
  try {
    if (isDemoMode()) return NextResponse.json(await demoEmployees());
    const supabase = createAdminSupabase();
    const { data, error } = await supabase
      .from("employees")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return NextResponse.json(data);
  } catch (error) {
    return failure(error, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Single employee create/update-from-form (merge one row)
    if (body && !Array.isArray(body) && typeof body === "object" && "employee_code" in body && !("employees" in body)) {
      const item = employeeSchema.parse(body);
      const rows = mapEmployeeRows([item]);
      if (isDemoMode()) {
        return NextResponse.json(await demoUpsertEmployees(rows), { status: 201 });
      }
      const supabase = createAdminSupabase();
      const { data, error } = await supabase
        .from("employees")
        .upsert(rows, { onConflict: "employee_code" })
        .select();
      if (error) throw error;
      scheduleOfflineMirror();
      return NextResponse.json(data, { status: 201 });
    }

    // Legacy: raw array = merge import
    if (Array.isArray(body)) {
      const rows = mapEmployeeRows(z.array(employeeSchema).min(1).parse(body));
      if (isDemoMode()) {
        return NextResponse.json(await demoUpsertEmployees(rows), { status: 201 });
      }
      const supabase = createAdminSupabase();
      const { data, error } = await supabase
        .from("employees")
        .upsert(rows, { onConflict: "employee_code" })
        .select();
      if (error) throw error;
      scheduleOfflineMirror();
      return NextResponse.json(data, { status: 201 });
    }

    const payload = importPayloadSchema.parse(body);
    const rows = mapEmployeeRows(payload.employees);

    if (payload.mode === "merge") {
      if (isDemoMode()) {
        return NextResponse.json({
          employees: await demoUpsertEmployees(rows),
          removed: 0,
          mode: "merge",
        }, { status: 201 });
      }
      const supabase = createAdminSupabase();
      const { data, error } = await supabase
        .from("employees")
        .upsert(rows, { onConflict: "employee_code" })
        .select();
      if (error) throw error;
      scheduleOfflineMirror();
      return NextResponse.json({ employees: data, removed: 0, mode: "merge" }, { status: 201 });
    }

    // replace: upsert file, then delete employees not in file (keep those with winner history)
    if (isDemoMode()) {
      const result = await demoReplaceEmployees(rows);
      return NextResponse.json({ ...result, mode: "replace" }, { status: 201 });
    }

    const supabase = createAdminSupabase();
    const { data: upserted, error: upsertError } = await supabase
      .from("employees")
      .upsert(rows, { onConflict: "employee_code" })
      .select();
    if (upsertError) throw upsertError;

    const codeSet = new Set(rows.map((row) => row.employee_code.toLocaleLowerCase("vi")));
    const [{ data: allEmployees, error: listError }, { data: winnerRows, error: winnersError }] =
      await Promise.all([
        supabase.from("employees").select("id, employee_code"),
        supabase.from("winners").select("employee_id"),
      ]);
    if (listError) throw listError;
    if (winnersError) throw winnersError;

    const winnerIds = new Set((winnerRows ?? []).map((row) => row.employee_id));
    const toDelete = (allEmployees ?? [])
      .filter(
        (employee) =>
          !codeSet.has(employee.employee_code.toLocaleLowerCase("vi")) &&
          !winnerIds.has(employee.id),
      )
      .map((employee) => employee.id);

    let removed = 0;
    if (toDelete.length) {
      const { error: deleteError } = await supabase.from("employees").delete().in("id", toDelete);
      if (deleteError) throw deleteError;
      removed = toDelete.length;
    }

    scheduleOfflineMirror();
    return NextResponse.json({
      employees: upserted,
      removed,
      mode: "replace",
    }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const input = employeeSchema.extend({ id: z.string().uuid() }).parse(await request.json());
    const { id, ...updates } = input;
    if (isDemoMode()) return NextResponse.json(await demoUpdateEmployee(id, updates));
    const supabase = createAdminSupabase();
    const { data, error } = await supabase
      .from("employees")
      .update(updates)
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    scheduleOfflineMirror();
    return NextResponse.json(data);
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { id } = z.object({ id: z.string().uuid() }).parse(await request.json());
    if (isDemoMode()) {
      await demoDeleteEmployee(id);
      return NextResponse.json({ ok: true });
    }
    const supabase = createAdminSupabase();
    const { error } = await supabase.from("employees").delete().eq("id", id);
    if (error) throw error;
    scheduleOfflineMirror();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
