import { useState, useRef, useCallback, useEffect } from "react";
import { personalApi } from "./personal.js";
import { agentRequest } from "./agent.js";
import { receiveCompanies } from "./companies.js";
import {
  clearCompanyCache,
  readCompanyCache,
  writeCompanyCache,
  companyDirectory,
  companyEntry,
  companyStats,
} from "./companyCache.js";

import { updateCompanyMap } from "./venueData.js";

function publish(rows) {
  updateCompanyMap(rows);
  receiveCompanies(rows);
}

const initial = { status: "idle" };
export function useCompanies(local, enabled, active, saved, refresh) {
  const existing = useRef(saved);
  existing.current = saved;
  const [frame, setFrame] = useState(initial);
  const [cache, setCache] = useState();
  const [cacheError, setCacheError] = useState(false);
  const [directory, setDirectory] = useState();
  const request = useRef(null);
  const loaded = useRef(false);

  // Restore independently of network and extension readiness. Start the
  // online check only after hydration so an old read cannot win the race.
  useEffect(() => {
    if (!local) return;
    const current = companyDirectory();
    let gone = false;
    readCompanyCache()
      .then((entries) => {
        if (gone) return;
        for (const entry of entries) current.put(entry);
        publish(current.rows());
        setCache(companyStats(current.entries));
        setCacheError(false);
      })
      .catch(() => {
        if (!gone) setCacheError(true);
      })
      .finally(() => {
        if (!gone) {
          setDirectory(current);
          setFrame({ status: "idle" });
        }
      });
    return () => {
      gone = true;
      current.reset();
      publish([]);
      loaded.current = false;
      setDirectory(undefined);
      setCache(undefined);
      setFrame(initial);
    };
  }, [local]);

  const clear = useCallback(async () => {
    if (!directory) return;
    request.current?.abort();
    const ctrl = new AbortController();
    request.current = ctrl;
    try {
      await clearCompanyCache();
      if (ctrl.signal.aborted) return;
      directory.reset();
      publish([]);
      loaded.current = false;
      setCache(undefined);
      setFrame({ status: "idle" });
      setCacheError(false);
    } catch {
      if (!ctrl.signal.aborted) setCacheError(true);
    } finally {
      if (request.current === ctrl) request.current = null;
    }
  }, [directory]);

  const read = useCallback(async () => {
    if (!enabled || !directory || request.current) return;
    const ctrl = new AbortController();
    request.current = ctrl;
    setFrame({ status: "busy" });
    const ids = new Set();
    let next = false;
    const deadline = Date.now() + 330000;
    let failed = false;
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
          if (status === "login") {
            directory.reset();
            publish([]);
            loaded.current = false;
            setCache(undefined);
            await clearCompanyCache().catch(() => setCacheError(true));
          }
          if (!ctrl.signal.aborted) setFrame({ status, message });
          return;
        }
        if (snapshot ?? !next) ids.clear();
        const previous = ids.size;
        const batch = await Promise.all(
          rows.map((row) =>
            companyEntry(row, directory.entries.get(String(row.boothId))),
          ),
        );
        if (ctrl.signal.aborted) return;
        const changed = [];
        for (const entry of batch) {
          if (!entry) continue;
          ids.add(entry.boothId);
          if (entry === directory.entries.get(entry.boothId) && !cacheError)
            continue;
          directory.put(entry);
          changed.push(entry);
        }
        // Persist every batch, including the very first set of names. Only
        // a completed refresh may remove rows missing from the new list.
        const removed = [];
        if (!more && !failed && result.verified && ids.size && ids.size === result.total) {
          for (const id of directory.entries.keys()) {
            if (ids.has(id)) continue;
            directory.drop(id);
            removed.push(id);
          }
        }
        publish(directory.rows());
        const stats = companyStats(directory.entries);
        if (changed.length || removed.length) {
          try {
            await writeCompanyCache(changed, removed);
          } catch {
            failed = true;
          }
          if (ctrl.signal.aborted) return;
          setCacheError(failed);
          if (!failed) setCache(stats);
        }
        // Older readers use the number of rendered cards as their total.
        // Keep the fuller cache if such a refresh ends with only a subset.
        const expected = Math.max(result.total || 0, stats.total);
        if (!more && ids.size < expected) {
          loaded.current = false;
          setFrame({ status: "partial", received: ids.size, expected });
          return;
        }
        if (snapshot == null && next && more && previous === ids.size) {
          setFrame({ status: "timeout" });
          return;
        }
        next = !!more;
        setFrame({
          status: next ? "busy" : "ready",
          total: stats.total,
          images: stats.count,
          received: ids.size,
          expected,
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
  }, [enabled, directory, refresh, cacheError]);

  useEffect(() => {
    if (!enabled) {
      loaded.current = false;
      setFrame(initial);
    }
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [enabled, local]);
  useEffect(() => {
    if (local && enabled && active && !loaded.current) read();
  }, [local, enabled, active, read]);
  return {
    frame,
    read,
    clear,
    cache,
    cacheError,
    restoring: local && !directory,
    enabled: enabled && !!directory,
  };
}
