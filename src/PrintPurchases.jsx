import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { paintCards, placeCards } from "./purchaseLabels.js";
import { tr } from "./i18n.js";
import "./print-purchases.css";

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
  const placed = useMemo(
    () => placeCards(cards, positions, w, h),
    [cards, positions, w, h],
  );
  const [hovered, setHovered] = useState(null);
  const [focused, setFocused] = useState(null);
  const detail =
    !disabled && placed.find((card) => card.id === (hovered ?? focused));
  const hint = tr("方向键移动标注，按住 Shift 加速");
  useLayoutEffect(() => {
    const c = ref.current.getContext("2d");
    c.clearRect(0, 0, w, h);
    paintCards(c, placed);
  }, [placed, w, h]);
  function key(e, card) {
    if (e.key === "Escape" && detail) {
      e.stopPropagation();
      setHovered(null);
      setFocused(null);
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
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
          aria-description={[...card.text, hint].join("\n")}
          onFocus={() => setFocused(card.id)}
          onBlur={() => setFocused(null)}
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") setHovered(card.id);
          }}
          onPointerLeave={() => setHovered(null)}
          style={{
            left: percent(card.left / w),
            top: percent(card.top / h),
            width: percent(card.bw / w),
            height: percent(card.bh / h),
          }}
          onPointerDown={(e) => {
            if (e.pointerType === "touch")
              e.currentTarget.focus({ preventScroll: true });
            onDragStart(e, card);
          }}
          onClick={() => setFocused(card.id)}
          onKeyDown={(e) => key(e, card)}
        />
      ))}
      {detail && (
        <div
          className="print-purchase-detail"
          aria-hidden="true"
          style={
            detail.top + detail.bh / 2 < h / 2 ? { bottom: 0 } : { top: 0 }
          }
        >
          <strong style={{ borderColor: detail.color }}>{detail.title}</strong>
          <span>{detail.text.join("\n")}</span>
          <small>{hint}</small>
        </div>
      )}
    </div>
  );
}
