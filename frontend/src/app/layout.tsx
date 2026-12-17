import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FrostPulse — Winter Cold-Wave Shield & Emergency Dispatch",
  description: "Hyperlocal AWS-powered winter emergency and cold-wave response platform.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#050914] text-slate-100 antialiased">{children}</body>
    </html>
  );
}
