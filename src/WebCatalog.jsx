import { tr } from "./i18n.js";
import { eventKey, activeEvent, dayNumbers } from "./events.js";
import React, { useState, useRef, useEffect } from "react";
import { Search } from "lucide-react";
import { canExpand, findWords } from "./queryExpansion.js";
import { boothQuery } from "./discovery.js";
import { lookupBooth, UnavailableBlock } from "./lookupBooth.js";
import { SearchHistory, saveSearch } from "./SearchHistory.jsx";
import { boothTargets } from "./boothSearch.js";
import { agentRequest } from "./agent.js";
import { personalApi } from "./personal.js";
import {
  advanceDirectory,
  directoryOffset,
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

export function useFeed(active, booths, load, options, clearFilters) {
  const event = activeEvent();
  active = !!active && event === "C109";
  const frameKey = eventKey("cmcomp.lastScreen");
  const orderKey = eventKey("cmcomp.directoryOrders");
  const dayKey = eventKey("cmcomp.directoryDay");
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
    return browsePreview(readOrders(orderKey), selected);
  });
  useEffect(() => {
    if (!frame.url) return;
    try {
      sessionStorage.setItem(frameKey, JSON.stringify(frame));
    } catch {}
  }, [frame]);
  // Selection is independent of the last successfully rendered screen.
  // A reload during a slow day change must not bring the previous day back.
  useEffect(() => {
    const date = browseDay(frame.url);
    if (date !== null && active) {
      try {
        localStorage.setItem(dayKey, String(date));
      } catch {}
    }
  }, [active, dayKey, frame.url]);
  useEffect(() => {
    if (frame.order && !frame.preview) saveOrder(orderKey, frame.order);
  }, [orderKey, frame.order, frame.preview]);
  const displayedIds = React.useMemo(
    () => (frame.order ? frame.order.ids.slice(0, frame.through) : frame.ids),
    [frame],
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
  const byId = React.useMemo(
    () => new Map(booths.filter((b) => b.webId).map((b) => [b.webId, b])),
    [booths],
  );
  // Bound bridge traffic, prioritizing the current viewport and first page.
  function knownRevisions(offset) {
    const revisions = new Map();
    function include(b) {
      if (b?.catalogRevision && !b.circleDirty && !b.waitForFavorite)
        revisions.set(b.webId, b.catalogRevision);
    }
    for (const id of frame.ids.slice(offset,offset+100)) include(byId.get(id));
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
  function searchDirectory(query, selectedDay = day) {
    stopExpansion();
    clearFilters();
    if (!canExpand(options, query)) return run("search", query, selectedDay);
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
    return run("search", query, selectedDay, 0, null, batch);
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
      run("search", aliases[batch.index++], batch.day, 0, null, batch);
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
    async function read(targets, other = false) {
      for (const [index, target] of targets.entries()) {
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
        try {
          rows = await lookupBooth(target, agentRequest, signal);
        } catch (error) {
          if (!(error instanceof UnavailableBlock)) throw error;
          incomplete = error;
          continue;
        }
        if (!rows.length) continue;
        await personalApi(
          "webcatalog",
          "POST",
          { rows, directory: true },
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
    if (!incomplete && selectedDay && !ids.size && booth.day !== -1)
      await read(
        boothTargets(booth, 0).filter((t) => t.day !== selectedDay),
        true,
      );
    if (incomplete) throw incomplete;
    publish(false);
    say("");
  }
  async function run(
    action,
    query,
    selectedDay = day,
    lead = 0,
    chatSignal,
    batch,
  ) {
    chatSignal?.throwIfAborted();
    if (batch?.ctrl.signal.aborted) return;
    if (action === "search" && !chatSignal) cancelDraft();
    if (action === "search" && !batch) stopExpansion();
    // Opening the browser from the account panel happens before React
    // switches pages. Keep that explicit search for the next active render.
    if (
      !chatSignal &&
      action === "search" &&
      !last.current.active &&
      event === "C109"
    ) {
      pendingSearch.current = [query, selectedDay];
      setKeyword(query || "");
      return;
    }
    if (
      ((last.current.placement || editing.current) &&
        ["watch", "resume"].includes(action)) ||
      (!chatSignal && !last.current.active) ||
      (action === "watch" &&
        (request.current || retry.current || document.hidden))
    )
      return;
    if (action === "search") {
      clearTimeout(resumeTimer.current);
      pendingSearch.current = null;
    }
    if (request.current) {
      // New user intent supersedes the current read. Polling and repeated
      // scroll events must never interrupt a search or advance twice.
      if (
        request.current.action !== "watch" &&
        action !== "search" &&
        !chatSignal
      )
        return;
      request.current.abort();
    }
    clearTimeout(retry.current);
    setPaging(action === "next");
    setUntil(0);
    retry.current = null;
    const ctrl = new AbortController();
    const cancel = () => ctrl.abort();
    chatSignal?.addEventListener("abort", cancel, { once: true });
    if (action === "search" && !chatSignal) editing.current = false;
    ctrl.action = action;
    ctrl.backgroundChat = !!chatSignal;
    request.current = ctrl;
    const switching =
      action === "search" && !query?.trim() && !chatSignal && !batch;
    const target = switching
      ? browsePreview(readOrders(orderKey), selectedDay)
      : null;
    if (target) setFrame(target);
    if (action === "search" && !chatSignal && !batch?.prefix)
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
      if (action === "search" && !chatSignal && !batch) {
        const booth = boothQuery(query);
        if (booth?.day > 0) {
          selectedDay = booth.day;
          query = booth.query;
        }
        if (booth) {
          return await lookup(booth, query, selectedDay, ctrl.signal);
        }
      }
      const focusId = action === "watch" && frame.order?.pageSize ? visibleCircle() : undefined;
      const offset = directoryOffset(frame, action, focusId);
      let result = await agentRequest(
        "webcatalog",
        {
          action,
          query,
          day: selectedDay,
          known: chatSignal ? {} : knownRevisions(offset),
          ...(!chatSignal && {
            directory: true,
            directoryUrl: frame.url,
            offset,
            focusId,
          }),
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      if (chatSignal && action === "search") {
        result = await settleChatScreen(
          result,
          () =>
            agentRequest(
              "webcatalog",
              { action: "watch", known: {} },
              ctrl.signal,
            ),
          ctrl.signal,
        );
      }
      if (chatSignal && !["ready", "empty"].includes(result.status)) {
        throw Error(result.message || "请连接 Circle.ms 后重试");
      }
      if (
        action === "open" ||
        result.status === "login" ||
        result.status === "idle"
      ) {
        setBlankList(false);
        say(result.status === "idle" ? "官网窗口已关闭" : result.message);
        return;
      }
      if (result.rows.length) {
        await personalApi(
          "webcatalog",
          "POST",
          { rows: result.rows, directory: true },
          event,
        );
        if (ctrl.signal.aborted) return;
        await last.current.load();
      }
      if (ctrl.signal.aborted) return;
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
      const date = browseDay(result.url);
      const source = target ?? frame;
      const saved =
        source.url === result.url && source.order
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
      setFrame((prev) => {
        // Repeating a keyword can return different rows at the same URL.
        const fresh = action === "search" && date === null;
        const updated = fresh
          ? advanceDirectory({ ids: [] }, result)
          : advanceDirectory(prev, result, saved);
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
        if (action === "search") return updated;
        return !prev.preview &&
          prev.url === updated.url &&
          prev.through === updated.through &&
          prev.more === updated.more &&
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
      if (chatSignal) {
        if (!ctrl.signal.aborted) say(err.message);
        throw err;
      }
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
              setPaging(false);
              setUntil(0);
              say("");
              return;
            }
            run(action, query, selectedDay, lead, undefined, batch);
          },
          1000 * Number(wait[1]) + 200,
        );
      } else if (action !== "watch" || !err.message.includes("正在读取"))
        say(err.message);
    } finally {
      chatSignal?.removeEventListener("abort", cancel);
      if (request.current === ctrl) {
        request.current = null;
        if (!retry.current) setPaging(false);
        working(false);
      }
    }
  }
  const latestRun = useRef(run);
  latestRun.current = run;
  useEffect(() => {
    if (!active) return;
    resumeTimer.current = setTimeout(() => {
      const pending = pendingSearch.current;
      pendingSearch.current = null;
      if (pending) run("search", ...pending);
      else latestRun.current("resume");
    }, 100);
    const watch = () => latestRun.current("watch");
    const poll = setInterval(watch, 3500);
    document.addEventListener("visibilitychange", watch);
    window.addEventListener("focus", watch);
    return () => {
      cancelDraft();
      clearTimeout(resumeTimer.current);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", watch);
      window.removeEventListener("focus", watch);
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
    let settle;
    const follow = () => {
      clearTimeout(settle);
      settle = setTimeout(() => latestRun.current("watch"), 180);
    };
    window.addEventListener("scroll", follow, { passive: true });
    return () => {
      clearTimeout(settle);
      window.removeEventListener("scroll", follow);
    };
  }, [active, frame.order?.pageSize]);
  // If the reader scrolled through cached screens while resume was in
  // flight, advance only up to that requested position. A stalled viewport
  // leaves frame unchanged, so it cannot start a polling loop.
  const catchingUp = frame.through > frame.ids.length && frame.more;
  useEffect(() => {
    if (
      active &&
      catchingUp &&
      !editing.current &&
      !request.current &&
      !retry.current
    )
      latestRun.current("next");
  }, [frame, catchingUp, active]);
  const officialRows = React.useMemo(() => {
    return [...new Set([...(frame.prefix || []), ...displayedIds])]
      .map((id) => byId.get(id))
      .filter(Boolean);
  }, [byId, frame, displayedIds]);
  const nextEnd = frame.order?.ends.find((end) => end > frame.through);
  const cachedNext =
    nextEnd &&
    frame.order.ids.slice(frame.through, nextEnd).every((id) => byId.has(id));
  const applied =
    frame.original || URL.parse(frame.url)?.searchParams.get("keyword") || "";
  const current = keyword.trim() === applied;
  return {
    applied,
    aliases,
    expansionStatus,
    pendingAliases: frame.more ? aliases.slice(series.current?.index ?? 0) : [],
    searchDirectory,
    rows: current ? officialRows : emptyRows,
    async searchForChat(query, selectedDay = 0, signal) {
      const result = await run("search", query, selectedDay, 0, signal);
      signal.throwIfAborted();
      if (!result) throw Error("已取消");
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
        !request.current.backgroundChat &&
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
    paging,
    message: tr(
      message || (frame.pending && !busy ? "查找未完成，请重新搜索" : ""),
    ),
    until,
    url: frame.initialUrl || frame.url,
    preview: frame.preview,
    pageSize: frame.order?.pageSize,
    retryList: blankList && !busy && !until && current && !keyword.trim(),
    cachedNext: current && !!cachedNext,
    catchingUp,
    more: current && (frame.more || !!cachedNext),
    next: (lead = 0) => {
      if (cachedNext) {
        setFrame((prev) =>
          prev.order === frame.order ? { ...prev, through: nextEnd } : prev,
        );
      } else if (!retry.current && !frame.preview)
        run("next", undefined, day, lead);
    },
  };
}

// Follow the card the reader is looking at so the official page can
// lazy-load artwork independently from the already cached list order.
function visibleCircle() {
  for (const x of [0.5, 0.35, 0.65]) {
    const card = document
      .elementFromPoint(innerWidth * x, innerHeight * 0.55)
      ?.closest("[data-web-id]");
    if (card) return card.dataset.webId;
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
    let previous = window.scrollY,
      previousAt = performance.now(),
      touch = 0,
      intent = 0,
      frame = 0;
    const gate = createScrollGate();
    function check() {
      frame = 0;
      const el = end.current;
      if (!el || document.hidden || document.querySelector("dialog[open]")) {
        gate.move(false, 0);
        return;
      }
      const lead = gate.take({
        ...opts.current,
        distance: directoryEdge(el) - window.innerHeight,
      });
      if (lead) opts.current.next(lead);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(check);
    }
    wake.current = schedule;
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
    const wheel = (e) => {
      if (!e.ctrlKey && e.deltaY) move(e.deltaY > 0, Math.abs(e.deltaY) / 45);
    };
    const keydown = (e) => {
      if (e.target.closest("input,textarea,select,button,[contenteditable]"))
        return;
      if (["ArrowDown", "PageDown", "End", " "].includes(e.key))
        move(!e.shiftKey);
      if (["ArrowUp", "PageUp", "Home"].includes(e.key)) move(false);
    };
    const pointermove = (e) => {
      if (e.buttons && e.movementY > 0) intent = performance.now() + 300;
    };
    const touchstart = (e) => {
      touch = e.touches[0]?.clientY;
    };
    const touchmove = (e) => {
      if (e.touches.length !== 1) return;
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
    return () => {
      wake.current = null;
      cancelAnimationFrame(frame);
      for (const [k, fn] of Object.entries(events))
        window.removeEventListener(k, fn);
    };
  }, [scope]);
  useEffect(() => {
    if (!busy) wake.current?.();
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
