import { IN_SANDBOX_FRAME, loadAccessToken } from "@/lib/apiClient";
import { subscribeMockBus } from "@/lib/mockStore";
import type { WsEnvelope } from "@/types/frostpulse";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL || "";
const IS_LIVE_API =
  Boolean(process.env.NEXT_PUBLIC_API_URL) &&
  process.env.NEXT_PUBLIC_USE_MOCK === "false" &&
  !IN_SANDBOX_FRAME;
const FALLBACK_POLL_MS = IS_LIVE_API ? 15000 : 3500;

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
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      onFallbackPoll();
    }
  }, FALLBACK_POLL_MS);

  const openSocket = () => {
    if (IN_SANDBOX_FRAME || closed || !(WS_URL.startsWith("wss://") || WS_URL.startsWith("ws://"))) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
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
      // silent fallback to interval polling
    }
  };

  const onVisibilityChange = () => {
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    onFallbackPoll();
    if (!ws || ws.readyState === WebSocket.CLOSED) {
      openSocket();
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  openSocket();

  return () => {
    closed = true;
    clearInterval(pollId);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    unsubMock();
    ws?.close();
  };
}
