import Link from "next/link";
import Image from "next/image";
import { MonitorPlay, Settings2 } from "lucide-react";

const HOLO_COLORS = ["#34e2f2", "#3b8dff", "#8b5cf6", "#ff2fa0", "#ff8a5c", "#ffffff"];

export default function Home() {
  return (
    <main className="relative h-dvh max-h-dvh overflow-hidden bg-[#070317] text-white [font-family:var(--font-be-vietnam)]">
      <Image src="/brand/background.png" alt="" fill priority sizes="100vw" className="object-cover" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,transparent_8%,rgba(7,3,23,.48)_74%)]" />

      {Array.from({ length: 14 }).map((_, index) => (
        <i
          key={index}
          className="pointer-events-none absolute z-[1] size-1 rounded-full animate-[float-particle_5s_ease-in-out_infinite]"
          style={{
            left: `${8 + (index * 19) % 84}%`,
            top: `${14 + (index * 27) % 68}%`,
            animationDelay: `${(index % 7) * -0.7}s`,
            animationDuration: `${4 + (index % 5)}s`,
            background: HOLO_COLORS[index % HOLO_COLORS.length],
            boxShadow: `0 0 8px ${HOLO_COLORS[index % HOLO_COLORS.length]}`,
          }}
        />
      ))}

      <header className="absolute inset-x-0 top-0 z-30 flex items-center px-[2.2vw] pt-[1.6vh]">
        <Image
          src="/brand/logo.png"
          alt="MB"
          width={786}
          height={258}
          priority
          className="h-[clamp(26px,3vw,48px)] w-auto drop-shadow-[0_2px_16px_rgba(120,90,255,.5)]"
        />
      </header>

      <section className="relative z-20 grid h-full place-items-center px-[3vw]">
        <div className="flex w-full max-w-[920px] flex-col items-center text-center">
          <Image
            src="/brand/tagline-clean.png"
            alt="Tiến bước rực rỡ — Vạn dặm thăng hoa"
            width={1523}
            height={1007}
            priority
            sizes="(max-width: 1024px) 90vw, 70vw"
            className="h-auto w-[min(86vw,920px)] max-h-[min(42vh,420px)] object-contain drop-shadow-[0_8px_40px_rgba(120,90,255,.35)]"
          />

          <div className="mt-[clamp(28px,5vh,56px)] flex w-full max-w-[560px] flex-col gap-3 sm:flex-row sm:justify-center">
            <Link
              href="/display"
              className="inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-[linear-gradient(120deg,#6b28d9,#ff2fa0)] px-6 text-[15px] font-bold text-white shadow-[0_12px_36px_rgba(255,47,160,.28)] transition hover:brightness-110"
            >
              <MonitorPlay size={20} />
              Mở màn hình LED
            </Link>
            <Link
              href="/admin"
              className="inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-6 text-[15px] font-bold text-white backdrop-blur-sm transition hover:bg-white/18"
            >
              <Settings2 size={20} />
              Mở trang Admin
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
