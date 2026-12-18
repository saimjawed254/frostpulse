import { loadAccessToken } from "@/lib/apiClient";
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
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let retryDelayMs = 3000;

  // Always subscribe to cross-tab BroadcastChannel mock bus so multi-tab demos sync instantaneously
  const unsubMock = subscribeMockBus(onEvent);

  const pollId = setInterval(() => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      onFallbackPoll();
    }
  }, 3500);

  const openSocket = () => {
    if (closed || !(WS_URL.startsWith("wss://") || WS_URL.startsWith("ws://"))) return;
    try {
      const accessToken = loadAccessToken();
      const accessParam =
        accessToken && !accessToken.startsWith("mock-")
          ? `&accessToken=${encodeURIComponent(accessToken)}`
          : "";
      const url = `${WS_URL}?userId=${encodeURIComponent(params.userId)}&role=${encodeURIComponent(params.role)}${accessParam}`;
      const socket = new WebSocket(url);
      ws = socket;

      socket.onopen = () => {
        retryDelayMs = 3000;
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ action: "ping" }));
          }
        }, 5 * 60 * 1000);
      };

      socket.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data) as { event?: string; payload?: unknown; timestamp?: string };
          if (parsed.event && parsed.event !== "PONG") {
            onEvent(parsed as WsEnvelope);
          }
        } catch {
          // ignore malformed frames
        }
      };

      socket.onclose = () => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (ws === socket) ws = null;
        if (!closed) {
          const wait = retryDelayMs;
          retryDelayMs = Math.min(30000, retryDelayMs * 2);
          reconnectTimer = setTimeout(openSocket, wait);
        }
      };
    } catch {
      // silent fallback to 3.5s polling
    }
  };

  openSocket();

  return () => {
    closed = true;
    clearInterval(pollId);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    unsubMock();
    ws?.close();
  };
}
