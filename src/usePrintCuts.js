import { useEffect, useMemo, useRef, useState } from "react";
import { createCutQueue } from "./circleSync.js";
import { needsCut } from "./mapCuts.js";
import { desks, visibleTables } from "./venueData.js";

export function usePrintCuts({ options, rect, onViewport, team, disabled }) {
  const {
    day,
    floor,
    detail,
    edge = 2048,
    layers,
    marked,
    islands,
    paper,
  } = options ?? {};
  const [state, setState] = useState("");
  const [revision, bump] = useState(0);
  const manual = useRef(false);
  const queue = useMemo(
    () => createCutQueue((args) => onViewport({ day, ...args }), setState),
    [day, team, onViewport],
  );
  useEffect(() => {
    function wake() {
      if (document.hidden) queue.stop();
      else bump((n) => n + 1);
    }
    document.addEventListener("visibilitychange", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      queue.stop();
    };
  }, [queue]);

  // Match the 64 px cut threshold in paintBooths. Use the printed page
  // scale, not the size of the reduced canvas in the thumbnail rail.
  const visible = useMemo(() => {
    if (
      disabled ||
      !onViewport ||
      !rect ||
      !detail ||
      paper ||
      !layers?.thumbnails ||
      floor !== 1
    )
      return "";
    const k = edge / Math.max(rect.w, rect.h);
    return visibleTables(floor, rect, day)
      .filter(
        (t) =>
          !t.cell.corporate &&
          (!islands || islands.codes.has(t.code)) &&
          Math.min(t.w, t.h) * k >= 64,
      )
      .map((t) => t.code)
      .sort()
      .join(",");
  }, [
    disabled,
    onViewport,
    rect,
    detail,
    paper,
    layers?.thumbnails,
    floor,
    day,
    edge,
    islands,
  ]);
  // Team pages can only display cuts attached to their own booth records.
  const membership =
    team && visible
      ? visible
          .split(",")
          .map((code) =>
            marked
              .get(code)
              ?.map((b) => b.id)
              .join("|"),
          )
          .join(",")
      : "";
  useEffect(() => {
    const force = manual.current;
    manual.current = false;
    const codes = visible
      ? visible.split(",").filter((code) => needsCut(marked.get(code), team))
      : [];
    if (!codes.length) {
      queue.update([]);
      return;
    }
    const distance = (code) => {
      const p = desks.get(code);
      return Math.hypot(p.x - rect.x - rect.w / 2, p.y - rect.y - rect.h / 2);
    };
    codes.sort((a, b) => distance(a) - distance(b));
    const timer = setTimeout(
      () => {
        if (!document.hidden) queue.update(codes, force, force);
      },
      force ? 0 : 100,
    );
    return () => clearTimeout(timer);
    // New images repaint the preview, but must not restart an active read.
  }, [visible, membership, team, queue, revision]);
  return {
    state,
    retry() {
      manual.current = true;
      bump((n) => n + 1);
    },
  };
}
