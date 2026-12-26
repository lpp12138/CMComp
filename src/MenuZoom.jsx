import { neighbor } from "./menuQueue.js";
import { flushSync } from "react-dom";
import { tr } from "./i18n.js";
import { useMenuImage } from "./menuCache.js";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  onImageLoad,
  label = "品书原图",
}) {
  const dialog = useRef(null),
    pane = useRef(null),
    fingers = useRef(new Map()),
    tap = useRef(null),
    pending = useRef(null),
    level = useRef(1);
  const [scale, zoom] = useState(1);
  const b = stories[index];
  const poster = useMenuImage(b.imageUrl, undefined, !b.cut);
  const [failed, fail] = useState(null);
  const generic = label !== "品书原图";
  const prev = neighbor(stories, index, -1, generic),
    after = neighbor(stories, index, 1, generic);
  function change(value, x, y, dx = 0, dy = 0) {
    if (!b.imageUrl) return;
    if (!pending.current) {
      const el = pane.current;
      const view = {
        rect: el.getBoundingClientRect(),
        width: el.clientWidth,
        height: el.clientHeight,
        left: el.scrollLeft,
        top: el.scrollTop,
        initial: level.current,
      };
      pending.current = view;
      view.frame = requestAnimationFrame(() => {
        pending.current = null;
        if (view.initial !== level.current)
          flushSync(() => zoom(level.current));
        el.scrollTo({ left: view.left, top: view.top, behavior: "instant" });
      });
    }
    // Compose each gesture at its own anchor before rounding to device pixels.
    const view = pending.current;
    x = x == null ? view.width / 2 : x - view.rect.left;
    y = y == null ? view.height / 2 : y - view.rect.top;
    const next = Math.max(1, Math.min(7, value));
    const ratio = next / level.current;
    const offset = (start, anchor, delta, size) =>
      Math.max(
        0,
        Math.min(size * (next - 1), (start + anchor) * ratio - anchor - delta),
      );
    view.left = offset(view.left, x, dx, view.width);
    view.top = offset(view.top, y, dy, view.height);
    level.current = next;
  }
  function navigate(next) {
    // A navigation button loses focus when it becomes disabled at either end.
    dialog.current.focus({ preventScroll: true });
    if (next != null) move(next);
  }
  useLayoutEffect(() => {
    const el = dialog.current;
    el.showModal();
    el.focus({ preventScroll: true });
    // Close before DOM removal so the browser can restore the opener's focus.
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    tap.current = null;
    fingers.current.clear();
    // A user can request zoom and advance before the next animation frame.
    // Preserve that scale across menus, but never carry over the pan offset.
    if (generic) level.current = 1;
    zoom(level.current);
    pane.current.scrollTo(0, 0);
    return () => {
      if (!pending.current) return;
      cancelAnimationFrame(pending.current.frame);
      pending.current = null;
    };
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
    if (e.target.closest("a, button")) return false;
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
      change(
        level.current,
        null,
        null,
        e.clientX - old.clientX,
        e.clientY - old.clientY,
      );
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
        if (e.key === "ArrowRight") navigate(after);
        if (e.key === "ArrowLeft") navigate(prev);
      }}
    >
      <div className="mr-zoom-bar">
        <button
          type="button"
          aria-label={tr(generic ? "上一张图片" : "上一张品书")}
          disabled={prev == null}
          onClick={() => navigate(prev)}
        >
          <ChevronLeft />
        </button>
        <strong>{b.name}</strong>
        <button
          type="button"
          aria-label={tr(generic ? "下一张图片" : "下一张品书")}
          disabled={after == null}
          onClick={() => navigate(after)}
        >
          <ChevronRight />
        </button>
        <button
          type="button"
          disabled={!b.imageUrl}
          aria-label="缩小"
          onClick={() => change(level.current / 1.5)}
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
          onClick={() => change(level.current * 1.5)}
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
        onDoubleClick={(e) =>
          change(level.current > 1 ? 1 : 2.5, e.clientX, e.clientY)
        }
        onPointerDown={(e) => {
          if (fingers.current.size >= 2) return;
          if (!b.imageUrl || e.button !== 0 || e.target.closest("button"))
            return;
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
              style={{
                color: "inherit",
                display: "inline-block",
                padding: "1rem",
              }}
            >
              {tr("品书原帖")} ↗
            </a>
          </div>
        ) : failed && failed === poster ? (
          <div className="mr-zoom-error" role="status">
            {tr("图片无法加载")}{" "}
            <button type="button" onClick={() => fail(null)}>
              {tr("重试")}
            </button>
          </div>
        ) : (
          <img
            key={b.id}
            src={poster}
            onLoad={() => onImageLoad?.(b)}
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
