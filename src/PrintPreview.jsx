import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import { draw } from "./draw.js";
import { exportFrame, renderMap } from "./mapExport.js";
import { visibleTables } from "./venueData.js";
import { tr } from "./i18n.js";
import "./print-preview.css";

function gesture(points, surface) {
  const [a, b = a] = points.values();
  const { left, top, width, height } = surface.getBoundingClientRect();
  return {
    x: ((a.x + b.x) / 2 - left) / width,
    y: ((a.y + b.y) / 2 - top) / height,
    span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

function draft(canvas, options, rect, edge) {
  const { paper, detail, floor, day, islands } = options;
  const { camera, size } = exportFrame(rect, floor, edge);
  if (paper) {
    canvas.width = size.w;
    canvas.height = size.h;
    if (paper.image.naturalWidth)
      canvas
        .getContext("2d")
        .drawImage(
          paper.image,
          -rect.x * camera.k,
          -rect.y * camera.k,
          100 * camera.k,
          (100 * camera.k) / paper.ratio,
        );
    return;
  }
  const tables = detail
    ? visibleTables(floor, rect, day).filter(
        (t) => !islands || islands.codes.has(t.code),
      )
    : [];
  draw(canvas, {
    ...options,
    camera,
    size,
    tables,
    boxes: islands?.boxes,
    pixelRatio: 1,
  });
}

export function PrintPreview({
  options,
  rect,
  onChange,
  onReset,
  disabled,
  grid: { cols, rows },
  startPage = 1,
}) {
  const surface = useRef(null),
    canvas = useRef(null),
    pointers = useRef(new Map());
  const current = useRef(rect);
  const [notice, setNotice] = useState("");
  const [edge, setEdge] = useState(0);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(
      ([
        {
          contentRect: { width, height },
        },
      ]) => {
        setEdge(
          Math.min(
            2048,
            Math.ceil(
              Math.max(width, height) * Math.max(1.5, window.devicePixelRatio),
            ),
          ),
        );
      },
    );
    observer.observe(surface.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    current.current = rect;
    if (!edge || !options) return;
    let stale = false;
    const target = canvas.current;
    const frame = requestAnimationFrame(() => {
      if (!stale) draft(target, options, rect, Math.min(edge, 1250));
    });
    // Repaint the base instantly while moving. Resolve images, labels and
    // per-page layout only after movement stops. No download is encoded here.
    async function refine() {
      const width = rect.w / cols,
        height = rect.h / rows;
      const resolution = options.edge || 2048;
      const { size } = exportFrame(rect, options.floor, edge);
      const buffer = document.createElement("canvas");
      buffer.width = size.w;
      buffer.height = size.h;
      const c = buffer.getContext("2d");
      const w = size.w / cols,
        h = size.h / rows;
      let omitted = 0,
        missing = 0;
      for (let i = 0; i < cols * rows; i++) {
        if (i) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          if (stale) return;
        }
        const x = i % cols,
          y = Math.floor(i / cols);
        const page = {
          ...rect,
          x: rect.x + x * width,
          y: rect.y + y * height,
          w: width,
          h: height,
        };
        const image = await renderMap(options, page, resolution, {
          preview: true,
        });
        if (stale) {
          image.canvas.width = 0;
          return;
        }
        const scale = Math.min(w / image.w, h / image.h);
        const dw = image.w * scale,
          dh = image.h * scale;
        c.drawImage(
          image.canvas,
          w * x + (w - dw) / 2,
          h * y + (h - dh) / 2,
          dw,
          dh,
        );
        image.canvas.width = 0;
        omitted += image.omitted || 0;
        missing += image.missing || 0;
      }
      cancelAnimationFrame(frame);
      target.width = size.w;
      target.height = size.h;
      target.getContext("2d").drawImage(buffer, 0, 0);
      buffer.width = 0;
      setNotice(
        omitted
          ? omitted + " " + tr("处标注空间不足，请查看购买列表。")
          : missing
            ? tr("部分图片无法载入，已保留摊位信息。")
            : "",
      );
    }
    const timer = setTimeout(
      () =>
        refine().catch((error) => {
          if (!stale) {
            console.error(error);
            setNotice(tr("生成失败，请尝试较小尺寸或关闭缩略图。"));
          }
        }),
      125,
    );
    return () => {
      stale = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [edge, rect, options, cols, rows]);

  function change(factor, from = { x: 0.5, y: 0.5 }, to = from) {
    if (disabled) return;
    const r = current.current;
    const span = Math.max(r.w, r.h);
    const ratio =
      Math.max(0.5, Math.min(options.paper ? 400 : 2200, span / factor)) / span;
    const next = {
      ...r,
      x: r.x + (from.x - to.x * ratio) * r.w,
      y: r.y + (from.y - to.y * ratio) * r.h,
      w: r.w * ratio,
      h: r.h * ratio,
    };
    current.current = next;
    onChange(next);
  }
  useEffect(() => {
    const node = surface.current;
    function wheel(e) {
      if (disabled) return;
      e.preventDefault();
      const { left, top, width, height } = node.getBoundingClientRect();
      change(
        Math.exp(
          -Math.max(-200, Math.min(200, e.deltaY * (e.deltaMode ? 18 : 1))) *
            0.0025,
        ),
        { x: (e.clientX - left) / width, y: (e.clientY - top) / height },
      );
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [disabled, onChange, options]);
  function down(e) {
    if (disabled || e.button !== 0) return;
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function move(e) {
    const tracked = pointers.current;
    if (!tracked.has(e.pointerId)) return;
    const before = gesture(tracked, e.currentTarget);
    tracked.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = gesture(tracked, e.currentTarget);
    change(after.span / before.span, before, after);
  }
  const up = (e) => pointers.current.delete(e.pointerId);
  function key(e) {
    if (disabled || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.shiftKey ? 0.25 : 0.08;
    const dir = {
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
    }[e.key];
    if (dir) change(1, { x: dir[0], y: dir[1] }, { x: 0, y: 0 });
    else if (e.key === "+" || e.key === "=") change(1.5);
    else if (e.key === "-") change(1 / 1.5);
    else if (e.key === "0" || e.key === "Home") onReset();
    else return;
    e.preventDefault();
  }
  return (
    <div className="print-preview">
      <div
        className="print-surface"
        ref={surface}
        style={{ "--aspect": rect.w / rect.h }}
        role="region"
        aria-label={tr("地图预览")}
        aria-description={tr("方向键移动地图，按住 Shift 加速")}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onLostPointerCapture={up}
        onDoubleClick={(e) => {
          const box = surface.current.getBoundingClientRect();
          change(2, {
            x: (e.clientX - box.left) / box.width,
            y: (e.clientY - box.top) / box.height,
          });
        }}
        onKeyDown={key}
      >
        <canvas ref={canvas} />
        {rows * cols > 1 && (
          <div
            className="print-cuts"
            style={{
              gridTemplateColumns: "repeat(" + cols + ",1fr)",
              gridTemplateRows: "repeat(" + rows + ",1fr)",
            }}
          >
            {Array.from({ length: rows * cols }, (_, i) => (
              <div key={i}>
                <span>{i + startPage}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="print-zoom">
        <button
          type="button"
          aria-label={tr("缩小")}
          title={tr("缩小")}
          disabled={disabled}
          onClick={() => change(1 / 1.5)}
        >
          <Minus size={17} />
        </button>
        <button
          type="button"
          aria-label={tr("适应窗口")}
          title={tr("适应窗口")}
          disabled={disabled}
          onClick={onReset}
        >
          <Maximize size={17} />
        </button>
        <button
          type="button"
          aria-label={tr("放大")}
          title={tr("放大")}
          disabled={disabled}
          onClick={() => change(1.5)}
        >
          <Plus size={17} />
        </button>
      </div>
      {notice && <small role="status">{notice}</small>}
    </div>
  );
}
