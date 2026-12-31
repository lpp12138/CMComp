import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Move } from "lucide-react";
import { purchaseAnchors } from "./purchaseAnchors.js";
import { isPrintMark } from "./printMarks.js";
import { layoutCards, overflowStrip } from "./liveCardLayout.js";
import { logDetail } from "./detailLog.js";
import { tr } from "./i18n.js";
import "./live-purchases.css";

// CSS pixels throughout. Only marked desks and real controls reserve space.
// Unmarked table ink on the base map is deliberately available to labels.
function cardObstacles(port, tables, marked, camera, size) {
  const origin = port.getBoundingClientRect();
  const obstacles = [];
  for (const node of port.parentElement.querySelectorAll(
    ".cv-find,.atlas-menu,.cv-expand,.atlas-floors,.cv-controls,.cv-mini,.atlas-next,.atlas-captions,.atlas-point,.cv-pin,.walk-filter-toggle,.cv-info",
  )) {
    const r = node.getBoundingClientRect();
    if (r.width && r.height)
      obstacles.push({
        left: r.left - origin.left,
        top: r.top - origin.top,
        bw: r.width,
        bh: r.height,
        control: true,
      });
  }
  for (const p of tables) {
    if (!marked.get(p.code)?.some(isPrintMark)) continue;
    const bw = Math.max(6, p.w * camera.k);
    const bh = Math.max(6, p.h * camera.k);
    obstacles.push({
      left: (p.x - camera.x) * camera.k + (size.w - bw) / 2,
      top: (p.y - camera.y) * camera.k + (size.h - bh) / 2,
      bw,
      bh,
    });
  }
  return obstacles;
}

function measureCards(anchors, width, height, compact) {
  const ctx = document.createElement("canvas").getContext("2d");
  // Match the touch layout in live-purchases.css, including the handle
  // beside the title and the extra check before completed quantities.
  ctx.font = compact ? "600 11.5px system-ui,sans-serif" : "600 12px system-ui,sans-serif";
  const overhead = compact ? 20 : 34;
  const maxWidth = compact ? 154 : 232;
  const measure = (text) => Math.ceil(ctx.measureText(text).width);
  return anchors.map((a) => {
    const rows = a.items
      .map(({ label, quantity, purchased }) => ({
        label,
        done: purchased >= quantity,
        count: purchased ? purchased + "/" + quantity : "×" + quantity,
      }))
      .sort((a, b) => a.done - b.done);
    const done = rows.every((row) => row.done);
    const ideal = rows.reduce(
      (w, row) =>
        Math.max(
          w,
          measure(row.label) + measure(row.count) + (overhead + (row.done ? 14 : 0)),
        ),
      measure(a.title) + (compact ? 40 : 56),
    );
    const bw = Math.max(
      compact ? 76 : 100,
      Math.min(ideal, Math.max(110, Math.min(maxWidth, width * 0.51))),
    );
    // Leave room for longer product names and the check next to a completed count.
    const lines = compact ? rows.length : rows.reduce((n, row) => {
      const space = Math.max(
        16,
        bw - measure(row.count) - (overhead + (row.done ? 14 : 0)),
      );
      return n + Math.max(1, Math.ceil(measure(row.label) / space));
    }, 0);
    const contentHeight = compact ? 26 + lines * 14 : 36 + lines * 18;
    const bh = Math.min(
      contentHeight,
      Math.max(compact ? 40 : 54, Math.min(compact ? 138 : 198, Math.floor(height * 0.38))),
    );
    return { ...a, rows, done, bw, bh, contentHeight };
  });
}

function readOffsets(key) {
  try {
    return new Map(JSON.parse(localStorage.getItem(key)));
  } catch {
    return new Map();
  }
}

function arrange(cards, offsets, obstacles, width, height, dockHeight) {
  const latest = [...offsets.keys()].at(-1);
  const requested = cards.map((card) => {
    const delta = offsets.get(card.id);
    if (!Number.isFinite(delta?.x) || !Number.isFinite(delta?.y)) return card;
    return {
      ...card,
      dragging: card.id === latest,
      preferred: { left: card.x + delta.x, top: card.y + delta.y },
    };
  });
  const first = layoutCards(requested, obstacles, width, height);
  if (!first.overflow.length) return first;
  // A horizontally scrollable row keeps even unplaceable cards on the map.
  const dock = overflowStrip(obstacles, width, height, dockHeight + 6);
  const result = layoutCards(requested, [...obstacles, dock], width, height);
  return { ...result, dock };
}

// Wait for pan/zoom to settle before measuring controls. Data-only updates
// keep the existing buttons mounted, including a handle with pointer capture.
export default function LivePurchases({
  port, camera, size, tables, obstacleTables = tables, marked, layers, byId, paperBooths, ratio, ...actions
}) {
  const [scene, publish] = useState(null);
  const { x, y, k } = camera;
  const frame = [x, y, k, size.w, size.h].join(":");
  const moving = scene?.frame !== frame;
  useLayoutEffect(() => {
    function measure() {
      const camera = { x, y, k };
      const anchors = purchaseAnchors({
        camera, size, tables, marked, layers, byId, live: true,
        paper: paperBooths && { booths: paperBooths, ratio },
      });
      publish({
        frame, anchors, width: size.w, height: size.h,
        obstacles: anchors.length
          ? cardObstacles(port.current, obstacleTables, marked, camera, size)
          : [],
      });
    }
    if (!moving) {
      const id = requestAnimationFrame(measure);
      return () => cancelAnimationFrame(id);
    }
    const timer = setTimeout(measure, 90);
    return () => clearTimeout(timer);
  }, [port, frame, x, y, k, size, tables, obstacleTables, marked, layers, byId, paperBooths, ratio]);
  if (moving || !scene.anchors.length) return null;
  return <Cards scene={scene} {...actions} />;
}

// One timer for the overlay. Only scroll overflowing names and lists, never
// the horizontal dock itself. Native scrolling stays available in reduced motion.
function useCardScroll(root, compact, placed, overflow) {
  const pause = useRef(0);
  useLayoutEffect(() => {
    if (!compact) return;
    const el = root.current;
    const hold = () => { pause.current = Infinity; };
    const resume = () => { pause.current = performance.now() + 1500; };
    const release = (event) => {
      // Native panning cancels the pointer before the finger actually lifts.
      if (event.type === "pointercancel" && event.pointerType === "touch") return;
      if (event.touches?.length) return;
      if (pause.current === Infinity) resume();
    };
    el.addEventListener("pointerdown", hold, true);
    el.addEventListener("wheel", resume, { passive: true });
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("touchend", release, true);
    window.addEventListener("touchcancel", release, true);
    return () => {
      el.removeEventListener("pointerdown", hold, true);
      el.removeEventListener("wheel", resume);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("touchend", release, true);
      window.removeEventListener("touchcancel", release, true);
    };
  }, [compact, root]);

  useLayoutEffect(() => {
    if (!compact) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const tracks = [];
    const start = performance.now() + 1000;
    for (const el of root.current.querySelectorAll(".atlas-purchase .live-rows, .atlas-purchase .live-row > span")) {
      const x = !el.classList.contains("live-rows");
      const end = x ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
      if (x) el.toggleAttribute("data-scroll", end > 0);
      if (end <= 0) continue;
      const key = x ? "scrollLeft" : "scrollTop";
      tracks.push({ el, key, end, step: x ? 2 : 1, last: el[key], wait: start });
    }
    if (!tracks.length) return;
    const timer = setInterval(() => {
      const now = performance.now();
      if (document.hidden || motion.matches || now < pause.current) return;
      for (const track of tracks) {
        const { el, key, end, step } = track;
        // A manual swipe or inertial scrolling takes priority.
        if (el[key] !== track.last) {
          track.last = el[key];
          track.wait = now + 1500;
        }
        if (now < track.wait) continue;
        el[key] = Math.max(0, Math.min(end, track.last + step));
        track.last = el[key];
        if (track.last <= 0 || track.last >= end) {
          track.step = -step;
          track.wait = now + 1200;
        }
      }
    }, 80);
    return () => clearInterval(timer);
  }, [compact, root, placed, overflow]);
}

function Cards({ scene, storageKey, open, day, team }) {
  const { anchors, obstacles, width, height } = scene;
  const [offsets, setOffsets] = useState(() => readOffsets(storageKey));
  const [drag, setDrag] = useState(null);
  const start = useRef(null);
  const compact = window.matchMedia("(pointer: coarse)").matches;
  const dockHeight = compact ? 54 : 76;
  const cards = useMemo(
    () => measureCards(anchors, width, height, compact),
    [anchors, width, height, compact],
  );
  const { placed, overflow, dock } = useMemo(
    () => arrange(cards, offsets, obstacles, width, height, dockHeight),
    [cards, offsets, obstacles, width, height, dockHeight],
  );
  const root = useRef(null);
  useCardScroll(root, compact, placed, overflow);
  function commit(card, left, top) {
    const next = new Map(offsets);
    next.delete(card.id);
    next.set(card.id, { x: left - card.x, y: top - card.y });
    if (next.size > 500) next.delete(next.keys().next().value);
    setOffsets(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...next]));
    } catch {}
    logDetail("map.drag", {
      ref: card.id,
      day,
      mode: team ? "team" : "personal",
    });
  }
  function move(e) {
    const s = start.current;
    if (!s || s.pointer !== e.pointerId) return;
    const left = Math.min(
      width - s.card.bw,
      Math.max(0, s.left + e.clientX - s.x),
    );
    const top = Math.min(
      height - s.card.bh,
      Math.max(0, s.top + e.clientY - s.y),
    );
    return { ...s.card, left, top };
  }
  function cancel() {
    start.current = null;
    setDrag(null);
  }
  function renderCard(card, inDock = false, ghost = false) {
    const { id, title, left, top, bw, bh, rows, done } = card;
    const scroll = card.contentHeight > (inDock ? dockHeight : bh);
    return (
      <div
        key={id}
        className="live-order"
        data-done={done || undefined}
        aria-hidden={ghost || undefined}
        style={{
          left,
          top,
          width: bw,
          height: inDock ? dockHeight : bh,
          "--order-color": done ? "#65a58f" : card.color,
          opacity: !ghost && drag?.id === id ? 0 : undefined,
        }}
      >
        <button
          type="button"
          className={ghost ? "drag-copy" : "atlas-purchase"}
          tabIndex={ghost ? -1 : 0}
          aria-label={tr("购买列表") + " · " + title}
          aria-description={rows
            .map((row) => row.label + " " + row.count)
            .join("\n")}
          onClick={(e) => {
            if (!e.detail || inDock || e.target.closest("[data-scroll]"))
              open(id);
          }}
        >
          <strong>
            {done && "✓ "}
            {title}
          </strong>
          <span
            className="live-rows"
            data-scroll={scroll || undefined}
            onPointerDown={(e) => {
              if (scroll || e.target.closest("[data-scroll]")) e.stopPropagation();
            }}
          >
            {rows.map((row, i) => (
              <span
                key={i}
                className="live-row"
                data-done={row.done || undefined}
              >
                <span>{row.label}</span>
                <b>
                  {row.done && "✓ "}
                  {row.count}
                </b>
              </span>
            ))}
          </span>
        </button>
        {ghost ? (
          <span className="live-move">
            <Move size={15} />
          </span>
        ) : (
          <button
            type="button"
            className="live-move"
            title={tr("拖动购买标注调整位置。")}
            aria-label={tr("拖动购买标注调整位置。") + " " + title}
            aria-description={tr("方向键移动标注，按住 Shift 加速")}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (e.button !== 0 || start.current) return;
              e.preventDefault();
              const origin = e.currentTarget
                .closest(".cm-venue")
                .getBoundingClientRect();
              const box = e.currentTarget.parentElement.getBoundingClientRect();
              start.current = {
                pointer: e.pointerId,
                x: e.clientX,
                y: e.clientY,
                left: box.left - origin.left,
                top: box.top - origin.top,
                card,
              };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const p = move(e);
              if (p) setDrag(p);
            }}
            onPointerUp={(e) => {
              const p = move(e);
              if (!p) return;
              if (
                Math.hypot(
                  e.clientX - start.current.x,
                  e.clientY - start.current.y,
                ) > 3
              )
                commit(card, p.left, p.top);
              cancel();
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onKeyDown={(e) => {
              const dir = {
                ArrowUp: [0, -1],
                ArrowDown: [0, 1],
                ArrowLeft: [-1, 0],
                ArrowRight: [1, 0],
              }[e.key];
              if (!dir) return;
              e.preventDefault();
              const step = e.shiftKey ? 32 : 8;
              commit(
                card,
                (left ?? card.x) + dir[0] * step,
                (top ?? card.y) + dir[1] * step,
              );
            }}
          >
            <Move size={15} strokeWidth={2.5} />
          </button>
        )}
      </div>
    );
  }
  return (
    <div ref={root} className="live-orders" data-compact={compact || undefined}>
      <svg width={width} height={height} aria-hidden="true">
        {placed.map((card) =>
          drag?.id === card.id ? null : (
            <g key={card.id} opacity={card.done ? 0.55 : 1}>
              {[4, 2].map((weight) => (
                <polyline
                  key={weight}
                  points={card.line.map((p) => p.x + "," + p.y).join(" ")}
                  strokeWidth={weight}
                  stroke={weight === 4 ? "white" : card.color}
                  fill="none"
                />
              ))}
            </g>
          ),
        )}
      </svg>
      {placed.map((card) => renderCard(card))}
      {overflow.length > 0 && (
        <div
          className="live-dock"
          role="group"
          aria-label={tr("购买清单") + " · " + overflow.length}
          style={{ top: dock.top }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {overflow.map((card) => renderCard(card, true))}
        </div>
      )}
      {drag && <div className="live-drag">{renderCard(drag, false, true)}</div>}
    </div>
  );
}
