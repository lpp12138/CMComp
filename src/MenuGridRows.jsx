import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { rowOffsets, rowAt, measureRows } from "./virtualRows.js";

// The existing gallery CSS owns the responsive column count and gutters.
// Span every track, then window complete rows within the document scroller.
export function MenuGridRows({ rows, bookmark, scope, children }) {
  const grid = useRef(null);
  const [layout, setLayout] = useState(null);
  useLayoutEffect(() => {
    const el = grid.current;
    function resize() {
      const css = getComputedStyle(el);
      const tracks = css.gridTemplateColumns;
      const gap = parseFloat(css.columnGap);
      setLayout((old) =>
        old?.tracks === tracks && old.gap === gap
          ? old
          : { tracks, gap, columns: tracks.split(" ").length },
      );
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      className="rows"
      data-virtual-menu=""
      ref={grid}
      style={{ overflowAnchor: "none" }}
    >
      {layout && (
        <GridWindow {...{ layout, rows, bookmark, scope }}>
          {children}
        </GridWindow>
      )}
    </div>
  );
}

function GridWindow({ layout, rows, bookmark, scope, children }) {
  const { tracks, columns, gap } = layout;
  const list = useRef(null);
  const [{ start, stop }, setRange] = useState({ start: 0, stop: 6 });
  const groups = useMemo(
    () => rows.filter((_, i) => i % columns === 0),
    [rows, columns],
  );
  const first = Math.min(start, groups.length - 1);
  const end = Math.min(stop, groups.length);
  const sizes = useMemo(() => new Map(), [layout, groups]);
  const offsets = useMemo(
    () => rowOffsets(groups, sizes, parseFloat(tracks) + 160),
    [groups, sizes, tracks],
  );

  useLayoutEffect(() => {
    const saved = bookmark.current;
    if (saved?.scope !== scope) return;
    const index = rows.findIndex((row) => row.id === saved.id);
    if (index < 0) return;
    const y = offsets[Math.floor(index / columns)] + saved.delta;
    window.scrollBy({
      top: list.current.getBoundingClientRect().top + y,
      behavior: "instant",
    });
  }, [rows, scope, bookmark, columns, offsets]);

  useLayoutEffect(() => {
    const el = list.current;
    function update() {
      const y = -el.getBoundingClientRect().top;
      const top = rowAt(offsets, y);
      const last = rowAt(offsets, y + window.innerHeight);
      bookmark.current =
        window.scrollY === 0
          ? null
          : { scope, id: groups[top].id, delta: y - offsets[top] };
      if (
        (first && top < first + 1) ||
        (end < groups.length && last >= end - 1)
      ) {
        setRange({
          start: Math.max(0, top - 3),
          stop: Math.min(groups.length, last + 4),
        });
      }
    }
    // The header can reflow before ResizeObserver commits the new tracks.
    // Keep the last pre-resize bookmark until the new layout restores it.
    function resized() {
      return getComputedStyle(el.parentElement).gridTemplateColumns !== tracks;
    }
    function viewportResize() {
      if (!resized()) update();
    }
    function measure() {
      if (resized()) return;
      const top = rowAt(offsets, -el.getBoundingClientRect().top);
      const before = offsets[top];
      measureRows(offsets, sizes, groups, first, end, el.children);
      el.style.paddingTop = offsets[first] + "px";
      el.style.paddingBottom = offsets[groups.length] - offsets[end] + "px";
      const shift = offsets[top] - before;
      if (shift) window.scrollBy({ top: shift, behavior: "instant" });
      update();
    }
    measure();
    const observer = new ResizeObserver(measure);
    for (const row of el.children) observer.observe(row);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", viewportResize);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", viewportResize);
    };
  }, [offsets, sizes, groups, first, end, bookmark, scope, tracks]);

  return (
    <div
      ref={list}
      style={{
        gridColumn: "1/-1",
        minWidth: 0,
        paddingTop: offsets[first],
        paddingBottom: offsets[groups.length] - offsets[end],
      }}
    >
      {groups.slice(first, end).map((group, i) => {
        const index = (first + i) * columns;
        return (
          <div
            key={group.id}
            style={{
              display: "grid",
              gridTemplateColumns: tracks,
              columnGap: gap,
              paddingBottom: index + columns < rows.length ? gap : 0,
            }}
          >
            {rows
              .slice(index, index + columns)
              .map((row, j) => children(row, index + j))}
          </div>
        );
      })}
    </div>
  );
}
