"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { api, ApiError, DEMO_AUTH, LIVE_ENDPOINTS } from "@/lib/apiClient";
import { HomeHero } from "@/components/home/HomeHero";
import { HomeBlindSpotSection } from "@/components/home/HomeBlindSpotSection";
import { HomeThreeLoopsSection } from "@/components/home/HomeThreeLoopsSection";
import { HomeJourneyAndCitySection } from "@/components/home/HomeJourneyAndCitySection";
import { HomePortalSection } from "@/components/home/HomePortalSection";
import { HomeFooter } from "@/components/home/HomeFooter";
import { HomeNavbar } from "@/components/home/HomeNavbar";
import { InkSeamBridge } from "@/components/home/InkSeamBridge";
import { GlobalPageLensCursor } from "@/components/home/GlobalPageLensCursor";
import type { AdminTier } from "@/types/frostpulse";

export default function HomePage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup" | "verify">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [accountType, setAccountType] = useState<"member" | "admin">("member");
  const [adminAccessCode, setAdminAccessCode] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    const updateProgress = (ratio: number) => {
      if (!progressBarRef.current) return;
      progressBarRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, ratio)).toFixed(4)})`;
    };

    if (reduced) {
      const onScroll = () => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        updateProgress(max > 0 ? window.scrollY / max : 0);
      };
      onScroll();
      window.addEventListener("scroll", onScroll, { passive: true });
      return () => window.removeEventListener("scroll", onScroll);
    }

    // Elastic smooth scroll synced 1:1 with GSAP ticker & ScrollTrigger
    const lenis = new Lenis({
      lerp: 0.068,
      smoothWheel: true,
      wheelMultiplier: 0.92,
      touchMultiplier: 1.5,
      anchors: true,
      autoRaf: false,
    });

    const onLenisScroll = (e: { progress: number }) => {
      ScrollTrigger.update();
      updateProgress(e.progress);
    };
    lenis.on("scroll", onLenisScroll);

    const onTick = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(onTick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(onTick);
      lenis.off("scroll", onLenisScroll);
      lenis.destroy();
    };
  }, []);

  // Connected GSAP ScrollTrigger choreography: rules draw across viewport, rows glide, cards ease in
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const mm = gsap.matchMedia();

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      document.querySelectorAll<HTMLElement>("[data-scrub-reveal]").forEach((el) => {
        gsap.fromTo(
          el,
          { y: 18, opacity: 0.25 },
          {
            y: 0,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: el,
              start: "top 95%",
              end: "top 75%",
              scrub: 0.4,
            },
          }
        );
      });

      document.querySelectorAll<HTMLElement>("[data-row-glide]").forEach((el) => {
        gsap.fromTo(
          el,
          { x: -16, opacity: 0.3 },
          {
            x: 0,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: el,
              start: "top 96%",
              end: "top 80%",
              scrub: 0.45,
            },
          }
        );
      });
    });

    if (document.fonts?.ready) {
      document.fonts.ready.then(() => ScrollTrigger.refresh());
    }

    return () => mm.revert();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    setNotice("");
    try {
      if (mode === "verify") {
        await api.auth.verify(email, code);
        setCode("");
        setMode("login");
        setNotice("Email verified. Sign in to continue.");
      } else if (mode === "signup") {
        const pending = await api.auth.signup({
          name,
          email,
          phone: phone || undefined,
          password,
          accountType,
          adminAccessCode: accountType === "admin" ? adminAccessCode : null,
        });
        setEmail(pending.email);
        setPassword("");
        setAdminAccessCode("");
        setMode("verify");
        setNotice("Enter the six-digit verification code sent to your email.");
      } else {
        const res = await api.auth.login(email, password);
        router.push(res.nextRoute);
      }
    } catch (err) {
      if (err instanceof ApiError && ["EMAIL_UNVERIFIED", "ACCOUNT_EXISTS"].includes(err.code)) {
        setMode("verify");
        setPassword("");
        setAdminAccessCode("");
      }
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  async function resendCode() {
    setError(null);
    setNotice("");
    setLoading(true);
    try {
      await api.auth.resendVerification(email);
      setNotice("If the account is awaiting verification, a new code has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send the verification code.");
    } finally {
      setLoading(false);
    }
  }

  async function enterPreviewRole(
    persona: "admin" | "citizen" | "volunteer",
    adminTier: AdminTier = "HQ",
    scopeId: string | null = null
  ) {
    setLoading(true);
    try {
      const res = await api.auth.judgeLogin(persona, adminTier, scopeId);
      router.push(res.nextRoute);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fp-home-uniform relative min-h-screen bg-white text-[#061224] selection:bg-sky-400/30">
      {/* Hairline Scroll Progress Bar */}
      <div className="pointer-events-none fixed top-0 right-0 left-0 z-50 h-[2px] bg-slate-900/10">
        <div
          ref={progressBarRef}
          className="h-full origin-left bg-gradient-to-r from-sky-500 via-sky-300 to-amber-400"
          style={{ transform: "scaleX(0)" }}
        />
      </div>

      {/* Unified Single Floating Navbar Matched to /admin */}
      <HomeNavbar />

      {/* Page-Wide Circular Optical Lens & RGB Chromatic Refraction Cursor */}
      <GlobalPageLensCursor />

      {/* ACT 00: CLEAN BLACK WEBGL HERO */}
      <HomeHero />

      {/* SEAM 01: Ink Bleed (Codrops SeamTransitions #01) sampling live Hero WebGL threads -> Pure White */}
      <InkSeamBridge
        topColor="#030812"
        bottomColor="#ffffff"
        topSourceSelector="#hero-band canvas"
        rimColor="#184a88"
        rimStrength={0.62}
        above={16}
        below={110}
        seedOffset={1.1}
      />

      {/* ALL NARRATIVE CHAPTERS ALTERNATING PURE WHITE (#ffffff) & DEEP OBSIDIAN (#030812) VIA INK SEAMS */}
      <main className="relative bg-white">
        <HomeBlindSpotSection />
        <InkSeamBridge
          topColor="#ffffff"
          bottomColor="#030812"
          rimColor="#184a88"
          rimStrength={0.62}
          above={54}
          below={92}
          seedOffset={2.3}
        />
        <HomeThreeLoopsSection />
        <InkSeamBridge
          topColor="#030812"
          bottomColor="#ffffff"
          rimColor="#184a88"
          rimStrength={0.62}
          above={54}
          below={92}
          seedOffset={3.7}
        />
        <HomeJourneyAndCitySection />
        <InkSeamBridge
          topColor="#030812"
          bottomColor="#ffffff"
          rimColor="#184a88"
          rimStrength={0.62}
          above={54}
          below={92}
          seedOffset={6.4}
        />
        <HomePortalSection
          demoAuth={DEMO_AUTH}
          liveAuth={LIVE_ENDPOINTS.auth}
          loading={loading}
          mode={mode}
          setMode={setMode}
          name={name}
          setName={setName}
          email={email}
          setEmail={setEmail}
          phone={phone}
          setPhone={setPhone}
          password={password}
          setPassword={setPassword}
          accountType={accountType}
          setAccountType={setAccountType}
          adminAccessCode={adminAccessCode}
          setAdminAccessCode={setAdminAccessCode}
          code={code}
          setCode={setCode}
          notice={notice}
          setNotice={setNotice}
          error={error}
          setError={setError}
          handleSubmit={handleSubmit}
          resendCode={resendCode}
          enterPreviewRole={enterPreviewRole}
        />
      </main>

      {/* SEAM 06: Ink Bleed White Portal -> Obsidian Footer */}
      <InkSeamBridge
        topColor="#ffffff"
        bottomColor="#030812"
        rimColor="#184a88"
        rimStrength={0.55}
        above={64}
        below={84}
        seedOffset={7.9}
      />

      {/* ACT 06: CLEAN BLACK ARCHITECTURAL FOOTER */}
      <HomeFooter />
    </div>
  );
}
