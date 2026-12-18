import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "PRO Threads — Perspective (XDR Blue)",
  description: "Animated WebGL 2 light-thread Perspective scene in the XDR Blue palette.",
};

export default function ThreadsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&family=Raleway:wght@500;600&family=Space+Grotesk:wght@400;500&display=swap"
      />
      {children}
    </>
  );
}
