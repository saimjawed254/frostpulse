import type { WsEnvelope } from "@/types/frostpulse";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL || "";

export function connectRealtime(
  params: { userId: string; role: string },
  onEvent: (msg: WsEnvelope) => void,
  onFallbackPoll: () => void
): () => void {
  let ws: WebSocket | null = null;
  let closed = false;

  const pollId = setInterval(() => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      onFallbackPoll();
    }
  }, 4000);

  if (WS_URL.startsWith("wss://") || WS_URL.startsWith("ws://")) {
    try {
      const url = `${WS_URL}?userId=${encodeURIComponent(params.userId)}&role=${encodeURIComponent(params.role)}`;
      ws = new WebSocket(url);
      ws.onmessage = (ev) => {
        try {
          onEvent(JSON.parse(ev.data) as WsEnvelope);
        } catch {
          // ignore malformed WS frames
        }
      };
      ws.onclose = () => {
        if (!closed) {
          // 4s polling fallback automatically remains active
        }
      };
    } catch {
      // silent fallback to 4s polling
    }
  }

  return () => {
    closed = true;
    clearInterval(pollId);
    ws?.close();
  };
}
