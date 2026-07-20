import Link from "next/link";
import Image from "next/image";
import { MonitorPlay, Settings2 } from "lucide-react";

export default function Home() {
  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden p-6 text-white">
      <Image src="/brand/background.png" alt="" fill priority sizes="100vw" className="object-cover" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,transparent,rgba(7,3,23,.55)_78%)]" />
      <div className="pointer-events-none absolute -bottom-[6vh] -left-[3vw] w-[30vw] max-w-[520px] opacity-60 mix-blend-screen">
        <Image src="/brand/glass-glow.png" alt="" width={1024} height={1024} sizes="30vw" className="h-auto w-full" />
      </div>

      <section className="relative z-10 w-full max-w-2xl rounded-[26px] border border-white/12 bg-white/[.05] p-10 text-center shadow-[0_30px_90px_rgba(20,8,60,.5)] backdrop-blur-xl">
        <div className="relative mx-auto mb-4 w-[clamp(120px,18vw,200px)]">
          <Image src="/brand/hoa-glow.png" alt="" width={1024} height={1024} priority sizes="20vw" className="h-auto w-full" />
        </div>
        <Image src="/brand/logo.png" alt="MB" width={786} height={258} className="mx-auto h-10 w-auto" />
        <p className="mt-6 text-xs font-bold uppercase tracking-[.34em] holo-text">Tiến Bước Rực Rỡ</p>
        <h1 className="mt-2 text-4xl font-bold tracking-tight">Vạn Dặm Thăng Hoa</h1>
        <p className="mt-3 text-white/60">Chọn màn hình để bắt đầu vận hành sự kiện.</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <Link className="btn btn-primary h-14" href="/display">
            <MonitorPlay size={20} /> Mở màn hình LED
          </Link>
          <Link className="btn h-14 border border-white/15 bg-white/8 text-white backdrop-blur hover:bg-white/15" href="/admin">
            <Settings2 size={20} /> Mở trang Admin
          </Link>
        </div>
      </section>
    </main>
  );
}
