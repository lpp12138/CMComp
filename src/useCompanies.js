import { useState, useRef, useCallback, useEffect } from "react";
import { personalApi } from "./personal.js";
import { agentRequest } from "./agent.js";
import { receiveCompanies } from "./companies.js";

const initial = { status: "idle" };
export function useCompanies(enabled, active, saved, refresh) {
  const existing = useRef(saved);
  existing.current = saved;
  const [frame, setFrame] = useState(initial);
  const request = useRef(null);
  const loaded = useRef(false);
  const read = useCallback(async () => {
    if (!enabled || request.current) return;
    const ctrl = new AbortController();
    request.current = ctrl;
    setFrame({ status: "busy" });
    const images = new Set();
    const ids = new Set();
    let next = false;
    const deadline = Date.now() + 330000;
    try {
      do {
        if (Date.now() >= deadline) {
          setFrame({ status: "timeout" });
          return;
        }
        const result = await agentRequest(
          "webcatalog",
          { action: "companies", next },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        const { status, rows = [], more, message, progress, snapshot } = result;
        if (status === "loading") {
          setFrame({ status: "busy", progress });
          next = true;
          continue;
        }
        if (status !== "ready") {
          if (["login", "updateExtension", "empty"].includes(status)) {
            receiveCompanies([]);
            loaded.current = false;
          }
          setFrame({ status, message });
          return;
        }
        // A replacement page supplies another complete snapshot. Older
        // extensions return overlapping viewports without a snapshot flag.
        const replace = snapshot ?? !next;
        if (replace) {
          ids.clear();
          images.clear();
        }
        const previous = ids.size;
        for (const row of rows) {
          ids.add(row.boothId);
          if (row.thumbnailUrl) images.add(row.boothId);
        }
        receiveCompanies(rows, !replace);
        if (snapshot == null && next && more && previous === ids.size) {
          setFrame({ status: "timeout" });
          return;
        }
        next = !!more;
        setFrame({
          status: next ? "busy" : "ready",
          total: ids.size,
          images: images.size,
        });
        if (
          snapshot !== false &&
          rows.some((row) => row.space && row.hall) &&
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
        if (ctrl.signal.aborted) return;
      } while (next);
      loaded.current = true;
    } catch (error) {
      if (!ctrl.signal.aborted)
        setFrame({ status: "error", message: error.message });
    } finally {
      if (request.current === ctrl) request.current = null;
    }
  }, [enabled, refresh]);

  // The directory belongs to the signed-in session, not the selected day
  // or tab. Keep a single in-flight load even if the user switches away.
  useEffect(() => {
    if (!enabled) {
      receiveCompanies([]);
      loaded.current = false;
      setFrame(initial);
    }
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [enabled]);
  useEffect(() => {
    if (enabled && active && !loaded.current) read();
  }, [enabled, active, read]);
  return { frame, read };
}
