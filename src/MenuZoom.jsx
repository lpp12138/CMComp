import { neighbor } from "./menuQueue.js";
import { flushSync } from "react-dom";
import { tr } from "./i18n.js";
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

// object-fit: contain leaves margins inside the image element. Hit-test
// the painted rectangle, even when the pane is zoomed and scrolled.
function outsidePhoto(pane, e) {
  const img = pane.querySelector("img");
  if (!img?.naturalWidth) return true;
  const box = img.getBoundingClientRect();
  const fit = Math.min(
    box.width / img.naturalWidth,
    box.height / img.naturalHeight,
  );
  return (
    Math.abs(2 * (e.clientX - box.left) - box.width) > fit * img.naturalWidth ||
    Math.abs(2 * (e.clientY - box.top) - box.height) > fit * img.naturalHeight
  );
}

export function MenuZoom({
  stories,
  index,
  move,
  close,
  onAdd,
  label = "品书原图",
}) {
  const dialog = useRef(null),
    pane = useRef(null),
    fingers = useRef(new Map()),
    tap = useRef(null),
    level = useRef(1);
  const [scale, zoom] = useState(1);
  const b = stories[index];
  const menu = useMenuImage(b.cut ? undefined : b.imageUrl);
  const poster = b.cut ? b.imageUrl : menu;
  const [failed, fail] = useState(null);
  const generic = label !== "品书原图";
  const prev = neighbor(stories, index, -1, generic),
    after = neighbor(stories, index, 1, generic);
  function change(value, x, y, dx = 0, dy = 0) {
    if (!b.imageUrl) return;
    const el = pane.current;
    const rect = el.getBoundingClientRect();
    x = x == null ? el.clientWidth / 2 : x - rect.left;
    y = y == null ? el.clientHeight / 2 : y - rect.top;
    const ratio = Math.max(1, Math.min(7, value)) / level.current;
    const left = (el.scrollLeft + x) * ratio - x - dx,
      top = (el.scrollTop + y) * ratio - y - dy;
    level.current *= ratio;
    flushSync(() => zoom(level.current));
    el.scrollTo({ left, top, behavior: "instant" });
  }
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    // The first enabled arrow can become disabled on the very next key.
    // Keep keyboard navigation on the dialog across both ends of the gallery.
    el.focus({ preventScroll: true });
    return () => el.close();
  }, []);
  useEffect(() => {
    tap.current = null;
    fingers.current.clear();
    if (generic) {
      level.current = 1;
      zoom(1);
    }
    pane.current.scrollTo(0, 0);
  }, [b.id, b.imageUrl, generic]);
  useEffect(() => {
    const el = pane.current;
    function wheel(e) {
      e.preventDefault();
      change(level.current * Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY);
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [b.imageUrl]);
  function onBackground(e) {
    if (e.target.closest("a")) return false;
    return pane.current.contains(e.target)
      ? outsidePhoto(pane.current, e)
      : e.target === dialog.current ||
          e.target.matches(".mr-zoom-bar, .mr-zoom-footer");
  }
  function drag(e) {
    const points = fingers.current,
      old = points.get(e.pointerId);
    if (!old) return;
    const start = tap.current;
    if (start && Math.hypot(start.x - e.clientX, start.y - e.clientY) > 6)
      tap.current = null;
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
        (old.clientX + second.clientX) / 2,
        (old.clientY + second.clientY) / 2,
        (e.clientX - old.clientX) / 2,
        (e.clientY - old.clientY) / 2,
      );
  }
  return (
    <dialog
      className="mr-zoom"
      ref={dialog}
      aria-label={tr(label)}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onPointerDownCapture={(e) => {
        tap.current =
          e.button === 0 &&
          e.isPrimary &&
          !fingers.current.size &&
          onBackground(e)
            ? { x: e.clientX, y: e.clientY }
            : null;
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerCancel={() => {
        tap.current = null;
      }}
      onClick={(e) => {
        e.stopPropagation();
        const start = tap.current;
        tap.current = null;
        if (
          start &&
          Math.hypot(start.x - e.clientX, start.y - e.clientY) <= 6 &&
          onBackground(e)
        )
          close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
        if (["ArrowRight", "ArrowLeft", "+", "=", "-", "0"].includes(e.key))
          e.preventDefault();
        if (e.key === "+" || e.key === "=") change(level.current * 1.5);
        if (e.key === "-") change(level.current / 1.5);
        if (e.key === "0") change(1);
        if (e.key === "ArrowRight" || e.key === "ArrowLeft")
          e.currentTarget.focus({ preventScroll: true });
        if (e.key === "ArrowRight" && after != null) move(after);
        if (e.key === "ArrowLeft" && prev != null) move(prev);
      }}
    >
      <div className="mr-zoom-bar">
        <button
          type="button"
          aria-label={tr(generic ? "上一张图片" : "上一张品书")}
          disabled={prev == null}
          onClick={() => move(prev)}
        >
          <ChevronLeft />
        </button>
        <strong>{b.name}</strong>
        <button
          type="button"
          aria-label={tr(generic ? "下一张图片" : "下一张品书")}
          disabled={after == null}
          onClick={() => move(after)}
        >
          <ChevronRight />
        </button>
        <button
          type="button"
          disabled={!b.imageUrl}
          aria-label="缩小"
          onClick={() => change(scale / 1.5)}
        >
          <Minus />
        </button>
        <button
          type="button"
          disabled={!b.imageUrl}
          aria-label="适合窗口"
          onClick={() => change(1)}
        >
          <Maximize2 />
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          disabled={!b.imageUrl}
          aria-label="放大"
          onClick={() => change(scale * 1.5)}
        >
          <Plus />
        </button>
        <button
          type="button"
          aria-label={tr(generic ? "关闭图片预览" : "关闭品书原图")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div
        className="mr-zoom-pane"
        ref={pane}
        onDoubleClick={(e) => change(scale > 1 ? 1 : 2.5, e.clientX, e.clientY)}
        onPointerDown={(e) => {
          if (!b.imageUrl || e.button !== 0) return;
          const el = pane.current;
          const box = el.getBoundingClientRect();
          if (
            e.clientX - box.left >= el.clientWidth ||
            e.clientY - box.top >= el.clientHeight
          ) {
            tap.current = null;
            return;
          }
          el.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, e);
        }}
        onPointerMove={drag}
        onLostPointerCapture={(e) => fingers.current.delete(e.pointerId)}
      >
        {!b.imageUrl ? (
          <div className="mr-zoom-error">
            <a
              href={b.menuUrl}
              target="_blank"
              rel="noreferrer"
              style={{ color: "inherit", display: "inline-block", padding: "1rem" }}
            >
              {tr("品书原帖")} ↗
            </a>
          </div>
        ) : failed && failed === poster ? (
          <div className="mr-zoom-error" role="status">
            {tr("图片无法加载")}
          </div>
        ) : (
          <img
            src={poster}
            onError={() => fail(poster)}
            alt={b.name}
            referrerPolicy="no-referrer"
            draggable="false"
            style={{ width: scale * 100 + "%", height: scale * 100 + "%" }}
          />
        )}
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
