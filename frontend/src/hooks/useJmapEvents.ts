import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getEventsUrl } from "@/lib/api";

/**
 * Connects to the backend JMAP EventSource SSE proxy for the active account slot
 * and invalidates mailbox/thread queries on incoming state changes.
 */
export function useJmapEvents(slot: number, enabled: boolean) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;

    let closed = false;
    let es: EventSource | null = null;
    let retryMs = 1500;
    let retryTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const url = getEventsUrl(slot);
      es = new EventSource(url, { withCredentials: true });

      const onStateEvent = () => {
        retryMs = 1500;
        queryClient.invalidateQueries({ queryKey: ["mailboxes", slot] });
        queryClient.invalidateQueries({ queryKey: ["threads", slot] });
        queryClient.invalidateQueries({ queryKey: ["thread", slot] });
        queryClient.invalidateQueries({ queryKey: ["accounts-unread"] });
      };

      es.addEventListener("state", onStateEvent);
      es.onmessage = onStateEvent;

      es.onopen = () => {
        retryMs = 1500;
      };

      es.onerror = () => {
        es?.close();
        es = null;
        if (!closed) {
          retryTimer = window.setTimeout(() => {
            retryMs = Math.min(retryMs * 2, 30_000);
            connect();
          }, retryMs);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      es?.close();
    };
  }, [slot, enabled, queryClient]);
}
