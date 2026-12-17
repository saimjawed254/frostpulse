// Plays S3 Polly MP3 when live, or uses browser SpeechSynthesis (hi-IN / en-IN) in mock mode.

export function speakBrief(text: string, lang: "hi" | "en", audioUrl?: string | null) {
  if (typeof window === "undefined") return;

  if (audioUrl) {
    try {
      const audio = new Audio(audioUrl);
      audio.play().catch(() => speakViaBrowser(text, lang));
      return;
    } catch {
      // fall through to browser speech
    }
  }
  speakViaBrowser(text, lang);
}

function speakViaBrowser(text: string, lang: "hi" | "en") {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang === "hi" ? "hi-IN" : "en-IN";
    utter.rate = 0.96;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis restrictions
  }
}

export function stopSpeech() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function startRingtone(): () => void {
  if (typeof window === "undefined") return () => {};
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};

  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  try {
    ctx = new AudioCtx();
    const beep = () => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      osc.frequency.setValueAtTime(660, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.44);
    };
    beep();
    timer = setInterval(beep, 1600);
  } catch {
    // autoplay blocked until user gesture
  }

  return () => {
    if (timer) clearInterval(timer);
    ctx?.close().catch(() => {});
  };
}
