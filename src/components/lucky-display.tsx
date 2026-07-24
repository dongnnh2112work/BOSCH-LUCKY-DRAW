"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import confetti from "canvas-confetti";
import { Expand, Sparkles, RotateCw } from "lucide-react";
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

function randomCode(length = 6) {
  return Array.from({ length }, () => Math.floor(Math.random() * 10)).join("");
}

export function LuckyDisplay() {
  const [state, setState] = useState<DrawState>(idleState);
  const [rollingCodes, setRollingCodes] = useState(["000000"]);
  const [error, setError] = useState("");
  const [scale, setScale] = useState(1);
  const firedSequence = useRef<number | null>(null);
  const activeWinners = state.winners?.length
    ? state.winners
    : state.winner ? [state.winner] : [];

  const loadState = useCallback(async () => {
    try {
      const response = await fetch("/api/state", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tải được trạng thái");
      setState(body);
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
    html.style.backgroundColor = "#000000";
    body.style.backgroundColor = "#000000";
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
    const supabase = createBrowserSupabase();
    if (!supabase) {
      const polling = window.setInterval(() => void loadState(), 350);
      return () => {
        window.clearTimeout(initialLoad);
        window.clearInterval(polling);
      };
    }
    const channel = supabase
      .channel("draw-state-display")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "draw_state" }, () => void loadState())
      .subscribe();
    return () => {
      window.clearTimeout(initialLoad);
      void supabase.removeChannel(channel);
    };
  }, [loadState]);

  useEffect(() => {
    if (state.phase !== "spinning") return;
    const count = Math.max(1, state.winners?.length ?? (state.winner ? 1 : 0));
    const length = Math.max(
      6,
      ...(state.winners?.map((winner) => winner.employee_code.length) ?? [state.winner?.employee_code.length ?? 0]),
    );
    const timer = window.setInterval(
      () => setRollingCodes(Array.from({ length: count }, () => randomCode(length))),
      64,
    );
    return () => window.clearInterval(timer);
  }, [state.phase, state.winner, state.winners]);

  useEffect(() => {
    if (state.phase !== "winner" || firedSequence.current === state.sequence) return;
    firedSequence.current = state.sequence;
    confetti({ particleCount: 140, spread: 90, origin: { y: 0.62 }, colors: HOLO_COLORS, scalar: 1.2 });
    window.setTimeout(() => confetti({ particleCount: 80, angle: 60, spread: 65, origin: { x: 0, y: .72 }, colors: HOLO_COLORS }), 280);
    window.setTimeout(() => confetti({ particleCount: 80, angle: 120, spread: 65, origin: { x: 1, y: .72 }, colors: HOLO_COLORS }), 380);
  }, [state.phase, state.sequence]);

  const shownCode = state.phase === "spinning"
    ? rollingCodes[0] ?? "000000"
    : state.winner?.employee_code ?? "------";

  async function fullscreen() {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  }

  const isIdle = state.phase === "idle";
  const isSpinning = state.phase === "spinning";
  const isBatch = activeWinners.length > 1;
  const frameCode = isIdle
    ? "------"
    : isBatch
      ? (isSpinning ? rollingCodes[0] ?? "------" : activeWinners[0]?.employee_code ?? "------")
      : shownCode;
  const prizeTitle = toVietnameseUpperCase(state.prize_name || state.winner?.prize_name || "");
  const statusLabel = isIdle
    ? (prizeTitle ? `Sẵn sàng quay · ${prizeTitle}` : "Sẵn sàng quay số")
    : isSpinning
      ? (isBatch ? `Đang tìm kiếm ${activeWinners.length} người may mắn` : "Đang tìm kiếm người may mắn")
      : (prizeTitle || "Lucky Draw");

  return (
    <main className="relative grid h-dvh max-h-dvh w-dvw place-items-center overflow-hidden bg-black text-white [font-family:var(--font-be-vietnam)]">
      {/* Outer box matches visual size; inner keeps design at 2048×1408 then scales */}
      <div
        className="relative overflow-hidden"
        style={{
          width: LED_WIDTH * scale,
          height: LED_HEIGHT * scale,
        }}
      >
        <div
          className="absolute left-0 top-0 overflow-hidden bg-black"
          style={{
            width: LED_WIDTH,
            height: LED_HEIGHT,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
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
            <motion.p
              key={prizeTitle || "empty-prize"}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: .45 }}
              className="max-w-[1600px] shrink-0 text-[88px] font-bold tracking-[.12em] holo-text drop-shadow-[0_8px_40px_rgba(120,90,255,.35)]"
            >
              {prizeTitle || "Chuẩn bị quay số"}
            </motion.p>

            <div className="flex w-full flex-col items-center">
              {isBatch && !isIdle ? (
                <BatchWinnerGrid phase={state.phase} winners={activeWinners} rollingCodes={rollingCodes} />
              ) : (
                <>
                  <div className="relative w-fit min-w-[1180px] overflow-hidden rounded-[36px] border border-white/12 bg-white/[.04] px-[56px] py-[40px] shadow-[0_0_120px_rgba(120,60,220,.28),inset_0_0_60px_rgba(255,255,255,.05)] backdrop-blur-xl">
                    <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.6),transparent)]" />
                    {(isIdle || isSpinning || state.phase === "revealing") && (
                      <div className="absolute inset-y-0 w-1/3 animate-[scan_1.8s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/12 to-transparent blur-xl" />
                    )}
                    <div className="relative flex justify-center gap-[14px]">
                      {frameCode.split("").map((digit, index) => (
                        <motion.span
                          key={`${state.sequence}-${index}-${isSpinning ? digit : "locked"}`}
                          initial={isSpinning ? { y: -28, opacity: 0 } : false}
                          animate={{ y: 0, opacity: 1 }}
                          transition={{ duration: isSpinning ? .08 : .35, delay: state.phase === "revealing" ? index * .08 : 0 }}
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
                    {(isIdle || isSpinning) && (
                      <motion.div
                        key="status"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        className="mt-10 inline-flex items-center gap-3 rounded-full border border-white/12 bg-white/5 px-7 py-3 text-[22px] font-medium text-white/70 backdrop-blur"
                      >
                        {isSpinning ? <RotateCw size={20} className="animate-spin text-[#34e2f2]" /> : <Sparkles size={20} className="text-[#34e2f2]" />}
                        {statusLabel}
                      </motion.div>
                    )}

                    {(state.phase === "revealing" || state.phase === "winner") && state.winner && (
                      <motion.div
                        key={`winner-${state.sequence}`}
                        initial={{ opacity: 0, y: 24, filter: "blur(10px)" }}
                        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                        transition={{ duration: .7, delay: state.phase === "revealing" ? .45 : 0 }}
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
  phase,
  winners,
  rollingCodes,
}: {
  phase: DrawState["phase"];
  winners: Winner[];
  rollingCodes: string[];
}) {
  const columns = Math.min(5, Math.max(1, winners.length));
  const gap = 24;

  return (
    <div className="mx-auto w-full max-w-[1900px]">
      <div className="flex flex-wrap justify-center" style={{ gap }}>
        {winners.map((winner, index) => {
          const spinning = phase === "spinning";
          return (
            <motion.article
              key={winner.id}
              initial={{ opacity: 0, y: 24, scale: .92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: .48, delay: spinning ? 0 : index * .07 }}
              style={{
                flex: `0 0 calc((100% - (${columns} - 1) * ${gap}px) / ${columns})`,
                maxWidth: 400,
              }}
              className="relative flex min-h-[280px] flex-col justify-center overflow-hidden rounded-[32px] border border-white/12 bg-white/[.05] px-8 py-9 shadow-[0_16px_45px_rgba(30,10,70,.35)] backdrop-blur-xl"
            >
              <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.5),transparent)]" />
              {phase !== "winner" && (
                <div className="absolute inset-y-0 w-1/2 animate-[scan_1.35s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/12 to-transparent blur-xl" />
              )}
              <div className="relative text-center">
                <p className="truncate text-[44px] font-bold tabular-nums tracking-[.06em] text-white">
                  {spinning ? rollingCodes[index] ?? "0000000" : winner.employee_code}
                </p>
                <div className="mx-auto my-5 h-px w-full max-w-[80%] bg-[linear-gradient(90deg,transparent,#34e2f2,#8b5cf6,transparent)]" />
                {spinning ? (
                  <div className="flex min-h-[68px] items-center justify-center gap-2 text-[18px] uppercase tracking-[.16em] text-white/40">
                    <RotateCw className="animate-spin text-[#34e2f2]" size={20} /> Đang quay
                  </div>
                ) : (
                  <motion.div initial={{ opacity: 0, filter: "blur(8px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} transition={{ duration: .5, delay: index * .07 }}>
                    <p className="line-clamp-2 text-[34px] font-bold leading-tight">{formatEmployeeName(winner)}</p>
                    {winner.department?.trim() ? (
                      <p className="mt-3 line-clamp-2 text-[22px] font-medium leading-snug text-white/55">{winner.department}</p>
                    ) : null}
                  </motion.div>
                )}
              </div>
            </motion.article>
          );
        })}
      </div>
      <AnimatePresence>
        {phase === "spinning" && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-8 flex items-center justify-center gap-3 text-[20px] uppercase tracking-[.24em] text-white/55">
            <RotateCw className="animate-spin text-[#34e2f2]" size={20} />
            Đang tìm kiếm {winners.length} người may mắn
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
