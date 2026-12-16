import { useMenuImage } from "./menuCache.js";
import React, { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  X,
  Maximize2,
} from "lucide-react";

export function MenuZoom({ stories, index, move, close, onAdd }) {
  const dialog = useRef(null),
    pane = useRef(null),
    fingers = useRef(new Map()),
    level = useRef(1);
  const [scale, zoom] = useState(1);
  const b = stories[index];
  const poster = useMenuImage(b.imageUrl);
  const next = (direction) => {
    for (let i = index + direction; stories[i]; i += direction)
      if (stories[i].imageUrl) return i;
  };
  const prev = next(-1),
    after = next(1);
  function change(value, x, y) {
    const el = pane.current;
    const rect = el.getBoundingClientRect();
    x = x == null ? el.clientWidth / 2 : x - rect.left;
    y = y == null ? el.clientHeight / 2 : y - rect.top;
    const ratio = Math.max(1, Math.min(7, value)) / level.current;
    const left = (el.scrollLeft + x) * ratio - x,
      top = (el.scrollTop + y) * ratio - y;
    level.current *= ratio;
    zoom(level.current);
    requestAnimationFrame(() =>
      el.scrollTo({ left, top, behavior: "instant" }),
    );
  }
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    fingers.current.clear();
    level.current = 1;
    zoom(1);
    pane.current.scrollTo(0, 0);
  }, [b.id]);
  useEffect(() => {
    const el = pane.current;
    function wheel(e) {
      e.preventDefault();
      change(level.current * Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY);
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  function drag(e) {
    const points = fingers.current,
      old = points.get(e.pointerId);
    if (!old) return;
    points.set(e.pointerId, e);
    if (points.size === 1) {
      pane.current.scrollBy(old.clientX - e.clientX, old.clientY - e.clientY);
      return;
    }
    const second = [...points.values()].find(
      (p) => p.pointerId !== e.pointerId,
    );
    const distance = (p) =>
      Math.hypot(p.clientX - second.clientX, p.clientY - second.clientY);
    if (distance(old) > 0)
      change(
        (level.current * distance(e)) / distance(old),
        (e.clientX + second.clientX) / 2,
        (e.clientY + second.clientY) / 2,
      );
  }
  return (
    <dialog
      className="mr-zoom"
      ref={dialog}
      aria-label="品书原图"
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && after != null) move(after);
        if (e.key === "ArrowLeft" && prev != null) move(prev);
      }}
    >
      <div className="mr-zoom-bar">
        <button
          type="button"
          aria-label="上一张品书"
          disabled={prev == null}
          onClick={() => move(prev)}
        >
          <ChevronLeft />
        </button>
        <strong>{b.name}</strong>
        <button
          type="button"
          aria-label="下一张品书"
          disabled={after == null}
          onClick={() => move(after)}
        >
          <ChevronRight />
        </button>
        <button
          type="button"
          aria-label="缩小"
          onClick={() => change(scale / 1.5)}
        >
          <Minus />
        </button>
        <button type="button" aria-label="适合窗口" onClick={() => change(1)}>
          <Maximize2 />
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          aria-label="放大"
          onClick={() => change(scale * 1.5)}
        >
          <Plus />
        </button>
        <button type="button" aria-label="关闭品书原图" onClick={close}>
          <X />
        </button>
      </div>
      <div
        className="mr-zoom-pane"
        ref={pane}
        onDoubleClick={(e) => change(scale > 1 ? 1 : 2.5, e.clientX, e.clientY)}
        onPointerDown={(e) => {
          pane.current.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, e);
        }}
        onPointerMove={drag}
        onLostPointerCapture={(e) => fingers.current.delete(e.pointerId)}
      >
        <img
          src={poster}
          alt={b.name}
          referrerPolicy="no-referrer"
          draggable="false"
          style={{ width: scale * 100 + "%", height: scale * 100 + "%" }}
        />
      </div>
      <div className="mr-zoom-footer">
        <span>
          {b.hall} {b.space}
        </span>
        {onAdd && (
          <button type="button" className="primary" onClick={() => onAdd(b)}>
            <Plus /> 添加物品
          </button>
        )}
      </div>
    </dialog>
  );
}
