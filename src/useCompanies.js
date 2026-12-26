import { useState, useRef, useCallback, useEffect } from "react";
import { personalApi } from "./personal.js";
import { agentRequest } from "./agent.js";
import { receiveCompanies } from "./companies.js";

const initial = { status: "idle", more: false };
export function useCompanies(enabled, active, saved, refresh) {
  const existing = useRef(saved);
  existing.current = saved;
  const [frame, setFrame] = useState(initial);
  const request = useRef(null);
  const read = useCallback(
    async (next = false) => {
      if (!enabled || !active || request.current) return;
      const ctrl = new AbortController();
      request.current = ctrl;
      setFrame((prev) => ({ ...prev, status: "busy" }));
      try {
        const result = await agentRequest(
          "webcatalog",
          { action: "companies", next },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        const { status, rows, more, message } = result;
        if (status === "ready" || status === "empty")
          receiveCompanies(rows || [], next);
        else if (status === "login" || status === "updateExtension")
          receiveCompanies([]);
        setFrame({ status, more: !!more, message });
        if (
          status === "ready" &&
          existing.current.some(
            (b) => b.corporate && b.boothId && (!b.space || !b.hall),
          )
        ) {
          const placements = rows.map(({ boothId, space, hall }) => ({
            boothId,
            space,
            hall,
          }));
          const { updated } = await personalApi(
            "company-placements",
            "PATCH",
            placements,
            "C109",
          );
          if (updated && !ctrl.signal.aborted) await refresh.current?.();
        }
      } catch (error) {
        if (!ctrl.signal.aborted)
          setFrame({ status: "error", message: error.message });
      } finally {
        if (request.current === ctrl) request.current = null;
      }
    },
    [enabled, active, refresh],
  );
  useEffect(() => {
    if (!enabled) {
      receiveCompanies([]);
      setFrame(initial);
    } else if (active) read();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [enabled, active, read]);
  return { frame, read };
}
