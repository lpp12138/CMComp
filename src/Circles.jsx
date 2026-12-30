import { FilterToggle } from "./FilterToggle.jsx";
import DirectoryFilters from "./DirectoryFilters.jsx";
import { venues } from "./directoryFilters.js";
import { directoryRows } from "./directoryRows.js";
import DirectoryBookmarks from "./DirectoryBookmarks.jsx";
import PlacementSummary from "./PlacementSummary.jsx";
import { boothQuery } from "./discovery.js";
import { tr } from "./i18n.js";
import { activeEvent, eventKey, dayNumbers } from "./events.js";
import React, { useState, useLayoutEffect, useRef } from "react";
import { X, Star, MapPin, ShoppingBag, BookOpen, Plug } from "lucide-react";
import { CatalogViewControls, useCatalogView } from "./BrowsingSettings.jsx";
import CatalogGrid from "./CatalogGrid.jsx";
import VirtualDetails from "./VirtualDetails.jsx";
import WebCatalog, { Countdown, useEndScroll } from "./WebCatalog.jsx";
import Discovery from "./Discovery.jsx";
import { swatches } from "./circle.js";
import "./circles.css";
import "./catalog-mobile.css";

const progressKey = "cmcomp.directory.positions";

// Keep only unsaved keys in memory. A sibling tab may have made progress
// while this tab was over quota, so merge against a fresh read on retry.
let unsaved = [];
function readPositions(writing = false) {
  let raw;
  try {
    raw = localStorage.getItem(progressKey);
  } catch (error) {
    if (writing) throw error;
    return unsaved;
  }
  try {
    const entries = JSON.parse(raw);
    if (Array.isArray(entries)) {
      const merged = new Map(unsaved.map((entry) => [entry.key, entry]));
      for (const entry of entries) {
        if (
          typeof entry?.key !== "string" ||
          !Number.isSafeInteger(entry.count) ||
          entry.count <= 0 ||
          (entry.id && !Number.isFinite(entry.offset))
        )
          continue;
        // Compare when the row was viewed, not when the tab managed to
        // flush it. A late pagehide must not rewind a newer sibling tab.
        const local = merged.get(entry.key);
        if (!local || (entry.viewedAt || 0) > (local.viewedAt || 0))
          merged.set(entry.key, entry);
      }
      return [...merged.values()]
        .sort((a, b) => (b.viewedAt || 0) - (a.viewedAt || 0))
        .slice(0, 24);
    }
  } catch {}
  return unsaved;
}

function savePosition(key, value) {
  unsaved = [
    { key, ...value },
    ...unsaved.filter((entry) => entry.key !== key),
  ].slice(0, 24);
  try {
    const next = readPositions(true);
    localStorage.setItem(progressKey, JSON.stringify(next));
    unsaved = [];
  } catch {}
}

function directoryInset() {
  const header = document.querySelector(".directory-header");
  return header && getComputedStyle(header).position === "sticky"
    ? Math.max(0, header.getBoundingClientRect().bottom)
    : 0;
}

// Native focus scrolling does not account for sticky navigation or the
// floating assistant. Only correct keyboard focus that would be obscured.
export function revealDirectoryFocus(event) {
  const target = event.target;
  if (!target.matches(":focus-visible") || !target.closest(".directory, .days"))
    return;
  requestAnimationFrame(() => {
    if (document.activeElement !== target || !target.isConnected) return;
    const rect = target.getBoundingClientRect();
    const top = directoryInset() + 6;
    const nav = document.querySelector(".directory-header nav");
    let bottom =
      nav && getComputedStyle(nav).position === "fixed"
        ? nav.getBoundingClientRect().top
        : innerHeight;
    const chat = document.querySelector(".ac-launch")?.getBoundingClientRect();
    if (
      chat &&
      rect.right > chat.left &&
      rect.left < chat.right &&
      rect.top < chat.bottom &&
      rect.bottom > chat.top
    )
      bottom = Math.min(bottom, chat.top);
    bottom -= 6;
    if (rect.height > bottom - top) return;
    const delta =
      rect.top < top
        ? rect.top - top
        : rect.bottom > bottom
          ? rect.bottom - bottom
          : 0;
    if (delta) window.scrollBy({ top: delta, behavior: "instant" });
  });
}

function visibleCard(root, layout, rows, preferred) {
  const inset = directoryInset();
  const cards = root.getElementsByClassName("cg-booth");
  let lo = 0,
    hi = cards.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cards[mid].getBoundingClientRect().bottom <= inset) lo = mid + 1;
    else hi = mid;
  }
  const card = cards[lo];
  if (card) {
    const offset = card.getBoundingClientRect().top;
    if (offset < innerHeight) {
      // Rotation can put earlier booths on the anchor's line, or occupy a
      // preceding PR-only line. Keep the chosen booth until the user moves.
      if (preferred?.id && preferred.id !== card.dataset.cutId) {
        const prior = mountedCard(root, preferred.id)?.getBoundingClientRect();
        if (prior && prior.bottom > inset && prior.top < innerHeight)
          return {
            id: preferred.id,
            webId: preferred.webId,
            offset: prior.top,
            inset,
          };
      }
      return {
        id: card.dataset.cutId,
        webId: card.dataset.webId,
        offset,
        inset,
      };
    }
  }
  // A scrollbar jump can move the entire mounted window off screen before
  // React commits its replacement. Capture the new anchor even if the reader
  // immediately leaves the directory or changes the current filter.
  if (!layout) return;
  lo = 0;
  hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const rect = layout.rect(mid);
    if (!rect) return;
    if (rect.top + rect.height <= inset) lo = mid + 1;
    else hi = mid;
  }
  const row = rows[lo];
  if (!row) return;
  const offset = layout.rect(lo)?.top;
  if (offset < innerHeight)
    return {
      id: String(row.id),
      webId: row.webId == null ? undefined : String(row.webId),
      offset,
      inset,
    };
}

function mountedCard(root, id) {
  return root.querySelector(
    '.cg-booth[data-cut-id="' + CSS.escape(String(id)) + '"]',
  );
}

function anchorTop(rect, target) {
  const inset = directoryInset();
  const relative =
    target.offset - (Number.isFinite(target.inset) ? target.inset : inset);
  const top = window.scrollY + rect.top - inset;
  // Preserve fractional slivers instead of rounding the anchor off screen.
  // If a shorter row no longer spans the saved point, align it to the header.
  if (rect.height + relative <= 0 || relative + inset >= innerHeight)
    return Math.ceil(top);
  if (rect.height + relative < 1) return Math.floor(top - relative);
  return relative === 0 ? Math.ceil(top) : top - relative;
}

function useDirectoryPosition(key, results, paged, feed, jump, listDay, finishJump) {
  const root = useRef(null);
  const positionRef = useRef(null);
  const saved = React.useMemo(
    () => readPositions().find((entry) => entry?.key === key),
    [key],
  );
  const [count, show] = useState(() => saved?.count || 40);
  const shown = React.useMemo(
    () =>
      paged || count >= results.length ? results : results.slice(0, count),
    [results, paged, count],
  );
  const mountedRows = useRef(shown);
  const [resizeVersion, resized] = React.useReducer((n) => n + 1, 0);
  const limit = useRef(count);
  const pending = useRef();
  const lastY = useRef(0);
  const lastCard = useRef(null);
  const onLeave = useRef();
  useLayoutEffect(() => () => onLeave.current?.(), []);
  useLayoutEffect(() => {
    limit.current = count;
    mountedRows.current = shown;
  }, [count, shown]);
  useLayoutEffect(() => {
    const el = root.current;
    pending.current = saved?.id ? { ...saved } : null;
    lastCard.current = null;
    show(saved?.count || 40);
    lastY.current = 0;
    let timer, snapshot, resizeFrame, beforeDayJump;
    const currentCard = () =>
      visibleCard(
        el,
        positionRef.current,
        mountedRows.current,
        lastY.current === window.scrollY ? lastCard.current : null,
      );
    let choosingDay = false;
    let explicitScroll = false;
    function onKey(event) {
      // Tabbing through the dates can scroll the document back to the
      // header. Save the reading position before the browser moves focus.
      if (
        event.key === "Tab" &&
        event.target.closest?.(".days") &&
        window.scrollY > 0
      ) {
        store();
        choosingDay = !!lastCard.current;
      } else if (
        ["Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown"].includes(
          event.key,
        )
      ) {
        // Editing keys move the caret or selection, not the directory.
        if (
          event.target.isContentEditable ||
          event.target.closest?.("input, textarea, select, [role='textbox']")
        )
          return;
        cancel();
      }
    }
    function onFocus(event) {
      if (!event.target.closest?.(".days")) choosingDay = false;
    }
    function onDayClick(event) {
      // Bringing an offscreen day button into view can dispatch a scroll
      // before its click. Don't commit that transient jump as a new position.
      if (!beforeDayJump || !event.target.closest?.(".days button")) return;
      clearTimeout(timer);
      choosingDay = true;
      snapshot = beforeDayJump;
    }
    let viewedAt = saved?.viewedAt ?? Date.now();
    function store() {
      // Focus and header changes can shift scrollY between scroll events.
      const y = window.scrollY;
      clearTimeout(timer);
      if (choosingDay || pending.current || !el.querySelector("[data-cut-id]"))
        return;
      const card = y > 0 && currentCard();
      if (y > 0 && !card) return;
      lastY.current = y;
      lastCard.current = card || null;
      beforeDayJump = undefined;
      snapshot = undefined;
      savePosition(key, { count: limit.current, viewedAt, ...card });
    }
    function scroll() {
      // A scrollbar drag or programmatic jump can move away from the
      // focused day control without a wheel, key or touch event.
      if (
        choosingDay &&
        document.activeElement?.getBoundingClientRect().bottom <= 0
      )
        choosingDay = false;
      if (choosingDay || !el.getElementsByClassName("cg-booth").length) return;
      const y = window.scrollY;
      if (y) beforeDayJump = undefined;
      else if (
        !explicitScroll &&
        lastY.current > innerHeight &&
        lastCard.current
      )
        beforeDayJump = { count: limit.current, viewedAt, ...lastCard.current };
      explicitScroll = false;
      if (y && pending.current && !pending.current.aligning)
        pending.current = null;
      if (!pending.current) viewedAt = Date.now();
      // A filter change can replace the cards before the delayed write.
      const card = y && !pending.current && currentCard();
      lastY.current = y;
      if (!pending.current) lastCard.current = card || null;
      snapshot =
        !pending.current && (card || !lastY.current)
          ? { count: limit.current, viewedAt, ...card }
          : undefined;
      clearTimeout(timer);
      timer = setTimeout(store, 240);
    }
    function hide() {
      if (document.hidden) store();
    }
    function cancel() {
      choosingDay = false;
      explicitScroll = true;
      pending.current = null;
    }
    function resize() {
      if (choosingDay || !lastCard.current) return;
      // Freeze the pre-rotation anchor before the viewport clamps scrollY.
      // Let the grid remeasure its tracks before aligning against the new
      // sticky header and the new number of cards per row.
      pending.current ??= { ...lastCard.current, aligning: true };
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        if (pending.current) resized();
      });
    }
    // Capture before the header changes or navigation resets the scroll.
    // An image or a status line can reflow between the last scroll and click.
    const header = document.querySelector(".directory-header");
    header?.addEventListener("click", store, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("click", onDayClick, true);
    onLeave.current = () => {
      // Navigation scrolls to zero before React unmounts the directory.
      // A status line may have resized since the last scroll event, so
      // measuring the now-hidden row at the old scrollY can pick its neighbor.
      if (
        !pending.current &&
        !window.scrollY &&
        lastY.current &&
        lastCard.current
      ) {
        clearTimeout(timer);
        snapshot = undefined;
        savePosition(key, {
          count: limit.current,
          viewedAt,
          ...lastCard.current,
        });
      } else {
        store();
      }
    };
    window.addEventListener("wheel", cancel, { passive: true });
    window.addEventListener("touchmove", cancel, { passive: true });
    window.scrollTo({ top: 0, behavior: "instant" });
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", resize);
    window.addEventListener("pagehide", store);
    document.addEventListener("visibilitychange", hide);
    return () => {
      header?.removeEventListener("click", store, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("click", onDayClick, true);
      window.removeEventListener("wheel", cancel);
      window.removeEventListener("touchmove", cancel);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(resizeFrame);
      window.removeEventListener("pagehide", store);
      document.removeEventListener("visibilitychange", hide);
      clearTimeout(timer);
      if (snapshot) savePosition(key, snapshot);
    };
  }, [key]);

  useLayoutEffect(() => {
    // Virtual windows opt out of native scroll anchoring. A Circle.ms
    // status message can appear or disappear above the grid after resume.
    const target = lastCard.current;
    if (!target || pending.current || window.scrollY !== lastY.current) return;
    const card = mountedCard(root.current, target.id);
    if (!card) return;
    const top = anchorTop(card.getBoundingClientRect(), target);
    if (top !== window.scrollY) window.scrollTo({ top, behavior: "instant" });
  }, [key, feed.message, feed.until, feed.retryList]);

  useLayoutEffect(() => {
    if (jump) {
      if (jump.day !== listDay) {
        finishJump(false);
        return;
      }
      pending.current = null;
      lastCard.current = null;
      const index = results.findIndex(b => jump.webId
        ? String(b.webId) === jump.webId
        : String(b.id) === jump.id);
      if (index < 0) {
        if (paged && jump.webId && feed.revealCached?.(jump.webId)) return;
        if (!feed.busy && !feed.waiting && !feed.paging) finishJump(false);
        return;
      }
      if (!paged && index >= count) {
        show(Math.ceil((index + 1) / 40) * 40);
        return;
      }
      let frame, passes = 0;
      const alignLine = () => {
        const row = directoryRows(root.current, positionRef.current)?.locate({...jump,index});
        if (row) {
          const delta = row.top - directoryInset() - 6;
          if (Math.abs(delta) > 0.5)
            window.scrollBy({ top: delta, behavior: "instant" });
          lastY.current = window.scrollY;
        }
        // Recheck after the details virtualizer measures previously unseen
        // rows, and after the grid computes columns at its actual width.
        if (++passes < 4) frame = requestAnimationFrame(alignLine);
        else finishJump(!!row);
      };
      alignLine();
      return () => cancelAnimationFrame(frame);
    }
    // Empty responses temporarily shrink the document and reset scrollY.
    // Resume only within the current filter, using its last visible card.
    if (!results.length) {
      if (!pending.current && lastCard.current)
        pending.current = { ...lastCard.current };
      return;
    }
    const target = pending.current;
    if (!target) return;
    const index = results.findIndex((b) =>
      target.webId
        ? String(b.webId) === target.webId
        : String(b.id) === target.id,
    );
    if (index < 0) {
      if (paged && target.webId && feed.revealCached?.(target.webId)) return;
      // A deleted booth must not pin future renders to an obsolete position.
      if (!feed.busy && !feed.waiting) {
        pending.current = null;
        lastCard.current = null;
      }
      return;
    }
    if (index >= count && !paged) {
      // A filter switch can queue its saved count in the same commit.
      show((n) => Math.max(n, Math.ceil((index + 1) / 40) * 40));
      return;
    }
    // The target can be thousands of rows outside the current DOM window.
    // Seek by logical index, then use the mounted card's real dimensions.
    const align = () => {
      const rect =
        mountedCard(root.current, results[index].id)?.getBoundingClientRect() ??
        positionRef.current?.rect(index);
      if (!rect) return;
      const top = anchorTop(rect, target);
      window.scrollTo({ top, behavior: "instant" });
      lastY.current = window.scrollY;
      return top - window.scrollY;
    };
    target.aligning = true;
    if (align() === undefined) return;
    // The virtualizer may not have committed its new window by the second
    // frame. Wait briefly for measured rows before finishing the restore.
    let retries = 0;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(function confirm() {
        if (pending.current !== target) return;
        // At a page boundary the viewport can extend into the next page.
        // Only expand already cached rows, never request a network page here.
        if (align() > 1) {
          if (paged && feed.revealMoreCached?.()) return;
          if (!paged && count < results.length) {
            show((n) => n + 40);
            return;
          }
        }
        if (
          positionRef.current &&
          !mountedCard(root.current, results[index].id) &&
          retries++ < 6
        ) {
          frame = requestAnimationFrame(confirm);
          return;
        }
        lastCard.current = visibleCard(
          root.current,
          positionRef.current,
          shown,
          target,
        );
        pending.current = null;
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [key, results, count, paged, feed, shown, resizeVersion, jump]);
  function preserveLayout() {
    if (!window.scrollY || pending.current || !lastCard.current) return;
    pending.current = { ...lastCard.current, aligning: true };
    resized();
  }
  return { root, positionRef, count, show, shown, preserveLayout };
}

export function Circles({ scope = "personal", ...params }) {
  const { online, cachedDirectory, feed, filter } = params;
  const official = online || cachedDirectory;
  const key = JSON.stringify([
    activeEvent(),
    scope,
    official ? "official" : "local",
    (official ? feed.day : filter.day) || 0,
    online ? (feed.applied ?? feed.keyword).trim() : filter.query?.trim() || "",
    Object.entries(online ? feed.filters || {} : filter)
      .filter(([k, v]) => v && k !== "day" && k !== "query")
      .sort(),
  ]);
  return <Directory key={scope} positionKey={key} scope={scope} {...params} />;
}
function Directory({
  scope,
  positionKey,
  onConnect,
  online,
  cachedDirectory,
  onDirectorySource,
  feed,
  onFavorite,
  onManual,
  booths,
  results,
  items,
  filter,
  change,
  aliases,
  expansionStatus,
  onQuery,
  prefs,
  prefsUnsaved,
  setPrefs,
  onOpen,
  onLocate,
  star,
  onAdd,
  Art,
  readOnly,
}) {
  const paged = (online || cachedDirectory) && feed.pageSize;
  const [jump, setJump] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(true);
  // Use the selected list, never the day on a card from the all-days list.
  const listDay = (online ? feed.day : filter.day) || 0;
  const legacyKey = eventKey("cmcomp.directory.bookmarks." + scope);
  const selectedFilters = online ? feed.filters || {} : { area: filter.area };
  const scopeSuffix = ["area", "block", "genre", "sort"]
    .filter((key) => selectedFilters[key])
    .map((key) => "." + key + "." + selectedFilters[key])
    .join("");
  const bookKey = legacyKey + (listDay ? ".day." + listDay : ".all") + scopeSuffix;
  const [missing, setMissing] = useState("");
  React.useEffect(() => {
    if (!missing) return;
    const timer = setTimeout(() => setMissing(""), 4500);
    return () => clearTimeout(timer);
  }, [missing]);
  const { root, positionRef, count, show, shown, preserveLayout } =
    useDirectoryPosition(positionKey, results, paged, feed, jump, listDay, (ok) => {
      setMissing(ok || jump.day !== listDay ? "" : "missing");
      setJump(null);
    });
  function bookmarkContext() {
    const query = (online ? feed.applied ?? feed.keyword : filter.query)?.trim() || "";
    return {
      day: listDay,
      query,
      filter: online ? {query, day:listDay} : {...filter},
    };
  }
  function capture({index, part, line}) {
    const record = shown[index];
    if (!record) return;
    return {
      ...bookmarkContext(),
      index, part, line, context: positionKey,
      id: String(record.id),
      webId: record.webId == null ? undefined : String(record.webId),
    };
  }
  function jumpTo(mark) {
    if (jump || mark.day !== listDay) return;
    setMissing("");
    if (online) {
      if (feed.keyword !== mark.query || feed.applied !== mark.query || feed.day !== mark.day) {
        feed.setKeyword(mark.query);
        feed.run("search", mark.query, mark.day);
      }
    } else {
      onQuery?.(mark.query);
      change(mark.filter);
    }
    setJump(mark);
  }
  const view = useCatalogView(preserveLayout);
  const { size, prCount } = view;
  const rendered = paged ? results.length : count;
  const nextPage = online ? feed.more : cachedDirectory && feed.hasMoreCached();
  const more = nextPage || rendered < results.length;
  const edge =
    nextPage && rendered >= results.length ? results.at(-1)?.id : null;
  function next(lead) {
    if (rendered < results.length) show((n) => n + 40);
    else if (nextPage && online) feed.next(lead);
    else if (nextPage) feed.revealMoreCached();
  }
  const loading =
    online &&
    rendered >= results.length &&
    !feed.cachedNext &&
    (feed.busy || feed.paging || !!feed.until);
  // A read of an earlier cached page can run while the user requests the
  // first unseen page. Accept that action once without disabling cached rows.
  const canQueue = feed.catchingUp && !feed.nextQueued && !feed.until;
  const waitingForPage = loading && !canQueue;
  const retryNext = online && feed.retryNext && !feed.cachedNext;
  const progress = online && !feed.until && !retryNext && feed.restoreProgress;
  const end = useEndScroll(
    more && !retryNext && !(online && feed.until),
    waitingForPage || (online && feed.waiting),
    next,
    positionKey,
  );
  const filterKey = eventKey("cmcomp.browser.filter." + scope);
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (online) {
      try {
        if (
          feed.url &&
          feed.applied === feed.keyword.trim() &&
          !feed.busy &&
          !feed.waiting
        ) {
          const encoded = JSON.stringify({
            ...filter,
            query: feed.applied,
            day: feed.day,
            ...(feed.filters?.area ? { area: feed.filters.area } : {}),
          });
          sessionStorage.setItem(filterKey, encoded);
          localStorage.setItem(filterKey, encoded);
        }
      } catch {}
      restored.current = "online";
      return;
    }
    if (restored.current !== true) {
      restored.current = true;
      if (!Object.keys(filter).length)
        try {
          const value = JSON.parse(
            sessionStorage.getItem(filterKey) ??
              localStorage.getItem(filterKey),
          );
          if (
            value &&
            typeof value === "object" &&
            Object.values(value).some(Boolean)
          ) {
            if (!dayNumbers(activeEvent()).includes(value.day))
              delete value.day;
            change(value);
            return;
          }
        } catch {}
    }
    try {
      const encoded = JSON.stringify(filter);
      sessionStorage.setItem(filterKey, encoded);
      if (Object.values(filter).some(Boolean))
        localStorage.setItem(filterKey, encoded);
      else localStorage.removeItem(filterKey);
    } catch {}
  }, [
    filterKey,
    online,
    filter,
    feed.keyword,
    feed.day,
    feed.applied,
    feed.url,
    feed.filters?.area,
    feed.busy,
    feed.waiting,
  ]);
  const byBooth = React.useMemo(() => {
    if (size !== "list") return;
    const counts = new Map();
    for (const i of items)
      counts.set(i.boothId, (counts.get(i.boothId) || 0) + 1);
    return counts;
  }, [items, size]);
  const applied = online ? feed.keyword.trim() : filter.query;
  const day = online ? feed.day : filter.day;
  const address =
    activeEvent() === "C109" &&
    (!online || feed.placement) &&
    boothQuery(applied);
  const showVenues =
    activeEvent() === "C109" && listDay > 0 && !(online && address);
  const chips = [
    ["query", applied?.trim()],
    ["day", day ? "Day " + day : ""],
    ["area", !online && filter.area && tr(venues[filter.area])],
    ["hall", tr(filter.hall)],
    ["genre", filter.genre],
    ["marked", filter.marked && tr("仅星标")],
    ["hasMenu", filter.hasMenu && tr("有品书")],
    ["color", filter.color ? tr("色号") + " " + filter.color : ""],
    ["preferred", filter.preferred && tr("偏好优先")],
  ].filter(([, label]) => label);
  const emptyScreen =
    online &&
    !loading &&
    !results.length &&
    !feed.waiting &&
    !feed.until &&
    !feed.retryList &&
    !retryNext &&
    !address &&
    (!feed.message || feed.message === tr("当前屏幕没有社团"));
  const remote = (key) =>
    online && (key === "query" || key === "day" || (!key && (applied || day)));
  function remove(key) {
    if (remote(key)) {
      const query = key === "day" ? applied : "";
      feed.setKeyword(query);
      const keepDay = key === "query" || (!key && scopeSuffix);
      feed.searchDirectory(
        query,
        keepDay ? day : 0,
        key === "query" ? feed.filters : {},
      );
    }
    if (!online && (!key || key === "query")) onQuery("");
    if (!key) {
      if (online && !remote(key)) feed.setKeyword("");
      change({
        ...(filter.order && { order: filter.order }),
        ...(!online && scopeSuffix && { day }),
      });
    } else if (!remote(key)) {
      const next = { ...filter };
      if (key === "day" && address?.query) next.query = address.query;
      if (key === "day") delete next.area;
      delete next[key];
      change(next);
    }
  }
  return (
    <section ref={root} className="panel directory">
      <div className="wc-tabs">
        {onConnect && (
          <button onClick={onConnect}>
            <Plug />
            连接 Circle.ms
          </button>
        )}
        {onDirectorySource && (
          <>
            <button
              type="button"
              aria-pressed={!!(online || cachedDirectory)}
              onClick={() => onDirectorySource(false)}
            >
              {tr("官网目录")}
            </button>
            <button
              type="button"
              aria-pressed={!online && !cachedDirectory}
              onClick={() => onDirectorySource(true)}
            >
              {tr("本地社团")}
            </button>
          </>
        )}
        {online && <WebCatalog feed={feed} />}
        {(!online || showVenues) && (
          <FilterToggle
            open={filtersOpen}
            onChange={setFiltersOpen}
            values={
              online
                ? [
                    feed.filters?.area,
                    feed.filters?.block,
                    feed.filters?.genre,
                    feed.filters?.sort,
                  ]
                : [
                    showVenues && filter.area,
                    filter.hall,
                    filter.genre,
                    filter.marked,
                    filter.hasMenu,
                    filter.color,
                  ]
            }
          />
        )}
        <div className="wc-view">
          <CatalogViewControls view={view} compact />
        </div>
        {view.bookmarks !== "hide" && (
          <DirectoryBookmarks
            key={bookKey}
            storageKey={bookKey}
            legacyKey={scopeSuffix ? bookKey : legacyKey}
            day={listDay}
            root={root}
            positionRef={positionRef}
            inset={directoryInset}
            context={positionKey}
            rows={shown}
            view={size + prCount}
            capture={capture}
            jump={jumpTo}
            jumping={!!jump}
            disabled={!shown.length || !!jump}
          />
        )}
      </div>
      {showVenues && filtersOpen && (
        <DirectoryFilters
          day={listDay}
          online={online}
          feed={feed}
          filter={filter}
          change={change}
        />
      )}
      {missing && (
        <div className="db-toast" role="status">
          {tr("当前列表尚未加载到书签位置")}
        </div>
      )}
      {expansionStatus && (
        <div className="wc-status" role="status">
          {tr(expansionStatus)}
        </div>
      )}
      {online && feed.pendingAliases?.length > 0 ? (
        <div className="wc-status">
          {tr("翻到底自动查别名，也可点选直接搜索")}
          {feed.pendingAliases.map((word) => (
            <button
              type="button"
              key={word}
              onClick={() => {
                feed.setKeyword(word);
                feed.run("search", word, feed.day);
              }}
            >
              {word}
            </button>
          ))}
        </div>
      ) : (
        aliases?.length > 0 && (
          <div className="wc-status">
            {tr("同时查找")} · {aliases.join(" · ")}
          </div>
        )
      )}
      {online && !emptyScreen && (feed.until || feed.message) && (
        <div className="wc-status" role="status">
          {feed.until ? <Countdown until={feed.until} /> : feed.message}
          {feed.retryList && (
            <button
              type="button"
              onClick={feed.retryDirectory}
            >
              {tr("重试")}
            </button>
          )}
        </div>
      )}
      {!online && (
        <Discovery
          filtersOpen={filtersOpen}
          booths={booths}
          filter={filter}
          onChange={(next) => {
            if (next.query !== filter.query) {
              onQuery(next.query);
              const explicit = boothQuery(next.query)?.day;
              if (explicit > 0) next = { ...next, day: explicit };
            }
            change(next);
          }}
          preferences={prefs}
          onPreferences={setPrefs}
        />
      )}
      {!online && prefsUnsaved && (
        <div className="wc-status" role="status">
          {tr("社团偏好尚未保存，本次修改仅在当前页面生效。")}
        </div>
      )}
      <div className="dir-summary">
        {online ? (
          <strong role="status" aria-live="polite">
            {tr("已加载社团")} {results.length}
          </strong>
        ) : (
          <>
            <strong role="status" aria-live="polite">
              {tr("已匹配")} {results.length}{" "}
              <small>
                {" "}
                / {booths.length} {tr("已加载社团")}
              </small>
            </strong>
            <select
              aria-label="社团排序"
              value={filter.order || ""}
              onChange={(e) => change({ ...filter, order: e.target.value })}
            >
              <option value="">相关度</option>
              <option value="space">日期和摊位</option>
              <option value="name">社团名</option>
            </select>
          </>
        )}
        {(scopeSuffix || (!emptyScreen && (online || more || results.length > 0))) &&
          (chips.length > 0 || (online && feed.keyword)) && (
            <button type="button" className="flat" onClick={() => remove()}>
              {tr(scopeSuffix ? "重置筛选" : online ? "清空" : "清除筛选")}
            </button>
          )}
      </div>
      {chips.length > 0 && (
        <div className="dir-chips" role="group" aria-label={tr("已选条件")}>
          {chips.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => remove(key)}
              aria-label={tr("移除条件") + " " + label}
            >
              <span>{label}</span>
              <X aria-hidden="true" size={15} />
            </button>
          ))}
        </div>
      )}
      {address && (
        <PlacementSummary
          {...{
            address,
            query: applied,
            day,
            online,
            feed,
            filter,
            booths,
            results,
            loading,
            onLocate,
            change,
            onQuery,
          }}
        />
      )}
      {emptyScreen && (
        <div className="wc-status" role="status">
          {tr(more ? "本屏无匹配，可继续加载下一屏" : "已无匹配的社团")}
          {!!(chips.length || feed.keyword) && (
            <button type="button" onClick={() => remove()}>
              {tr("清除筛选")}
            </button>
          )}
        </div>
      )}
      {size !== "list" ? (
        <CatalogGrid
          positionRef={positionRef}
          rows={shown}
          edge={edge}
          pendingAt={
            online &&
            !applied &&
            (feed.paging ? loading && !feed.catchingUp : !results.length) &&
            (feed.busy || feed.waiting)
              ? feed.paging
                ? results.length
                : 0
              : -1
          }
          placement={!!address}
          items={items}
          onOpen={onOpen}
          onLocate={onLocate}
          onAdd={onAdd}
          star={star}
          readOnly={readOnly}
          onFavorite={onFavorite}
          size={size}
          prCount={prCount}
        />
      ) : (
        <VirtualDetails
          positionRef={positionRef}
          getInset={directoryInset}
          rows={shown}
          renderRow={(b) => (
            <article
              key={b.id}
              data-cut-id={b.id}
              data-web-id={b.webId}
              data-feed-edge={b.id === edge || undefined}
              className="dir-row cg-booth"
            >
              <button className="dir-main flat" onClick={() => onOpen(b)}>
                <Art b={b} releaseDistant />
                <div className="dir-copy">
                  <div>
                    <strong>{b.name}</strong>
                    {b.author && <small>{b.author}</small>}
                  </div>
                  <div className="dir-badges">
                    <span
                      style={{
                        borderLeftColor: swatches[b.color] || "#8584de",
                      }}
                    >
                      Day {b.day}　{b.hall} {b.space}
                    </span>
                    {b.genre && <small>{b.genre}</small>}
                    {b.owner && <small>@{b.owner}</small>}
                    {(b.imageUrl || b.menuUrl) && (
                      <small className="dir-has">
                        <BookOpen size={13} /> 有品书
                      </small>
                    )}
                    {b.reasons?.map((r, i) => (
                      <small key={i} className="dir-reason">
                        {r}
                      </small>
                    ))}
                  </div>
                  <p>
                    {b.description || b.note || b.circleNote || b.socialUrl}
                  </p>
                </div>
              </button>
              <div className="dir-btns">
                <button
                  onClick={() => onLocate(b)}
                  title={"在地图定位 " + b.name}
                >
                  <MapPin size={17} />
                  <span>定位</span>
                </button>
                {!readOnly && (
                  <>
                    <button
                      onClick={() => onAdd(b)}
                      title={"添加物品 " + b.name}
                    >
                      <ShoppingBag size={17} />
                      {byBooth.get(b.id) || <span>添加</span>}
                    </button>
                    <button
                      aria-label={(b.marked ? "取消星标 " : "星标 ") + b.name}
                      aria-busy={!!b.syncing}
                      aria-pressed={!!b.marked}
                      onClick={() => star(b)}
                    >
                      {b.syncing ? (
                        "…"
                      ) : (
                        <Star
                          size={18}
                          fill={b.marked ? "#ffc040" : "none"}
                          color={b.marked ? "#eba321" : "#8791a4"}
                        />
                      )}
                    </button>
                  </>
                )}
              </div>
            </article>
          )}
        />
      )}
      <div ref={end} className="wc-end">
        {progress ? (
          <div
            className="wc-status"
            role="progressbar"
            aria-label={tr("正在恢复官网目录")}
            aria-valuenow={progress.current}
            aria-valuemax={progress.total}
          >
            {tr("正在恢复官网目录")} {progress.current} / {progress.total}
          </div>
        ) : online && shown.length > 40 && (feed.until || feed.message) ? (
          <div className="wc-status">
            {feed.until ? <Countdown until={feed.until} /> : feed.message}
          </div>
        ) : null}
        {more ? (
          <button type="button" disabled={waitingForPage} onClick={() => next()}>
            {waitingForPage
              ? tr("正在加载下一屏…")
              : retryNext
                ? tr("重试加载下一屏")
                : tr("加载下一屏")}
          </button>
        ) : results.length > 0 && !(online && feed.preview) ? (
          "已到底"
        ) : (
          ""
        )}
      </div>
      {!online && !results.length && !more && (
        <div className="empty">
          {!address && (
            <>
              <h3>
                {booths.length ? "本地没有匹配的社团" : "当前清单还没有社团"}
              </h3>
              <p>
                {booths.length
                  ? "试试社团名、作者、题材或摊位号。"
                  : "导入收藏或摊位表后，可在这里跨日查找。"}
              </p>
            </>
          )}
          {!!chips.length && (
            <button type="button" onClick={() => remove()}>
              清除筛选
            </button>
          )}
          {onManual && (
            <button type="button" onClick={onManual}>
              添加摊位
            </button>
          )}
        </div>
      )}
    </section>
  );
}
