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

function measureCards(anchors, width, height) {
  const ctx = document.createElement("canvas").getContext("2d");
  ctx.font = "600 12px system-ui,sans-serif";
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
          measure(row.label) + measure(row.count) + (row.done ? 48 : 34),
        ),
      measure(a.title) + 56,
    );
    const bw = Math.max(
      100,
      Math.min(ideal, Math.max(110, Math.min(232, width * 0.51))),
    );
    // Leave room for longer product names and the check next to a completed count.
    const lines = rows.reduce((n, row) => {
      const space = Math.max(
        16,
        bw - measure(row.count) - (row.done ? 48 : 34),
      );
      return n + Math.max(1, Math.ceil(measure(row.label) / space));
    }, 0);
    const contentHeight = 36 + lines * 18;
    const bh = Math.min(
      contentHeight,
      Math.max(54, Math.min(198, Math.floor(height * 0.38))),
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

function arrange(cards, offsets, obstacles, width, height) {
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
  const dock = overflowStrip(obstacles, width, height);
  const result = layoutCards(requested, [...obstacles, dock], width, height);
  return { ...result, dock };
}

// Wait for pan/zoom to settle before measuring controls. Data-only updates
// keep the existing buttons mounted, including a handle with pointer capture.
export default function LivePurchases({
  port, camera, size, tables, marked, layers, byId, paperBooths, ratio, ...actions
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
          ? cardObstacles(port.current, tables, marked, camera, size)
          : [],
      });
    }
    if (!moving) {
      const id = requestAnimationFrame(measure);
      return () => cancelAnimationFrame(id);
    }
    const timer = setTimeout(measure, 90);
    return () => clearTimeout(timer);
  }, [port, frame, x, y, k, size, tables, marked, layers, byId, paperBooths, ratio]);
  if (moving || !scene.anchors.length) return null;
  return <Cards scene={scene} {...actions} />;
}

function Cards({ scene, storageKey, open, day, team }) {
  const { anchors, obstacles, width, height } = scene;
  const [offsets, setOffsets] = useState(() => readOffsets(storageKey));
  const [drag, setDrag] = useState(null);
  const start = useRef(null);
  const cards = useMemo(
    () => measureCards(anchors, width, height),
    [anchors, width, height],
  );
  const { placed, overflow, dock } = useMemo(
    () => arrange(cards, offsets, obstacles, width, height),
    [cards, offsets, obstacles, width, height],
  );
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
    const scroll = card.contentHeight > (inDock ? 76 : bh);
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
          height: inDock ? 76 : bh,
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
            onPointerDown={scroll ? (e) => e.stopPropagation() : undefined}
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
    <div className="live-orders">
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
