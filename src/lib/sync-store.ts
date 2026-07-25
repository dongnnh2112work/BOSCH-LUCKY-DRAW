import "server-only";
import { isLocalStorageWritable, setDataSourcePreference, type SyncDirection } from "@/lib/data-source";
import {
  getDemoDatabaseSnapshot,
  replaceDemoDatabase,
  type DemoDatabase,
} from "@/lib/demo-store";
import { createAdminSupabase } from "@/lib/supabase";
import type { DrawPhase, Employee, Prize, Winner } from "@/types";

const UPSERT_CHUNK = 200;

export interface SyncResult {
  direction: SyncDirection;
  employees: number;
  prizes: number;
  winners: number;
  syncedAt: string;
}

function asObject<T>(value: unknown): T | null {
  if (!value) return null;
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return value as T;
}

async function upsertChunks(
  table: "employees" | "prizes" | "winners",
  rows: Record<string, unknown>[],
) {
  if (!rows.length) return;
  const supabase = createAdminSupabase();
  for (let index = 0; index < rows.length; index += UPSERT_CHUNK) {
    const chunk = rows.slice(index, index + UPSERT_CHUNK);
    const { error } = await supabase.from(table).upsert(chunk as never);
    if (error) throw error;
  }
}

function stripPrize(prize: Prize): Omit<Prize, "awarded"> {
  return {
    id: prize.id,
    name: prize.name,
    description: prize.description ?? "",
    quantity: prize.quantity,
    sort_order: prize.sort_order,
    is_active: prize.is_active,
  };
}

function mapEmployee(row: {
  id: string;
  employee_code: string;
  title?: string | null;
  full_name: string;
  department?: string | null;
  is_active: boolean;
  won_at?: string | null;
}): Employee {
  return {
    id: row.id,
    employee_code: row.employee_code,
    title: row.title ?? "",
    full_name: row.full_name,
    department: row.department ?? "",
    is_active: row.is_active,
    won_at: row.won_at ?? null,
  };
}

/** Pull live Supabase snapshot into local demo-db.json (failover warm copy). */
export async function pullSupabaseToOffline(): Promise<SyncResult> {
  const supabase = createAdminSupabase();
  const [
    { data: employees, error: employeesError },
    { data: prizes, error: prizesError },
    { data: winners, error: winnersError },
    { data: state, error: stateError },
  ] = await Promise.all([
    supabase
      .from("employees")
      .select("id, employee_code, title, full_name, department, is_active, won_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("prizes")
      .select("id, name, description, quantity, sort_order, is_active")
      .order("sort_order"),
    supabase
      .from("winners")
      .select(
        "id, employee_id, prize_id, won_at, status, forfeited_at, employees(employee_code, title, full_name, department), prizes(name)",
      )
      .order("won_at", { ascending: false }),
    supabase
      .from("draw_state")
      .select("phase, sequence, prize_id, winner_id, winner_ids")
      .eq("id", true)
      .single(),
  ]);

  if (employeesError) throw employeesError;
  if (prizesError) throw prizesError;
  if (winnersError) throw winnersError;
  if (stateError) throw stateError;

  const mappedWinners: Winner[] = (winners ?? []).map((row) => {
    const employee = asObject<{
      employee_code?: string;
      title?: string;
      full_name?: string;
      department?: string;
    }>(row.employees);
    const prize = asObject<{ name?: string }>(row.prizes);
    return {
      id: row.id,
      employee_id: row.employee_id,
      prize_id: row.prize_id,
      won_at: row.won_at,
      status: row.status === "forfeited" ? "forfeited" : "awarded",
      forfeited_at: row.forfeited_at ?? null,
      employee_code: employee?.employee_code ?? "",
      title: employee?.title ?? "",
      full_name: employee?.full_name ?? "",
      department: employee?.department ?? "",
      prize_name: prize?.name ?? "",
    };
  });

  const database: DemoDatabase = {
    employees: (employees ?? []).map(mapEmployee),
    prizes: (prizes ?? []).map((prize) => ({
      id: prize.id,
      name: prize.name,
      description: prize.description ?? "",
      quantity: prize.quantity,
      sort_order: prize.sort_order,
      is_active: prize.is_active,
    })),
    winners: mappedWinners,
    state: {
      phase: (state.phase as DrawPhase) ?? "idle",
      prize_id: state.prize_id ?? null,
      winner_id: state.winner_id ?? null,
      winner_ids: state.winner_ids ?? [],
      sequence: state.sequence ?? 0,
    },
  };

  await replaceDemoDatabase(database);
  const syncedAt = new Date().toISOString();
  setDataSourcePreference({
    lastSyncedAt: syncedAt,
    lastSyncDirection: "pull",
    lastSyncError: null,
  });

  return {
    direction: "pull",
    employees: database.employees.length,
    prizes: database.prizes.length,
    winners: database.winners.length,
    syncedAt,
  };
}

/** Push local demo-db.json into Supabase (recover after offline event). */
export async function pushOfflineToSupabase(): Promise<SyncResult> {
  const supabase = createAdminSupabase();
  const database = await getDemoDatabaseSnapshot();

  const { data: currentState, error: stateReadError } = await supabase
    .from("draw_state")
    .select("sequence")
    .eq("id", true)
    .single();
  if (stateReadError) throw stateReadError;

  const { error: clearStateError } = await supabase
    .from("draw_state")
    .update({
      phase: "idle",
      prize_id: null,
      winner_id: null,
      winner_ids: [],
      sequence: (currentState?.sequence ?? 0) + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", true);
  if (clearStateError) throw clearStateError;

  const { error: deleteWinnersError } = await supabase
    .from("winners")
    .delete()
    .not("id", "is", null);
  if (deleteWinnersError) throw deleteWinnersError;

  await upsertChunks(
    "employees",
    database.employees.map((employee) => ({
      id: employee.id,
      employee_code: employee.employee_code,
      title: employee.title ?? "",
      full_name: employee.full_name,
      department: employee.department ?? "",
      is_active: employee.is_active,
      won_at: employee.won_at,
    })),
  );

  await upsertChunks(
    "prizes",
    database.prizes.map((prize) => stripPrize(prize)),
  );

  const localEmployeeIds = new Set(database.employees.map((employee) => employee.id));
  const localPrizeIds = new Set(database.prizes.map((prize) => prize.id));

  const [{ data: remoteEmployees, error: listEmployeesError }, { data: remotePrizes, error: listPrizesError }] =
    await Promise.all([
      supabase.from("employees").select("id"),
      supabase.from("prizes").select("id"),
    ]);
  if (listEmployeesError) throw listEmployeesError;
  if (listPrizesError) throw listPrizesError;

  const staleEmployees = (remoteEmployees ?? [])
    .map((row) => row.id)
    .filter((id) => !localEmployeeIds.has(id));
  const stalePrizes = (remotePrizes ?? [])
    .map((row) => row.id)
    .filter((id) => !localPrizeIds.has(id));

  if (staleEmployees.length) {
    for (let index = 0; index < staleEmployees.length; index += UPSERT_CHUNK) {
      const chunk = staleEmployees.slice(index, index + UPSERT_CHUNK);
      const { error } = await supabase.from("employees").delete().in("id", chunk);
      if (error) throw error;
    }
  }
  if (stalePrizes.length) {
    for (let index = 0; index < stalePrizes.length; index += UPSERT_CHUNK) {
      const chunk = stalePrizes.slice(index, index + UPSERT_CHUNK);
      const { error } = await supabase.from("prizes").delete().in("id", chunk);
      if (error) throw error;
    }
  }

  if (database.winners.length) {
    await upsertChunks(
      "winners",
      database.winners.map((winner) => ({
        id: winner.id,
        employee_id: winner.employee_id,
        prize_id: winner.prize_id,
        won_at: winner.won_at,
        status: winner.status ?? "awarded",
        forfeited_at: winner.forfeited_at ?? null,
      })),
    );
  }

  const { error: restoreStateError } = await supabase
    .from("draw_state")
    .update({
      phase: database.state.phase,
      prize_id: database.state.prize_id,
      winner_id: database.state.winner_id,
      winner_ids: database.state.winner_ids ?? [],
      sequence: Math.max(database.state.sequence ?? 0, (currentState?.sequence ?? 0) + 1),
      updated_at: new Date().toISOString(),
    })
    .eq("id", true);
  if (restoreStateError) throw restoreStateError;

  const syncedAt = new Date().toISOString();
  setDataSourcePreference({
    lastSyncedAt: syncedAt,
    lastSyncDirection: "push",
    lastSyncError: null,
  });

  return {
    direction: "push",
    employees: database.employees.length,
    prizes: database.prizes.length,
    winners: database.winners.length,
    syncedAt,
  };
}

export async function probeSupabase(timeoutMs = 4000): Promise<boolean> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return false;
  }
  try {
    const supabase = createAdminSupabase();
    const query = supabase.from("draw_state").select("sequence").eq("id", true).maybeSingle();
    const timeout = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), timeoutMs);
    });
    const result = await Promise.race([query, timeout]);
    if (!result) return false;
    return !result.error;
  } catch {
    return false;
  }
}

let mirrorQueue: Promise<void> = Promise.resolve();

/** Debounced background pull so offline copy stays warm while online. */
export function scheduleOfflineMirror() {
  if (!isLocalStorageWritable()) return;
  mirrorQueue = mirrorQueue
    .then(async () => {
      try {
        await pullSupabaseToOffline();
      } catch (error) {
        setDataSourcePreference({
          lastSyncError: error instanceof Error ? error.message : "Không đồng bộ được bản offline",
        });
      }
    })
    .catch(() => undefined);
}
