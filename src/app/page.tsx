import Link from "next/link";
import Image from "next/image";
import { ChevronRight, MonitorPlay, Settings2 } from "lucide-react";

const HOLO_COLORS = ["#34e2f2", "#3b8dff", "#8b5cf6", "#ff2fa0", "#ff8a5c", "#ffffff"];

const routes = [
  {
    href: "/display",
    icon: MonitorPlay,
    label: "Màn hình LED",
    detail: "Xuất hình quay số cho khán giả",
  },
  {
    href: "/admin",
    icon: Settings2,
    label: "Trang Admin",
    detail: "Điều khiển quay và quản lý dữ liệu",
  },
] as const;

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
        <div className="ml-[1vw] hidden border-l border-white/15 pl-[1vw] md:block">
          <p className="text-[clamp(8px,.68vw,12px)] font-bold uppercase tracking-[.26em] text-white/85">
            Tiến Bước Rực Rỡ
          </p>
          <p className="mt-[1px] text-[clamp(9px,.78vw,14px)] font-medium text-white/55">
            Vạn Dặm Thăng Hoa
          </p>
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

          <p className="mt-[1.4vh] text-[clamp(12px,1.1vw,22px)] font-bold uppercase tracking-[.32em] holo-text">
            Chọn màn hình
          </p>

          <div className="relative mt-[2.8vh] w-full max-w-[min(92vw,880px)] overflow-hidden rounded-[1.6vw] border border-white/12 bg-white/[.04] px-[clamp(16px,3.2vw,48px)] py-[clamp(18px,2.8vh,36px)] shadow-[0_0_120px_rgba(120,60,220,.28),inset_0_0_60px_rgba(255,255,255,.05)] backdrop-blur-xl">
            <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.6),transparent)]" />
            <div className="absolute inset-y-0 w-1/3 animate-[scan_1.8s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/12 to-transparent blur-xl" />

            <div className="relative grid gap-[clamp(12px,1.4vw,20px)] sm:grid-cols-2">
              {routes.map((route) => {
                const Icon = route.icon;
                return (
                  <Link
                    key={route.href}
                    href={route.href}
                    className="group flex items-center gap-[clamp(12px,1.2vw,18px)] rounded-[.9vw] border border-white/15 bg-[linear-gradient(160deg,rgba(255,255,255,.14),rgba(255,255,255,.02))] px-[clamp(14px,1.6vw,22px)] py-[clamp(14px,1.8vh,22px)] text-left shadow-[inset_0_2px_20px_rgba(255,255,255,.12)] transition duration-300 hover:border-white/30 hover:bg-white/[.12] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34e2f2]"
                  >
                    <span className="grid size-[clamp(42px,4.2vw,56px)] shrink-0 place-items-center rounded-[.7vw] border border-white/15 bg-white/8 text-[#34e2f2] shadow-[0_0_24px_rgba(52,226,242,.25)] transition group-hover:text-white">
                      <Icon size={22} strokeWidth={1.75} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[clamp(15px,1.35vw,22px)] font-bold tracking-[-.02em] text-white">
                        {route.label}
                      </span>
                      <span className="mt-1 block text-[clamp(11px,.85vw,14px)] font-medium text-white/55">
                        {route.detail}
                      </span>
                    </span>
                    <ChevronRight
                      size={18}
                      className="shrink-0 text-white/35 transition group-hover:translate-x-0.5 group-hover:text-white/80"
                    />
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="mt-[2.2vh] inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/5 px-4 py-2 text-[clamp(10px,.72vw,13px)] font-semibold uppercase tracking-[.18em] text-white/55 backdrop-blur">
            <SparkleDot />
            Lucky Draw · MB Life
          </div>
        </div>
      </section>
    </main>
  );
}

function SparkleDot() {
  return (
    <span
      className="size-1.5 rounded-full animate-pulse"
      style={{
        background: "#34e2f2",
        boxShadow: "0 0 10px #34e2f2",
      }}
    />
  );
}
