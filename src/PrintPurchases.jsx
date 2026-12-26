import React, { useLayoutEffect, useRef } from "react";
import { paintCards, placeCards } from "./purchaseLabels.js";
import { tr } from "./i18n.js";

const percent = (n) => 100 * n + "%";

// Coordinates refer to the fitted export image, including its label gutter.
export function PrintPurchases({
  layout,
  positions,
  onMove,
  onDragStart,
  disabled,
}) {
  const ref = useRef(null);
  const { w, h, cards, left, top, width, height } = layout;
  const placed = placeCards(cards, positions, w, h);
  useLayoutEffect(() => {
    const c = ref.current.getContext("2d");
    c.clearRect(0, 0, w, h);
    paintCards(c, placed);
  }, [placed, w, h]);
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
          onPointerDown={(e) => onDragStart(e, card)}
          onKeyDown={(e) => key(e, card)}
        />
      ))}
    </div>
  );
}
