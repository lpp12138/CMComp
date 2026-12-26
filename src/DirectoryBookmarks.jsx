import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Undo2,
  ArrowRight,
  BookmarkPlus,
  Bookmark,
  Trash2,
  X,
} from "lucide-react";
import { tr } from "./i18n.js";
import { directoryRows } from "./directoryRows.js";

const label = (n) =>
  n ? tr("第 {n} 行").replace("{n}", n) : tr("已保存的位置");

const idOf = (mark) =>
  JSON.stringify([mark.context, mark.webId || mark.id, mark.part]);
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
    if (
      Number.isSafeInteger(mark.index) &&
      mark.index >= 0 &&
      Number.isInteger(mark.part) &&
      typeof mark.context === "string"
    )
      return [mark];
    // Keep legacy bookmarks usable without displaying any saved booth details.
    if (typeof mark.id !== "string" || typeof mark.key !== "string") return [];
    try {
      const { id, webId, query, day, filter } = mark;
      return [
        {
          id,
          webId,
          query,
          day,
          filter,
          context: JSON.parse(mark.key)[0],
          part: 0,
        },
      ];
    } catch {
      return [];
    }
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
  back,
  jumping,
  disabled,
}) {
  const toolbar = useRef(null),
    toggle = useRef(null),
    panel = useRef(null);
  const drag = useRef(null),
    selected = useRef(null),
    scrollFrame = useRef(0);
  const [open, setOpen] = useState(false);
  const [marks, setMarks] = useState([]);
  const [floating, float] = useState(false);
  const [message, say] = useState("");
  const [error, setError] = useState("");
  const [cursor, setCursor] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [numbers, setNumbers] = useState([]);
  // Resolve only when the data changes. Scrolling never scans the catalog.
  const resolved = React.useMemo(() => {
    const missing = new Map();
    const matches = marks.map((mark) => {
      if (mark.context !== context) return;
      const identity = mark.webId ? "webId" : "id";
      if (
        rows[mark.index] &&
        String(rows[mark.index][identity]) === mark[identity]
      )
        return mark;
      missing.set(identity + ":" + mark[identity], -1);
    });
    if (!missing.size) return matches;
    rows.forEach((row, i) => {
      for (const field of ["webId", "id"]) {
        const key = field + ":" + row[field];
        if (missing.get(key) === -1) missing.set(key, i);
      }
    });
    return marks.map((mark, i) => {
      if (mark.context !== context || matches[i]) return matches[i];
      const field = mark.webId ? "webId" : "id";
      const index = missing.get(field + ":" + mark[field]);
      if (index >= 0) return { ...mark, index };
    });
  }, [context, marks, rows]);
  const geometry = () => directoryRows(root.current, positionRef.current);
  const lowest = () => innerHeight - (innerWidth <= 740 ? 84 : 12);
  function point(y) {
    const grid = geometry();
    if (!grid || !rows.length) return;
    const start = inset(),
      end = lowest();
    const line = grid.at(Math.max(start + 1, Math.min(y, end)));
    if (!line || line.top >= end || line.top + line.height <= start) return;
    return { ...line, left: grid.left, width: grid.width };
  }
  function refresh() {
    const grid = geometry();
    if (!grid || !rows.length) {
      setCursor(null);
      setNumbers((old) => (old.length ? [] : old));
      return;
    }
    const start = inset(),
      end = lowest();
    let line = drag.current
      ? grid.at(drag.current.y)
      : selected.current && grid.locate(selected.current);
    if (!line || line.top + line.height <= start + 5 || line.top >= end - 10) {
      selected.current = null;
      line = grid.at(start + 8);
    }
    const nums = resolved.map((m) => m && grid.locate(m)?.line);
    const next =
      line && line.top < end && line.top + line.height > start
        ? {
            ...line,
            left: grid.left,
            width: grid.width,
            marked: nums.includes(line.line),
            y: Math.max(
              start + 1,
              Math.min(end - 42, line.top + Math.min(64, line.height / 2) - 21),
            ),
          }
        : null;
    setCursor((old) =>
      old?.y === next?.y &&
      old?.marked === next?.marked &&
      old?.height === next?.height &&
      old?.top === next?.top &&
      old?.line === next?.line &&
      old?.width === next?.width &&
      old?.left === next?.left &&
      old?.index === next?.index &&
      old?.part === next?.part
        ? old
        : next,
    );
    if (open) {
      setNumbers((old) =>
        old.length === nums.length && old.every((v, i) => v === nums[i])
          ? old
          : nums,
      );
    }
  }
  useLayoutEffect(() => {
    selected.current = null;
    drag.current = null;
    setDragging(false);
    cancelAnimationFrame(scrollFrame.current);
  }, [context, view]);
  useLayoutEffect(() => {
    let frame;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    };
    const observer = new ResizeObserver(update);
    const directory = toolbar.current.closest(".directory");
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
  }, [rows, context, view, marks, open]);
  useEffect(() => {
    const load = () => {
      try {
        setMarks(read(storageKey, legacyKey, day));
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
    const node = toolbar.current;
    const observer = new IntersectionObserver(() => {
      const away = node.getBoundingClientRect().bottom < 1;
      if (away) {
        node.style.width = node.offsetWidth + "px";
        node.style.height = node.offsetHeight + "px";
      } else {
        node.style.width = "";
        node.style.height = "";
      }
      float(away);
    });
    observer.observe(node);
    return () => {
      window.removeEventListener("storage", sync);
      observer.disconnect();
      cancelAnimationFrame(scrollFrame.current);
    };
  }, [storageKey, legacyKey, day]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => say(""), 2200);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (!open && !dragging) return;
    function escape(e) {
      if (e.key !== "Escape" || e.isComposing || e.defaultPrevented) return;
      e.preventDefault();
      if (drag.current) cancelDrag();
      else {
        setOpen(false);
        toggle.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open, dragging]);
  function write(transform) {
    try {
      const next = transform(read(storageKey, legacyKey, day));
      localStorage.setItem(storageKey, JSON.stringify(next));
      setMarks(next);
      setNumbers([]);
      setError("");
      return true;
    } catch {
      setError(tr("无法保存书签，请检查本机存储"));
      return false;
    }
  }
  function save(line) {
    if (disabled) return;
    if (!line) return say(tr("当前没有可添加的行"));
    const mark = capture(line);
    if (!mark) return;
    selected.current = mark;
    const grid = geometry();
    const sameRow = new Set(
      resolved.flatMap((m, i) =>
        m && grid?.locate(m)?.line === line.line ? [idOf(marks[i])] : [],
      ),
    );
    if (
      write((list) => [
        mark,
        ...list.filter((m) => idOf(m) !== idOf(mark) && !sameRow.has(idOf(m))),
      ])
    )
      say(tr("已添加书签") + " · " + label(mark.line));
    refresh();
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
    if (Math.abs(e.clientY - current.start) > 4) current.moved = true;
    refresh();
  }
  function begin(e) {
    if (e.button !== 0 || drag.current || disabled) return;
    if (innerWidth <= 740) setOpen(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, start: e.clientY, y: e.clientY };
    setDragging(true);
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
    const line = d.moved ? point(e.clientY) : cursor;
    cancelDrag();
    if (line) save(line);
  }

  function goBack() {
    say("");
    selected.current = null;
    if (innerWidth <= 740) setOpen(false);
    jump(back.origin, true);
  }
  return (
    <>
      <div ref={toolbar} className="db-slot">
        <div className={"db-tools" + (floating ? " db-floating" : "")}>
          <button
            type="button"
            disabled={disabled}
            title={tr("添加书签")}
            aria-label={tr("添加书签")}
            onClick={() => save(cursor || geometry()?.at(inset() + 1))}
          >
            <BookmarkPlus size={18} />
            <span>{tr("添加书签")}</span>
          </button>
          {back && (
            <button
              type="button"
              className="db-return"
              title={tr("返回跳转前的位置")}
              aria-label={tr("返回跳转前的位置")}
              disabled={jumping}
              onClick={goBack}
            >
              <Undo2 size={19} />
            </button>
          )}
          <button
            type="button"
            ref={toggle}
            aria-controls="directory-jumps"
            aria-expanded={open}
            title={tr(open ? "隐藏快捷跳转" : "快捷跳转")}
            aria-label={tr(open ? "隐藏快捷跳转" : "快捷跳转")}
            onClick={() => {
              say("");
              setOpen(!open);
            }}
          >
            <Bookmark size={18} />
            {!back && <span>{tr("快捷跳转")}</span>}
            {marks.length > 0 && <small>{marks.length}</small>}
          </button>
        </div>
      </div>
      {cursor && !disabled && (
        <>
          {dragging && (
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
            aria-keyshortcuts="ArrowUp ArrowDown Enter"
            className={
              "db-arrow" +
              (dragging ? " dragging" : "") +
              (cursor.marked ? " marked" : "")
            }
            style={{ left: Math.max(0, cursor.left - 40), top: cursor.y }}
            title={tr("拖动箭头到目标行，松开添加书签")}
            aria-label={tr("添加书签") + " · " + label(cursor.line)}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={drop}
            onPointerCancel={cancelDrag}
            onLostPointerCapture={() => {
              if (drag.current) cancelDrag();
            }}
            onClick={(e) => {
              if (e.detail === 0) save(cursor);
            }}
            onKeyDown={(e) => {
              if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
              e.preventDefault();
              const line = geometry()?.at(
                e.key === "ArrowUp"
                  ? cursor.top - 3
                  : cursor.top + cursor.height + 3,
              );
              if (!line) return;
              selected.current = line;
              if (line.top < inset() || line.top + 40 > lowest())
                window.scrollBy({
                  top: line.top - inset() - 6,
                  behavior: "instant",
                });
              refresh();
            }}
          >
            <ArrowRight size={20} strokeWidth={3} />
            {dragging && <span>{label(cursor.line)}</span>}
          </button>
        </>
      )}
      {(message || error) && (
        <div role="status" className="db-toast">
          {error || message}
        </div>
      )}
      {open && (
        <aside
          id="directory-jumps"
          ref={panel}
          className="db-panel"
          aria-label={tr("快捷跳转")}
        >
          <div className="db-title">
            <strong>{tr("快捷跳转")}</strong>
            <button
              type="button"
              aria-label={tr("隐藏快捷跳转")}
              onClick={() => {
                setOpen(false);
                toggle.current?.focus({ preventScroll: true });
              }}
            >
              <X size={18} />
            </button>
          </div>
          {!marks.length && <p>{tr("拖动箭头到目标行，松开添加书签")}</p>}
          {marks.map((mark, i) => {
            const active = back && idOf(back.destination) === idOf(mark);
            return (
              <div className="db-row" key={idOf(mark)}>
                <button
                  type="button"
                  className={"db-jump" + (active ? " db-return" : "")}
                  title={active ? tr("返回跳转前的位置") : undefined}
                  disabled={jumping}
                  onClick={() => {
                    if (active) return goBack();
                    say("");
                    if (innerWidth <= 740) setOpen(false);
                    selected.current = resolved[i] || null;
                    jump(mark);
                  }}
                >
                  <strong>
                    {active && <Undo2 size={16} />}{" "}
                    {label(numbers[i] ?? mark.line)}
                  </strong>
                  <small>
                    {active
                      ? tr("返回跳转前的位置")
                      : mark.day
                        ? "Day " + mark.day
                        : tr("全部日期")}
                    {!active &&
                      (mark.query ||
                        Object.keys(mark.filter).some(
                          (k) => k !== "day" && mark.filter[k],
                        )) &&
                      " · " + tr("已筛选")}
                  </small>
                </button>
                <button
                  type="button"
                  aria-label={tr("删除书签") + " " + label(mark.line)}
                  onClick={(e) => {
                    const next =
                      e.currentTarget.parentElement.nextElementSibling?.querySelector(
                        "button",
                      ) || panel.current.querySelector(".db-title button");
                    if (
                      write((list) =>
                        list.filter((m) => idOf(m) !== idOf(mark)),
                      )
                    )
                      next.focus({ preventScroll: true });
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
        </aside>
      )}
    </>
  );
}
