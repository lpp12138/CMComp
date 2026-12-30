import { cutClock } from "./cutClock.js";
import { catalogSearchUrl } from "./directoryUrl.js";
import { cleanFilters, urlFilters } from "./directoryFilters.js";
import { tr } from "./i18n.js";
import { directoryPaging } from "./BrowsingSettings.jsx";
import { eventKey, activeEvent, dayNumbers } from "./events.js";
import React, { useState, useRef, useEffect } from "react";
import { Search } from "lucide-react";
import { canExpand, findWords } from "./queryExpansion.js";
import { boothQuery } from "./discovery.js";
import { hasPlacement, lookupBooth, UnavailableBlock } from "./lookupBooth.js";
import { SearchHistory, saveSearch } from "./SearchHistory.jsx";
import { boothTargets } from "./boothSearch.js";
import { agentRequest } from "./agent.js";
import { personalApi } from "./personal.js";
import {
  advanceDirectory,
  matchesCachedBatch,
  directoryOffset,
  directorySource,
  directoryUrl,
  restoreDirectory,
  revealDirectory,
  nextCachedEnd,
  browseDay,
  browsePreview,
  readOrders,
  saveOrder,
  createScrollGate,
  settleChatScreen,
  chatScreenRows,
} from "./feed.js";
import "./webcatalog.css";

export function Countdown({ until }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      Circle.ms 返回限流，{Math.max(0, Math.ceil((until - now) / 1000))}{" "}
      秒后自动继续
    </>
  );
}

const emptyRows = [];

// A mounted reader can prove more than its first page without a trip to the
// network. Only trust the exact sequence we can already render locally.
function verifiedResume(frame, result, limit) {
  const ids = result.verifiedIds;
  if (
    !limit || !result.atStart || result.url !== frame.url || result.status !== "ready" ||
    result.pageSize !== 100 || typeof result.verifiedMore !== "boolean" ||
    !Array.isArray(ids) || ids.length <= 100 || ids.length > limit ||
    ids.length % 100 || new Set(ids).size !== ids.length ||
    result.visibleIds?.length !== 100 ||
    !ids.every((id, i) =>
      id === frame.order.ids[i] && (i >= 100 || id === result.visibleIds[i]))
  ) return;
  return ids;
}

export function useFeed(active, booths, load, options, clearFilters) {
  const event = activeEvent();
  active = !!active && event === "C109";
  const frameKey = eventKey("cmcomp.lastScreen");
  const orderKey = eventKey("cmcomp.directoryOrders");
  const dayKey = eventKey("cmcomp.directoryDay");
  const sourceKey = eventKey("cmcomp.directorySource");
  const restoring = useRef(false);
  // Revealing a cached batch and asking for the first *new* batch are
  // different intents. Coalesce requests at the same visible boundary.
  const [demand, setDemand] = useState(null);
  const [retryNext, setRetryNext] = useState(false);
  const [awaitingResume, setAwaitingResume] = useState(true);
  const recovery = useRef({});
  function resetDemand() {
    recovery.current = {};
    setDemand(null);
    setRetryNext(false);
  }
  // Readers accept a nonzero offset only for the exact URL of their tab.
  // The saved order can use equivalent parameters in a different order.
  const readerAddress = useRef(null);
  const pendingSearch = useRef(null);
  const resumeTimer = useRef();
  // The official viewport can finish restoring after the user has started
  // typing. Only an explicit submission may replace a draft.
  const editing = useRef(false);
  const draftTimer = useRef();
  const [waiting, setWaiting] = useState(false);
  function cancelDraft() {
    clearTimeout(draftTimer.current);
    setWaiting(false);
  }

  const [until, setUntil] = useState(0);
  const [frame, setFrame] = useState(() => {
    try {
      const value = JSON.parse(sessionStorage.getItem(frameKey));
      if (Array.isArray(value?.ids)) return value;
    } catch {}
    let selected;
    try {
      const saved = localStorage.getItem(dayKey);
      if (saved !== null && [0, ...dayNumbers(event)].includes(Number(saved)))
        selected = Number(saved);
    } catch {}
    let source;
    try {
      source = JSON.parse(localStorage.getItem(sourceKey));
    } catch {}
    return restoreDirectory(readOrders(orderKey), source, selected, dayNumbers(event));
  });
  // A catch-up can advance the reader through hundreds of already saved
  // batches. Coalesce cursor updates, never a new order or viewport.
  const previousFrame = useRef(null);
  const deferredSave = useRef(null);
  useEffect(() => {
    const flush = () => deferredSave.current?.();
    const hide = () => {
      if (document.hidden) flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hide);
      flush();
    };
  }, []);
  useEffect(() => {
    const prev = previousFrame.current;
    if (prev === frame) {
      if (!active) deferredSave.current?.();
      return;
    }
    previousFrame.current = frame;
    deferredSave.current = null;
    if (!frame.url) return;
    function save() {
      deferredSave.current = null;
      try {
        sessionStorage.setItem(frameKey, JSON.stringify(frame));
      } catch {}
    }
    if (
      active && !document.hidden && frame.order && frame.order === prev?.order &&
      frame.through === prev.through && frame.ids.length > prev.ids.length &&
      frame.ids.length < frame.through && frame.more === prev.more
    ) {
      deferredSave.current = save;
      const timer = setTimeout(() => deferredSave.current?.(), 500);
      return () => clearTimeout(timer);
    }
    save();
  }, [active, frameKey, frame]);
  // Selection is independent of the last successfully rendered screen.
  // A reload during a slow day change must not bring the previous day back.
  useEffect(() => {
    if (!active) return;
    const source = directorySource(frame);
    if (source) {
      try {
        localStorage.setItem(sourceKey, JSON.stringify(source));
      } catch {}
    }
    const date = browseDay(frame.url);
    if (date !== null) {
      try {
        localStorage.setItem(dayKey, String(date));
      } catch {}
    }
  }, [active, dayKey, sourceKey, frame]);
  // A restored tab can lag behind the shared cache. Only publish new orders.
  const previousOrder = useRef(frame.order);
  useEffect(() => {
    if (frame.order === previousOrder.current) return;
    previousOrder.current = frame.order;
    if (frame.order && !frame.preview) saveOrder(orderKey, frame.order, frame.more);
  }, [orderKey, frame.order, frame.preview, frame.more]);
  // The live cursor can replay many batches without changing the viewport.
  const orderedIds = frame.order?.ids ?? frame.ids;
  const through = frame.order ? frame.through : orderedIds.length;
  const displayedIds = React.useMemo(
    () => through === orderedIds.length ? orderedIds : orderedIds.slice(0, through),
    [orderedIds, through],
  );
  const [message, say] = useState("");
  const [blankList, setBlankList] = useState(false);
  const [paging, setPaging] = useState(false);
  const [busy, working] = useState(false);
  const [keyword, setKeyword] = useState(
    () =>
      frame.original || URL.parse(frame.url)?.searchParams.get("keyword") || "",
  );
  const request = useRef(null),
    retry = useRef(),
    last = useRef({}),
    pageUrl = useRef("");
  const byId = React.useMemo(() => {
    const index = new Map();
    for (const booth of booths) if (booth.webId) index.set(booth.webId, booth);
    return index;
  }, [booths]);
  const resumeLimit = React.useMemo(() => {
    if (frame.order?.pageSize !== 100 || frame.order.partial) return 0;
    const count = Math.min(frame.through || 0, frame.order.ids.length);
    const limit = Math.floor(count / 100) * 100;
    if (limit <= 100) return 0;
    for (let i = 0; i < limit; i++)
      if (!byId.has(frame.order.ids[i])) return 0;
    return limit;
  }, [frame.order?.pageSize, frame.order?.partial, frame.order?.ids, frame.through, byId]);
  // Bound bridge traffic, prioritizing the current viewport and first page.
  function knownRevisions(offset, target) {
    const revisions = new Map();
    function include(b) {
      if (b?.catalogRevision && !b.circleDirty && !b.waitForFavorite)
        revisions.set(b.webId, b.catalogRevision);
    }
    // Day changes can point deep into the local workspace. Send revisions
    // for that first batch before filling the bounded map with other IDs.
    for (const id of target?.order?.ids.slice(0, 100) ?? []) include(byId.get(id));
    for (const id of frame.ids.slice(offset, offset + 100)) include(byId.get(id));
    for (const id of frame.ids.slice(-250)) include(byId.get(id));
    for (const id of displayedIds.slice(-250)) include(byId.get(id));
    for (const id of frame.order?.ids.slice(
      frame.ids.length,
      frame.ids.length + 250,
    ) || [])
      include(byId.get(id));
    for (const b of byId.values()) {
      if (revisions.size >= 1000) break;
      include(b);
    }
    return Object.fromEntries(revisions);
  }
  const savedDay = Number(URL.parse(frame.url)?.searchParams.get("day"));
  const day = dayNumbers(event).includes(savedDay) ? savedDay : 0;
  const filters = React.useMemo(() => urlFilters(frame.url), [frame.url]);
  const applied =
    frame.original || URL.parse(frame.url)?.searchParams.get("keyword") || "";

  last.current = { load, active, placement: frame.placement };
  const series = useRef(null);
  const [expansionStatus, showExpansion] = useState("");
  const [aliases, setAliases] = useState([]);
  function stopExpansion() {
    series.current?.ctrl.abort();
    series.current = null;
    setAliases([]);
    showExpansion("");
  }
  function searchDirectory(query, selectedDay = day, selected = filters) {
    stopExpansion();
    clearFilters();
    if (!canExpand(options, query) || Object.keys(selected).length)
      return run("search", query, selectedDay, 0, undefined, selected);
    const batch = {
      ctrl: new AbortController(),
      query,
      day: selectedDay,
      index: 0,
    };
    series.current = batch;
    showExpansion("正在扩展搜索词…");
    findWords(options, query, batch.ctrl.signal).then(({ words, status }) => {
      if (series.current !== batch) return;
      showExpansion(status);
      setAliases(words.slice(0, 2));
    });
    return run("search", query, selectedDay, 0, batch);
  }
  // Circle has a single live viewport. Exhaust each keyword before changing
  // the remote page, retaining previous hits and the reader's scroll position.
  useEffect(() => {
    const batch = series.current;
    if (
      !active ||
      !batch?.ready ||
      busy ||
      until ||
      frame.more ||
      frame.through < frame.ids.length ||
      !aliases[batch.index]
    )
      return;
    let timer;
    function advance() {
      if (series.current !== batch || !batch.ready || document.hidden) return;
      if (request.current) {
        timer = setTimeout(advance, 250);
        return;
      }
      batch.ready = false;
      batch.prefix = [...new Set([...(frame.prefix || []), ...displayedIds])];
      run("search", aliases[batch.index++], batch.day, 0, batch);
    }
    timer = setTimeout(advance, 100);
    document.addEventListener("visibilitychange", advance);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", advance);
    };
  }, [active, aliases, busy, until, frame]);
  useEffect(() => stopExpansion(), [options]);
  // Block lookups use the independent map panel. Keep its results separate
  // from the last keyword screen, which Circle continues to expose to watch.
  async function lookup(booth, query, selectedDay, signal) {
    const url = new URL("https://webcatalog.circle.ms/circle/list");
    url.searchParams.set("keyword", query);
    if (selectedDay) url.searchParams.set("day", selectedDay);
    const ids = new Set();
    const otherDays = {};
    const publish = (pending) =>
      setFrame({
        placement: true,
        pending,
        url: url.href,
        ids: [...ids],
        otherDays: { ...otherDays },
        more: false,
      });
    publish(true);
    setKeyword(query);
    window.scrollTo(0, 0);
    let incomplete;
    let found = false;
    async function read(targets, other = false) {
      for (const [index, target] of targets.entries()) {
        signal.throwIfAborted();
        const { day, code, hall, side } = target;
        say(
          [
            other && tr("正在查找其他日期"),
            "Day " + day,
            tr(hall) + " " + code + (side || ""),
            index + 1 + "/" + targets.length,
          ]
            .filter(Boolean)
            .join(" · "),
        );
        let rows;
        const cutReadAt = cutClock();
        try {
          rows = await lookupBooth(target, agentRequest, signal);
        } catch (error) {
          if (!(error instanceof UnavailableBlock)) throw error;
          incomplete = error;
          continue;
        }
        signal.throwIfAborted();
        if (!rows.length) continue;
        const matched = hasPlacement(rows, target);
        if (other && !matched) continue;
        if (matched) found = true;
        await personalApi(
          "webcatalog",
          "POST",
          { rows, directory: true, cutReadAt },
          event,
        );
        signal.throwIfAborted();
        await last.current.load();
        signal.throwIfAborted();
        if (other)
          otherDays[day] = [
            ...new Set([
              ...(otherDays[day] || []),
              ...rows.map((row) => row.webId),
            ]),
          ];
        else for (const row of rows) ids.add(row.webId);
        publish(true);
      }
    }
    await read(boothTargets(booth, selectedDay));
    if (!incomplete && selectedDay && !found && booth.day !== -1)
      await read(
        boothTargets(booth, 0).filter((t) => t.day !== selectedDay),
        true,
      );
    signal.throwIfAborted();
    if (incomplete) throw incomplete;
    publish(false);
    say("");
  }
  async function run(
    action,
    query,
    selectedDay = day,
    lead = 0,
    batch,
    selected = filters,
  ) {
    const requested =
      action === "search" ? cleanFilters(selectedDay, selected) : filters;
    const filtered = Object.keys(requested).length > 0;
    if (batch?.ctrl.signal.aborted) return;
    if (action === "search") cancelDraft();
    if (action === "search" && !batch) stopExpansion();
    // Opening the browser from the account panel happens before React
    // switches pages. Keep that explicit search for the next active render.
    if (
      action === "search" &&
      !last.current.active &&
      event === "C109"
    ) {
      pendingSearch.current = [query, selectedDay, lead, batch, selected];
      setKeyword(query || "");
      return;
    }
    if (
      ((last.current.placement || editing.current) &&
        ["watch", "resume"].includes(action)) ||
      !last.current.active ||
      (action === "watch" &&
        (request.current || retry.current || document.hidden))
    )
      return;
    if (action === "search") {
      resetDemand();
      setAwaitingResume(false);
      restoring.current = false;
      clearTimeout(resumeTimer.current);
      resumeTimer.current = null;
      pendingSearch.current = null;
    }
    if (request.current) {
      // New user intent supersedes the current read. Polling and repeated
      // scroll events must never interrupt a search or advance twice.
      if (
        request.current.action !== "watch" &&
        action !== "search"
      )
        return;
      request.current.abort();
    }
    clearTimeout(retry.current);
    setPaging(action === "next");
    setUntil(0);
    retry.current = null;
    const ctrl = new AbortController();
    let advanced = false;
    if (action === "search") editing.current = false;
    ctrl.action = action;
    request.current = ctrl;
    const switching =
      action === "search" && !query?.trim() && !batch;
    const target = switching
      ? filtered
        ? restoreDirectory(
            readOrders(orderKey),
            { url: catalogSearchUrl("", selectedDay, requested) },
            selectedDay,
            dayNumbers(event),
          )
        : browsePreview(readOrders(orderKey), selectedDay)
      : null;
    if (target) setFrame(target);
    if (action === "search" && !batch?.prefix)
      window.scrollTo(0, 0);
    if (action !== "watch") {
      setBlankList(false);
      working(true);
      say(
        target?.order ||
          (action === "resume" && displayedIds.some((id) => byId.has(id))) ||
          (action === "next" && frame.through > frame.ids.length)
          ? ""
          : action === "next"
            ? "正在加载下一屏…"
            : "正在连接 Circle.ms…",
      );
    }
    try {
      // A printed address starts a map lookup even when the previous
      // directory page had a venue, block, genre or sort selected.
      if (action === "search" && !batch) {
        const booth = boothQuery(query);
        if (booth?.day > 0) {
          selectedDay = booth.day;
          query = booth.query;
        }
        if (booth) {
          return await lookup(booth, query, selectedDay, ctrl.signal);
        }
      }
      // Publish the new query and day before the reader responds. A second
      // edit during navigation must not search or page the previous list.
      // Expanded aliases deliberately keep the original results visible.
      if (
        action === "search" &&
        !target &&
        !batch?.prefix &&
        (selectedDay !== day || query.trim() !== applied || filtered || Object.keys(filters).length)
      ) {
        const url = catalogSearchUrl(query, selectedDay, requested);
        setFrame({ url, ids: [], more: false, preview: true });
      }
      const focusId = action === "watch" && frame.order?.pageSize ? visibleCircle() : undefined;
      const offset = directoryOffset(frame, action, focusId);
      const canResume = ["resume", "watch", "next"].includes(action);
      const cutReadAt = cutClock();
      let result = await agentRequest(
        "webcatalog",
        {
          action,
          query,
          day: selectedDay,
          known: knownRevisions(offset, target),
          ...(action === "search" && filtered ? { directoryFilters: requested } : {}),
          directory: true,
          directoryUrl:
            canResume && readerAddress.current && readerAddress.current.key === frame.url
              ? readerAddress.current.href
              : frame.url,
          ...(canResume && resumeLimit ? { resumeLimit } : {}),
          offset,
          focusId,
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      if (
        action === "open" ||
        result.status === "login" ||
        result.status === "idle"
      ) {
        setBlankList(false);
        say(result.status === "idle" ? "官网窗口已关闭" : result.message);
        return;
      }
      if (!["ready", "empty"].includes(result.status)) {
        say(result.message || "查找未完成，请重新搜索");
        return;
      }
      const actual = directoryUrl(result.url);
      if (
        !actual ||
        (action === "search" &&
          ((actual.searchParams.get("keyword") || "") !== (query?.trim() || "") ||
            Number(actual.searchParams.get("day")) !== selectedDay ||
            JSON.stringify(urlFilters(result.url)) !==
              JSON.stringify(urlFilters(catalogSearchUrl(query, selectedDay, requested)))))
      ) {
        // The reader's success message describes a page we cannot use.
        if (action !== "watch") {
          say({
            text: "官网返回了其他页面，请重试",
            retry: action === "search" ? [query, selectedDay, 0, batch, requested] : [applied, day],
          });
        }
        return;
      }
      if ((result.restarted || (action === "next" && offset)) &&
          result.atStart && result.pageSize) {
        if (action === "next") {
          if (recovery.current.restarted)
            throw Error("官网暂未返回下一页，请稍后重试");
          recovery.current.restarted = true;
        }
        // The warm order and scroll anchor remain local. A visibility
        // check alone must not refetch every earlier page after sleep.
        restoring.current = action !== "next";
        action = "resume";
      }
      const readerHref = result.url;
      // A failed navigation can leave the reader on the previous list.
      // Keep the requested keyword and day until the reader catches up or
      // the user explicitly searches again. URL parameter order may vary.
      if (
        frame.url &&
        (action === "watch" || action === "resume" || action === "next")
      ) {
        const expected = directoryUrl(frame.url);
        // Preserve alias prefixes and cached order when the reader merely
        // serialized the same query parameters in a different order.
        if (expected && frame.url !== result.url) {
          expected.searchParams.sort();
          actual.searchParams.sort();
          if (expected.href === actual.href) result = { ...result, url: frame.url };
        }
        // A stale WebView can still report its previous day. Never splice
        // that reader's records into an in-flight next or active day list.
        if (frame.order?.pageSize && frame.url !== result.url &&
            (browseDay(frame.url) === null || browseDay(frame.url) !== browseDay(result.url))) {
          if (ctrl.action !== "watch")
            say({ text: "官网返回了其他页面，请重试", retry: [applied, day] });
          return;
        }
        if (
          frame.preview && action !== "next" &&
          (browseDay(frame.url) === null
            ? (actual.searchParams.get("keyword") || "") !== (expected?.searchParams.get("keyword") || "") ||
              JSON.stringify(urlFilters(result.url)) !== JSON.stringify(filters) ||
              Number(actual.searchParams.get("day")) !== day
            : browseDay(result.url) !== day)
        ) {
          if (action === "resume")
            say({ text: "官网返回了其他页面，请重试", retry: [applied, day] });
          return;
        }
      }
      if (result.rows.length) {
        // A resumed or cached batch can also contain only late updates.
        // The store falls back to a full reload if any attachment is cold.
        const incremental = result.rows.every((row) => byId.has(row.webId));
        const saved = await personalApi(
          "webcatalog",
          "POST",
          {
            rows: result.rows,
            cutReadAt,
            directory: true,
            ...(incremental ? { visibleCuts: true } : {}),
          },
          event,
        );
        // A user can advance while the transaction is committing. Replaced
        // blob URLs have already been revoked, even if the watch was aborted.
        if (ctrl.signal.aborted && !incremental) return;
        await last.current.load(incremental ? saved : undefined);
      }
      if (ctrl.signal.aborted) return;
      readerAddress.current = { key: result.url, href: readerHref };
      if (action === "search" || result.url !== pageUrl.current) {
        pageUrl.current = result.url;
        if (
          action !== "search" &&
          series.current?.url &&
          series.current.url !== result.url
        )
          stopExpansion();
        if (
          !editing.current &&
          !batch &&
          (action === "search" || result.url !== frame.url)
        )
          setKeyword(URL.parse(result.url)?.searchParams.get("keyword") || "");
      }
      if (batch && series.current === batch) {
        batch.ready = true;
        batch.url = result.url;
        batch.initialUrl ||= result.url;
      }
      if (action === "watch" && result.pageSize && frame.url === result.url)
        result = { ...result, watchOffset: offset };
      const verified = action === "resume" && verifiedResume(frame, result, resumeLimit);
      if (verified) result = { ...result, visibleIds: verified, more: result.verifiedMore };
      if (ctrl.action === "next") {
        if (result.status === "empty" || (result.more && !result.visibleIds?.length))
          throw Error("官网暂未返回下一页，请稍后重试");
        if (action === "next" && result.more) {
          // A raw 100-record batch can consist entirely of duplicate IDs.
          // Permit one such step, but never loop on a stalled reader.
          // Most batches start with a new ID. Only build a full index
          // when the first card actually overlaps the previous screens.
          const seen = frame.ids.includes(result.visibleIds[0]) && new Set(frame.ids);
          const repeated = seen && result.visibleIds.every((id) => seen.has(id));
          if (repeated && (!result.pageSize || recovery.current.repeated))
            throw Error("官网暂未返回下一页，请稍后重试");
          recovery.current.repeated = repeated;
        }
      }
      const date = browseDay(result.url);
      const source = target ?? frame;
      // A different tab may have paged further since this session was saved.
      const checkTail = action === "next" && result.more && result.visibleIds?.length &&
        (frame.ids.length + result.visibleIds.length >= frame.order?.ids.length ||
          !matchesCachedBatch(frame, result));
      const saved =
        !checkTail && source.url === result.url && source.order
          ? source.order
          : readOrders(orderKey).find(
              (o) =>
                !o.partial &&
                (date === null
                  ? o.url === result.url
                  : browseDay(o.url) === date),
            );
      const blank =
        date !== null &&
        result.status === "empty" &&
        !result.visibleIds?.length;
      setBlankList(blank);
      advanced = true;
      setFrame((prev) => {
        // Repeating a keyword can return different rows at the same URL.
        const fresh = action === "search" && date === null && !target;
        // A paged resume reads the first batch even for a warm reader.
        // Reset only its live cursor. advanceDirectory retains the displayed
        // length iff the cached prefix still matches and the list continues.
        const previous =
          action === "resume" &&
          result.atStart &&
          result.pageSize &&
          prev.order?.pageSize &&
          prev.ids.length > result.pageSize
            ? { ...prev, ids: [] }
            : prev;
        const updated = fresh
          ? advanceDirectory({ ids: [] }, result)
          : advanceDirectory(previous, result, saved);
        if (action === "watch" && updated === prev) return prev;
        if (verified) {
          const ends = Array.from({ length: verified.length / 100 }, (_, i) => (i + 1) * 100);
          updated.pageEnds = ends;
          updated.order.ends = [...ends, ...updated.order.ends.filter((n) => n > verified.length)];
        }
        if (batch?.prefix) {
          return {
            ...updated,
            prefix: batch.prefix,
            original: batch.query,
            initialUrl: batch.initialUrl,
          };
        }
        if (action !== "search" && prev.url === updated.url && prev.prefix) {
          if (updated !== prev)
            Object.assign(updated, {
              prefix: prev.prefix,
              original: prev.original,
              initialUrl: prev.initialUrl,
            });
        }
        // A restarted reader may have revalidated exactly our current
        // prefix. Still wake the queue for its one permitted continuation.
        if (action === "search" || (ctrl.action === "next" && action === "resume"))
          return updated;
        return !prev.preview &&
          prev.url === updated.url &&
          prev.through === updated.through &&
          prev.more === updated.more &&
          prev.pageEnds?.length === updated.pageEnds?.length &&
          prev.ids.length === updated.ids.length &&
          prev.ids.every((id, index) => id === updated.ids[index])
          ? prev
          : updated;
      });
      say(
        result.status === "empty" &&
          !(action === "search" ? batch?.prefix : frame.prefix)?.length
          ? blank
            ? saved
              ? "官网暂未返回社团，正在显示缓存"
              : "官网暂未返回社团，正在重试…"
            : result.message
          : "",
      );
      return result;
    } catch (err) {
      if (ctrl.signal.aborted) return;
      const wait = err.message.match(/请在 (\d+) 秒后/);
      if (wait && ["search", "resume", "next"].includes(action)) {
        setUntil(Date.now() + 1000 * Number(wait[1]));
        retry.current = setTimeout(
          () => {
            retry.current = null;
            if (batch?.ctrl.signal.aborted) {
              setUntil(0);
              say("");
              return;
            }
            if (
              action === "next" &&
              (document.hidden ||
                directoryEdge(document.querySelector(".wc-end")) >
                  window.innerHeight + lead)
            ) {
              resetDemand();
              restoring.current = true;
              setPaging(false);
              setUntil(0);
              say("");
              return;
            }
            run(action, query, selectedDay, lead, batch, requested);
          },
          1000 * Number(wait[1]) + 200,
        );
      } else if (action !== "watch" || !err.message.includes("正在读取"))
        say(err.message);
    } finally {
      if (request.current === ctrl) {
        request.current = null;
        if (!advanced && !retry.current &&
            (ctrl.action === "next" || (ctrl.action === "resume" && demand))) {
          restoring.current = true;
          setDemand(null);
          setRetryNext(true);
        }
        if (!retry.current) setPaging(false);
        working(false);
      }
    }
  }
  // The Mac shell keeps the live directory across tab changes and can
  // discard it under memory pressure. A timer here would force a replay.
  const latestRun = useRef(run);
  latestRun.current = run;
  useEffect(() => {
    if (!active) return;
    // A saved tab may be many screens ahead of its live cursor. Mark the
    // restore before scheduling resume, so even the first catch-up effect
    // cannot start paging through cached screens without user input.
    if (frame.through > frame.order?.pageSize) restoring.current = true;
    resumeTimer.current = setTimeout(() => {
      resumeTimer.current = null;
      setAwaitingResume(false);
      const pending = pendingSearch.current;
      pendingSearch.current = null;
      if (pending) run("search", ...pending);
      else latestRun.current("resume");
    }, 100);
    const watch = () => latestRun.current("watch");
    let poll = document.hidden ? null : setInterval(watch, 3500);
    const visibilityChanged = () => {
      if (document.hidden) {
        clearInterval(poll);
        poll = null;
      } else if (poll === null) {
        poll = setInterval(watch, 3500);
        watch();
      }
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    // Activation itself can focus the window just before the scheduled resume.
    const focus = () => {
      if (!resumeTimer.current) watch();
    };
    window.addEventListener("focus", focus);
    return () => {
      cancelDraft();
      setAwaitingResume(true);
      clearTimeout(resumeTimer.current);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("focus", focus);
      stopExpansion();
      clearTimeout(retry.current);
      retry.current = null;
      request.current?.abort();
      request.current = null;
      working(false);
      setPaging(false);
      setUntil(0);
    };
  }, [active]);
  useEffect(() => {
    if (!active || !frame.order?.pageSize) return;
    let settle, deadline;
    const followFocus = () => {
      clearTimeout(settle);
      clearTimeout(deadline);
      deadline = undefined;
      latestRun.current("watch");
    };
    const follow = () => {
      clearTimeout(settle);
      settle = setTimeout(followFocus, 180);
      // Keep the hidden reader near the viewport even during a long fling.
      // Only wake it early if there are outstanding cuts in the mounted rows.
      deadline ??= setTimeout(() => {
        deadline = undefined;
        if (document.querySelector(".directory [data-cut-state]")) followFocus();
      }, 700);
    };
    window.addEventListener("scroll", follow, { passive: true });
    return () => {
      clearTimeout(settle);
      clearTimeout(deadline);
      window.removeEventListener("scroll", follow);
    };
  }, [active, frame.order?.pageSize]);
  const nextQueued = !!demand && demand.url === frame.url &&
    demand.after === frame.through && frame.more;
  const catchingUp = (!restoring.current || nextQueued) &&
    frame.through > frame.ids.length && frame.more && !retryNext;
  // The last replay fills the visible prefix. A user asking for more at
  // its edge still needs exactly one page beyond that prefix.
  useEffect(() => {
    if (demand && !nextQueued) setDemand(null);
    if (
      active && !awaitingResume &&
      (catchingUp || nextQueued) &&
      !busy && !paging && !retryNext &&
      (!restoring.current || nextQueued) &&
      !editing.current &&
      !request.current &&
      !retry.current
    )
      latestRun.current("next", undefined, day, demand?.lead);
  }, [frame, catchingUp, active, busy, paging, retryNext, demand, nextQueued, awaitingResume]);
  const officialRows = React.useMemo(() => {
    return [...new Set([...(frame.prefix || []), ...displayedIds])]
      .map((id) => byId.get(id))
      .filter(Boolean);
  }, [byId, frame.prefix, displayedIds]);
  const nextEnd = frame.order?.ends.find((end) => end > frame.through);
  const cachedNext =
    nextEnd &&
    frame.order.ids.slice(frame.through, nextEnd).every((id) => byId.has(id));
  const current = keyword.trim() === applied;
  return {
    applied,
    aliases,
    expansionStatus,
    pendingAliases: frame.more ? aliases.slice(series.current?.index ?? 0) : [],
    searchDirectory,
    filters,
    rows: current ? officialRows : emptyRows,
    async searchForChat(query, selectedDay = 0, signal) {
      // Chat owns its viewport and cancellation. Only share the booth cache
      // so a result card can open details without navigating the directory.
      signal.throwIfAborted();
      const read = (action) =>
        agentRequest(
          "webcatalog",
          { action, query, day: selectedDay, chat: true, known: {} },
          signal,
        );
      const cutReadAt = cutClock();
      const result = await settleChatScreen(
        await read("search"),
        () => read("watch"),
        signal,
      );
      signal.throwIfAborted();
      if (!["ready", "empty"].includes(result.status))
        throw Error(result.message || "请连接 Circle.ms 后重试");
      if (result.rows.length) {
        await personalApi(
          "webcatalog",
          "POST",
          { rows: result.rows, directory: true, cutReadAt },
          event,
        );
        signal.throwIfAborted();
        await last.current.load();
        signal.throwIfAborted();
      }
      const state = await personalApi("team", "GET", undefined, event);
      signal.throwIfAborted();
      const results = chatScreenRows(result, state.booths, selectedDay);
      return {
        results,
        total: results.length,
        more: !!result.more,
        message: results.length
          ? query + " · " + results.length + tr("个社团")
          : tr("当前屏幕没有社团"),
      };
    },
    placement: current && frame.placement,
    interrupted: frame.pending && !busy && !until,
    otherDays: Object.keys(frame.otherDays || {}).map(Number),
    selectOtherDay(date) {
      editing.current = false;
      const url = new URL(frame.url);
      url.searchParams.set("day", date);
      const query = url.searchParams.get("keyword");
      saveSearch(query, date);
      setKeyword(query);
      setFrame({
        placement: true,
        url: url.href,
        ids: frame.otherDays[date],
        more: false,
      });
      say("");
    },
    keyword,
    day,
    waiting,
    setKeyword(value, typed = false) {
      // Editing during activation supersedes an account-panel search.
      pendingSearch.current = null;
      resetDemand();
      cancelDraft();
      // Only a completed edit should reach Circle.
      // Keep paid alias expansion and history tied to explicit submissions.
      if (typed && active) {
        setWaiting(true);
        draftTimer.current = setTimeout(() => {
          if (!last.current.active) return;
          latestRun.current("search", value.trim(), day);
        }, 650);
      }
      editing.current = true;
      say("");
      if (
        request.current &&
        ["resume", "search", "watch", "next"].includes(request.current.action)
      ) {
        request.current.abort();
        request.current = null;
        working(false);
        setPaging(false);
        say("");
      }
      if (retry.current) {
        clearTimeout(retry.current);
        retry.current = null;
        setUntil(0);
        setPaging(false);
        say("");
      }
      stopExpansion();
      setKeyword(value);
    },
    run,
    busy,
    paging: paging || nextQueued,
    message: tr(
      message?.text || message || (frame.pending && !busy ? "查找未完成，请重新搜索" : ""),
    ),
    until,
    url: frame.initialUrl || frame.url,
    preview: frame.preview,
    pageSize: frame.order?.pageSize,
    retryList: !busy && !until && (!!message?.retry || (blankList && current && !keyword.trim())),
    retryDirectory: () => message?.retry
      ? run("search", ...message.retry)
      : searchDirectory("", day),
    cachedNext: current && !!cachedNext,
    hasMoreCached: () =>
      current && !!nextEnd && (cachedNext || !!nextCachedEnd(frame, byId)),
    catchingUp,
    nextQueued,
    retryNext: retryNext && current && frame.more,
    restoreProgress: catchingUp && frame.order?.pageSize
      ? {
          current: Math.ceil(frame.ids.length / frame.order.pageSize),
          total: Math.ceil(frame.through / frame.order.pageSize),
        }
      : null,
    more: current && (frame.more || !!cachedNext),
    revealMoreCached() {
      if (!current || !nextEnd) return false;
      // Keep ordinary live pagination strict so holes remain retryable.
      const through = cachedNext ? nextEnd : nextCachedEnd(frame, byId);
      if (!through) return false;
      restoring.current = true;
      setFrame((prev) =>
        prev.order === frame.order && prev.through < through
          ? { ...prev, through }
          : prev,
      );
      return true;
    },
    revealCached(webId) {
      const revealed = revealDirectory(frame, webId);
      if (!revealed || revealed === frame) return false;
      restoring.current = true;
      setFrame((prev) =>
        prev.order === frame.order ? revealDirectory(prev, webId) ?? prev : prev,
      );
      return true;
    },
    next: (lead = 0) => {
      if (!current || nextQueued || retry.current) return;
      restoring.current = false;
      recovery.current = {};
      setRetryNext(false);
      if (cachedNext) {
        setFrame((prev) =>
          prev.order === frame.order ? { ...prev, through: nextEnd } : prev,
        );
      } else if (frame.more && !frame.preview) {
        setDemand({ url: frame.url, after: frame.through, lead });
        // A passive watch may be reopening a released native page. Let it
        // finish before using its offset, even if it returns the same frame.
        if (request.current?.action === "watch") setPaging(true);
      }
    },
  };
}

// Follow the card the reader is looking at so the official page can
// lazy-load artwork independently from the already cached list order.
function visibleCircle() {
  const y = innerHeight * 0.55;
  for (const x of [0.5, 0.35, 0.65]) {
    const card = document
      .elementFromPoint(innerWidth * x, y)
      ?.closest(".directory .cg-booth[data-web-id]");
    if (card) return card.dataset.webId;
  }
  // A whole line can be PR cards, or the probes can land on a row gap.
  // Follow a nearby mounted booth instead of jumping to the last live page.
  const cards = document
    .querySelector(".directory")
    ?.getElementsByClassName("cg-booth");
  if (!cards?.length) return;
  let lo = 0,
    hi = cards.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cards[mid].getBoundingClientRect().bottom <= y) lo = mid + 1;
    else hi = mid;
  }
  for (const card of [cards[lo], cards[lo - 1]]) {
    if (!card?.dataset.webId) continue;
    const { top, bottom } = card.getBoundingClientRect();
    if (bottom > 0 && top < innerHeight) return card.dataset.webId;
  }
}

// Local matches may extend far beyond the end of Circle’s current viewport.
function directoryEdge(end) {
  const last = end?.parentElement?.querySelector("[data-feed-edge]");
  return (
    last?.getBoundingClientRect().bottom ?? end?.getBoundingClientRect().top
  );
}

export function useEndScroll(more, busy, next, scope) {
  const end = useRef(null),
    opts = useRef({}),
    wake = useRef(null);
  opts.current = { more, busy, next };
  useEffect(() => {
    // Both directories retain their explicit Load more buttons.
    try {
      if (directoryPaging() === "manual") return;
    } catch {
      // Keep the default scroll behavior when storage is unavailable.
    }
    let previous = window.scrollY,
      previousAt = performance.now(),
      touch = 0,
      intent = 0,
      requested,
      loading = false,
      frame = 0;
    const gate = createScrollGate();
    function reset() {
      intent = 0;
      requested = undefined;
      loading = false;
      gate.move(false, 0);
    }
    function check() {
      frame = 0;
      const el = end.current;
      if (!el || document.hidden || document.querySelector("dialog[open]")) {
        reset();
        return;
      }
      const lead = gate.take({
        ...opts.current,
        distance: directoryEdge(el) - window.innerHeight,
        saveData: navigator.connection?.saveData,
      });
      if (lead) {
        // A trailing scroll event from the same wheel tick, or a layout
        // correction after appending, must not request another page.
        intent = 0;
        requested = performance.now();
        opts.current.next(lead);
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(check);
    }
    wake.current = () => {
      if (!opts.current.more || document.hidden) {
        reset();
        return;
      }
      if (requested !== undefined) {
        const elapsed = performance.now() - requested;
        if (opts.current.busy) {
          // Purely local reveals never go busy. Don't time a later search
          // or refresh as though it were the completion of that reveal.
          if (elapsed < 500) loading = true;
          else if (!loading) requested = undefined;
        } else {
          if (loading) gate.loaded(elapsed);
          loading = false;
          requested = undefined;
        }
      }
      if (!opts.current.busy) schedule();
    };
    function move(down, speed = 0) {
      intent = down ? performance.now() + 1800 : 0;
      gate.move(down, innerHeight, speed);
      if (down) schedule();
    }
    function scroll() {
      const now = performance.now(),
        y = window.scrollY;
      if (y < previous) move(false);
      else if (y > previous && now < intent) {
        const delta = y - previous;
        const velocity = delta / Math.max(16, Math.min(80, now - previousAt));
        gate.move(true, innerHeight, velocity);
        schedule();
      }
      previous = y;
      previousAt = now;
    }
    // These independent scroll surfaces bubble their input to window even
    // when overscroll containment prevents the directory itself from moving.
    const inOverlay = (e) =>
      e.target.closest?.(".recent-searches, .ac-panel, dialog");
    const wheel = (e) => {
      if (inOverlay(e)) return;
      if (!e.ctrlKey && e.deltaY) move(e.deltaY > 0, Math.abs(e.deltaY) / 45);
    };
    const keydown = (e) => {
      if (
        inOverlay(e) ||
        e.target.closest?.("input,textarea,select,button,[contenteditable]")
      )
        return;
      if (["ArrowDown", "PageDown", "End", " "].includes(e.key))
        move(!e.shiftKey);
      if (["ArrowUp", "PageUp", "Home"].includes(e.key)) move(false);
    };
    const pointermove = (e) => {
      if (inOverlay(e)) return;
      if (e.buttons && e.movementY > 0) intent = performance.now() + 300;
    };
    const touchstart = (e) => {
      touch = e.touches[0]?.clientY;
    };
    const touchmove = (e) => {
      if (e.touches.length !== 1 || inOverlay(e)) return;
      const y = e.touches[0].clientY,
        d = touch - y;
      if (Math.abs(d) > 3) {
        move(d > 0, Math.abs(d) / 16);
        touch = y;
      }
    };
    const events = {
      scroll,
      wheel,
      keydown,
      pointermove,
      touchstart,
      touchmove,
    };
    for (const [k, fn] of Object.entries(events))
      window.addEventListener(k, fn, { passive: true });
    document.addEventListener("visibilitychange", reset);
    return () => {
      wake.current = null;
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", reset);
      for (const [k, fn] of Object.entries(events))
        window.removeEventListener(k, fn);
    };
  }, [scope]);
  useEffect(() => {
    wake.current?.();
  }, [busy, more]);
  return end;
}

export default function WebCatalog({ feed }) {
  return (
    <form
      className="wc-inline"
      onSubmit={(e) => {
        e.preventDefault();
        saveSearch(feed.keyword.trim(), feed.day);
        feed.searchDirectory(feed.keyword.trim());
      }}
    >
      <input
        type="search"
        aria-label="搜索社团、作者、题材、简介、摊位号或物品"
        placeholder="社团、作者、作品或摊位（东 i 29）"
        value={feed.keyword}
        onChange={(e) =>
          feed.setKeyword(e.target.value, !e.nativeEvent.isComposing)
        }
        onCompositionStart={(e) => feed.setKeyword(e.currentTarget.value)}
        onCompositionEnd={(e) => feed.setKeyword(e.currentTarget.value, true)}
      />
      <SearchHistory
        onPick={(query, day) => {
          feed.setKeyword(query);
          feed.searchDirectory(query, day);
        }}
      />
      <button aria-busy={feed.busy} className="primary">
        <Search size={16} />
        搜索
      </button>
    </form>
  );
}
