"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  Award, ChevronRight, CircleGauge, Download, Gift, History, ListFilter,
  LoaderCircle, MonitorPlay, MonitorUp, Pencil, Plus, RefreshCcw, Search, Sparkles,
  Trash2, Upload, UserX, Users, X, Archive,
} from "lucide-react";
import { parseEmployeeFile } from "@/lib/import-employees";
import { formatEmployeeName, type Employee, type ImportEmployee, type Prize, type Winner } from "@/types";
import { DataSourceBadge } from "@/components/data-source-badge";

type Tab = "draw" | "employees" | "prizes" | "history";
type EmployeeDraft = Pick<Employee, "employee_code" | "title" | "full_name" | "department" | "is_active"> & { id?: string };
type PrizeDraft = Pick<Prize, "name" | "description" | "quantity" | "sort_order" | "is_active"> & { id?: string };

interface WinnersSessionBackup {
  backedUpAt: string;
  source: "offline" | "supabase";
  winnerCount: number;
  winners: Winner[];
}

const emptyEmployee: EmployeeDraft = { employee_code: "", title: "", full_name: "", department: "", is_active: true };
const emptyPrize: PrizeDraft = { name: "", description: "", quantity: 1, sort_order: 0, is_active: true };

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Yêu cầu thất bại");
  return body;
}

export function AdminDashboard() {
  const [tab, setTab] = useState<Tab>("draw");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [winners, setWinners] = useState<Winner[]>([]);
  const [selectedPrize, setSelectedPrize] = useState("");
  const [loading, setLoading] = useState(true);
  const [drawing, setDrawing] = useState(false);
  const [drawCount, setDrawCount] = useState(1);
  const [spinSeconds, setSpinSeconds] = useState(12);
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [employeeDraft, setEmployeeDraft] = useState<EmployeeDraft | null>(null);
  const [prizeDraft, setPrizeDraft] = useState<PrizeDraft | null>(null);
  const [importRows, setImportRows] = useState<ImportEmployee[]>([]);
  const [importErrors, setImportErrors] = useState<{ row: number; message: string }[]>([]);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [importing, setImporting] = useState(false);
  const [sessionBackup, setSessionBackup] = useState<WinnersSessionBackup | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupLoading, setBackupLoading] = useState(false);
  const [backupAvailable, setBackupAvailable] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async () => {
    try {
      const [employeeData, prizeData, winnerData] = await Promise.all([
        request<Employee[]>("/api/employees"),
        request<Prize[]>("/api/prizes"),
        request<Winner[]>("/api/draw"),
      ]);
      setEmployees(employeeData);
      setPrizes(prizeData);
      setWinners(winnerData);
      setSelectedPrize((current) => current || prizeData.find((prize) => prize.is_active)?.id || "");
      setNotice(null);
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "Không tải được dữ liệu" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadData(), 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const status = await request<{ localStorageWritable: boolean }>("/api/data-source");
        if (!cancelled) setBackupAvailable(status.localStorageWritable);
      } catch {
        // Giữ mặc định nếu không đọc được trạng thái.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const eligible = employees.filter((employee) => employee.is_active && !employee.won_at).length;
  const currentPrize = prizes.find((prize) => prize.id === selectedPrize);
  const remainingPrizeSlots = currentPrize
    ? Math.max(0, currentPrize.quantity - (currentPrize.awarded ?? 0))
    : 0;
  const maxDrawCount = Math.min(10, eligible, remainingPrizeSlots);
  const selectedDrawCount = maxDrawCount > 0 ? Math.min(Math.max(1, drawCount), maxDrawCount) : 1;
  const filteredEmployees = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("vi");
    if (!term) return employees;
    return employees.filter((employee) =>
      [employee.employee_code, employee.title, employee.full_name, employee.department ?? ""]
        .some((value) => value.toLocaleLowerCase("vi").includes(term)),
    );
  }, [employees, search]);

  const importImpact = useMemo(() => {
    if (!importRows.length) return { willRemove: 0, keptForHistory: 0 };
    const codes = new Set(importRows.map((row) => row.employee_code.toLocaleLowerCase("vi")));
    const winnerIds = new Set(winners.map((winner) => winner.employee_id));
    const outsideFile = employees.filter(
      (employee) => !codes.has(employee.employee_code.toLocaleLowerCase("vi")),
    );
    return {
      willRemove: outsideFile.filter((employee) => !winnerIds.has(employee.id)).length,
      keptForHistory: outsideFile.filter((employee) => winnerIds.has(employee.id)).length,
    };
  }, [importRows, employees, winners]);

  function flash(type: "ok" | "error", text: string) {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), 4500);
  }

  async function saveEmployee() {
    if (!employeeDraft) return;
    try {
      await request("/api/employees", {
        method: employeeDraft.id ? "PATCH" : "POST",
        body: JSON.stringify(employeeDraft),
      });
      setEmployeeDraft(null);
      flash("ok", "Đã lưu nhân viên");
      await loadData();
    } catch (error) {
      flash("error", error instanceof Error ? error.message : "Không thể lưu");
    }
  }

  async function deleteEmployee(employee: Employee) {
    if (!window.confirm(`Xóa ${employee.full_name} khỏi danh sách?`)) return;
    try {
      await request("/api/employees", { method: "DELETE", body: JSON.stringify({ id: employee.id }) });
      flash("ok", "Đã xóa nhân viên");
      await loadData();
    } catch (error) {
      flash("error", error instanceof Error ? error.message : "Không thể xóa");
    }
  }

  async function savePrize() {
    if (!prizeDraft) return;
    try {
      await request("/api/prizes", { method: "POST", body: JSON.stringify(prizeDraft) });
      setPrizeDraft(null);
      flash("ok", "Đã lưu hạng mục giải");
      await loadData();
    } catch (error) {
      flash("error", error instanceof Error ? error.message : "Không thể lưu");
    }
  }

  async function deletePrize(prize: Prize) {
    if (!window.confirm(`Xóa hạng mục “${prize.name}”?`)) return;
    try {
      await request("/api/prizes", { method: "DELETE", body: JSON.stringify({ id: prize.id }) });
      flash("ok", "Đã xóa hạng mục");
      await loadData();
    } catch (error) {
      flash("error", error instanceof Error ? error.message : "Không thể xóa");
    }
  }

  async function handleFile(file?: File) {
    if (!file) return;
    const parsed = await parseEmployeeFile(file);
    setImportRows(parsed.valid);
    setImportErrors(parsed.errors);
    setImportMode("merge");
  }

  async function confirmImport() {
    if (!importRows.length) return;
    if (importMode === "replace") {
      const parts = [
        `Chỉ dùng file mới: sẽ cập nhật/thêm ${importRows.length} nhân viên.`,
        importImpact.willRemove > 0
          ? `Xóa ${importImpact.willRemove} nhân viên cũ không có trong file.`
          : "Không có nhân viên cũ nào bị xóa.",
        importImpact.keptForHistory > 0
          ? `Giữ ${importImpact.keptForHistory} người đã trúng thưởng (lịch sử) dù không có trong file.`
          : "",
      ].filter(Boolean);
      if (!window.confirm(parts.join("\n\n"))) return;
    }
    setImporting(true);
    try {
      const result = await request<{ removed?: number }>("/api/employees", {
        method: "POST",
        body: JSON.stringify({ mode: importMode, employees: importRows }),
      });
      const removed = result.removed ?? 0;
      flash(
        "ok",
        importMode === "replace"
          ? `Đã thay bằng file mới · ${importRows.length} nhân viên${removed ? ` · đã xóa ${removed} cũ` : ""}`
          : `Đã gộp ${importRows.length} nhân viên (giữ dữ liệu cũ không trùng)`,
      );
      setImportRows([]);
      setImportErrors([]);
      setImportMode("merge");
      if (fileRef.current) fileRef.current.value = "";
      await loadData();
    } catch (error) {
      flash("error", error instanceof Error ? error.message : "Import thất bại");
    } finally {
      setImporting(false);
    }
  }

  async function draw() {
    if (!selectedPrize) return flash("error", "Hãy chọn một hạng mục giải");
    if (maxDrawCount <= 0) return flash("error", "Không còn suất để quay");
    const count = selectedDrawCount;
    const prize = prizes.find((item) => item.id === selectedPrize);
    // Báo Display spin ngay (cùng trình duyệt / máy), không chờ API.
    try {
      const bus = new BroadcastChannel("mb-lucky-draw");
      bus.postMessage({
        type: "spin-start",
        count,
        prize_id: selectedPrize,
        prize_name: prize?.name ?? "",
        prize_description: prize?.description ?? "",
      });
      bus.close();
    } catch {
      // BroadcastChannel không hỗ trợ — Display vẫn poll /api/state
    }
    setDrawing(true);
    try {
      const result = await request<{ winners: Winner[] }>("/api/draw", {
        method: "POST",
        body: JSON.stringify({ action: "draw", prize_id: selectedPrize, count, spin_seconds: spinSeconds }),
      });
      flash(
        "ok",
        result.winners.length === 1
          ? `Kết quả: ${formatEmployeeName(result.winners[0])}`
          : `Đã tìm thấy ${result.winners.length} người trúng thưởng`,
      );
      await loadData();
    } catch (error) {
      flash("error", error instanceof Error ? error.message : "Không thể quay");
    } finally {
      setDrawing(false);
    }
  }

  async function returnToIdle() {
    try {
      await request("/api/draw", {
        method: "POST",
        body: JSON.stringify({
          action: "idle",
          prize_id: selectedPrize || null,
        }),
      });
      flash(
        "ok",
        selectedPrize
          ? `Đã về màn chờ · chuẩn bị ${prizes.find((prize) => prize.id === selectedPrize)?.name ?? "giải tiếp theo"}`
          : "Đã đưa Display về màn chờ",
      );
    } catch (error) {
      flash("error", error instanceof Error ? error.message : "Không thể về màn chờ");
    }
  }

  async function resetAll() {
    try {
      await request("/api/draw", { method: "POST", body: JSON.stringify({ action: "reset" }) });
      flash("ok", "Reset OK");
      await loadData();
    } catch (error) {
      flash("error", error instanceof Error ? error.message : "Không thể reset");
    }
  }

  async function viewBackup() {
    setBackupLoading(true);
    setBackupOpen(true);
    try {
      const data = await request<WinnersSessionBackup | { empty: true }>("/api/winners-backup");
      if ("empty" in data && data.empty) {
        setSessionBackup(null);
      } else {
        setSessionBackup(data as WinnersSessionBackup);
      }
    } catch (error) {
      setBackupOpen(false);
      flash("error", error instanceof Error ? error.message : "Không đọc được backup");
    } finally {
      setBackupLoading(false);
    }
  }

  async function forfeitWinner(winner: Winner) {
    if ((winner.status ?? "awarded") !== "awarded") return;
    if (!window.confirm(
      `Đánh dấu ${formatEmployeeName(winner)} không nhận giải?\n\nChỉ hủy người này. Các người khác trong cùng vòng vẫn giữ giải. Người này sẽ không được quay lại.`,
    )) return;
    try {
      const result = await request<{ remaining_slots?: number }>("/api/draw", {
        method: "POST",
        body: JSON.stringify({ action: "forfeit", winner_id: winner.id }),
      });
      const slots = result.remaining_slots;
      flash(
        "ok",
        typeof slots === "number"
          ? `Đã trả 1 suất · ${formatEmployeeName(winner)}. Còn ${slots} suất — có thể quay 1 người thay thế.`
          : `Đã trả 1 suất · ${formatEmployeeName(winner)}. Có thể quay lại.`,
      );
      await loadData();
    } catch (error) {
      flash("error", error instanceof Error ? error.message : "Không thể hủy giải");
    }
  }

  const navigation: { id: Tab; label: string; icon: typeof Gift }[] = [
    { id: "draw", label: "Điều khiển quay", icon: Sparkles },
    { id: "employees", label: "Danh sách nhân viên", icon: Users },
    { id: "prizes", label: "Hạng mục giải", icon: Gift },
    { id: "history", label: "Lịch sử trúng", icon: History },
  ];

  return (
    <main className="admin-dark min-h-screen text-[#edf4ff] [font-family:var(--font-bosch-sans),var(--font-be-vietnam),sans-serif]">
      <header className="sticky top-0 z-30 flex h-20 items-center border-b border-white/10 bg-[#04091c]/85 px-5 backdrop-blur-xl lg:px-8">
        <Image
          src="/brand/bosch/bosch-logo.png"
          alt="BOSCH"
          width={306}
          height={82}
          priority
          className="h-8 w-auto drop-shadow-[0_2px_14px_rgba(124,224,255,.35)]"
        />
        <div className="ml-4 border-l border-white/15 pl-4">
          <div className="font-bold tracking-tight text-white">Lucky Draw Console</div>
          <div className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#7ce0ff]">
            Boost 27 · BGSW Lucky Draw
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <DataSourceBadge
            onChanged={loadData}
            onNotice={(type, text) => flash(type, text)}
          />
          <a href="/display" target="_blank" className="btn btn-ghost text-sm">
            <MonitorUp size={17} /> <span className="hidden sm:inline">Mở Display</span>
          </a>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-5rem)]">
        <aside className="hidden w-64 shrink-0 border-r border-white/10 bg-black/20 p-4 lg:block">
          <nav className="space-y-1">
            {navigation.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => setTab(id)}
                className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition ${
                  tab === id
                    ? "bg-gradient-to-r from-[#188eef] to-[#3fa1f2] text-white shadow-lg shadow-sky-900/40"
                    : "text-white/65 hover:bg-white/8 hover:text-white"
                }`}>
                <Icon size={18} /> {label}
                {tab === id && <ChevronRight size={16} className="ml-auto" />}
              </button>
            ))}
          </nav>
        </aside>

        <section className="min-w-0 flex-1 p-4 pb-24 md:p-8">
          {notice && (
            <div className={`fixed right-5 top-24 z-50 max-w-md rounded-xl px-5 py-3 text-sm font-medium text-white shadow-2xl ${
              notice.type === "ok" ? "bg-emerald-600" : "bg-red-600"
            }`}>{notice.text}</div>
          )}

          {loading ? (
            <div className="grid h-72 place-items-center text-white/40"><LoaderCircle className="animate-spin" size={34} /></div>
          ) : (
            <>
              {tab === "draw" && (
                <div className="mx-auto max-w-6xl">
                  <div className="mb-7">
                    <p className="text-xs font-bold uppercase tracking-[.22em] text-cyan-300/90">Live operation</p>
                    <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">Điều khiển quay số</h1>
                    <p className="mt-2 text-sm text-white/50">Kết quả được chốt an toàn trước khi animation chạy trên màn hình LED.</p>
                  </div>

                  <div className="grid gap-4 md:grid-cols-3">
                    <Metric icon={Users} label="Còn trong vòng quay" value={eligible} note={`Tổng ${employees.length} nhân viên`} />
                    <Metric icon={Award} label="Đã trao giải" value={winners.filter((w) => (w.status ?? "awarded") === "awarded").length} note="Trong chương trình" />
                    <Metric icon={CircleGauge} label="Tiến độ chương trình" value={`${prizes.reduce((n,p)=>n+(p.awarded??0),0)}/${prizes.reduce((n,p)=>n+p.quantity,0)}`} note="Tất cả hạng mục" />
                  </div>

                  <div className="mt-6 grid gap-6 xl:grid-cols-[1.45fr_.75fr] xl:items-stretch">
                    <div className="panel relative overflow-hidden p-6 md:p-10">
                      <div className="absolute right-0 top-0 h-40 w-40 rounded-bl-full bg-sky-500/10" />
                      <div className="relative">
                        <label className="text-xs font-bold uppercase tracking-[.17em] text-white/40">Hạng mục đang quay</label>
                        <select className="input mt-3 h-14 text-lg font-semibold" value={selectedPrize} onChange={(event) => setSelectedPrize(event.target.value)}>
                          <option value="">Chọn giải thưởng</option>
                          {prizes.filter((prize) => prize.is_active).map((prize) => (
                            <option key={prize.id} value={prize.id}>{prize.name} — {prize.awarded ?? 0}/{prize.quantity}</option>
                          ))}
                        </select>

                        <div className="my-9 flex items-center gap-4">
                          <span className="h-px flex-1 bg-white/10" />
                          <div className="relative grid size-28 place-items-center rounded-full bg-sky-500/15">
                            <span className="absolute inset-2 rounded-full border border-violet-300/20" />
                            <Sparkles className="text-cyan-300" size={38} />
                          </div>
                          <span className="h-px flex-1 bg-white/10" />
                        </div>

                        <div className="grid gap-3 sm:grid-cols-[.75fr_.75fr_1fr]">
                          <label className="block">
                            <span className="mb-2 block text-xs font-bold uppercase tracking-[.17em] text-white/40">Số người mỗi vòng</span>
                            <select
                              className="input h-16 text-lg font-semibold"
                              value={selectedDrawCount}
                              disabled={drawing || maxDrawCount === 0}
                              onChange={(event) => setDrawCount(Number(event.target.value))}
                            >
                              {Array.from({ length: Math.max(1, maxDrawCount) }, (_, index) => index + 1).map((count) => (
                                <option key={count} value={count}>
                                  {count} người
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block">
                            <span className="mb-2 block text-xs font-bold uppercase tracking-[.17em] text-white/40">Thời gian quay</span>
                            <select
                              className="input h-16 text-lg font-semibold"
                              value={spinSeconds}
                              disabled={drawing}
                              onChange={(event) => setSpinSeconds(Number(event.target.value))}
                            >
                              {[5, 8, 10, 12, 15, 20, 30].map((seconds) => (
                                <option key={seconds} value={seconds}>
                                  {seconds} giây
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="flex flex-col justify-end">
                            <button className="btn btn-primary h-16 w-full text-lg" disabled={drawing || !selectedPrize || maxDrawCount === 0} onClick={() => void draw()}>
                              {drawing ? <><LoaderCircle className="animate-spin" /> Đang quay...</> : <><Sparkles /> Quay {selectedDrawCount} người</>}
                            </button>
                          </div>
                        </div>
                        <button className="btn btn-ghost mt-3 h-12 w-full text-sm" disabled={drawing} onClick={() => void returnToIdle()}>
                          <MonitorPlay size={17} /> Về màn hình chờ
                        </button>
                        <p className="mt-4 text-center text-xs text-white/40">
                          {currentPrize
                            ? `Còn ${remainingPrizeSlots} suất cho ${currentPrize.name}. Tối đa mỗi vòng: ${maxDrawCount || 0}/10.`
                            : "Chọn hạng mục để kích hoạt nút quay"}
                        </p>
                      </div>
                    </div>

                    <div className="panel flex h-full min-h-[420px] max-h-[min(760px,calc(100vh-10rem))] flex-col p-6">
                      <div className="flex shrink-0 items-center justify-between">
                        <h2 className="font-bold text-white">Kết quả gần nhất</h2>
                        <button className="text-xs font-semibold text-cyan-300" onClick={() => setTab("history")}>
                          Xem tất cả · {winners.length}
                        </button>
                      </div>
                      <div className="mt-5 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,.25)_transparent]">
                        {winners.map((winner, index) => (
                          <div key={winner.id} className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[.04] p-3">
                            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-violet-500/20 text-sm font-bold text-cyan-300">{index + 1}</div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-white">{formatEmployeeName(winner)}</p>
                              <p className="truncate text-xs text-white/40">
                                {winner.prize_name}
                                {(winner.status ?? "awarded") === "forfeited" ? " · Không nhận giải" : ""}
                              </p>
                            </div>
                            {(winner.status ?? "awarded") === "awarded" && (
                              <button
                                type="button"
                                className="shrink-0 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/15"
                                onClick={() => void forfeitWinner(winner)}
                              >
                                Không nhận
                              </button>
                            )}
                          </div>
                        ))}
                        {!winners.length && <Empty text="Chưa có kết quả trúng thưởng" />}
                      </div>
                      <div className={`mt-6 grid shrink-0 gap-2 ${backupAvailable ? "sm:grid-cols-2" : ""}`}>
                        {backupAvailable && (
                          <button className="btn btn-ghost w-full text-sm" onClick={() => void viewBackup()}>
                            <Archive size={16} /> Backup
                          </button>
                        )}
                        <button className="btn btn-danger w-full text-sm" onClick={() => void resetAll()}>
                          <RefreshCcw size={16} /> Reset
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {tab === "employees" && (
                <div className="mx-auto max-w-7xl">
                  <SectionTitle eyebrow="Data management" title="Danh sách nhân viên" subtitle={`${employees.length} nhân viên · ${eligible} người đủ điều kiện`}>
                    <input ref={fileRef} className="hidden" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => void handleFile(event.target.files?.[0])} />
                    <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}><Upload size={17} /> Import Excel/CSV</button>
                    <button className="btn btn-primary" onClick={() => setEmployeeDraft(emptyEmployee)}><Plus size={17} /> Thêm nhân viên</button>
                  </SectionTitle>
                  <p className="mb-5 text-xs text-white/40">
                    Excel/CSV: cột <span className="text-white/65">Mã số nhân viên</span>, <span className="text-white/65">Họ tên</span> (bắt buộc); <span className="text-white/65">Danh xưng</span>, <span className="text-white/65">Phòng ban</span> (tùy chọn — không có thì không hiện).
                  </p>
                  {(importRows.length > 0 || importErrors.length > 0) && (
                    <div className="panel mb-5 border-violet-400/30 p-5">
                      <div className="flex flex-wrap items-start gap-3">
                        <Download className="mt-1 text-cyan-300" />
                        <div className="min-w-[220px] flex-1">
                          <p className="font-semibold text-white">Xem trước dữ liệu import</p>
                          <p className="text-xs text-white/45">{importRows.length} dòng hợp lệ · {importErrors.length} dòng lỗi</p>
                          <div className="mt-4 space-y-2">
                            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/[.03] px-3 py-2.5 text-sm text-white/80 hover:bg-white/[.06]">
                              <input
                                type="radio"
                                className="mt-1"
                                name="import-mode"
                                checked={importMode === "merge"}
                                onChange={() => setImportMode("merge")}
                              />
                              <span>
                                <span className="font-semibold text-white">Gộp với dữ liệu hiện có</span>
                                <span className="mt-0.5 block text-xs text-white/45">Cập nhật mã trùng · giữ nhân viên cũ không có trong file</span>
                              </span>
                            </label>
                            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/[.03] px-3 py-2.5 text-sm text-white/80 hover:bg-white/[.06]">
                              <input
                                type="radio"
                                className="mt-1"
                                name="import-mode"
                                checked={importMode === "replace"}
                                onChange={() => setImportMode("replace")}
                              />
                              <span>
                                <span className="font-semibold text-white">Chỉ dùng file mới</span>
                                <span className="mt-0.5 block text-xs text-white/45">
                                  Xóa nhân viên không có trong file
                                  {importMode === "replace" && importImpact.willRemove > 0
                                    ? ` · sẽ xóa khoảng ${importImpact.willRemove} người`
                                    : ""}
                                  {importMode === "replace" && importImpact.keptForHistory > 0
                                    ? ` · giữ ${importImpact.keptForHistory} người đã trúng (lịch sử)`
                                    : ""}
                                </span>
                              </span>
                            </label>
                          </div>
                        </div>
                        <button className="btn btn-primary ml-auto" disabled={!importRows.length || importing} onClick={() => void confirmImport()}>
                          {importing ? "Đang import…" : "Xác nhận import"}
                        </button>
                        <button
                          className="btn btn-ghost"
                          disabled={importing}
                          onClick={() => {
                            setImportRows([]);
                            setImportErrors([]);
                            setImportMode("merge");
                          }}
                        >
                          Hủy
                        </button>
                      </div>
                      {importErrors.length > 0 && <p className="mt-3 text-xs text-rose-300">{importErrors.slice(0, 4).map((error) => `Dòng ${error.row}: ${error.message}`).join(" · ")}</p>}
                    </div>
                  )}

                  <div className="panel overflow-hidden">
                    <div className="flex flex-wrap gap-3 border-b border-white/10 p-4">
                      <div className="relative min-w-[240px] flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35" size={17} />
                        <input className="input pl-10" placeholder="Tìm mã, danh xưng, họ tên hoặc phòng ban..." value={search} onChange={(event) => setSearch(event.target.value)} />
                      </div>
                      <button className="btn btn-ghost"><ListFilter size={17} /> {filteredEmployees.length} kết quả</button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[960px] text-left text-sm">
                        <thead className="bg-white/[.04] text-[11px] uppercase tracking-wider text-white/40">
                          <tr>
                            <th className="px-5 py-4">Mã số NV</th>
                            <th className="px-5 py-4">Danh xưng</th>
                            <th className="px-5 py-4">Họ và tên</th>
                            <th className="px-5 py-4">Phòng ban</th>
                            <th className="px-5 py-4">Trạng thái</th>
                            <th className="px-5 py-4 text-right">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/8">
                          {filteredEmployees.map((employee) => (
                            <tr key={employee.id} className="hover:bg-white/[.04]">
                              <td className="px-5 py-4 font-mono font-bold text-cyan-300">{employee.employee_code}</td>
                              <td className="px-5 py-4 text-white/55">{employee.title || "—"}</td>
                              <td className="px-5 py-4 font-semibold text-white">{employee.full_name}</td>
                              <td className="px-5 py-4 text-white/60">{employee.department || "—"}</td>
                              <td className="px-5 py-4"><Status employee={employee} /></td>
                              <td className="px-5 py-4 text-right">
                                <button aria-label="Sửa" className="p-2 text-white/40 hover:text-cyan-300" onClick={() => setEmployeeDraft({ id: employee.id, employee_code: employee.employee_code, title: employee.title, full_name: employee.full_name, department: employee.department ?? "", is_active: employee.is_active })}><Pencil size={16} /></button>
                                <button aria-label="Xóa" className="p-2 text-white/40 hover:text-rose-300" onClick={() => void deleteEmployee(employee)}><Trash2 size={16} /></button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!filteredEmployees.length && <Empty text="Không tìm thấy nhân viên phù hợp" />}
                    </div>
                  </div>
                </div>
              )}

              {tab === "prizes" && (
                <div className="mx-auto max-w-5xl">
                  <SectionTitle eyebrow="Prize setup" title="Hạng mục giải thưởng" subtitle="Thiết lập số lượng và thứ tự quay">
                    <button className="btn btn-primary" onClick={() => setPrizeDraft({ ...emptyPrize, sort_order: prizes.length + 1 })}><Plus size={17} /> Thêm hạng mục</button>
                  </SectionTitle>
                  <div className="grid gap-4 md:grid-cols-2">
                    {prizes.map((prize) => (
                      <article key={prize.id} className="panel group relative overflow-hidden p-6">
                        <div className="absolute -right-10 -top-10 size-32 rounded-full bg-violet-500/10 transition group-hover:scale-125" />
                        <div className="relative flex items-start">
                          <div className="grid size-12 place-items-center rounded-xl bg-violet-600 text-white"><Gift size={22} /></div>
                          <div className="ml-4">
                            <p className="font-bold text-white">{prize.name}</p>
                            {prize.description?.trim() ? (
                              <p className="mt-1 text-sm text-cyan-300/80">{prize.description}</p>
                            ) : null}
                            <p className="mt-1 text-xs text-white/40">Thứ tự {prize.sort_order} · {prize.is_active ? "Đang hoạt động" : "Đã tắt"}</p>
                          </div>
                          <div className="ml-auto flex">
                            <button className="p-2 text-white/40 hover:text-cyan-300" onClick={() => setPrizeDraft({ id: prize.id, name: prize.name, description: prize.description ?? "", quantity: prize.quantity, sort_order: prize.sort_order, is_active: prize.is_active })}><Pencil size={16} /></button>
                            <button className="p-2 text-white/40 hover:text-rose-300" onClick={() => void deletePrize(prize)}><Trash2 size={16} /></button>
                          </div>
                        </div>
                        <div className="relative mt-7 flex items-end justify-between">
                          <div><span className="text-3xl font-bold text-white">{prize.awarded ?? 0}</span><span className="text-white/40"> / {prize.quantity} đã trao</span></div>
                          <span className="text-xs font-bold text-cyan-300">{Math.round(((prize.awarded ?? 0) / prize.quantity) * 100)}%</span>
                        </div>
                        <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-600 via-fuchsia-500 to-cyan-400" style={{ width: `${Math.min(100, ((prize.awarded ?? 0) / prize.quantity) * 100)}%` }} /></div>
                      </article>
                    ))}
                    {!prizes.length && <Empty text="Chưa có hạng mục giải thưởng" />}
                  </div>
                </div>
              )}

              {tab === "history" && (
                <div className="mx-auto max-w-6xl">
                  <SectionTitle eyebrow="Winner archive" title="Lịch sử trúng thưởng" subtitle={`${winners.length} kết quả đã được ghi nhận`}>
                    {backupAvailable && (
                      <button className="btn btn-ghost" onClick={() => void viewBackup()}><Archive size={17} /> Backup</button>
                    )}
                    <button className="btn btn-ghost" onClick={() => void resetAll()}><RefreshCcw size={17} /> Reset</button>
                  </SectionTitle>
                  <div className="panel overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[860px] text-left text-sm">
                        <thead className="bg-white/[.04] text-[11px] uppercase tracking-wider text-white/40">
                          <tr>
                            <th className="px-5 py-4">Thời gian</th>
                            <th className="px-5 py-4">Mã NV</th>
                            <th className="px-5 py-4">Người trúng</th>
                            <th className="px-5 py-4">Phòng ban</th>
                            <th className="px-5 py-4">Giải thưởng</th>
                            <th className="px-5 py-4">Trạng thái</th>
                            <th className="px-5 py-4 text-right">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/8">
                          {winners.map((winner) => {
                            const forfeited = (winner.status ?? "awarded") === "forfeited";
                            return (
                              <tr key={winner.id} className={forfeited ? "bg-white/[.02]" : undefined}>
                                <td className="px-5 py-4 text-white/40">
                                  {new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "medium" }).format(new Date(winner.won_at))}
                                </td>
                                <td className="px-5 py-4 font-mono font-bold text-cyan-300">{winner.employee_code}</td>
                                <td className="px-5 py-4 font-semibold text-white">{formatEmployeeName(winner)}</td>
                                <td className="px-5 py-4 text-white/60">{winner.department || "—"}</td>
                                <td className="px-5 py-4">
                                  <span className="rounded-full bg-amber-400/15 px-3 py-1 text-xs font-bold text-amber-300">{winner.prize_name}</span>
                                </td>
                                <td className="px-5 py-4">
                                  {forfeited
                                    ? <span className="rounded-full bg-rose-400/15 px-3 py-1 text-xs font-semibold text-rose-300">Không nhận giải</span>
                                    : <span className="rounded-full bg-emerald-400/15 px-3 py-1 text-xs font-semibold text-emerald-300">Đã trao</span>}
                                </td>
                                <td className="px-5 py-4 text-right">
                                  {!forfeited && (
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/15"
                                      onClick={() => void forfeitWinner(winner)}
                                    >
                                      <UserX size={14} /> Không nhận giải
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {!winners.length && <Empty text="Chưa có người trúng thưởng" />}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <nav className="fixed inset-x-3 bottom-3 z-40 flex justify-around rounded-2xl border border-white/10 bg-[#0a0618]/95 p-2 shadow-2xl backdrop-blur lg:hidden">
        {navigation.map(({ id, label, icon: Icon }) => <button key={id} className={`grid min-w-16 place-items-center gap-1 rounded-xl px-2 py-2 text-[10px] ${tab === id ? "bg-violet-700 text-white" : "text-white/45"}`} onClick={() => setTab(id)}><Icon size={18} />{label.split(" ")[0]}</button>)}
      </nav>

      {backupOpen && (
        <Modal
          title="Backup phiên trước"
          wide
          onClose={() => {
            setBackupOpen(false);
            setSessionBackup(null);
          }}
        >
          {backupLoading ? (
            <div className="grid h-40 place-items-center text-white/40">
              <LoaderCircle className="animate-spin" size={28} />
            </div>
          ) : !sessionBackup ? (
            <Empty text="Chưa có backup" />
          ) : (
            <>
              <p className="mb-4 text-xs text-white/45">
                {sessionBackup.winnerCount} người · {sessionBackup.source} ·{" "}
                {new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "medium" }).format(new Date(sessionBackup.backedUpAt))}
              </p>
              <div className="max-h-[55vh] overflow-y-auto overscroll-contain [scrollbar-width:thin]">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="sticky top-0 bg-[#161022] text-[11px] uppercase tracking-wider text-white/40">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Mã NV</th>
                      <th className="px-3 py-2">Tên</th>
                      <th className="px-3 py-2">Giải</th>
                      <th className="px-3 py-2">TT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {sessionBackup.winners.map((winner, index) => (
                      <tr key={winner.id}>
                        <td className="px-3 py-2.5 text-white/35">{index + 1}</td>
                        <td className="px-3 py-2.5 font-mono text-cyan-300">{winner.employee_code}</td>
                        <td className="px-3 py-2.5 font-semibold text-white">{formatEmployeeName(winner)}</td>
                        <td className="px-3 py-2.5 text-white/70">{winner.prize_name}</td>
                        <td className="px-3 py-2.5 text-white/50">
                          {(winner.status ?? "awarded") === "forfeited" ? "Forfeit" : "OK"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Modal>
      )}

      {employeeDraft && (
        <Modal title={employeeDraft.id ? "Chỉnh sửa nhân viên" : "Thêm nhân viên"} onClose={() => setEmployeeDraft(null)}>
          <Field label="Mã số nhân viên"><input className="input" value={employeeDraft.employee_code} onChange={(event) => setEmployeeDraft({ ...employeeDraft, employee_code: event.target.value })} /></Field>
          <Field label="Danh xưng (tùy chọn)"><input className="input" placeholder="Anh / Chị / Ông / Bà… — để trống nếu không dùng" value={employeeDraft.title} onChange={(event) => setEmployeeDraft({ ...employeeDraft, title: event.target.value })} /></Field>
          <Field label="Họ và tên"><input className="input" value={employeeDraft.full_name} onChange={(event) => setEmployeeDraft({ ...employeeDraft, full_name: event.target.value })} /></Field>
          <Field label="Phòng ban"><input className="input" placeholder="VD: Kinh doanh, Nhân sự…" value={employeeDraft.department} onChange={(event) => setEmployeeDraft({ ...employeeDraft, department: event.target.value })} /></Field>
          <label className="flex items-center gap-3 text-sm text-white/80"><input type="checkbox" checked={employeeDraft.is_active} onChange={(event) => setEmployeeDraft({ ...employeeDraft, is_active: event.target.checked })} /> Đủ điều kiện tham gia</label>
          <button className="btn btn-primary mt-6 w-full" onClick={saveEmployee}>Lưu nhân viên</button>
        </Modal>
      )}

      {prizeDraft && (
        <Modal title={prizeDraft.id ? "Chỉnh sửa hạng mục" : "Thêm hạng mục"} onClose={() => setPrizeDraft(null)}>
          <Field label="Tên giải thưởng"><input className="input" value={prizeDraft.name} onChange={(event) => setPrizeDraft({ ...prizeDraft, name: event.target.value })} /></Field>
          <Field label="Mô tả / giá trị giải">
            <input
              className="input"
              placeholder="VD: iPhone 16 Pro · 30.000.000đ"
              value={prizeDraft.description}
              onChange={(event) => setPrizeDraft({ ...prizeDraft, description: event.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Số lượng"><input className="input" type="number" min={1} value={prizeDraft.quantity} onChange={(event) => setPrizeDraft({ ...prizeDraft, quantity: Number(event.target.value) })} /></Field>
            <Field label="Thứ tự"><input className="input" type="number" value={prizeDraft.sort_order} onChange={(event) => setPrizeDraft({ ...prizeDraft, sort_order: Number(event.target.value) })} /></Field>
          </div>
          <label className="flex items-center gap-3 text-sm text-white/80"><input type="checkbox" checked={prizeDraft.is_active} onChange={(event) => setPrizeDraft({ ...prizeDraft, is_active: event.target.checked })} /> Hạng mục đang hoạt động</label>
          <button className="btn btn-primary mt-6 w-full" onClick={savePrize}>Lưu hạng mục</button>
        </Modal>
      )}
    </main>
  );
}

function Metric({ icon: Icon, label, value, note }: { icon: typeof Users; label: string; value: string | number; note: string }) {
  return <div className="panel flex items-center gap-4 p-5"><div className="grid size-12 place-items-center rounded-xl bg-violet-500/20 text-cyan-300"><Icon size={22} /></div><div><p className="text-xs text-white/40">{label}</p><p className="mt-1 text-2xl font-bold text-white">{value}</p><p className="text-[10px] text-white/35">{note}</p></div></div>;
}

function SectionTitle({ eyebrow, title, subtitle, children }: { eyebrow: string; title: string; subtitle: string; children?: React.ReactNode }) {
  return <div className="mb-6 flex flex-wrap items-end gap-4"><div><p className="text-xs font-bold uppercase tracking-[.22em] text-cyan-300/90">{eyebrow}</p><h1 className="mt-2 text-3xl font-bold tracking-tight text-white">{title}</h1><p className="mt-1 text-sm text-white/50">{subtitle}</p></div><div className="ml-auto flex flex-wrap gap-2">{children}</div></div>;
}

function Status({ employee }: { employee: Employee }) {
  if (employee.won_at) return <span className="rounded-full bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-300">Đã trúng</span>;
  if (!employee.is_active) return <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/45">Tạm tắt</span>;
  return <span className="rounded-full bg-emerald-400/15 px-3 py-1 text-xs font-semibold text-emerald-300">Hợp lệ</span>;
}

function Empty({ text }: { text: string }) {
  return <div className="grid min-h-32 place-items-center p-6 text-center text-sm text-white/35">{text}</div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="mb-4 block"><span className="mb-2 block text-xs font-bold uppercase tracking-wider text-white/40">{label}</span>{children}</label>;
}

function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="admin-dark fixed inset-0 z-[60] grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`panel w-full p-6 shadow-2xl ${wide ? "max-w-3xl" : "max-w-lg"}`}>
        <div className="mb-6 flex items-center">
          <h2 className="text-xl font-bold text-white">{title}</h2>
          <button className="ml-auto rounded-lg p-2 text-white/50 hover:bg-white/10 hover:text-white" onClick={onClose}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
