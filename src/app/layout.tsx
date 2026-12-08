import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const beVietnamPro = localFont({
  src: [
    { path: "./fonts/BeVietnamPro-Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/BeVietnamPro-Italic.ttf", weight: "400", style: "italic" },
    { path: "./fonts/BeVietnamPro-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-be-vietnam",
  display: "swap",
});

const boschSans = localFont({
  src: [
    { path: "./fonts/BoschSans-Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/BoschSans-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-bosch-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BOSCH Lucky Draw — Boost 27",
  description: "Hệ thống quay số may mắn · BOSCH BGSW",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" className={`${beVietnamPro.variable} ${boschSans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
