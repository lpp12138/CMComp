import { rowOffsets, rowAt, measureRows } from "./virtualRows.js";
import React, {
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

// Desktop scrolls the sidebar. On narrow screens the same rows scroll with
// the whole document, below the map. Don't turn that into a nested scroller.
export function MapListRows({ rows, map, hidden, selected, children }) {
  const bookmark = useRef(null);
  if (hidden) return null;
  if (!map || rows.length <= 200)
    return <div className="rows">{rows.map(children)}</div>;
  return (
    <WindowedRows rows={rows} bookmark={bookmark} selected={selected}>
      {children}
    </WindowedRows>
  );
}

const estimatedHeight = 100;

function WindowedRows({ rows, bookmark, selected, children }) {
  const list = useRef(null);
  const observer = useRef(null);
  const observed = useRef(new Set());
  const [sizes] = useState(() => new Map());
  const [start, setStart] = useState(0);
  const [stop, setStop] = useState(24);
  const offsets = useMemo(
    () => rowOffsets(rows, sizes, estimatedHeight),
    [rows, sizes],
  );
  const first = Math.min(start, rows.length - 1);
  const end = Math.min(stop, rows.length);

  useLayoutEffect(() => {
    const el = list.current;
    const previous = bookmark.current;
    if (sizes.size > rows.length) {
      const ids = new Set(rows.map((b) => b.id));
      for (const id of sizes.keys()) if (!ids.has(id)) sizes.delete(id);
    }
    // Never scroll a phone away from the canvas on selection. Only move
    // the independently scrollable sidebar, and only for a new selection.
    if (el.scrollHeight <= el.clientHeight) return;
    if (selected && previous?.selected !== selected) {
      const index = rows.findIndex((b) => b.id === selected);
      if (index !== -1) {
        if (
          offsets[index] < el.scrollTop ||
          offsets[index + 1] > el.scrollTop + el.clientHeight
        )
          el.scrollTop =
            offsets[index] -
            (el.clientHeight - (offsets[index + 1] - offsets[index])) / 2;
        return;
      }
    }
    if (previous) {
      const index = rows.findIndex((b) => b.id === previous.id);
      if (index !== -1) el.scrollTop = offsets[index] + previous.delta;
    }
  }, [offsets, rows, selected, bookmark, sizes]);

  const update = useEffectEvent((measure) => {
    const el = list.current;
    if (!el) return;
    const inside = el.scrollHeight > el.clientHeight;
    let y = inside ? el.scrollTop : -el.getBoundingClientRect().top;
    const anchor = rowAt(offsets, y);
    if (measure) {
      // Notes, double cuts and compact mode can all change the row height.
      // Adjust both spacers before compensating the current reading position.
      const old = offsets[anchor];
      measureRows(offsets, sizes, rows, first, end, el.children, 1);
      el.firstElementChild.style.height = offsets[first] + "px";
      el.lastElementChild.style.height =
        offsets[rows.length] - offsets[end] + "px";
      const shift = offsets[anchor] - old;
      if (shift) {
        if (inside) el.scrollTop += shift;
        else window.scrollBy({ top: shift, behavior: "instant" });
        y += shift;
      }
    }
    bookmark.current = {
      id: rows[anchor].id,
      delta: Math.max(0, y - offsets[anchor]),
      selected,
    };
    const last = rowAt(
      offsets,
      y + (inside ? el.clientHeight : window.innerHeight),
    );
    if (
      (first && anchor < first + 3) ||
      (end < rows.length && last >= end - 3)
    ) {
      setStart(Math.max(0, anchor - 8));
      setStop(Math.min(rows.length, last + 9));
    }
  });

  useLayoutEffect(() => {
    const el = list.current;
    const scroll = () => update(false);
    const resize = new ResizeObserver(() => update(true));
    observer.current = resize;
    resize.observe(el);
    el.addEventListener("scroll", scroll);
    window.addEventListener("scroll", scroll);
    window.addEventListener("resize", scroll);
    return () => {
      resize.disconnect();
      observer.current = null;
      observed.current.clear();
      el.removeEventListener("scroll", scroll);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("resize", scroll);
    };
  }, []);

  useLayoutEffect(() => {
    const el = list.current;
    const next = new Set();
    for (let i = 1; i <= end - first; i++) next.add(el.children[i]);
    for (const node of observed.current)
      if (!next.has(node)) observer.current.unobserve(node);
    for (const node of next)
      if (!observed.current.has(node)) observer.current.observe(node);
    observed.current = next;
    update(true);
  }, [rows, first, end, offsets, bookmark, sizes, selected]);

  return (
    <div
      ref={list}
      className="rows"
      data-estimated-height={estimatedHeight}
      style={{ overflowAnchor: "none" }}
    >
      <div aria-hidden="true" style={{ height: offsets[first] }} />
      {rows.slice(first, end).map((row, i) => children(row, first + i))}
      <div
        aria-hidden="true"
        style={{ height: offsets[rows.length] - offsets[end] }}
      />
    </div>
  );
}
