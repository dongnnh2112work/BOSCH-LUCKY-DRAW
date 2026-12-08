import Link from "next/link";
import Image from "next/image";
import { MonitorPlay, Settings2 } from "lucide-react";

const BOSCH_PARTICLES = ["#7ce0ff", "#3fa1f2", "#188eef", "#ffd166", "#ffffff"];

export default function Home() {
  return (
    <main className="relative h-dvh max-h-dvh overflow-hidden bg-[#050a1e] text-white [font-family:var(--font-bosch-sans),var(--font-be-vietnam),sans-serif]">
      <Image src="/brand/bosch/led-bg.webp" alt="" fill priority sizes="100vw" className="object-cover" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,transparent_12%,rgba(4,9,28,.52)_78%)]" />

      {Array.from({ length: 14 }).map((_, index) => (
        <i
          key={index}
          className="pointer-events-none absolute z-[1] size-1 rounded-full animate-[float-particle_5s_ease-in-out_infinite]"
          style={{
            left: `${8 + (index * 19) % 84}%`,
            top: `${14 + (index * 27) % 68}%`,
            animationDelay: `${(index % 7) * -0.7}s`,
            animationDuration: `${4 + (index % 5)}s`,
            background: BOSCH_PARTICLES[index % BOSCH_PARTICLES.length],
            boxShadow: `0 0 8px ${BOSCH_PARTICLES[index % BOSCH_PARTICLES.length]}`,
          }}
        />
      ))}

      <header className="absolute inset-x-0 top-0 z-30 flex items-center justify-between px-[3vw] pt-[2.4vh]">
        <Image
          src="/brand/bosch/bosch-logo.png"
          alt="BOSCH"
          width={306}
          height={82}
          priority
          className="h-[clamp(24px,2.4vw,42px)] w-auto drop-shadow-[0_2px_16px_rgba(124,224,255,.35)]"
        />
        <span className="text-[clamp(16px,1.5vw,26px)] font-bold tracking-[0.08em] text-white/95 drop-shadow-[0_2px_12px_rgba(0,0,0,.45)]">
          BGSW
        </span>
      </header>

      <section className="relative z-20 grid h-full place-items-center px-[3vw]">
        <div className="flex w-full max-w-[920px] flex-col items-center text-center">
          <Image
            src="/brand/bosch/boost27-logo.png"
            alt="Boost 27"
            width={800}
            height={370}
            priority
            sizes="(max-width: 1024px) 80vw, 620px"
            className="h-auto w-[min(78vw,620px)] max-h-[min(36vh,340px)] object-contain drop-shadow-[0_8px_40px_rgba(124,224,255,.35)]"
          />

          <p className="mt-2 text-[clamp(14px,1.4vw,20px)] font-bold uppercase tracking-[0.22em] text-[#9ee6ff]">
            Bosch Lucky Draw System
          </p>

          <div className="mt-[clamp(28px,5vh,52px)] flex w-full max-w-[560px] flex-col gap-3 sm:flex-row sm:justify-center">
            <Link
              href="/display"
              className="inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-[linear-gradient(120deg,#188eef,#3fa1f2)] px-6 text-[15px] font-bold text-white shadow-[0_12px_36px_rgba(24,142,239,.38)] transition hover:brightness-110"
            >
              <MonitorPlay size={20} />
              Mở màn hình LED
            </Link>
            <Link
              href="/admin"
              className="inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-6 text-[15px] font-bold text-white backdrop-blur-sm transition hover:bg-white/18"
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
