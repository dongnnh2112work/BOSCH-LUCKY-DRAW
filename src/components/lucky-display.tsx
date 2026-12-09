"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import confetti from "canvas-confetti";
import { Expand, RotateCw } from "lucide-react";
import { createBrowserSupabase, DB_SCHEMA } from "@/lib/supabase";
import { formatEmployeeName, toVietnameseUpperCase, type DrawState, type Winner } from "@/types";

const LED_WIDTH = 5504;
const LED_HEIGHT = 1920;

const idleState: DrawState = {
  phase: "idle",
  sequence: 0,
  prize_id: null,
  winner_id: null,
  winner_ids: [],
  winner: null,
  winners: [],
};

const BOSCH_CONFETTI_COLORS = ["#7ce0ff", "#3fa1f2", "#188eef", "#ffd166", "#ff6b9d", "#ffffff"];

const AMBIENT_STARDUST = [
  { left: 420, top: 260, size: 7, color: "#7ce0ff", duration: 6.2, delay: 0 },
  { left: 880, top: 380, size: 5, color: "#ffffff", duration: 5.4, delay: -1.4 },
  { left: 1460, top: 210, size: 6, color: "#7ce0ff", duration: 7.0, delay: -2.8 },
  { left: 1840, top: 480, size: 5, color: "#ffffff", duration: 5.8, delay: -0.9 },
  { left: 2120, top: 1180, size: 6, color: "#ffd166", duration: 6.5, delay: -3.1 },
  { left: 2540, top: 1480, size: 5, color: "#7ce0ff", duration: 5.2, delay: -1.7 },
  { left: 2980, top: 1440, size: 6, color: "#ffffff", duration: 6.8, delay: -2.2 },
  { left: 3380, top: 1200, size: 5, color: "#ffd166", duration: 5.9, delay: -0.5 },
  { left: 3680, top: 440, size: 6, color: "#7ce0ff", duration: 6.4, delay: -3.6 },
  { left: 4040, top: 220, size: 5, color: "#ffffff", duration: 5.5, delay: -1.1 },
  { left: 4580, top: 340, size: 7, color: "#7ce0ff", duration: 6.9, delay: -2.5 },
  { left: 5060, top: 250, size: 5, color: "#ffffff", duration: 5.7, delay: -1.9 },
  { left: 1120, top: 1490, size: 6, color: "#ffd166", duration: 6.1, delay: -2.9 },
  { left: 4420, top: 1470, size: 6, color: "#7ce0ff", duration: 6.6, delay: -0.8 },
];

const DRAW_CHANNEL = "mb-lucky-draw";

/** Quay nhiều người: mở kết quả từng người, cách nhau 3s. */
const REVEAL_STEP_MS = 3_000;
/** Poll thường xuyên — không phụ thuộc Realtime. */
const STATE_POLL_MS = 150;

function randomCode(length = 8) {
  return Array.from({ length }, () => Math.floor(Math.random() * 10)).join("");
}

export function LuckyDisplay() {
  const [state, setState] = useState<DrawState>(idleState);
  const [rollingCodes, setRollingCodes] = useState(["00000000"]);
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
    html.style.backgroundColor = "#04091c";
    body.style.backgroundColor = "#04091c";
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
      .on("postgres_changes", { event: "UPDATE", schema: DB_SCHEMA, table: "draw_state" }, () => void loadState())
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
      8,
      ...(state.winners?.map((winner) => winner.employee_code.length) ?? [state.winner?.employee_code.length ?? 0]),
    );
    const timer = window.setInterval(
      () => setRollingCodes(Array.from({ length: slotCount }, () => randomCode(length))),
      64,
    );
    return () => window.clearInterval(timer);
  }, [isSpinAnim, pendingReveal, slotCount, state.winner, state.winners]);

  // Mở kết quả lần lượt sau khi hết thời gian quay.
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
    confetti({ particleCount: 150, spread: 95, origin: { y: 0.58 }, colors: BOSCH_CONFETTI_COLORS, scalar: 1.25 });
    if (revealedCount === 1) {
      window.setTimeout(() => confetti({ particleCount: 90, angle: 60, spread: 70, origin: { x: 0.14, y: 0.65 }, colors: BOSCH_CONFETTI_COLORS }), 260);
      window.setTimeout(() => confetti({ particleCount: 90, angle: 120, spread: 70, origin: { x: 0.86, y: 0.65 }, colors: BOSCH_CONFETTI_COLORS }), 360);
    }
  }, [revealing, state.sequence, revealedCount]);

  const shownCode = isSpinAnim
    ? rollingCodes[0] ?? "00000000"
    : state.winner?.employee_code ?? activeWinners[0]?.employee_code ?? "00000000";

  async function fullscreen() {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  }

  const isIdle = state.phase === "idle";
  const isBatch = slotCount > 1;
  const frameCode = isIdle
    ? "00000000"
    : isBatch
      ? (isSpinAnim ? rollingCodes[0] ?? "00000000" : activeWinners[0]?.employee_code ?? "00000000")
      : shownCode;
  const prizeTitle = toVietnameseUpperCase(state.prize_name || state.winner?.prize_name || "");
  const prizeDescription = (state.prize_description || "").trim();
  const showWinnerName = !isBatch && revealing && revealedCount >= 1 && !!state.winner;

  return (
    <main className="relative grid h-dvh max-h-dvh w-dvw place-items-center overflow-hidden bg-[#04091c] text-white [font-family:var(--font-bosch-sans),var(--font-be-vietnam),sans-serif]">
      {/* Outer box matches visual size; inner keeps design at 5504×1920 then scales */}
      <div
        className="relative overflow-hidden"
        style={{
          width: LED_WIDTH * scale,
          height: LED_HEIGHT * scale,
        }}
      >
        <div
          className="absolute left-0 top-0 overflow-hidden bg-[#04091c] bg-cover bg-center bg-no-repeat"
          style={{
            width: LED_WIDTH,
            height: LED_HEIGHT,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            backgroundImage: isBatch && !isIdle ? "url(/brand/bosch/led-bg.webp)" : "url(/brand/bosch/led-bg-prize.webp)",
          }}
        >
          {/* 1. Ambient Stardust (subtle floating light particles) */}
          {AMBIENT_STARDUST.map((star, index) => (
            <span
              key={index}
              className="pointer-events-none absolute z-10 rounded-full animate-[float-particle_6s_ease-in-out_infinite]"
              style={{
                left: star.left,
                top: star.top,
                width: star.size,
                height: star.size,
                backgroundColor: star.color,
                boxShadow: `0 0 ${star.size * 3}px ${star.color}`,
                animationDuration: `${star.duration}s`,
                animationDelay: `${star.delay}s`,
              }}
            />
          ))}

          {/* In Batch Mode, render top BOSCH + BGSW logos over led-bg.webp (single mode already has them baked from AI) */}
          {isBatch && !isIdle && (
            <>
              <img
                src="/brand/bosch/bosch-logo.png"
                alt="BOSCH"
                className="pointer-events-none absolute left-[81px] top-[102px] z-20 h-[63px] w-auto select-none"
              />
              <span className="pointer-events-none absolute left-[1217px] top-[108px] z-20 select-none text-[44px] font-bold tracking-[0.06em] text-white">
                BGSW
              </span>
              <img
                src="/brand/bosch/bosch-logo.png"
                alt="BOSCH"
                className="pointer-events-none absolute left-[4049px] top-[102px] z-20 h-[63px] w-auto select-none"
              />
              <span className="pointer-events-none absolute left-[5185px] top-[108px] z-20 select-none text-[44px] font-bold tracking-[0.06em] text-white">
                BGSW
              </span>
            </>
          )}

          <button
            aria-label="Toàn màn hình"
            onClick={() => void fullscreen()}
            className="absolute right-8 top-8 z-40 grid size-14 place-items-center rounded-full border border-white/15 bg-white/5 text-white/60 backdrop-blur transition hover:bg-white/15 hover:text-white"
          >
            <Expand size={22} />
          </button>

          {isBatch && !isIdle ? (
            /* Batch Mode across wide 5504×1920 LED */
            <section className="relative z-20 flex h-full w-full flex-col items-center px-[120px] pt-[430px] text-center">
              <motion.p
                key={prizeTitle || "batch-prize"}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45 }}
                className="text-[116px] font-bold leading-none tracking-[0.04em] text-white drop-shadow-[0_6px_32px_rgba(124,224,255,0.45)]"
              >
                {prizeTitle || "LUCKY DRAW"}
              </motion.p>
              {prizeDescription ? (
                <p className="mt-4 text-[42px] font-medium tracking-[0.04em] text-[#b8ecff]">
                  {prizeDescription}
                </p>
              ) : null}

              <div className="mt-14 w-full">
                <BatchWinnerGrid
                  winners={activeWinners}
                  slotCount={slotCount}
                  rollingCodes={rollingCodes}
                  revealedCount={revealedCount}
                  spinning={isSpinAnim}
                />
              </div>
            </section>
          ) : (
            /* Single Winner / Idle / Spinning Mode matching Bosch 5504×1920 Artwork */
            <>
              {/* Center Prize Title */}
              <div className="pointer-events-none absolute left-1/2 top-[455px] z-20 w-[1900px] -translate-x-1/2 text-center">
                <motion.p
                  key={prizeTitle || "idle-prize"}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45 }}
                  className={`${
                    (prizeTitle || "LUCKY DRAW").length > 16 ? "text-[112px]" : "text-[142px]"
                  } font-bold leading-[1.06] tracking-[0.04em] text-white drop-shadow-[0_6px_36px_rgba(255,255,255,0.35)]`}
                >
                  {prizeTitle || "LUCKY DRAW"}
                </motion.p>
              </div>

              {/* 2. Center Light Pillar & Ring Glow Pulse (ambient breathing, faster during spin) */}
              <motion.div
                animate={{
                  opacity: isSpinAnim ? [0.3, 0.72, 0.3] : [0.16, 0.38, 0.16],
                  scale: isSpinAnim ? [0.96, 1.07, 0.96] : [0.98, 1.03, 0.98],
                }}
                transition={{ duration: isSpinAnim ? 1.25 : 4.2, repeat: Infinity, ease: "easeInOut" }}
                className="pointer-events-none absolute left-1/2 top-[150px] z-10 h-[560px] w-[780px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,210,220,0.28)_0%,rgba(124,224,255,0.12)_50%,transparent_74%)] blur-3xl"
              />
              <motion.div
                animate={{
                  opacity: isSpinAnim ? [0.35, 0.78, 0.35] : [0.14, 0.32, 0.14],
                  scale: isSpinAnim ? [0.96, 1.06, 0.96] : [0.98, 1.025, 0.98],
                }}
                transition={{ duration: isSpinAnim ? 1.3 : 4.6, repeat: Infinity, ease: "easeInOut", delay: 0.6 }}
                className="pointer-events-none absolute left-1/2 top-[760px] z-10 h-[820px] w-[980px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(124,224,255,0.26)_0%,rgba(63,161,242,0.12)_45%,transparent_72%)] blur-3xl"
              />

              {/* 5. Twinkling Star Flares on Left & Right capsule corners */}
              {[
                { left: 162, top: 808, delay: 0 },
                { left: 1384, top: 992, delay: 1.4 },
                { left: 4126, top: 808, delay: 0.7 },
                { left: 5348, top: 992, delay: 2.1 },
              ].map((flare, index) => (
                <motion.span
                  key={`flare-${index}`}
                  animate={{ opacity: [0.2, 0.9, 0.2], scale: [0.75, 1.25, 0.75] }}
                  transition={{ duration: isSpinAnim ? 1.1 : 3.2, repeat: Infinity, ease: "easeInOut", delay: flare.delay }}
                  style={{ left: flare.left, top: flare.top }}
                  className="pointer-events-none absolute z-30 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,#ffffff_0%,#7ce0ff_35%,transparent_72%)] blur-[1px]"
                />
              ))}

              {/* Bottom Center Prize Label (frosted ribbon with horizontal edge fade matching WF) */}
              <AnimatePresence mode="wait">
                {(prizeDescription || prizeTitle) && (
                  <motion.div
                    key={`bottom-label-${prizeDescription || prizeTitle}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.45 }}
                    className="pointer-events-none absolute bottom-[48px] left-1/2 z-20 -translate-x-1/2 text-center"
                  >
                    <div
                      className="min-w-[1060px] max-w-[1640px] bg-[linear-gradient(90deg,transparent_0%,rgba(225,232,240,0.28)_18%,rgba(240,244,248,0.34)_50%,rgba(225,232,240,0.28)_82%,transparent_100%)] px-32 py-5 backdrop-blur-[5px]"
                      style={{
                        maskImage: "linear-gradient(90deg, transparent 0%, black 18%, black 82%, transparent 100%)",
                        WebkitMaskImage: "linear-gradient(90deg, transparent 0%, black 18%, black 82%, transparent 100%)",
                      }}
                    >
                      <p className="text-[58px] font-bold leading-snug tracking-[0.03em] text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]">
                        {prizeDescription || prizeTitle}
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Left EMPLOYEE NUMBER label + Capsule Digits */}
              <p className="pointer-events-none absolute left-[420px] top-[630px] z-20 w-[710px] select-none text-center text-[48px] font-normal tracking-[0.06em] text-white">
                EMPLOYEE NUMBER
              </p>
              <div className="absolute left-[194px] top-[838px] z-20 h-[168px] w-[1180px]">
                <CapsuleDigits
                  frameCode={frameCode}
                  sequence={state.sequence}
                  isIdle={isIdle}
                  isSpinAnim={isSpinAnim}
                  showWinnerName={showWinnerName}
                />
              </div>

              {/* Right EMPLOYEE NUMBER label + Capsule Digits */}
              <p className="pointer-events-none absolute left-[4380px] top-[630px] z-20 w-[710px] select-none text-center text-[48px] font-normal tracking-[0.06em] text-white">
                EMPLOYEE NUMBER
              </p>
              <div className="absolute left-[4158px] top-[838px] z-20 h-[168px] w-[1178px]">
                <CapsuleDigits
                  frameCode={frameCode}
                  sequence={state.sequence}
                  isIdle={isIdle}
                  isSpinAnim={isSpinAnim}
                  showWinnerName={showWinnerName}
                />
              </div>

              {/* Winner Name & Department (cleanly below Left & Right capsules) */}
              <AnimatePresence mode="wait">
                {showWinnerName && state.winner && (
                  <>
                    <motion.div
                      key={`winner-left-${state.sequence}`}
                      initial={{ opacity: 0, y: 18, filter: "blur(8px)" }}
                      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                      transition={{ duration: 0.65 }}
                      className="pointer-events-none absolute left-[84px] top-[1170px] z-20 w-[1400px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(4,10,30,0.78)_0%,transparent_72%)] px-12 py-4 text-center"
                    >
                      <p className="text-[66px] font-bold leading-tight tracking-[-0.02em] text-white drop-shadow-[0_4px_22px_rgba(0,0,0,0.9)]">
                        {formatEmployeeName(state.winner)}
                      </p>
                      {state.winner.department?.trim() ? (
                        <p className="mt-2 text-[38px] font-medium tracking-[0.04em] text-[#b4ecff] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]">
                          {state.winner.department}
                        </p>
                      ) : null}
                    </motion.div>

                    <motion.div
                      key={`winner-right-${state.sequence}`}
                      initial={{ opacity: 0, y: 18, filter: "blur(8px)" }}
                      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                      transition={{ duration: 0.65 }}
                      className="pointer-events-none absolute right-[84px] top-[1170px] z-20 w-[1400px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(4,10,30,0.78)_0%,transparent_72%)] px-12 py-4 text-center"
                    >
                      <p className="text-[66px] font-bold leading-tight tracking-[-0.02em] text-white drop-shadow-[0_4px_22px_rgba(0,0,0,0.9)]">
                        {formatEmployeeName(state.winner)}
                      </p>
                      {state.winner.department?.trim() ? (
                        <p className="mt-2 text-[38px] font-medium tracking-[0.04em] text-[#b4ecff] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]">
                          {state.winner.department}
                        </p>
                      ) : null}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </>
          )}

          {error && (
            <button
              onClick={() => void loadState()}
              className="absolute bottom-12 left-1/2 z-50 -translate-x-1/2 rounded-full bg-amber-500/95 px-10 py-4 text-[26px] font-bold text-slate-950 shadow-2xl"
            >
              {error} · Nhấn để thử lại
            </button>
          )}
        </div>
      </div>
    </main>
  );
}

function CapsuleDigits({
  frameCode,
  sequence,
  isIdle,
  isSpinAnim,
  showWinnerName,
}: {
  frameCode: string;
  sequence: number;
  isIdle: boolean;
  isSpinAnim: boolean;
  showWinnerName: boolean;
}) {
  const digits = frameCode.split("");

  return (
    <div className="relative flex h-full w-full items-center justify-center gap-[10px] overflow-hidden rounded-[26px]">
      {/* 3. Glass Shimmer Sweep across capsule */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-[26px]">
        <div
          className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/22 to-transparent blur-xl"
          style={{
            animation: `scan ${isSpinAnim ? "1.4s" : "4.8s"} ease-in-out infinite`,
          }}
        />
      </div>
      {digits.map((digit, index) => (
        <motion.span
          key={`${sequence}-${index}-${isSpinAnim ? digit : "locked"}`}
          initial={
            isSpinAnim
              ? { y: -22, opacity: 0.25 }
              : showWinnerName
                ? { scale: 1.09, filter: "brightness(1.38)" }
                : false
          }
          animate={{ y: 0, opacity: 1, scale: 1, filter: "brightness(1)" }}
          transition={{
            duration: isSpinAnim ? 0.08 : 0.38,
            delay: showWinnerName ? index * 0.08 : 0,
            ease: "easeOut",
          }}
          className={`relative grid h-full flex-1 place-items-center overflow-hidden rounded-[22px] bg-[linear-gradient(180deg,#ffffff_0%,#d6ebfc_18%,#92ccf8_48%,#4aa8f3_78%,#188eef_100%)] text-[102px] font-bold leading-none tabular-nums shadow-[0_4px_16px_rgba(8,36,96,0.35)] ${
            isIdle ? "text-white/90" : "text-white"
          }`}
        >
          <span className="pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-white/35 to-transparent" />
          <span className="relative drop-shadow-[0_3px_10px_rgba(12,56,128,0.45)]">{digit}</span>
        </motion.span>
      ))}
    </div>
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
  const gap = 36;
  const slots = Array.from({ length: slotCount }, (_, index) => winners[index] ?? null);

  return (
    <div className="mx-auto w-full max-w-[4960px]">
      <div className="flex flex-wrap justify-center" style={{ gap }}>
        {slots.map((winner, index) => {
          const revealed = !spinning && !!winner && index < revealedCount;
          return (
            <motion.article
              key={winner?.id ?? `spin-slot-${index}`}
              initial={{ opacity: 0, y: 24, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.48 }}
              style={{
                flex: `0 0 calc((100% - (${columns} - 1) * ${gap}px) / ${columns})`,
                maxWidth: 920,
              }}
              className="relative flex min-h-[380px] flex-col justify-center overflow-hidden rounded-[36px] border-2 border-[#7ce0ff]/45 bg-[#07183c]/75 px-12 py-12 shadow-[0_20px_60px_rgba(0,0,0,0.55),inset_0_0_32px_rgba(124,224,255,0.15)] backdrop-blur-xl"
            >
              <div className="absolute inset-x-0 top-0 h-[2px] bg-[linear-gradient(90deg,transparent,#7ce0ff,transparent)]" />
              {!revealed && (
                <div className="absolute inset-y-0 w-1/2 animate-[scan_1.35s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/15 to-transparent blur-xl" />
              )}
              <div className="relative text-center">
                <p className="truncate text-[84px] font-bold tabular-nums tracking-[0.06em] text-white drop-shadow-[0_4px_16px_rgba(63,161,242,0.55)]">
                  {revealed && winner ? winner.employee_code : rollingCodes[index] ?? "00000000"}
                </p>
                <div className="mx-auto my-6 h-[2px] w-full max-w-[80%] bg-[linear-gradient(90deg,transparent,#7ce0ff,#188eef,transparent)]" />
                {revealed && winner ? (
                  <motion.div initial={{ opacity: 0, filter: "blur(8px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} transition={{ duration: 0.5 }}>
                    <p className="line-clamp-2 text-[52px] font-bold leading-tight text-white">{formatEmployeeName(winner)}</p>
                    {winner.department?.trim() ? (
                      <p className="mt-3 line-clamp-2 text-[32px] font-medium leading-snug text-[#9ee6ff]">{winner.department}</p>
                    ) : null}
                  </motion.div>
                ) : (
                  <div className="flex min-h-[100px] items-center justify-center gap-3 text-[32px] uppercase tracking-[0.16em] text-white/55">
                    <RotateCw className="animate-spin text-[#7ce0ff]" size={32} /> Đang quay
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
