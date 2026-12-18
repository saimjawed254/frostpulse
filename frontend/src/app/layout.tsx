import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FrostPulse — Hyperlocal Cold-Wave Protection & Emergency Rescue",
  description:
    "Proactive cold-wave check-ins, sub-minute nearby emergency rescue, and live shelter coordination for vulnerable residents in any city.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Manrope:wght@300;400;500;600;700&family=Raleway:wght@400;500;600&family=Space+Grotesk:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-[#061224] font-sans text-slate-100 antialiased selection:bg-sky-500/30">
        {children}
      </body>
    </html>
  );
}
