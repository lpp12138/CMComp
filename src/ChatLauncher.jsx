import React, { useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { tr } from "./i18n.js";

// Share the user's placement between the closed and minimized launchers.
let placement;

export function ChatLauncher({ onOpen, minimized = false, busy = false }) {
  const [position, setPosition] = useState(placement);
  const drag = useRef(null);
  return (
    <button
      type="button"
      className={"ac-launch primary " + (minimized ? "ac-mini" : "chat-open")}
      title="品书助手"
      aria-label="品书助手"
      aria-expanded={false}
      aria-busy={busy}
      style={position}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        drag.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          right: window.innerWidth - rect.right,
          bottom: window.innerHeight - rect.bottom,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const start = drag.current;
        if (
          !start ||
          start.id !== e.pointerId ||
          !e.currentTarget.hasPointerCapture(e.pointerId)
        )
          return;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (!start.moved && Math.hypot(dx, dy) < 6) return;
        start.moved = true;
        placement = {
          "--ac-x": start.right - dx + "px",
          "--ac-y": start.bottom - dy + "px",
        };
        setPosition(placement);
      }}
      onClick={(e) => {
        if (!e.detail || !drag.current?.moved) onOpen();
      }}
    >
      <Sparkles aria-hidden="true" />
      <span>{tr(busy ? "正在处理…" : "品书助手")}</span>
    </button>
  );
}
