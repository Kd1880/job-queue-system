/**
 * src/hooks/useWebSocket.ts
 * -------------------------
 * The live wire. Connects to /ws/{user_id} (proxied to FastAPI) and turns
 * every pushed JobUpdate into a cache invalidation — Postgres via REST
 * stays the source of truth, the socket is only a "something changed, go
 * refetch" signal, never a patch applied directly to cached data. A
 * dropped or delayed message can never leave the UI in a wrong state; the
 * polling intervals in hooks/queries.ts are the belt-and-suspenders
 * fallback if the socket itself dies.
 *
 * Reconnects with exponential backoff + jitter (1s, 2s, 4s... capped at
 * 10s) — the same shape as the worker's own retry schedule — so a
 * restarting API doesn't get hammered by every open tab at once.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";

import { getWebSocketUrl } from "../api/jobsApi";
import { WS_RECONNECT } from "../lib/config";
import { shortId } from "../lib/format";
import type { JobUpdate } from "../types/job";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

export function useWebSocket(userId: string): { status: ConnectionStatus } {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const attemptRef = useRef(0);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let unmounted = false;

    const connect = () => {
      setStatus("connecting");
      socket = new WebSocket(getWebSocketUrl(userId));

      socket.onopen = () => {
        attemptRef.current = 0;
        setStatus("connected");
      };

      socket.onmessage = (event) => {
        let update: JobUpdate;
        try {
          update = JSON.parse(event.data);
        } catch {
          console.warn("[ws] unparseable frame dropped:", event.data);
          return;
        }
        if (!update.job_id) return;

        queryClient.invalidateQueries({ queryKey: ["jobs"] });
        queryClient.invalidateQueries({ queryKey: ["job", update.job_id] });
        queryClient.invalidateQueries({ queryKey: ["stats"] });
        queryClient.invalidateQueries({ queryKey: ["dlq"] });

        const id = shortId(update.job_id);
        if (update.status === "completed") {
          toast.success(`${update.type} ${id}… completed`);
        } else if (update.status === "dead") {
          toast.error(`${update.type} ${id}… moved to Dead Letter Queue`);
        } else if (update.status === "failed") {
          // Not terminal on the WS — a retry is already scheduled.
          toast(`${update.type} ${id}… attempt failed, retrying`, { icon: "⟳" });
        }
        // "running" is intentionally silent — it would fire once per job
        // and drown out the toasts that actually matter.
      };

      socket.onclose = () => {
        if (unmounted) return;
        setStatus("disconnected");
        const backoff = Math.min(WS_RECONNECT.maxMs, WS_RECONNECT.baseMs * 2 ** attemptRef.current);
        const jitter = Math.random() * WS_RECONNECT.jitterMs;
        attemptRef.current += 1;
        reconnectTimer = window.setTimeout(connect, backoff + jitter);
      };

      socket.onerror = () => socket?.close();
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [userId, queryClient]);

  return { status };
}
