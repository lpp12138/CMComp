import { paperStyle } from "./printPaper.js";
import React, { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Plus,
  ChevronDown,
  File,
  ListChecks,
  Map,
} from "lucide-react";
import "./print-rail.css";

function Thumbnail({ page, paper }) {
  const ref = useRef(null);
  const Icon =
    page.kind === "map" ? Map : page.kind === "list" ? ListChecks : File;
  useLayoutEffect(() => {
    const source = page.thumb;
    if (!source?.width || !source.height) return;
    const target = ref.current;
    const scale = Math.min(300 / source.width, 210 / source.height);
    target.width = Math.max(1, Math.round(source.width * scale));
    target.height = Math.max(1, Math.round(source.height * scale));
    target
      .getContext("2d")
      .drawImage(source, 0, 0, target.width, target.height);
  }, [page.thumb]);
  return (
    <span className="print-thumb-image" aria-hidden="true">
      {page.thumb?.width && page.thumb.height ? (
        <span className="print-paper" style={paperStyle(paper, page.rect)}>
          <canvas ref={ref} />
        </span>
      ) : (
        <Icon size={22} />
      )}
    </span>
  );
}

export function PrintRail({
  paper,
  insert,
  pages,
  active,
  select,
  move,
  disabled,
}) {
  const strip = useRef(null);
  const drag = useRef(null);
  const [drop, setDrop] = useState(null);
  const count = pages.length;
  useLayoutEffect(() => {
    // Reveal the active thumbnail without scrolling the surrounding editor.
    const node = strip.current;
    const button = node.children[active];
    if (!button) return;
    const { left, right, top, bottom } = node.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    node.scrollBy({
      left: Math.min(0, box.left - left) + Math.max(0, box.right - right),
      top: Math.min(0, box.top - top) + Math.max(0, box.bottom - bottom),
    });
  }, [active, count, pages[active]?.id]);

  function onKey(e, index) {
    const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1 }[
      e.key
    ];
    if (!step) return;
    e.preventDefault();
    const dest = index + step;
    if (dest < 0 || dest >= count) return;
    if (e.altKey) move(index, dest);
    else {
      strip.current.children[dest].focus({ preventScroll: true });
      select(dest);
    }
  }
  function finishDrag() {
    drag.current = null;
    setDrop(null);
  }
  return (
    <section className="print-rail" aria-label="页面">
      <div className="print-rail-tools">
        <strong>页面</strong>
        <button
          type="button"
          aria-label="上移一页"
          title="上移一页"
          disabled={disabled || active === 0}
          onClick={() => move(active, active - 1)}
        >
          <ArrowUp />
        </button>
        <button
          type="button"
          aria-label="下移一页"
          title="下移一页"
          disabled={disabled || active === count - 1}
          onClick={() => move(active, active + 1)}
        >
          <ArrowDown />
        </button>
      </div>
      <div className="print-add">
        <button
          type="button"
          aria-label="添加页面"
          title="添加页面"
          disabled={disabled}
          onClick={() => insert("same")}
        >
          <Plus size={16} />
          <span>添加页面</span>
        </button>
        <label title="选择页面类型">
          <ChevronDown size={16} aria-hidden="true" />
          <select
            disabled={disabled}
            aria-label="选择页面类型"
            value=""
            onChange={(e) => insert(e.target.value)}
          >
            <option value="" disabled>
              选择页面类型
            </option>
            <option value="map">地图页</option>
            {pages[active].kind === "map" && (
              <option value="zoom">添加放大页</option>
            )}
            <option value="list">购买列表</option>
            <option value="blank">空白页</option>
          </select>
        </label>
      </div>
      <div
        className="print-strip"
        ref={strip}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setDrop(null);
        }}
      >
        {pages.map((page, i) => (
          <button
            key={page.id}
            type="button"
            className="print-thumb"
            title={page.title}
            aria-current={active === i ? "page" : undefined}
            data-drop={
              drop === i ? (drag.current < i ? "after" : "before") : undefined
            }
            disabled={disabled}
            draggable={!disabled && count > 1}
            onClick={() => select(i)}
            onKeyDown={(e) => onKey(e, i)}
            onDragStart={(e) => {
              drag.current = i;
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", String(i + 1));
            }}
            onDragOver={(e) => {
              if (disabled || drag.current === null) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setDrop(drag.current === i ? null : i);
            }}
            onDragEnd={finishDrag}
            onDrop={(e) => {
              e.preventDefault();
              if (!disabled && drag.current !== null && drag.current !== i)
                move(drag.current, i);
              finishDrag();
            }}
          >
            <Thumbnail page={page} paper={paper} />
            <span className="print-thumb-title">
              <b>{i + 1}</b>
              <span>{page.title}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
