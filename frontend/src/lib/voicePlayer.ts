let activeAudio: HTMLAudioElement | null = null;
let playbackVersion = 0;

export function speakBrief(text: string, lang: "hi" | "en", audioUrl?: string | null) {
  stopSpeech();
  playBrief(playbackVersion, text, lang, audioUrl);
}

export async function speakRemoteBrief(
  load: () => Promise<{ text: string; language: "hi" | "en"; audioUrl: string | null }>,
  fallback: string,
  lang: "hi" | "en"
) {
  stopSpeech();
  const requested = playbackVersion;
  try {
    const brief = await load();
    playBrief(requested, brief.text, brief.language, brief.audioUrl);
  } catch {
    playBrief(requested, fallback, lang);
  }
}

function playBrief(version: number, text: string, lang: "hi" | "en", audioUrl?: string | null) {
  if (typeof window === "undefined" || version !== playbackVersion) return;
  if (audioUrl) {
    try {
      const audio = new Audio(audioUrl);
      activeAudio = audio;
      audio.play().catch(() => {
        if (version === playbackVersion && activeAudio === audio) {
          activeAudio = null;
          speakViaBrowser(text, lang);
        }
      });
      return;
    } catch {
      activeAudio = null;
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
  playbackVersion += 1;
  activeAudio?.pause();
  activeAudio = null;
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
