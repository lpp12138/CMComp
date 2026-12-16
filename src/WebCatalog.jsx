import { tr } from "./i18n.js";
import { eventKey, activeEvent, dayNumbers } from "./events.js";
import React, { useState, useRef, useEffect } from "react";
import { Search, ExternalLink } from "lucide-react";
import { canExpand, findWords } from "./queryExpansion.js";
import { boothQuery } from "./discovery.js";
import { boothTargets, boothRows } from "./boothSearch.js";
import { agentRequest } from "./agent.js";
import { personalApi } from "./personal.js";
import {
  appendScreen,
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

export function useFeed(active, booths, load, options) {
  const event = activeEvent();
  active = !!active && event === "C109";
  const frameKey = eventKey("cmcomp.lastScreen");
  const pendingSearch = useRef(null);

  const [until, setUntil] = useState(0);
  const [frame, setFrame] = useState(() => {
    try {
      const value = JSON.parse(sessionStorage.getItem(frameKey));
      if (Array.isArray(value?.ids)) return value;
    } catch {}
    return { url: "", ids: [], more: false };
  });
  useEffect(() => {
    if (!frame.url) return;
    try {
      sessionStorage.setItem(frameKey, JSON.stringify(frame));
    } catch {}
  }, [frame]);
  const [message, say] = useState("");
  const [paging, setPaging] = useState(false);
  const [busy, working] = useState(false);
  const [keyword, setKeyword] = useState(
    () =>
      frame.original || URL.parse(frame.url)?.searchParams.get("keyword") || "",
  );
  const request = useRef(null),
    retry = useRef(),
    last = useRef({}),
    pageUrl = useRef(""),
    known = useRef({});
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
    if (request.current && request.current.action !== "watch") return;
    stopExpansion();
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
      batch.prefix = [...new Set([...(frame.prefix || []), ...frame.ids])];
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
  async function lookup(targets, query, selectedDay, signal) {
    const url = new URL("https://webcatalog.circle.ms/circle/list");
    url.searchParams.set("keyword", query);
    if (selectedDay) url.searchParams.set("day", selectedDay);
    const ids = new Set();
    const publish = (pending) =>
      setFrame({
        placement: true,
        pending,
        url: url.href,
        ids: [...ids],
        more: false,
      });
    publish(targets.length > 0);
    setKeyword(query);
    window.scrollTo(0, 0);
    for (const [index, target] of targets.entries()) {
      const { day, block, code, hall } = target;
      say(`Day ${day} · ${tr(hall)} ${code} · ${index + 1}/${targets.length}`);
      const request = { action: "mapCuts", day, block, spaces: [code] };
      const result = await agentRequest(
        "webcatalog",
        { ...request, tiles: true },
        signal,
      );
      signal.throwIfAborted();
      if (!["ready", "empty"].includes(result.status)) {
        say(result.message || "无法读取官网，请确认目录已加载");
        return;
      }
      let rows = boothRows(result.rows || [], target);
      if (
        result.rows?.some((r) => r.mapPreview) &&
        [...(target.side || "ab")].some(
          (side) =>
            !rows.some(
              (row) => row.space.endsWith("ab") || row.space.endsWith(side),
            ),
        )
      ) {
        const full = await agentRequest("webcatalog", request, signal);
        signal.throwIfAborted();
        if (!["ready", "empty"].includes(full.status)) {
          say(full.message || "无法读取官网，请确认目录已加载");
          return;
        }
        if (full.status === "ready") {
          const merged = new Map(rows.map((row) => [row.webId, row]));
          for (const row of boothRows(full.rows || [], target))
            merged.set(row.webId, row);
          rows = [...merged.values()];
        }
      }
      if (rows.length) {
        await personalApi("webcatalog", "POST", { rows }, event);
        signal.throwIfAborted();
        await last.current.load();
        signal.throwIfAborted();
        for (const row of rows) ids.add(row.webId);
      }
      publish(index + 1 < targets.length);
    }
    say(ids.size ? "" : "没有匹配的摊位");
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
      (last.current.placement && ["watch", "resume"].includes(action)) ||
      (!chatSignal && !last.current.active) ||
      (action === "watch" &&
        (request.current || retry.current || document.hidden))
    )
      return;
    if (request.current) {
      if (request.current.action !== "watch" && !chatSignal) return;
      request.current.abort();
    }
    clearTimeout(retry.current);
    setPaging(action === "next");
    setUntil(0);
    retry.current = null;
    const ctrl = new AbortController();
    const cancel = () => ctrl.abort();
    chatSignal?.addEventListener("abort", cancel, { once: true });
    ctrl.action = action;
    request.current = ctrl;
    if (action !== "watch") {
      working(true);
      say(action === "next" ? "正在加载下一屏…" : "正在连接 Circle.ms…");
    }
    try {
      if (action === "search" && !chatSignal && !batch) {
        const booth = boothQuery(query);
        if (booth?.day > 0) {
          selectedDay = booth.day;
          query = booth.query;
        }
        const targets = boothTargets(booth, selectedDay);
        if (targets) {
          ctrl.placement = true;
          return await lookup(targets, query, selectedDay, ctrl.signal);
        }
      }
      let result = await agentRequest(
        "webcatalog",
        {
          action,
          query,
          day: selectedDay,
          known: chatSignal ? {} : known.current,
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
        say(result.status === "idle" ? "官网窗口已关闭" : result.message);
        return;
      }
      if (result.rows.length) {
        await personalApi("webcatalog", "POST", { rows: result.rows }, event);
        if (ctrl.signal.aborted) return;
        for (const row of result.rows) known.current[row.webId] = row.revision;
        if (Object.keys(known.current).length > 1000)
          known.current = Object.fromEntries(
            result.rows.map((r) => [r.webId, r.revision]),
          );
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
        if (!batch && (action === "search" || result.url !== frame.url))
          setKeyword(URL.parse(result.url)?.searchParams.get("keyword") || "");
      }
      if (batch && series.current === batch) {
        batch.ready = true;
        batch.url = result.url;
        batch.initialUrl ||= result.url;
      }
      setFrame((prev) => {
        const updated = appendScreen(prev, result);
        if (batch?.prefix) {
          return {
            ...updated,
            prefix: batch.prefix,
            original: batch.query,
            initialUrl: batch.initialUrl,
          };
        }
        if (action !== "search" && prev.url === updated.url && prev.prefix) {
          Object.assign(updated, {
            prefix: prev.prefix,
            original: prev.original,
            initialUrl: prev.initialUrl,
          });
        }
        if (action === "search") return updated;
        return prev.url === updated.url &&
          prev.more === updated.more &&
          prev.ids.length === updated.ids.length &&
          prev.ids[0] === updated.ids[0]
          ? prev
          : updated;
      });
      if (action === "search" && !chatSignal && !batch?.prefix)
        window.scrollTo(0, 0);
      say(
        result.status === "empty" &&
          !(action === "search" ? batch?.prefix : frame.prefix)?.length
          ? result.message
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
                document.querySelector(".wc-end")?.getBoundingClientRect().top >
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
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      const pending = pendingSearch.current;
      pendingSearch.current = null;
      if (pending) run("search", ...pending);
      else run("resume");
    }, 100);
    const poll = setInterval(() => run("watch"), 3500);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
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
  const byId = new Map(booths.filter((b) => b.webId).map((b) => [b.webId, b]));
  return {
    aliases,
    expansionStatus,
    pendingAliases: frame.more ? aliases.slice(series.current?.index ?? 0) : [],
    searchDirectory,
    rows: [...new Set([...(frame.prefix || []), ...frame.ids])]
      .map((id) => byId.get(id))
      .filter(Boolean),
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
    keyword,
    day,
    setKeyword(value) {
      if (request.current?.placement) {
        request.current.abort();
        request.current = null;
        working(false);
        say("");
      }
      stopExpansion();
      setKeyword(value);
    },
    run,
    busy,
    paging,
    message: tr(
      message ||
        (frame.pending && !busy
          ? "查找未完成，请重新搜索"
          : frame.placement && !frame.ids.length && !busy
            ? "没有匹配的摊位"
            : ""),
    ),
    until,
    url: frame.initialUrl || frame.url,
    more: frame.more,
    next: (lead = 0) => {
      if (!retry.current) run("next", undefined, day, lead);
    },
  };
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
        distance: el.getBoundingClientRect().top - window.innerHeight,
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
        feed.searchDirectory(feed.keyword.trim());
      }}
    >
      <input
        type="search"
        aria-label="Circle.ms 网页关键词"
        placeholder="社团、作者、作品或摊位（东 i 29）"
        value={feed.keyword}
        onChange={(e) => feed.setKeyword(e.target.value)}
      />
      <button disabled={feed.busy} className="primary">
        <Search size={16} />
        搜索
      </button>
      <button
        type="button"
        onClick={() => feed.run("open")}
        title="打开官网窗口"
      >
        <ExternalLink size={15} />
        官网
      </button>
    </form>
  );
}
