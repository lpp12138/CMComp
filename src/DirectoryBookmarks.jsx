import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Undo2, ArrowRight, BookmarkPlus, BookmarkMinus } from "lucide-react";
import { tr } from "./i18n.js";
import { directoryRows } from "./directoryRows.js";

const label = (n) =>
  n ? tr("第 {n} 行").replace("{n}", n) : tr("已保存的位置");

const idOf = (mark) =>
  JSON.stringify([mark.context, mark.webId || mark.id, mark.part]);
const identity = (value) =>
  typeof value === "string" || Number.isSafeInteger(value)
    ? String(value)
    : undefined;
function read(key, legacyKey, day) {
  // An empty day list is authoritative, even if legacy storage still has
  // entries. Never resurrect a bookmark that the user already deleted.
  const list = JSON.parse(
    localStorage.getItem(key) ?? localStorage.getItem(legacyKey) ?? "[]",
  );
  if (!Array.isArray(list)) throw Error("Invalid bookmarks");
  return list.flatMap((mark) => {
    if (
      !mark?.filter ||
      typeof mark.filter !== "object" ||
      typeof mark.query !== "string" ||
      mark.day !== day
    )
      return [];
    const id = identity(mark.id);
    const webId = identity(mark.webId);
    if (!id && !webId) return [];
    let { context, part } = mark;
    if (typeof context !== "string" || !Number.isInteger(part)) {
      try {
        const keyParts = JSON.parse(mark.key);
        if (!Array.isArray(keyParts) || typeof keyParts[0] !== "string")
          return [];
        context = keyParts[0];
        part = 0;
      } catch {
        return [];
      }
    }
    // The index is only a hint. Migrated bookmarks resolve by identity
    // until their own search context is loaded and the user moves them.
    const { query, filter, index, line } = mark;
    const saved = { id, webId, query, day, filter, context, part };
    if (Number.isSafeInteger(index) && index >= 0) saved.index = index;
    if (Number.isSafeInteger(line) && line > 0) saved.line = line;
    return [saved];
  });
}

export default function DirectoryBookmarks({
  storageKey,
  legacyKey,
  day,
  root,
  positionRef,
  inset,
  context,
  rows,
  view,
  capture,
  jump,
  jumping,
  disabled,
}) {
  const drag = useRef(null),
    scrollFrame = useRef(0);
  const [mark, setMark] = useState(null);
  const [message, say] = useState("");
  const [error, setError] = useState("");
  const [cursor, setCursor] = useState(null);
  const [dragging, setDragging] = useState(false);
  // Re-resolve by identity after reordering, never on each scroll.
  const resolved = React.useMemo(() => {
    if (!mark || mark.context !== context) return;
    const field = mark.webId ? "webId" : "id";
    const matches = (row) => row && String(row[field]) === mark[field];
    if (matches(rows[mark.index])) return mark;
    const index = rows.findIndex(matches);
    if (index >= 0) return { ...mark, index };
  }, [context, mark, rows]);
  const geometry = () => directoryRows(root.current, positionRef.current);
  const lowest = () => innerHeight - (innerWidth <= 740 ? 84 : 12);
  function point(y, grid = geometry()) {
    if (!grid || !rows.length) return;
    const start = inset(),
      end = lowest();
    const line = grid.at(Math.max(start + 1, Math.min(y, end)));
    if (!line || line.top >= end || line.top + line.height <= start) return;
    return { ...line, left: grid.left, width: grid.width };
  }
  function refresh() {
    if (!mark) return;
    const grid = geometry();
    const start = inset(),
      end = lowest();
    const line = drag.current?.moved
      ? point(drag.current.y, grid)
      : resolved && grid?.locate(resolved);
    const above = !line || line.top + line.height <= start;
    const returning = above || line.top >= end;
    const left = grid?.left ?? root.current?.getBoundingClientRect().left ?? 0;
    const bottom = end - 42;
    const y = returning
      ? above
        ? start + 5
        : bottom
      : Math.max(start, Math.min(bottom, line.top + line.height / 2 - 21));
    // Keep the arrow on its row even beside the floating controls.
    const x = Math.max(y > bottom - 54 ? 112 : 0, left - 40);
    const next = { ...line, left, x, width: grid?.width, y, returning };
    setCursor((old) =>
      old &&
      Object.keys(next).every((k) => old[k] === next[k]) &&
      old.line === next.line
        ? old
        : next,
    );
  }
  useLayoutEffect(() => {
    drag.current = null;
    setDragging(false);
    cancelAnimationFrame(scrollFrame.current);
  }, [context, view, mark, disabled]);
  useEffect(() => {
    if (!mark) {
      setCursor(null);
      return;
    }
    let frame;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    };
    const observer = new ResizeObserver(update);
    const directory = root.current;
    observer.observe(directory);
    const grid = directory.querySelector(".dir-rows, .cg-grid");
    if (grid) observer.observe(grid);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, { passive: true });
    window.visualViewport?.addEventListener("resize", update);
    update();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, [rows, context, view, mark, disabled]);
  useEffect(() => {
    const load = () => {
      try {
        setMark(read(storageKey, legacyKey, day)[0] ?? null);
        setError("");
      } catch {
        setError(tr("无法读取书签"));
      }
    };
    load();
    const sync = (e) => {
      if (!e.key || e.key === storageKey || e.key === legacyKey) load();
    };
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("storage", sync);
      cancelAnimationFrame(scrollFrame.current);
    };
  }, [storageKey, legacyKey, day]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => say(""), 2200);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (!dragging) return;
    function escape(e) {
      if (e.key !== "Escape" || e.isComposing || e.defaultPrevented) return;
      e.preventDefault();
      cancelDrag();
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [dragging]);
  function write(next) {
    try {
      // Preserve older, inactive entries from versions with a bookmark list.
      const list = read(storageKey, legacyKey, day).filter(
        (m) =>
          (!mark || idOf(m) !== idOf(mark)) &&
          (!next || idOf(m) !== idOf(next)),
      );
      if (next) list.unshift(next);
      localStorage.setItem(storageKey, JSON.stringify(list));
      setMark(list[0] ?? null);
      setError("");
      say("");
    } catch {
      setError(tr("无法保存书签，请检查本机存储"));
    }
  }
  function save(line) {
    if (disabled) return;
    const next = line && capture(line);
    if (!next) return say(tr("当前没有可添加的行"));
    write(next);
  }
  function cancelDrag() {
    drag.current = null;
    setDragging(false);
    cancelAnimationFrame(scrollFrame.current);
    refresh();
  }
  function move(e) {
    const current = drag.current;
    if (!current || current.pointer !== e.pointerId) return;
    current.y = Math.min(lowest(), Math.max(inset() + 1, e.clientY));
    if (Math.abs(e.clientY - current.start) > 4) {
      current.moved = true;
      setDragging(true);
    }
    if (current.moved) refresh();
  }
  function begin(e) {
    if (e.button !== 0 || drag.current || disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, start: e.clientY, y: e.clientY };
    function tick() {
      const d = drag.current;
      if (!d) return;
      if (d.moved) {
        const dy = d.y < inset() + 34 ? -10 : d.y > lowest() - 34 ? 10 : 0;
        if (dy) window.scrollBy({ top: dy, behavior: "instant" });
      }
      scrollFrame.current = requestAnimationFrame(tick);
    }
    tick();
  }
  function drop(e) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const line = d.moved && point(e.clientY);
    cancelDrag();
    if (line) save(line);
    else if (!d.moved && cursor.returning) jump(mark);
  }
  const returning = cursor?.returning && !dragging;
  const action = tr(returning ? "跳转书签" : "拖动箭头移动书签");
  return (
    <>
      <div className="db-tools db-floating">
        <button
          type="button"
          disabled={disabled || dragging}
          title={tr("添加书签")}
          aria-label={tr("添加书签")}
          onClick={() => save(point(innerHeight / 2))}
        >
          <BookmarkPlus size={18} />
        </button>
        <button
          type="button"
          disabled={!mark || jumping || dragging}
          title={tr("删除书签")}
          aria-label={tr("删除书签")}
          onClick={() => write(null)}
        >
          <BookmarkMinus size={18} />
        </button>
      </div>
      {mark && cursor && !jumping && (
        <>
          {dragging && cursor.line && (
            <div
              aria-hidden="true"
              className="db-guide"
              style={{
                top: cursor.top,
                left: cursor.left,
                width: cursor.width,
                height: cursor.height,
              }}
            />
          )}
          <button
            type="button"
            aria-keyshortcuts={returning ? "Enter" : "ArrowUp ArrowDown"}
            className={
              "db-arrow" +
              (returning ? " db-turn" : "") +
              (dragging ? " dragging" : "")
            }
            style={{ left: cursor.x, top: cursor.y }}
            title={action}
            aria-label={action + " · " + label(cursor.line ?? mark.line)}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={drop}
            onPointerCancel={cancelDrag}
            onLostPointerCapture={() => {
              if (drag.current) cancelDrag();
            }}
            onClick={(e) => {
              if (e.detail === 0 && returning) jump(mark);
            }}
            onKeyDown={(e) => {
              if (
                returning ||
                dragging ||
                !["ArrowUp", "ArrowDown"].includes(e.key)
              )
                return;
              e.preventDefault();
              const line = geometry()?.byNumber(
                cursor.line + (e.key === "ArrowUp" ? -1 : 1),
              );
              if (!line) return;
              save(line);
              if (line.top < inset() || line.top + 40 > lowest())
                window.scrollBy({
                  top: line.top - inset() - 6,
                  behavior: "instant",
                });
            }}
          >
            {returning ? (
              <Undo2 size={23} strokeWidth={2.5} />
            ) : (
              <ArrowRight size={20} strokeWidth={3} />
            )}
            {dragging && <span>{label(cursor.line)}</span>}
          </button>
        </>
      )}
      {(message || error) && (
        <div role="status" className="db-toast">
          {error || message}
        </div>
      )}
    </>
  );
}
