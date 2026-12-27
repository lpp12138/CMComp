import { PrintPurchases } from "./PrintPurchases.jsx";
import { paperStyle } from "./printPaper.js";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import { previewBooth } from "./deskHit.js";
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
    return [];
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
  return [
    {
      camera,
      size,
      tables,
      marked: options.marked,
      layers: options.layers,
      left: 0,
      top: 0,
      width: 1,
      height: 1,
    },
  ];
}

export function PrintPreview({
  paper,
  options,
  rect,
  locked = false,
  positions,
  onMoveCards,
  onChange,
  onReset,
  disabled,
  grid: { cols, rows },
  startPage = 1,
  children,
  onBackground,
  onPaint,
  onBooth,
}) {
  const surface = useRef(null),
    canvas = useRef(null),
    pointers = useRef(new Map()),
    cardDrag = useRef(null);
  const current = useRef(rect),
    hits = useRef([]),
    tap = useRef(null);
  const [pending, setPending] = useState(null);
  const [layout, setLayout] = useState(null);
  const [notice, setNotice] = useState("");
  const [rendering, setRendering] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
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
    setLayout(null);
    cardDrag.current = null;
    setPending(null);
    hits.current = [];
    setNotice("");
    setFailed(false);
    setRendering(!!edge && !!options);
    if (!edge || !options) return;
    let stale = false;
    const target = canvas.current;
    const frame = requestAnimationFrame(() => {
      if (!stale && !options.clip)
        hits.current = draft(target, options, rect, Math.min(edge, 1250));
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
      const pages = [];
      const editable = !!onMoveCards && cols * rows === 1;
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
          editable,
        });
        if (stale) {
          image.canvas.width = 0;
          return;
        }
        const scale = Math.min(w / image.w, h / image.h);
        const dw = image.w * scale,
          dh = image.h * scale;
        const left = w * x + (w - dw) / 2,
          top = h * y + (h - dh) / 2;
        if (editable && image.cards.length)
          setLayout({
            cards: image.cards,
            w: image.w,
            h: image.h,
            left: left / size.w,
            top: top / size.h,
            width: dw / size.w,
            height: dh / size.h,
          });
        const { hit } = image;
        pages.push({
          ...hit,
          left: (left + hit.left * scale) / size.w,
          top: (top + hit.top * scale) / size.h,
          width: (hit.width * scale) / size.w,
          height: (hit.height * scale) / size.h,
        });
        c.drawImage(image.canvas, left, top, dw, dh);
        image.canvas.width = 0;
        omitted += image.omitted || 0;
        missing += image.missing || 0;
      }
      cancelAnimationFrame(frame);
      target.width = size.w;
      target.height = size.h;
      target.getContext("2d").drawImage(buffer, 0, 0);
      hits.current = pages;
      onPaint?.(target);
      buffer.width = 0;
      setRendering(false);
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
            setRendering(false);
            setFailed(true);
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
  }, [edge, rect, options, cols, rows, attempt]);

  function change(factor, from = { x: 0.5, y: 0.5 }, to = from) {
    if (disabled || locked) return;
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
      if (
        locked ||
        disabled ||
        e.target.closest(".print-notes,.print-purchases")
      )
        return;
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
  }, [locked, disabled, onChange, options]);
  // The label identifies the first contact. Capture on the surface so
  // both contacts stay tracked even when zooming unmounts the labels.
  function startCard(e, card) {
    if (disabled || e.button !== 0 || pointers.current.size) return;
    cardDrag.current = {
      id: card.id,
      startX: e.clientX,
      startY: e.clientY,
      box: e.currentTarget.parentElement.getBoundingClientRect(),
      x: (card.left + card.bw / 2) / layout.w,
      y: (card.top + card.bh / 2) / layout.h,
    };
  }
  function down(e) {
    if (disabled || e.button !== 0 || e.target.closest(".print-notes")) return;
    if (pointers.current.size && cardDrag.current) {
      cardDrag.current = null;
      setPending(null);
    }
    tap.current =
      !pointers.current.size && !cardDrag.current
        ? { x: e.clientX, y: e.clientY }
        : null;
    if (!cardDrag.current) {
      onBackground?.();
      e.currentTarget.focus({ preventScroll: true });
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function move(e) {
    const tracked = pointers.current;
    if (!tracked.has(e.pointerId)) return;
    const d = cardDrag.current;
    if (d) {
      tracked.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const dx = e.clientX - d.startX,
        dy = e.clientY - d.startY;
      if (!d.next && Math.hypot(dx, dy) < 2) return;
      d.next = {
        ...positions,
        [d.id]: { x: d.x + dx / d.box.width, y: d.y + dy / d.box.height },
      };
      setPending(d.next);
      return;
    }
    if (
      tap.current &&
      Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) < 5
    )
      return;
    tap.current = null;
    const before = gesture(tracked, e.currentTarget);
    tracked.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = gesture(tracked, e.currentTarget);
    change(after.span / before.span, before, after);
  }
  function up(e) {
    if (!pointers.current.delete(e.pointerId)) return;
    const d = cardDrag.current;
    if (d) {
      cardDrag.current = null;
      setPending(null);
      if (e.type === "pointerup" && d.next && !disabled) onMoveCards(d.next);
      return;
    }
    const start = tap.current;
    tap.current = null;
    if (
      !start ||
      !onBooth ||
      disabled ||
      e.type !== "pointerup" ||
      Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 5
    )
      return;
    const box = e.currentTarget.getBoundingClientRect();
    const booth = previewBooth(
      hits.current,
      (e.clientX - box.left) / box.width,
      (e.clientY - box.top) / box.height,
    );
    if (booth) onBooth(booth);
  }
  function key(e) {
    if (
      e.target !== e.currentTarget ||
      locked ||
      disabled ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    )
      return;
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
    <>
      <div
        className="print-preview"
        aria-busy={rendering}
        data-locked={locked || undefined}
      >
        <div className="print-paper" style={paperStyle(paper, rect)}>
          <div
            className="print-surface"
            data-locked={locked || undefined}
            ref={surface}
            style={{ "--aspect": rect.w / rect.h }}
            role="region"
            aria-label={tr("地图预览")}
            aria-description={
              locked
                ? tr("取景已锁定，点击摊位编辑详情。")
                : tr("方向键移动地图，按住 Shift 加速")
            }
            aria-keyshortcuts={
              locked || disabled
                ? undefined
                : "ArrowUp ArrowDown ArrowLeft ArrowRight Plus - 0 Home"
            }
            tabIndex={disabled ? -1 : 0}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onLostPointerCapture={up}
            onDoubleClick={(e) => {
              if (e.target.closest(".print-notes,.print-purchases")) return;
              const box = surface.current.getBoundingClientRect();
              change(2, {
                x: (e.clientX - box.left) / box.width,
                y: (e.clientY - box.top) / box.height,
              });
            }}
            onKeyDown={key}
          >
            <canvas ref={canvas} />
            {layout && (
              <PrintPurchases
                layout={layout}
                positions={pending || positions}
                onDragStart={startCard}
                onMove={onMoveCards}
                disabled={disabled}
              />
            )}
            {children}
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
        </div>
        {!locked && (
          <div className="print-zoom">
            <button
              type="button"
              aria-label={tr("缩小")}
              title={tr("缩小") + " (−)"}
              disabled={disabled}
              onClick={() => change(1 / 1.5)}
            >
              <Minus size={17} />
            </button>
            <button
              type="button"
              aria-label={tr("适应窗口")}
              title={tr("适应窗口") + " (0)"}
              disabled={disabled}
              onClick={onReset}
            >
              <Maximize size={17} />
            </button>
            <button
              type="button"
              aria-label={tr("放大")}
              title={tr("放大") + " (+)"}
              disabled={disabled}
              onClick={() => change(1.5)}
            >
              <Plus size={17} />
            </button>
          </div>
        )}
      </div>
      {notice && (
        <small className="print-preview-notice" role="status">
          {notice}
          {failed && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setAttempt((n) => n + 1)}
            >
              {tr("重试")}
            </button>
          )}
        </small>
      )}
    </>
  );
}
