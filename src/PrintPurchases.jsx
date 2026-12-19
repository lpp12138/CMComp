import React, { useLayoutEffect, useRef, useState } from "react";
import { paintCards, placeCards } from "./purchaseLabels.js";
import { tr } from "./i18n.js";

const percent = (n) => 100 * n + "%";

// Coordinates refer to the fitted export image, including its label gutter.
export function PrintPurchases({ layout, positions, onMove, disabled }) {
  const ref = useRef(null),
    drag = useRef(null);
  const [pending, setPending] = useState(null);
  const { w, h, cards, left, top, width, height } = layout;
  const placed = placeCards(cards, pending || positions, w, h);
  useLayoutEffect(() => {
    const c = ref.current.getContext("2d");
    c.clearRect(0, 0, w, h);
    paintCards(c, placed);
  }, [placed, w, h]);
  function down(e, card) {
    if (e.button !== 0 || drag.current) return;
    const box = e.currentTarget.parentElement.getBoundingClientRect();
    drag.current = {
      id: card.id,
      pointer: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      box,
      x: (card.left + card.bw / 2) / w,
      y: (card.top + card.bh / 2) / h,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const dx = e.clientX - d.startX,
      dy = e.clientY - d.startY;
    if (!d.next && Math.hypot(dx, dy) < 2) return;
    d.next = {
      ...positions,
      [d.id]: { x: d.x + dx / d.box.width, y: d.y + dy / d.box.height },
    };
    setPending(d.next);
  }
  function finish(e) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    setPending(null);
    if (e.type === "pointerup" && d.next && !disabled) onMove(d.next);
  }
  function key(e, card) {
    const dir = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    const step = e.shiftKey ? 0.05 : 0.005;
    onMove({
      ...positions,
      [card.id]: {
        x: (card.left + card.bw / 2) / w + dir[0] * step,
        y: (card.top + card.bh / 2) / h + dir[1] * step,
      },
    });
  }
  return (
    <div
      className="print-purchases"
      style={{
        left: percent(left),
        top: percent(top),
        width: percent(width),
        height: percent(height),
      }}
    >
      <canvas ref={ref} width={w} height={h} />
      {placed.map((card) => (
        <button
          type="button"
          key={card.id}
          disabled={disabled}
          aria-label={tr("移动购买标注") + " " + card.title}
          title={[card.title, ...card.text].join("\n")}
          style={{
            left: percent(card.left / w),
            top: percent(card.top / h),
            width: percent(card.bw / w),
            height: percent(card.bh / h),
          }}
          onPointerDown={(e) => down(e, card)}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
          onKeyDown={(e) => key(e, card)}
        />
      ))}
    </div>
  );
}
