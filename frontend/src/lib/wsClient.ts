import { subscribeMockBus } from "@/lib/mockStore";
import type { WsEnvelope } from "@/types/frostpulse";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL || "";

export function connectRealtime(
  params: { userId: string; role: string },
  onEvent: (msg: WsEnvelope) => void,
  onFallbackPoll: () => void
): () => void {
  let ws: WebSocket | null = null;
  let closed = false;

  // Always subscribe to cross-tab BroadcastChannel mock bus so multi-tab demos sync instantaneously
  const unsubMock = subscribeMockBus(onEvent);

  const pollId = setInterval(() => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      onFallbackPoll();
    }
  }, 3500);

  if (WS_URL.startsWith("wss://") || WS_URL.startsWith("ws://")) {
    try {
      const url = `${WS_URL}?userId=${encodeURIComponent(params.userId)}&role=${encodeURIComponent(params.role)}`;
      ws = new WebSocket(url);
      ws.onmessage = (ev) => {
        try {
          onEvent(JSON.parse(ev.data) as WsEnvelope);
        } catch {
          // ignore malformed frames
        }
      };
      ws.onclose = () => {
        if (!closed) {
          // 3.5s polling fallback stays active
        }
      };
    } catch {
      // silent fallback
    }
  }

  return () => {
    closed = true;
    clearInterval(pollId);
    unsubMock();
    ws?.close();
  };
}
