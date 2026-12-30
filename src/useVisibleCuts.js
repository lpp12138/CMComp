import { useEffect, useRef } from "react";
import { fetchMapCuts } from "./circleSync.js";
import {
  catalogResult,
  cutAttempts as attempts,
  setCutState,
} from "./cutState.js";
import { resolveSpace } from "./layout.js";
import { hasCompleteCut } from "./mapCuts.js";
import { viewportRange } from "./viewportRange.js";

export function missingVisibleCut(b) {
  return !!(
    b &&
    !b.corporate &&
    (b.webId || b.sourceId?.startsWith("C109:")) &&
    !hasCompleteCut(b)
  );
}

// Share deadlines with the reader, including across partial AB saves.
const retryDelays = [1000, 3000, 8000];
let limitedUntil = 0;
const retryable = (entry) =>
  (entry.failures > 0 || entry.limits > 0) &&
  entry.failures <= retryDelays.length;
const cutKey = (b) =>
  JSON.stringify([b.day, b.space, b.id || b.webId || b.sourceId]);

function stopped(result) {
  return (
    ["login", "wrongEvent", "paused"].includes(result?.status) ||
    /请.*登录/.test(result?.message || "")
  );
}

function noteResult(pending, result, failed, isCurrent) {
  const now = Date.now();
  const message = result?.message || "";
  const status = result?.status;
  const limited =
    status === "limited" || status === 429 || /限流|\b429\b/.test(message);
  if (limited) {
    globalThis.cmcompCount?.("cutLimited");
    const retry = String(
      result?.retryAfter ?? message.match(/请在 (\d+) 秒后/)?.[1] ?? "",
    ).trim();
    const until = /^\d+$/.test(retry)
      ? now + Number(retry) * 1000
      : Date.parse(retry);
    limitedUntil = Math.max(
      limitedUntil,
      Number.isFinite(until) && until > now ? until : now + 60000,
    );
  }
  const stop = stopped(result);
  const reason = stop
    ? status === "paused" || status === "wrongEvent"
      ? status
      : "login"
    : undefined;
  if (reason && pending.size) catalogResult(reason);
  const missing = result?.missingSpaces && new Set(result.missingSpaces);
  for (const [key, row] of pending) {
    if (isCurrent && !isCurrent(row)) continue;
    const desk = missing && resolveSpace(row.space, row.day)?.code;
    const invalid = missing && !desk;
    const incomplete = missing
      ? invalid || missing.has(desk)
      : failed || result?.missing > 0 || (status && status !== "ready");
    // An exhausted card can start another cycle only on a fresh viewport read.
    const prior = attempts.get(key);
    const cycle = prior?.failures > retryDelays.length ? null : prior;
    // Rate limiting defers the current read, even if it was the final repair.
    // Bound consecutive deferrals separately so a persistent 429 stops polling.
    const limits = limited && incomplete ? (cycle?.limits || 0) + 1 : 0;
    const failures = !incomplete
      ? 0
      : stop || invalid || limits > retryDelays.length
        ? retryDelays.length + 1
        : (cycle?.failures || 0) + (limited ? 0 : 1);
    const delay = retryDelays[failures - 1] ?? 30000;
    attempts.delete(key);
    attempts.set(key, {
      until: limited ? limitedUntil : now + delay,
      failures,
      reason: incomplete ? reason : undefined,
      limits,
      cutRetry:
        failures > 0 &&
        failures <= retryDelays.length &&
        !limited &&
        status !== "idle",
    });
  }
  while (attempts.size > 1500) attempts.delete(attempts.keys().next().value);
}

let activeReads = 0;
let recovery;
const identity = (row) => (row.webId ? "web:" + row.webId : row.sourceId);
export function repairDelay() {
  return Math.max(0, limitedUntil - Date.now(), activeReads ? 1000 : 0);
}
export function repairAttempt(row) {
  return attempts.get(cutKey(row));
}

export async function fetchVisibleCuts(rows, options, read = fetchMapCuts) {
  // A newly visible favorite may already be on its way. Share its commit
  // and retry deadline. Unrelated background work yields to the screen.
  if (recovery && !options.background && !recovery.controller.signal.aborted) {
    const current = recovery;
    if (rows.every((row) => current.keys.has(identity(row)))) {
      await current.done;
      options.signal?.throwIfAborted();
      // Team copies have a different local ID. Share the completed
      // personal read only while both views referred to the same circle.
      if (!current.controller.signal.aborted) {
        for (const row of rows) {
          const joined = attempts.get(current.keys.get(identity(row)));
          if (joined) attempts.set(cutKey(row), joined);
        }
      }
    } else current.controller.abort();
  }
  const now = Date.now();
  if (now < limitedUntil) return { status: "limited" };
  limitedUntil = 0;
  const pending = new Map();
  let cutRetry = false;
  for (const b of rows) {
    if (!missingVisibleCut(b)) continue;
    const key = cutKey(b);
    const attempt = attempts.get(key);
    if (now < attempt?.until) continue;
    if (attempt?.cutRetry) cutRetry = true;
    pending.set(key, b);
  }
  if (!pending.size) return {};
  activeReads++;
  const targets = [...pending.values()];
  let release;
  if (options.background) {
    recovery = {
      controller: options.background,
      keys: new Map(targets.map((row) => [identity(row), cutKey(row)])),
      done: new Promise((resolve) => {
        release = resolve;
      }),
    };
  }
  globalThis.cmcompCount?.("cutRequested", targets.length);
  if (cutRetry) globalThis.cmcompCount?.("cutRetry", targets.length);
  try {
    const result = await read({
      ...options,
      day: targets[0].day,
      spaces: [...new Set(targets.map((b) => b.space))],
      targets,
      visibleCuts: true,
      cutRetry,
    });
    // A late 429 still applies to other screens. Never put the cancelled
    // cards themselves on cooldown or discard their previously saved data.
    const aborted = options.signal?.aborted;
    noteResult(aborted ? [] : pending, result, false, options.isCurrent);
    if (aborted) globalThis.cmcompCount?.("cutCancelled");
    if (!aborted && result?.missing)
      globalThis.cmcompCount?.("cutMissing", result.missing);
    return result;
  } catch (error) {
    globalThis.cmcompCount?.(
      options.signal?.aborted ? "cutCancelled" : "cutFailed",
    );
    noteResult(
      options.signal?.aborted ? [] : pending,
      error,
      true,
      options.isCurrent,
    );
    throw error;
  } finally {
    if (release) {
      recovery = undefined;
      release();
    }
    activeReads--;
  }
}

const collection = (scope) =>
  scope?.current ||
  document.querySelector(
    scope === 0 ? "#map-list .rows" : ".directory, .gallery .rows",
  );

// A successful block can update booths before the other blocks arrive.
// Reconcile the mounted cards without cancelling the active request.
export function useVisibleCuts(
  enabled,
  booths,
  reload,
  scope,
  recentLookup = false,
  renderedRows,
) {
  const latest = useRef(reload);
  latest.current = reload;
  const session = useRef();
  useEffect(() => {
    if (!enabled || !globalThis.IntersectionObserver) return;
    const parent = collection(scope);
    if (parent !== session.current?.parent) {
      session.current?.();
      session.current = parent
        ? observeVisibleCuts(booths, (saved) => latest.current?.(saved), {
            current: parent,
            sidebar: scope === 0,
            // The explicit placement lookup already requested these desks.
            // Give a missing cut the same grace period as a first miss.
            notBefore: recentLookup ? Date.now() + retryDelays[0] : 0,
          })
        : undefined;
    } else session.current?.update(booths);
  }, [enabled, booths, scope, recentLookup, renderedRows]);
  useEffect(
    () => () => {
      session.current?.();
      session.current = undefined;
    },
    [enabled, scope, recentLookup],
  );
}

export function observeVisibleCuts(booths, reload, scope, read = fetchMapCuts) {
  const parent = collection(scope);
  if (!parent) return;
  const byId = new Map();
  const observed = new Map();
  const candidates = new Set();
  const nearby = new Set();
  let scrollY = globalThis.scrollY || 0;
  let scrollTop = parent.scrollTop || 0;
  let direction = 0;
  let timer,
    retryTimer,
    active,
    dirty = false,
    disposed = false;

  function isCurrent(row) {
    for (const el of nearby) if (observed.get(el) === row.id) return true;
    return false;
  }

  function refresh(el) {
    const row = byId.get(observed.get(el));
    if (!row) return;
    const attempt = attempts.get(cutKey(row));
    const state =
      limitedUntil > Date.now()
        ? "limited"
        : active?.ids.has(row.id)
          ? "loading"
          : attempt?.failures > retryDelays.length
            ? attempt.reason || "unavailable"
            : attempt?.failures
              ? "retry"
              : "pending";
    setCutState(el, state);
  }

  function wakeForRetry() {
    if (disposed || active || timer != null || document.hidden) return;
    let due = Infinity;
    for (const element of nearby) {
      refresh(element);
      const row = byId.get(observed.get(element));
      if (!missingVisibleCut(row)) continue;
      const entry = attempts.get(cutKey(row));
      if (entry && retryable(entry)) due = Math.min(due, entry.until);
    }
    if (limitedUntil > Date.now()) due = limitedUntil;
    if (due !== Infinity)
      retryTimer = setTimeout(
        () => collect(true),
        Math.min(2147483647, Math.max(0, due - Date.now())),
      );
  }

  async function collect(retrying = false) {
    timer = retryTimer = null;
    if (document.hidden || disposed) return;
    const firstReads = new Map();
    const retries = new Map();
    const ordered = [];
    let overlaps = false;
    let visibleOverlap = false;
    nearby.clear();
    // Desktop scrolls inside the map panel. On a narrow screen these same
    // cards live in the document and the viewport is the whole window.
    const clip =
      scope?.sidebar && parent.scrollHeight > parent.clientHeight
        ? parent.getBoundingClientRect()
        : null;
    const top = clip ? Math.max(0, clip.top) : 0;
    const height = clip
      ? Math.min(clip.bottom, globalThis.innerHeight) - top
      : undefined;
    for (const element of candidates) {
      if (!element.isConnected) {
        drop(element);
        continue;
      }
      const row = byId.get(observed.get(element));
      if (!missingVisibleCut(row)) continue;
      if (height <= 0) continue;
      const rect = element.getBoundingClientRect?.();
      const range = viewportRange(
        clip ? { top: rect.top - top, bottom: rect.bottom - top } : rect,
        direction,
        height,
      );
      if (!range.near) continue;
      nearby.add(element);
      if (active?.ids.has(row.id)) {
        overlaps = true;
        if (range.visible) visibleOverlap = true;
      }
      const entry = attempts.get(cutKey(row));
      if (entry?.until > Date.now() || (retrying && entry && !retryable(entry)))
        continue;
      ordered.push({ row, ...range, retry: !!entry?.cutRetry });
    }
    // A bookmark jump can bring a new screen into view without moving a
    // pending request out of the observer margin. Give up stale work only
    // when none of it is visible, or a slow repair blocks a fresh read.
    const urgent =
      active &&
      ordered.some(
        ({ visible, retry }) =>
          visible && (!visibleOverlap || (active.retry && !retry)),
      );
    if (active) {
      if (overlaps && !urgent) {
        dirty = true;
        return;
      }
      active.ctrl.abort();
    }
    dirty = false;
    const ctrl = new AbortController();
    // A dense grid may contain several screens inside the observer margin.
    // Publish the visible desks before waiting on speculative tile seams.
    const splitPrefetch = scope?.sidebar || urgent || ordered.length > 48;
    // Do not turn an entire screen into slow per-block repairs just
    // because a single desk is due for another attempt.
    for (const { row, retry, visible } of ordered.sort(
      (a, b) => a.priority - b.priority,
    )) {
      const days = retry ? retries : firstReads;
      // Keep ordinary cross-block tile reads batched. After preemption
      // avoid immediately reattaching the stale work to the urgent read.
      const key = splitPrefetch && !visible ? "prefetch:" + row.day : row.day;
      if (!days.has(key)) days.set(key, { rows: [], retry, visible });
      days.get(key).rows.push(row);
    }
    const batches = [...firstReads.values(), ...retries.values()].sort(
      (a, b) => Number(b.visible) - Number(a.visible),
    );
    let failure;
    try {
      while (batches.length && !document.hidden) {
        const { rows, retry } = batches.shift();
        active = {
          ctrl,
          ids: new Set(rows.map((row) => row.id)),
          retry,
        };
        nearby.forEach(refresh);
        const result = await fetchVisibleCuts(
          rows,
          {
            signal: ctrl.signal,
            isCurrent,
            onBatch: (saved) => {
              // A viewport move may cancel the network read during the
              // IndexedDB commit. Still publish a committed patch in this view.
              if (!disposed && (!ctrl.signal.aborted || saved))
                return reload(saved);
            },
          },
          read,
        );
        if (ctrl.signal.aborted) return;
        if (result.status && result.status !== "ready") {
          failure = result;
          break;
        }
        if (dirty) break;
      }
    } catch (error) {
      failure = error;
    } finally {
      if (ctrl.signal.aborted) return;
      // A signed-out or manually closed reader cannot service the next
      // day either. Its unstarted cards must leave the pending state.
      if (batches.length && stopped(failure)) {
        const waiting = batches.flatMap(({ rows }) =>
          rows.map((row) => [cutKey(row), row]),
        );
        noteResult(waiting, failure, true, isCurrent);
      }
      active = null;
      if (dirty) schedule();
      else wakeForRetry();
    }
  }

  function schedule() {
    // Throttle instead of resetting a trailing debounce on every scroll.
    if (disposed || document.hidden || timer != null) return;
    clearTimeout(retryTimer);
    timer = setTimeout(
      collect,
      Math.max(100, (scope?.notBefore || 0) - Date.now()),
    );
  }
  // Keep a fixed pool on both sides. Scrolling inside it (including a
  // direction reversal) need not generate an IntersectionObserver event.
  function scroll() {
    const y = globalThis.scrollY || 0;
    if (y === scrollY) return;
    direction = Math.sign(y - scrollY);
    scrollY = y;
    if (candidates.size) schedule();
  }
  function scrollPanel() {
    if (parent.scrollTop === scrollTop) return;
    direction = Math.sign(parent.scrollTop - scrollTop);
    scrollTop = parent.scrollTop;
    if (candidates.size) schedule();
  }
  let observer;
  function watchRange() {
    observer?.disconnect();
    const margin = globalThis.navigator?.connection?.saveData
      ? 0
      : 2 * (globalThis.innerHeight || 0);
    observer = new IntersectionObserver(
      (entries) => {
        if (disposed) return;
        for (const { target, isIntersecting } of entries) {
          if (
            !observed.has(target) ||
            isIntersecting === candidates.has(target)
          )
            continue;
          if (isIntersecting) candidates.add(target);
          else {
            candidates.delete(target);
            nearby.delete(target);
          }
          schedule();
        }
      },
      { rootMargin: margin + "px 0px" },
    );
    for (const el of observed.keys()) observer.observe(el);
    if (candidates.size) schedule();
  }
  watchRange();
  function track(el) {
    const id = el.dataset.cutId;
    if (observed.has(el) || !missingVisibleCut(byId.get(id))) return;
    observed.set(el, id);
    refresh(el);
    observer.observe(el);
  }
  function drop(el) {
    if (!observed.delete(el)) return;
    setCutState(el);
    observer.unobserve(el);
    nearby.delete(el);
    if (candidates.delete(el)) schedule();
  }
  function update(rows) {
    // Normalizing a desk can be expensive. Check it only for mounted cards.
    byId.clear();
    for (const b of rows) byId.set(b.id, b);
    for (const [el, id] of observed)
      if (id !== el.dataset.cutId || !missingVisibleCut(byId.get(id))) drop(el);
    if (byId.size) parent.querySelectorAll("[data-cut-id]").forEach(track);
  }
  function visit(node, action) {
    if (node.nodeType !== 1) return;
    if (node.dataset.cutId != null) action(node);
    else node.querySelectorAll("[data-cut-id]").forEach(action);
  }
  update(booths);
  const changes = new MutationObserver((records) => {
    if (disposed) return;
    for (const record of records) {
      if (record.type === "attributes") {
        const el = record.target;
        if (observed.get(el) !== el.dataset.cutId) drop(el);
        if (parent.contains(el)) track(el);
        continue;
      }
      // An overscan card can leave the DOM without ever intersecting.
      // Leave moved cards alone when they are still in this collection.
      for (const node of record.removedNodes)
        if (!parent.contains(node)) visit(node, drop);
      for (const node of record.addedNodes)
        if (parent.contains(node)) visit(node, track);
    }
  });
  changes.observe(parent, {
    childList: true,
    subtree: true,
    attributeFilter: ["data-cut-id"],
  });
  function visibilityChanged() {
    if (!document.hidden) return schedule();
    active?.ctrl.abort();
    active = null;
    clearTimeout(timer);
    clearTimeout(retryTimer);
    timer = retryTimer = null;
  }
  document.addEventListener("cmcomp-catalog-resumed", schedule);
  document.addEventListener("visibilitychange", visibilityChanged);
  document.addEventListener("scroll", scroll, { passive: true });
  if (scope?.sidebar)
    parent.addEventListener("scroll", scrollPanel, { passive: true });
  globalThis.addEventListener?.("resize", watchRange);
  function dispose() {
    disposed = true;
    active?.ctrl.abort();
    observer.disconnect();
    changes.disconnect();
    candidates.clear();
    nearby.clear();
    for (const element of observed.keys()) setCutState(element);
    observed.clear();
    clearTimeout(timer);
    clearTimeout(retryTimer);
    document.removeEventListener("cmcomp-catalog-resumed", schedule);
    document.removeEventListener("visibilitychange", visibilityChanged);
    document.removeEventListener("scroll", scroll);
    if (scope?.sidebar) parent.removeEventListener("scroll", scrollPanel);
    globalThis.removeEventListener?.("resize", watchRange);
  }
  return Object.assign(dispose, { update, parent });
}
