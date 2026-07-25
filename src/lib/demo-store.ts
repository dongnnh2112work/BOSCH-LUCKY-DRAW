import "server-only";
import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { resolveActiveSource } from "@/lib/data-source";
import { backupWinnersSession } from "@/lib/winners-backup";
import type { DrawState, Employee, ImportEmployee, Prize, Winner } from "@/types";

export interface DemoDatabase {
  employees: Employee[];
  prizes: Prize[];
  winners: Winner[];
  state: Omit<DrawState, "winner">;
}

const databasePath = path.join(process.cwd(), "data", "demo-db.json");
let mutationQueue = Promise.resolve();

export function isDemoMode() {
  return resolveActiveSource() === "offline";
}

export async function getDemoDatabaseSnapshot(): Promise<DemoDatabase> {
  return readDatabase();
}

export async function replaceDemoDatabase(database: DemoDatabase) {
  assertDemoWritable();
  await writeDatabase(database);
}

function assertDemoWritable() {
  if (process.env.VERCEL) {
    throw new Error(
      "Vercel đang chạy Local Demo vì thiếu biến môi trường Supabase. Thêm NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY trong Vercel → Settings → Environment Variables rồi Redeploy.",
    );
  }
}

async function readDatabase(): Promise<DemoDatabase> {
  return JSON.parse(await readFile(databasePath, "utf8")) as DemoDatabase;
}

async function writeDatabase(database: DemoDatabase) {
  assertDemoWritable();
  const temporaryPath = `${databasePath}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(database, null, 2)}\n`, "utf8");
  await rename(temporaryPath, databasePath);
}

async function mutate<T>(operation: (database: DemoDatabase) => T | Promise<T>): Promise<T> {
  const task = mutationQueue.then(async () => {
    const database = await readDatabase();
    const result = await operation(database);
    await writeDatabase(database);
    return result;
  });
  mutationQueue = task.then(() => undefined, () => undefined);
  return task;
}

export async function demoEmployees() {
  return (await readDatabase()).employees;
}

export async function demoUpsertEmployees(rows: ImportEmployee[]) {
  return mutate((database) => rows.map((row) => upsertEmployeeRow(database, row)));
}

/** Upsert file rows, then remove employees not in the file (except those kept for winner history). */
export async function demoReplaceEmployees(rows: ImportEmployee[]) {
  return mutate((database) => {
    const upserted = rows.map((row) => upsertEmployeeRow(database, row));
    const codes = new Set(rows.map((row) => row.employee_code.toLocaleLowerCase("vi")));
    const winnerEmployeeIds = new Set(database.winners.map((winner) => winner.employee_id));
    const removed = database.employees.filter(
      (employee) =>
        !codes.has(employee.employee_code.toLocaleLowerCase("vi")) &&
        !winnerEmployeeIds.has(employee.id),
    ).length;
    database.employees = database.employees.filter(
      (employee) =>
        codes.has(employee.employee_code.toLocaleLowerCase("vi")) ||
        winnerEmployeeIds.has(employee.id),
    );
    return { employees: upserted, removed };
  });
}

function upsertEmployeeRow(database: DemoDatabase, row: ImportEmployee): Employee {
  const existing = database.employees.find(
    (employee) => employee.employee_code.toLocaleLowerCase("vi") === row.employee_code.toLocaleLowerCase("vi"),
  );
  if (existing) {
    Object.assign(existing, {
      title: row.title ?? "",
      full_name: row.full_name,
      department: row.department ?? "",
      is_active: row.is_active ?? true,
      employee_code: row.employee_code,
    });
    return existing;
  }
  const employee: Employee = {
    id: randomUUID(),
    employee_code: row.employee_code,
    title: row.title ?? "",
    full_name: row.full_name,
    department: row.department ?? "",
    is_active: row.is_active ?? true,
    won_at: null,
  };
  database.employees.unshift(employee);
  return employee;
}

export async function demoUpdateEmployee(id: string, updates: ImportEmployee) {
  return mutate((database) => {
    const employee = database.employees.find((item) => item.id === id);
    if (!employee) throw new Error("Không tìm thấy nhân viên");
    const duplicate = database.employees.some(
      (item) => item.id !== id && item.employee_code.toLocaleLowerCase() === updates.employee_code.toLocaleLowerCase(),
    );
    if (duplicate) throw new Error("Mã nhân viên đã tồn tại");
    Object.assign(employee, updates);
    return employee;
  });
}

export async function demoDeleteEmployee(id: string) {
  return mutate((database) => {
    if (database.winners.some((winner) => winner.employee_id === id)) {
      throw new Error("Không thể xóa nhân viên đã trúng thưởng");
    }
    database.employees = database.employees.filter((employee) => employee.id !== id);
  });
}

export async function demoPrizes() {
  const database = await readDatabase();
  return database.prizes
    .map((prize) => ({
      ...prize,
      awarded: database.winners.filter(
        (winner) => winner.prize_id === prize.id && (winner.status ?? "awarded") === "awarded",
      ).length,
    }))
    .sort((a, b) => a.sort_order - b.sort_order);
}

export async function demoSavePrize(
  input: Omit<Prize, "awarded" | "id"> & { id?: string },
) {
  return mutate((database) => {
    if (input.id) {
      const prize = database.prizes.find((item) => item.id === input.id);
      if (!prize) throw new Error("Không tìm thấy giải thưởng");
      Object.assign(prize, input);
      return prize;
    }
    const prize = { ...input, id: randomUUID() };
    database.prizes.push(prize);
    return prize;
  });
}

export async function demoDeletePrize(id: string) {
  return mutate((database) => {
    if (database.winners.some((winner) => winner.prize_id === id)) {
      throw new Error("Không thể xóa giải đã có người trúng");
    }
    database.prizes = database.prizes.filter((prize) => prize.id !== id);
  });
}

export async function demoWinners() {
  return (await readDatabase()).winners;
}

export async function demoDraw(prizeId: string, requestedCount = 1) {
  return mutate((database) => {
    const prize = database.prizes.find((item) => item.id === prizeId && item.is_active);
    if (!prize) throw new Error("Giải thưởng không tồn tại hoặc đã tắt");
    const awarded = database.winners.filter(
      (winner) => winner.prize_id === prizeId && (winner.status ?? "awarded") === "awarded",
    ).length;
    const remainingQuota = prize.quantity - awarded;
    if (remainingQuota <= 0) {
      throw new Error("Giải thưởng đã đủ số lượng");
    }
    const eligible = database.employees.filter((employee) => employee.is_active && !employee.won_at);
    if (!eligible.length) throw new Error("Không còn nhân viên hợp lệ để quay");
    const count = Math.min(Math.max(1, requestedCount), 10, remainingQuota, eligible.length);
    const shuffled = [...eligible];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const target = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
    }
    const now = new Date().toISOString();
    const winners = shuffled.slice(0, count).map<Winner>((employee) => {
      employee.won_at = now;
      return {
        id: randomUUID(),
        employee_id: employee.id,
        prize_id: prize.id,
        employee_code: employee.employee_code,
        title: employee.title,
        full_name: employee.full_name,
        department: employee.department ?? "",
        prize_name: prize.name,
        won_at: now,
        status: "awarded",
      };
    });
    database.winners.unshift(...winners);
    database.state = {
      phase: "spinning",
      prize_id: prize.id,
      winner_id: winners[0].id,
      winner_ids: winners.map((winner) => winner.id),
      // Giữ sequence nếu đã arm spin — tránh Display reset đồng hồ 12s.
      sequence: database.state.phase === "spinning"
        ? database.state.sequence
        : database.state.sequence + 1,
    };
    return winners;
  });
}

export async function demoArmSpin(prizeId: string) {
  return mutate((database) => {
    const prize = database.prizes.find((item) => item.id === prizeId && item.is_active);
    if (!prize) throw new Error("Giải thưởng không tồn tại hoặc đã tắt");
    database.state.phase = "spinning";
    database.state.prize_id = prizeId;
    database.state.winner_id = null;
    database.state.winner_ids = [];
    database.state.sequence += 1;
  });
}

export async function demoSetPhase(
  phase: DrawState["phase"],
  options?: { winnerId?: string; prizeId?: string | null },
) {
  return mutate((database) => {
    if (options?.winnerId && database.state.winner_id !== options.winnerId) return;
    database.state.phase = phase;
    if (phase === "idle") {
      database.state.winner_id = null;
      database.state.winner_ids = [];
      if (options && "prizeId" in options) {
        database.state.prize_id = options.prizeId ?? null;
      }
      database.state.sequence += 1;
    }
  });
}

export async function demoState(): Promise<DrawState> {
  const database = await readDatabase();
  const winnerIds = database.state.winner_ids?.length
    ? database.state.winner_ids
    : database.state.winner_id ? [database.state.winner_id] : [];
  const winners = winnerIds
    .map((id) => database.winners.find((winner) => winner.id === id))
    .filter((winner): winner is Winner => {
      if (!winner) return false;
      return (winner.status ?? "awarded") === "awarded";
    });
  const prize = database.state.prize_id
    ? database.prizes.find((item) => item.id === database.state.prize_id)
    : winners[0]
      ? database.prizes.find((item) => item.id === winners[0].prize_id)
      : null;
  return {
    ...database.state,
    prize_name: prize?.name ?? winners[0]?.prize_name ?? null,
    prize_description: prize?.description ?? null,
    winner_ids: winners.map((winner) => winner.id),
    winner: winners[0] ?? null,
    winners,
  };
}

export async function demoForfeitWinner(winnerId: string) {
  return mutate((database) => {
    const winner = database.winners.find((item) => item.id === winnerId);
    if (!winner) throw new Error("Không tìm thấy người trúng thưởng");
    if ((winner.status ?? "awarded") !== "awarded") {
      throw new Error("Người này đã được đánh dấu không nhận giải");
    }
    winner.status = "forfeited";
    winner.forfeited_at = new Date().toISOString();

    const currentIds = database.state.winner_ids?.length
      ? database.state.winner_ids
      : database.state.winner_id ? [database.state.winner_id] : [];
    const nextIds = currentIds.filter((id) => id !== winnerId);
    const wasOnDisplay = currentIds.includes(winnerId);

    if (wasOnDisplay) {
      if (!nextIds.length) {
        database.state.phase = "idle";
        database.state.winner_id = null;
        database.state.winner_ids = [];
      } else {
        database.state.phase = "winner";
        database.state.winner_id = nextIds[0];
        database.state.winner_ids = nextIds;
      }
      database.state.sequence += 1;
    }

    const prize = database.prizes.find((item) => item.id === winner.prize_id);
    const remainingAwarded = database.winners.filter(
      (item) => item.prize_id === winner.prize_id && (item.status ?? "awarded") === "awarded",
    ).length;

    return {
      winner,
      remaining_awarded: remainingAwarded,
      remaining_slots: Math.max((prize?.quantity ?? 0) - remainingAwarded, 0),
    };
  });
}

export async function demoReset() {
  return mutate(async (database) => {
    await backupWinnersSession(database.winners, "offline");
    database.winners = [];
    database.employees.forEach((employee) => { employee.won_at = null; });
    database.state = {
      phase: "idle",
      prize_id: null,
      winner_id: null,
      winner_ids: [],
      sequence: database.state.sequence + 1,
    };
  });
}
