import { hasThumbnail } from "./boothFields.js";
import { gridLines } from "./directoryRows.js";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

export function doubleDesk(row) {
  return /ab$/i.test(row.space) || hasThumbnail(row, true);
}

// Build a line index in source order. A PR can wrap separately from its
// booth; a double booth must move intact when only one column remains.
export function packCatalog(rows, columns, prCount, pendingAt) {
  const entries = [],
    starts = [0],
    lines = new Uint32Array(rows.length);
  let occupied = 0;
  function add(index, pr, span) {
    if (occupied + span > columns) {
      starts.push(entries.length);
      occupied = 0;
    }
    if (pr === -1 && index >= 0) lines[index] = starts.length - 1;
    entries.push({ index, pr });
    occupied += span;
  }
  for (let i = 0; i <= rows.length; i++) {
    if (i === pendingAt) for (let j = 0; j < 8; j++) add(-1, j, 1);
    if (i === rows.length) break;
    const row = rows[i];
    add(i, -1, doubleDesk(row) ? 2 : 1);
    const count = Math.min(row.pr?.length ?? 0, prCount);
    for (let j = 0; j < count; j++) add(i, j, 1);
  }
  starts.push(entries.length);
  return { entries, starts, lines };
}

// Size the mounted window for the image observer. A fixed number of rows
// can be less than one screen on tall displays. Reserve space for keyboard
// focus separately and cap speculative rows on dense, wide grids.
export function catalogMargins(height, pitch, columns, direction, saveData) {
  const screen = Math.ceil(height / pitch);
  const extra = Math.max(4, Math.floor(240 / columns) - screen - 5);
  const behind = saveData ? 2 : Math.max(2, Math.min(screen, Math.floor(extra / 2)));
  const ahead = saveData || !direction ? behind : Math.min(2 * screen, extra - behind);
  return direction < 0 ? [ahead, behind] : [behind, ahead];
}

export function useCatalogWindow(
  rows,
  size,
  placement,
  prCount,
  pendingAt,
  positionRef,
) {
  const grid = useRef(null);
  const motion = useRef({ y: 0, direction: 0 });
  const [width, setWidth] = useState(0);
  const [range, setRange] = useState([0, 12]);
  const [focused, setFocused] = useState(-1);
  const gap = placement ? 8 : 2;
  const narrow = size === "small";
  const track = Math.min(
    narrow ? 102 : 133,
    ((width || window.innerWidth) - gap) / 2,
  );
  const columns = Math.max(2, Math.floor((width + gap) / (track + gap)));
  const pitch =
    Math.ceil(track * 1.42) +
    (narrow ? 42 : 48) +
    4 +
    gap +
    (placement ? 41 : 0);
  const layout = useMemo(
    () => packCatalog(rows, columns, prCount, pendingAt),
    [rows, columns, prCount, pendingAt],
  );
  const virtual = layout.entries.length > 200;
  useLayoutEffect(() => {
    if (!virtual) return;
    const el = grid.current;
    function measure() {
      setWidth(el.getBoundingClientRect().width);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [virtual]);
  const total = layout.starts.length - 1;
  const first = virtual ? Math.min(range[0], Math.max(0, total - 1)) : 0;
  const end = virtual ? Math.min(range[1], total) : total;
  // Keep neighboring rows for keyboard navigation even after a distant wheel
  // scroll. A single flex row occupies the skipped lines between the windows.
  const line = virtual ? layout.lines[focused] : undefined;
  // A focused PR can wrap beyond its booth, and arrows skip pending slots.
  const radius = pendingAt >= 0 ? 7 : 5;
  const pinStart = line === undefined ? first : Math.max(0, line - radius);
  const pinEnd = line === undefined ? end : Math.min(total, line + radius + 1);
  const start = Math.min(first, pinStart);
  const stop = Math.max(end, pinEnd);
  const entries = useMemo(() => {
    const slice = (a, b) =>
      layout.entries.slice(layout.starts[a], layout.starts[b]);
    const left = Math.min(end, pinEnd);
    const right = Math.max(first, pinStart);
    if (left >= right) return slice(start, stop);
    return [
      ...slice(start, left),
      { spacer: (right - left) * pitch - gap },
      ...slice(right, stop),
    ];
  }, [layout, pinStart, pinEnd, start, stop, first, end, pitch, gap]);
  useLayoutEffect(() => {
    const el = grid.current;
    function focus() {
      const card = document.activeElement?.closest(".cg-card");
      const i = Array.prototype.indexOf.call(el.children, card);
      setFocused(entries[i]?.index ?? -1);
    }
    function blur(event) {
      if (!el.contains(event.relatedTarget)) setFocused(-1);
    }
    focus();
    el.addEventListener("focusin", focus);
    el.addEventListener("focusout", blur);
    return () => {
      el.removeEventListener("focusin", focus);
      el.removeEventListener("focusout", blur);
    };
  }, [entries]);
  useLayoutEffect(() => {
    if (!virtual) return;
    const el = grid.current;
    const update = () => {
      const y = -el.getBoundingClientRect().top;
      const top = Math.max(0, Math.min(total - 1, Math.floor(y / pitch)));
      const bottom = Math.max(
        top + 1,
        Math.min(total, Math.ceil((y + innerHeight) / pitch)),
      );
      if (window.scrollY !== motion.current.y) {
        motion.current.direction = Math.sign(window.scrollY - motion.current.y);
        motion.current.y = window.scrollY;
      }
      const [before, after] = catalogMargins(
        innerHeight, pitch, columns, motion.current.direction, navigator.connection?.saveData,
      );
      // An old window can still cover the viewport after a rotation but
      // mount many more cards per line. Refit it even when no edge is near.
      const last = motion.current;
      const resized = last.columns !== columns || last.pitch !== pitch ||
        last.height !== innerHeight;
      if (resized) Object.assign(last, { columns, pitch, height: innerHeight });
      if (
        !resized &&
        (first === 0 || top >= first + before) &&
        (end === total || bottom <= end - after)
      )
        return;
      // Two spare rows prevent a React window change on every row crossing.
      const from = Math.max(0, top - before - 2);
      const to = Math.min(total, bottom + after + 2);
      if (from !== first || to !== end) setRange([from, to]);
    };
    if (positionRef)
      positionRef.current = {
        bookmarkLines: top => gridLines(layout, top, pitch, gap),
        rect(index) {
          const line = layout.lines[index];
          if (line === undefined) return;
          return {
            top: el.getBoundingClientRect().top + line * pitch,
            height: pitch - gap,
          };
        },
      };
    update();
    // Native focus scrolling can precede the next scroll event during key repeat.
    el.addEventListener("focusin", update);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      if (positionRef) positionRef.current = null;
      el.removeEventListener("focusin", update);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [virtual, layout, first, end, total, pitch, gap, positionRef, columns]);
  return {
    grid,
    entries,
    style: virtual
      ? {
          // WebKit can clamp scrollY between removing the old cards and
          // applying the new spacers. Keep the full extent during the swap.
          boxSizing: "border-box",
          minHeight: total * pitch - gap,
          paddingTop: start * pitch,
          paddingBottom: (total - stop) * pitch,
          "--cg-card-height": pitch - gap + "px",
          overflowAnchor: "none",
        }
      : undefined,
    truncated: stop < total,
  };
}
