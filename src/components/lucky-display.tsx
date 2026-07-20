"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import confetti from "canvas-confetti";
import { Expand, Sparkles, RotateCw } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase";
import { formatEmployeeName, type DrawState, type Winner } from "@/types";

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
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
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
    const initialLoad = window.setTimeout(() => void loadState(), 0);
    const supabase = createBrowserSupabase();
    if (!supabase) {
      const demoConnection = window.setTimeout(() => setConnected(true), 0);
      const polling = window.setInterval(() => void loadState(), 350);
      return () => {
        window.clearTimeout(initialLoad);
        window.clearTimeout(demoConnection);
        window.clearInterval(polling);
      };
    }
    const channel = supabase
      .channel("draw-state-display")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "draw_state" }, () => void loadState())
      .subscribe((status) => setConnected(status === "SUBSCRIBED"));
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
  const statusLabel = isIdle
    ? (state.prize_name ? `Sẵn sàng quay · ${state.prize_name}` : "Sẵn sàng quay số")
    : isSpinning
      ? (isBatch ? `Đang tìm kiếm ${activeWinners.length} người may mắn` : "Đang tìm kiếm người may mắn")
      : (state.winner?.prize_name ?? "Lucky Draw");

  return (
    <main className="relative h-dvh max-h-dvh overflow-hidden bg-[#070317] text-white [font-family:var(--font-be-vietnam)]">
      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        <Image
          src="/brand/background.png"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,transparent_8%,rgba(7,3,23,.48)_74%)]" />
        <div className="absolute inset-y-[-20%] left-1/2 w-[38%] -translate-x-1/2 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.08),transparent)] blur-2xl animate-[shimmer-sweep_9s_ease-in-out_infinite]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_100%,rgba(52,226,242,.08),transparent_45%)] animate-[soft-pulse_7s_ease-in-out_infinite]" />
      </div>

      {Array.from({ length: 32 }).map((_, index) => (
        <i
          key={index}
          className="pointer-events-none absolute z-[1] rounded-full animate-[float-particle_5s_ease-in-out_infinite]"
          style={{
            width: index % 4 === 0 ? 3 : 4,
            height: index % 4 === 0 ? 3 : 4,
            left: `${4 + (index * 17) % 92}%`,
            top: `${8 + (index * 23) % 78}%`,
            animationDelay: `${(index % 9) * -0.85}s`,
            animationDuration: `${4.5 + (index % 6)}s`,
            background: HOLO_COLORS[index % HOLO_COLORS.length],
            boxShadow: `0 0 ${10 + (index % 4) * 4}px ${HOLO_COLORS[index % HOLO_COLORS.length]}`,
            opacity: 0.55,
          }}
        />
      ))}

      <header className="absolute inset-x-0 top-0 z-30 flex items-center px-[2.2vw] pt-[1.6vh]">
        <Image src="/brand/logo.png" alt="MB" width={786} height={258} priority className="h-[clamp(26px,3vw,48px)] w-auto drop-shadow-[0_2px_16px_rgba(120,90,255,.5)]" />
        <div className="ml-[1vw] hidden border-l border-white/15 pl-[1vw] md:block">
          <p className="text-[clamp(8px,.68vw,12px)] font-bold uppercase tracking-[.26em] text-white/85">Tiến Bước Rực Rỡ</p>
          <p className="mt-[1px] text-[clamp(9px,.78vw,14px)] font-medium text-white/55">Vạn Dặm Thăng Hoa</p>
        </div>
        <div className="ml-auto flex items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-[clamp(8px,.62vw,11px)] font-semibold uppercase tracking-widest text-white/60 backdrop-blur">
            <span className={`size-1.5 rounded-full ${connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"}`} />
            {connected ? "Live" : "Connecting"}
          </div>
          <button aria-label="Toàn màn hình" onClick={() => void fullscreen()} className="grid size-8 place-items-center rounded-full border border-white/12 bg-white/5 text-white/60 backdrop-blur hover:text-white">
            <Expand size={15} />
          </button>
        </div>
      </header>

      <section className="relative z-20 h-full box-border px-[3vw] pt-[7vh] pb-[4vh]">
        <div className="mt-[4vh] flex h-[calc(100%-4vh)] w-full flex-col items-center text-center">
          <Image
            src="/brand/tagline-clean.png"
            alt="Tiến bước rực rỡ — Vạn dặm thăng hoa"
            width={1523}
            height={1007}
            priority
            sizes="(max-width: 1024px) 86vw, 58vw"
            className="h-auto w-[min(72vw,820px)] max-h-[min(28vh,280px)] object-contain drop-shadow-[0_8px_40px_rgba(120,90,255,.35)]"
          />

          {(state.prize_name || state.winner?.prize_name) && (
            <p className="mt-[1.4vh] text-[clamp(12px,1.1vw,22px)] font-bold uppercase tracking-[.32em] holo-text">
              {isIdle ? `${state.prize_name}` : (state.winner?.prize_name ?? state.prize_name)}
            </p>
          )}

          {isBatch && !isIdle ? (
            <div className="mt-[2vh] w-full max-w-[1480px]">
              <BatchWinnerGrid phase={state.phase} winners={activeWinners} rollingCodes={rollingCodes} />
            </div>
          ) : (
            <>
              <div className="relative mt-[2.8vh] w-fit min-w-[min(78vw,880px)] overflow-hidden rounded-[1.6vw] border border-white/12 bg-white/[.04] px-[3.2vw] py-[2.4vh] shadow-[0_0_120px_rgba(120,60,220,.28),inset_0_0_60px_rgba(255,255,255,.05)] backdrop-blur-xl">
                <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.6),transparent)]" />
                {(isIdle || isSpinning || state.phase === "revealing") && (
                  <div className="absolute inset-y-0 w-1/3 animate-[scan_1.8s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/12 to-transparent blur-xl" />
                )}
                <div className="relative flex justify-center gap-[.65vw]">
                  {frameCode.split("").map((digit, index) => (
                    <motion.span
                      key={`${state.sequence}-${index}-${isSpinning ? digit : "locked"}`}
                      initial={isSpinning ? { y: -28, opacity: 0 } : false}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ duration: isSpinning ? .08 : .35, delay: state.phase === "revealing" ? index * .08 : 0 }}
                      className={`grid h-[clamp(58px,7.4vw,132px)] min-w-[clamp(44px,5.8vw,108px)] place-items-center rounded-[.9vw] border border-white/15 bg-[linear-gradient(160deg,rgba(255,255,255,.14),rgba(255,255,255,.02))] text-[clamp(32px,5.2vw,100px)] font-bold leading-none tabular-nums shadow-[inset_0_2px_20px_rgba(255,255,255,.12)] ${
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
                    className="mt-[2.4vh] inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/5 px-4 py-1.5 text-[clamp(10px,.8vw,14px)] font-medium text-white/70 backdrop-blur"
                  >
                    {isSpinning ? <RotateCw size={14} className="animate-spin text-[#34e2f2]" /> : <Sparkles size={14} className="text-[#34e2f2]" />}
                    {statusLabel}
                  </motion.div>
                )}

                {(state.phase === "revealing" || state.phase === "winner") && state.winner && (
                  <motion.div
                    key={`winner-${state.sequence}`}
                    initial={{ opacity: 0, y: 24, filter: "blur(10px)" }}
                    animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                    transition={{ duration: .7, delay: state.phase === "revealing" ? .45 : 0 }}
                    className="mt-[2.2vh]"
                  >
                    <p className="text-[clamp(24px,3.2vw,64px)] font-bold leading-tight tracking-[-.03em] drop-shadow-[0_4px_30px_rgba(120,90,255,.4)]">
                      {formatEmployeeName(state.winner)}
                    </p>
                    <div className="mx-auto mt-[1vh] h-[2px] w-[min(34vw,420px)] rounded-full bg-[linear-gradient(90deg,transparent,#34e2f2,#8b5cf6,#ff2fa0,transparent)]" />
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}
        </div>
      </section>

      {error && (
        <button onClick={() => void loadState()} className="absolute bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-amber-500/90 px-5 py-2 text-xs font-semibold text-slate-950 shadow-xl">
          {error} · Nhấn để thử lại
        </button>
      )}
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
  const gap = "clamp(8px, .9vw, 16px)";

  return (
    <div className="mx-auto mt-[2vh] w-full max-w-[1480px]">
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
                flex: `0 0 calc((100% - (${columns} - 1) * ${gap}) / ${columns})`,
                maxWidth: 260,
              }}
              className="relative min-h-[clamp(108px,15vh,176px)] overflow-hidden rounded-[clamp(12px,1vw,18px)] border border-white/12 bg-white/[.05] p-[clamp(10px,1.1vw,18px)] shadow-[0_16px_45px_rgba(30,10,70,.35)] backdrop-blur-xl"
            >
              <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.5),transparent)]" />
              {phase !== "winner" && (
                <div className="absolute inset-y-0 w-1/2 animate-[scan_1.35s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/12 to-transparent blur-xl" />
              )}
              <div className="relative text-center">
                <p className="truncate text-[clamp(13px,1.15vw,22px)] font-bold tabular-nums tracking-[.06em] text-white">
                  {spinning ? rollingCodes[index] ?? "0000000" : winner.employee_code}
                </p>
                <div className="mx-auto my-[clamp(6px,.8vh,11px)] h-px w-full max-w-[80%] bg-[linear-gradient(90deg,transparent,#34e2f2,#8b5cf6,transparent)]" />
                {spinning ? (
                  <div className="flex min-h-[44px] items-center justify-center gap-2 text-[clamp(8px,.65vw,12px)] uppercase tracking-[.16em] text-white/40">
                    <RotateCw className="animate-spin text-[#34e2f2]" size={14} /> Đang quay
                  </div>
                ) : (
                  <motion.div initial={{ opacity: 0, filter: "blur(8px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} transition={{ duration: .5, delay: index * .07 }}>
                    <p className="line-clamp-2 text-[clamp(12px,1.05vw,20px)] font-bold leading-tight">{formatEmployeeName(winner)}</p>
                  </motion.div>
                )}
              </div>
            </motion.article>
          );
        })}
      </div>
      <AnimatePresence>
        {phase === "spinning" && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-[1.8vh] flex items-center justify-center gap-3 text-[clamp(10px,.85vw,15px)] uppercase tracking-[.24em] text-white/55">
            <RotateCw className="animate-spin text-[#34e2f2]" size={16} />
            Đang tìm kiếm {winners.length} người may mắn
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
