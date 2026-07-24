import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  demoDeleteEmployee,
  demoEmployees,
  demoUpdateEmployee,
  demoUpsertEmployees,
  isDemoMode,
} from "@/lib/demo-store";
import { createAdminSupabase } from "@/lib/supabase";

const employeeSchema = z.object({
  id: z.string().uuid().optional(),
  employee_code: z.string().trim().min(1).max(50),
  full_name: z.string().trim().min(1).max(150),
  title: z.string().trim().max(50).default(""),
  department: z.string().trim().max(150).default(""),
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
    const input = z.union([employeeSchema, z.array(employeeSchema).min(1)]).parse(await request.json());
    const rows = (Array.isArray(input) ? input : [input]).map((item) => ({
      employee_code: item.employee_code,
      title: item.title ?? "",
      full_name: item.full_name,
      department: item.department ?? "",
      is_active: item.is_active,
    }));
    if (isDemoMode()) {
      return NextResponse.json(await demoUpsertEmployees(rows), { status: 201 });
    }
    const supabase = createAdminSupabase();
    const { data, error } = await supabase
      .from("employees")
      .upsert(rows, { onConflict: "employee_code" })
      .select();
    if (error) throw error;
    return NextResponse.json(data, { status: 201 });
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
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
