"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import confetti from "canvas-confetti";
import { Expand, RotateCw } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase";
import { formatEmployeeName, toVietnameseUpperCase, type DrawState, type Winner } from "@/types";

const LED_WIDTH = 2048;
const LED_HEIGHT = 1408;

const idleState: DrawState = {
  phase: "idle",
  sequence: 0,
  prize_id: null,
  winner_id: null,
  winner_ids: [],
  winner: null,
  winners: [],
};

const HOLO_COLORS = ["#34e2f2", "#3b8dff", "#8b5cf6", "#ff2fa0", "#ff8a5c", "#ffffff"];

const DRAW_CHANNEL = "mb-lucky-draw";

/** Quay nhiều người: mở kết quả từng người, cách nhau 3s. */
const REVEAL_STEP_MS = 3_000;
/** Poll thường xuyên — không phụ thuộc Realtime. */
const STATE_POLL_MS = 150;

function randomCode(length = 6) {
  return Array.from({ length }, () => Math.floor(Math.random() * 10)).join("");
}

export function LuckyDisplay() {
  const [state, setState] = useState<DrawState>(idleState);
  const [rollingCodes, setRollingCodes] = useState(["000000"]);
  const [error, setError] = useState("");
  const [scale, setScale] = useState(1);
  const [spinSlotCount, setSpinSlotCount] = useState(1);
  const [revealedCount, setRevealedCount] = useState(0);
  const firedRevealKey = useRef<string | null>(null);
  const revealSequence = useRef<number | null>(null);
  const revealTimer = useRef<number | null>(null);
  const ignoreIdleUntil = useRef(0);
  const activeWinners = state.winners?.length
    ? state.winners
    : state.winner ? [state.winner] : [];
  const totalWinners = activeWinners.length;
  const slotCount = Math.max(1, totalWinners || spinSlotCount);

  const loadState = useCallback(async () => {
    try {
      const response = await fetch("/api/state", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tải được trạng thái");
      setState((prev) => {
        // Tránh poll ghi đè spinning lạc quan bằng idle cũ trước khi API draw xong.
        if (
          body.phase === "idle" &&
          prev.phase === "spinning" &&
          Date.now() < ignoreIdleUntil.current
        ) {
          return {
            ...body,
            phase: "spinning",
            prize_id: prev.prize_id ?? body.prize_id,
            prize_name: prev.prize_name ?? body.prize_name,
            prize_description: prev.prize_description ?? body.prize_description,
          };
        }
        return body;
      });
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Mất kết nối");
    }
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlBg = html.style.backgroundColor;
    const prevBodyBg = body.style.backgroundColor;
    html.style.backgroundColor = "#0a0620";
    body.style.backgroundColor = "#0a0620";
    return () => {
      html.style.backgroundColor = prevHtmlBg;
      body.style.backgroundColor = prevBodyBg;
    };
  }, []);

  useEffect(() => {
    function fitLedStage() {
      const next = Math.min(window.innerWidth / LED_WIDTH, window.innerHeight / LED_HEIGHT);
      setScale(next);
    }
    fitLedStage();
    window.addEventListener("resize", fitLedStage);
    return () => window.removeEventListener("resize", fitLedStage);
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void loadState(), 0);
    // Luôn poll — Realtime Supabase thường chậm/tắt trên LED.
    const polling = window.setInterval(() => void loadState(), STATE_POLL_MS);
    const supabase = createBrowserSupabase();
    const channel = supabase
      ?.channel("draw-state-display")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "draw_state" }, () => void loadState())
      .subscribe();

    // Admin cùng máy/bật tab → spin ngay khi bấm, không chờ API.
    const bus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(DRAW_CHANNEL) : null;
    if (bus) {
      bus.onmessage = (event: MessageEvent<{ type?: string; count?: number; prize_id?: string; prize_name?: string; prize_description?: string }>) => {
        if (event.data?.type !== "spin-start") return;
        const count = Math.max(1, event.data.count ?? 1);
        setSpinSlotCount(count);
        ignoreIdleUntil.current = Date.now() + 8_000;
        setState((prev) => ({
          ...prev,
          phase: "spinning",
          prize_id: event.data.prize_id ?? prev.prize_id,
          prize_name: event.data.prize_name ?? prev.prize_name,
          prize_description: event.data.prize_description ?? prev.prize_description,
          winner_id: null,
          winner_ids: [],
          winner: null,
          winners: [],
        }));
      };
    }

    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(polling);
      if (supabase && channel) void supabase.removeChannel(channel);
      bus?.close();
    };
  }, [loadState]);

  useEffect(() => {
    if (state.phase === "idle") setSpinSlotCount(1);
  }, [state.phase]);

  // Server điều khiển thời gian quay: spinning → xoay, revealing/winner → mở kết quả.
  const isSpinAnim = state.phase === "spinning";
  const revealing = (state.phase === "revealing" || state.phase === "winner") && totalWinners > 0;
  const pendingReveal = revealing && totalWinners > 1 && revealedCount < totalWinners;

  useEffect(() => {
    if (!isSpinAnim && !pendingReveal) return;
    const length = Math.max(
      6,
      ...(state.winners?.map((winner) => winner.employee_code.length) ?? [state.winner?.employee_code.length ?? 0]),
    );
    const timer = window.setInterval(
      () => setRollingCodes(Array.from({ length: slotCount }, () => randomCode(length))),
      64,
    );
    return () => window.clearInterval(timer);
  }, [isSpinAnim, pendingReveal, slotCount, state.winner, state.winners]);

  // Mở kết quả lần lượt sau khi hết 12s quay.
  useEffect(() => {
    if (!revealing || !totalWinners) {
      revealSequence.current = null;
      setRevealedCount(0);
      if (revealTimer.current) {
        window.clearInterval(revealTimer.current);
        revealTimer.current = null;
      }
      return;
    }
    if (revealSequence.current === state.sequence) return;
    revealSequence.current = state.sequence;
    setRevealedCount(1);
    if (revealTimer.current) window.clearInterval(revealTimer.current);
    if (totalWinners <= 1) return;

    let shown = 1;
    revealTimer.current = window.setInterval(() => {
      shown += 1;
      setRevealedCount(shown);
      if (shown >= totalWinners && revealTimer.current) {
        window.clearInterval(revealTimer.current);
        revealTimer.current = null;
      }
    }, REVEAL_STEP_MS);
  }, [revealing, state.sequence, totalWinners]);

  useEffect(() => () => {
    if (revealTimer.current) window.clearInterval(revealTimer.current);
  }, []);

  useEffect(() => {
    if (!revealing || revealedCount < 1) return;
    const key = `${state.sequence}-${revealedCount}`;
    if (firedRevealKey.current === key) return;
    firedRevealKey.current = key;
    confetti({ particleCount: 140, spread: 90, origin: { y: 0.62 }, colors: HOLO_COLORS, scalar: 1.2 });
    if (revealedCount === 1) {
      window.setTimeout(() => confetti({ particleCount: 80, angle: 60, spread: 65, origin: { x: 0, y: .72 }, colors: HOLO_COLORS }), 280);
      window.setTimeout(() => confetti({ particleCount: 80, angle: 120, spread: 65, origin: { x: 1, y: .72 }, colors: HOLO_COLORS }), 380);
    }
  }, [revealing, state.sequence, revealedCount]);

  const shownCode = isSpinAnim
    ? rollingCodes[0] ?? "000000"
    : state.winner?.employee_code ?? activeWinners[0]?.employee_code ?? "------";

  async function fullscreen() {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  }

  const isIdle = state.phase === "idle";
  const isBatch = slotCount > 1;
  const frameCode = isIdle
    ? "------"
    : isBatch
      ? (isSpinAnim ? rollingCodes[0] ?? "------" : activeWinners[0]?.employee_code ?? "------")
      : shownCode;
  const prizeTitle = toVietnameseUpperCase(state.prize_name || state.winner?.prize_name || "");
  const prizeDescription = (state.prize_description || "").trim();
  const showWinnerName = !isBatch && revealing && revealedCount >= 1 && !!state.winner;

  return (
    <main className="relative grid h-dvh max-h-dvh w-dvw place-items-center overflow-hidden bg-[#0a0620] text-white [font-family:var(--font-be-vietnam)]">
      {/* Outer box matches visual size; inner keeps design at 2048×1408 then scales */}
      <div
        className="relative overflow-hidden"
        style={{
          width: LED_WIDTH * scale,
          height: LED_HEIGHT * scale,
        }}
      >
        <div
          className="absolute left-0 top-0 overflow-hidden bg-[#0a0620] bg-cover bg-center bg-no-repeat"
          style={{
            width: LED_WIDTH,
            height: LED_HEIGHT,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            backgroundImage: "url(/brand/display-bg.png)",
          }}
        >
        <button
          aria-label="Toàn màn hình"
          onClick={() => void fullscreen()}
          className="absolute right-8 top-8 z-30 grid size-11 place-items-center rounded-full border border-white/12 bg-white/5 text-white/55 backdrop-blur hover:text-white"
        >
          <Expand size={18} />
        </button>

        <section className="relative z-20 flex h-full w-full flex-col items-center justify-center px-[96px] py-[64px] text-center">
          <div className="flex w-full flex-col items-center gap-6">
            <div className="flex flex-col items-center gap-3">
              <motion.p
                key={prizeTitle || "empty-prize"}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: .45 }}
                className="max-w-[1600px] shrink-0 text-[88px] font-bold tracking-[.12em] holo-text drop-shadow-[0_8px_40px_rgba(120,90,255,.35)]"
              >
                {prizeTitle || "Chuẩn Bị Quay Số"}
              </motion.p>
              {prizeDescription ? (
                <motion.p
                  key={`desc-${prizeDescription}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: .4, delay: .05 }}
                  className="max-w-[1400px] text-[36px] font-medium tracking-[.04em] text-white/65"
                >
                  {prizeDescription}
                </motion.p>
              ) : null}
            </div>

            <div className="flex w-full flex-col items-center">
              {isBatch && !isIdle ? (
                <BatchWinnerGrid
                  winners={activeWinners}
                  slotCount={slotCount}
                  rollingCodes={rollingCodes}
                  revealedCount={revealedCount}
                  spinning={isSpinAnim}
                />
              ) : (
                <>
                  <div className="relative w-fit min-w-[1180px] overflow-hidden rounded-[36px] border border-white/12 bg-white/[.04] px-[56px] py-[40px] shadow-[0_0_120px_rgba(120,60,220,.28),inset_0_0_60px_rgba(255,255,255,.05)] backdrop-blur-xl">
                    <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.6),transparent)]" />
                    {(isIdle || isSpinAnim) && (
                      <div className="absolute inset-y-0 w-1/3 animate-[scan_1.8s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/12 to-transparent blur-xl" />
                    )}
                    <div className="relative flex justify-center gap-[14px]">
                      {frameCode.split("").map((digit, index) => (
                        <motion.span
                          key={`${state.sequence}-${index}-${isSpinAnim ? digit : "locked"}`}
                          initial={isSpinAnim ? { y: -28, opacity: 0 } : false}
                          animate={{ y: 0, opacity: 1 }}
                          transition={{ duration: isSpinAnim ? .08 : .35, delay: showWinnerName ? index * .08 : 0 }}
                          className={`grid h-[168px] min-w-[128px] place-items-center rounded-[24px] border border-white/15 bg-[linear-gradient(160deg,rgba(255,255,255,.14),rgba(255,255,255,.02))] text-[108px] font-bold leading-none tabular-nums shadow-[inset_0_2px_20px_rgba(255,255,255,.12)] ${
                            isIdle ? "text-white/35" : "text-white"
                          }`}
                        >
                          {digit}
                        </motion.span>
                      ))}
                    </div>
                  </div>

                  <AnimatePresence mode="wait">
                    {showWinnerName && state.winner && (
                      <motion.div
                        key={`winner-${state.sequence}`}
                        initial={{ opacity: 0, y: 24, filter: "blur(10px)" }}
                        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                        transition={{ duration: .7 }}
                        className="mt-10"
                      >
                        <p className="text-[72px] font-bold leading-tight tracking-[-.03em] drop-shadow-[0_4px_30px_rgba(120,90,255,.4)]">
                          {formatEmployeeName(state.winner)}
                        </p>
                        {state.winner.department?.trim() ? (
                          <p className="mt-4 text-[32px] font-medium tracking-[.04em] text-white/55">
                            {state.winner.department}
                          </p>
                        ) : null}
                        <div className="mx-auto mt-5 h-[3px] w-[520px] rounded-full bg-[linear-gradient(90deg,transparent,#34e2f2,#8b5cf6,#ff2fa0,transparent)]" />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              )}
            </div>
          </div>
        </section>

        {error && (
          <button onClick={() => void loadState()} className="absolute bottom-10 left-1/2 z-50 -translate-x-1/2 rounded-full bg-amber-500/90 px-6 py-3 text-sm font-semibold text-slate-950 shadow-xl">
            {error} · Nhấn để thử lại
          </button>
        )}
        </div>
      </div>
    </main>
  );
}

function BatchWinnerGrid({
  winners,
  slotCount,
  rollingCodes,
  revealedCount,
  spinning,
}: {
  winners: Winner[];
  slotCount: number;
  rollingCodes: string[];
  revealedCount: number;
  spinning: boolean;
}) {
  const columns = Math.min(5, Math.max(1, slotCount));
  const gap = 24;
  const slots = Array.from({ length: slotCount }, (_, index) => winners[index] ?? null);

  return (
    <div className="mx-auto w-full max-w-[1900px]">
      <div className="flex flex-wrap justify-center" style={{ gap }}>
        {slots.map((winner, index) => {
          const revealed = !spinning && !!winner && index < revealedCount;
          return (
            <motion.article
              key={winner?.id ?? `spin-slot-${index}`}
              initial={{ opacity: 0, y: 24, scale: .92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: .48 }}
              style={{
                flex: `0 0 calc((100% - (${columns} - 1) * ${gap}px) / ${columns})`,
                maxWidth: 400,
              }}
              className="relative flex min-h-[280px] flex-col justify-center overflow-hidden rounded-[32px] border border-white/12 bg-white/[.05] px-8 py-9 shadow-[0_16px_45px_rgba(30,10,70,.35)] backdrop-blur-xl"
            >
              <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.5),transparent)]" />
              {!revealed && (
                <div className="absolute inset-y-0 w-1/2 animate-[scan_1.35s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/12 to-transparent blur-xl" />
              )}
              <div className="relative text-center">
                <p className="truncate text-[44px] font-bold tabular-nums tracking-[.06em] text-white">
                  {revealed && winner ? winner.employee_code : rollingCodes[index] ?? "0000000"}
                </p>
                <div className="mx-auto my-5 h-px w-full max-w-[80%] bg-[linear-gradient(90deg,transparent,#34e2f2,#8b5cf6,transparent)]" />
                {revealed && winner ? (
                  <motion.div initial={{ opacity: 0, filter: "blur(8px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} transition={{ duration: .5 }}>
                    <p className="line-clamp-2 text-[34px] font-bold leading-tight">{formatEmployeeName(winner)}</p>
                    {winner.department?.trim() ? (
                      <p className="mt-3 line-clamp-2 text-[22px] font-medium leading-snug text-white/55">{winner.department}</p>
                    ) : null}
                  </motion.div>
                ) : (
                  <div className="flex min-h-[68px] items-center justify-center gap-2 text-[18px] uppercase tracking-[.16em] text-white/40">
                    <RotateCw className="animate-spin text-[#34e2f2]" size={20} /> Đang quay
                  </div>
                )}
              </div>
            </motion.article>
          );
        })}
      </div>
    </div>
  );
}
