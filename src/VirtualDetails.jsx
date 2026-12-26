import { rowOffsets, rowAt, measureRows } from "./virtualRows.js";
import React, { useLayoutEffect, useMemo, useRef, useState } from "react";

const overscan = 6;
const estimatedHeight = () => (globalThis.innerWidth <= 620 ? 176 : 116);

export default function VirtualDetails({
  rows,
  renderRow,
  positionRef,
  getInset,
}) {
  const list = useRef(null);
  const [heights] = useState(() => new Map());
  const estimate = useRef(estimatedHeight());
  const [range, setRange] = useState({ first: 0, end: 20 });
  const offsets = useMemo(() => {
    if (rows.length <= 200) return null;
    return rowOffsets(rows, heights, estimate.current);
  }, [rows, heights]);

  const first = offsets ? Math.min(range.first, rows.length - 1) : 0;
  const end = offsets ? Math.min(range.end, rows.length) : rows.length;
  useLayoutEffect(() => {
    if (!offsets) {
      // The page crossing the virtualization threshold must keep the same
      // scroll height for the already displayed prefix.
      heights.clear();
      estimate.current = estimatedHeight();
      for (let i = 0; i < rows.length; i++) {
        const h = list.current.children[i].getBoundingClientRect().height;
        if (h) heights.set(rows[i].id, h);
      }
      return;
    }
    // Drop measurements belonging to a previous search, while reusing the
    // current measurements when an official page is appended.
    if (heights.size > rows.length) {
      const ids = new Set(rows.map((b) => b.id));
      for (const id of heights.keys()) if (!ids.has(id)) heights.delete(id);
    }
  }, [rows, offsets, heights]);

  useLayoutEffect(() => {
    if (!offsets) return;
    const el = list.current;
    function updateWindow() {
      const y = -el.getBoundingClientRect().top;
      const top = rowAt(offsets, y);
      const bottom = rowAt(offsets, y + window.innerHeight) + 1;
      if (
        (first === 0 || first + 2 <= top) &&
        (end === rows.length || bottom + 2 <= end)
      )
        return;
      setRange({
        first: Math.max(0, top - overscan),
        end: Math.min(rows.length, bottom + overscan),
      });
    }
    function measure() {
      const y = -el.getBoundingClientRect().top;
      const inset = getInset?.() ?? 0;
      const anchor = rowAt(offsets, y + inset);
      const previous = offsets[anchor];
      const inside = y + inset < offsets[anchor + 1];
      const next = estimatedHeight();
      const resized = next !== estimate.current;
      if (resized) {
        heights.clear();
        estimate.current = next;
        offsets.set(rowOffsets(rows, heights, next));
      }
      // Badges wrap and the button bar moves on narrow screens. Measure
      // only mounted rows and carry their height deltas into the suffix.
      measureRows(offsets, heights, rows, first, end, el.children);
      const shift = offsets[anchor] - previous;
      if (resized) {
        // Update both spacers before scrolling. The shorter document can
        // clamp scrollY, so restore the anchor using its list-relative top.
        el.style.paddingTop = offsets[first] + "px";
        el.style.paddingBottom = offsets[rows.length] - offsets[end] + "px";
        // If the row shrank past the saved point, align it to the header.
        const target =
          inside && y + shift + inset >= offsets[anchor + 1]
            ? offsets[anchor] - inset
            : y + shift;
        window.scrollBy({
          top: target + el.getBoundingClientRect().top,
          behavior: "instant",
        });
      } else if (shift) window.scrollBy({ top: shift, behavior: "instant" });
      updateWindow();
    }
    function resize() {
      if (estimate.current !== estimatedHeight()) measure();
      else updateWindow();
    }
    positionRef.current = {
      bookmarkLines(top) {
        const line = i => i >= 0 && i < rows.length ? {
          index:i, part:0, line:i+1, top:top+offsets[i], height:offsets[i+1]-offsets[i],
        } : undefined;
        return { byNumber: n => line(n - 1), at: y => line(rowAt(offsets, y-top)), locate: mark => line(mark.index) };
      },
      rect(i) {
        if (i < 0 || i >= rows.length) return;
        return {
          top: el.getBoundingClientRect().top + offsets[i],
          height: offsets[i + 1] - offsets[i],
        };
      },
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const row of el.children) observer.observe(row);
    window.addEventListener("scroll", updateWindow, { passive: true });
    window.addEventListener("resize", resize);
    return () => {
      positionRef.current = null;
      observer.disconnect();
      window.removeEventListener("scroll", updateWindow);
      window.removeEventListener("resize", resize);
    };
  }, [first, end, offsets, heights, rows, positionRef, getInset]);

  return (
    <div
      className="dir-rows"
      ref={list}
      style={
        offsets
          ? {
              overflowAnchor: "none",
              paddingTop: offsets[first],
              paddingBottom: offsets[rows.length] - offsets[end],
            }
          : undefined
      }
    >
      {rows.slice(first, end).map((b, i) => renderRow(b, first + i))}
    </div>
  );
}
