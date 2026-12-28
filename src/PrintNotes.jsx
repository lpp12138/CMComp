import React, { useLayoutEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { tr } from "./i18n.js";
import { moveNote, paintNotes } from "./printNotes.js";
import "./print-notes.css";

function Note({ note, active, select, update, remove, disabled }) {
  const [editing, edit] = useState(false);
  const canvas = useRef(null),
    drag = useRef(null);
  const editable = active && editing && !disabled;
  useLayoutEffect(() => {
    if (!active || disabled) edit(false);
  }, [active, disabled]);
  useLayoutEffect(() => {
    const el = canvas.current;
    const draw = () => {
      const { width, height } =
        el.parentElement.parentElement.getBoundingClientRect();
      if (!width || !height) return;
      const scale = 2048 / Math.max(width, height);
      el.width = Math.max(1, Math.round(width * scale * note.w));
      el.height = Math.max(1, Math.round(height * scale * note.h));
      // Replay the full-page painter with the bitmap cropped to the text box.
      paintNotes(el, [{ ...note, x: 0, y: 0 }], {
        width: width * scale,
        height: height * scale,
      });
    };
    const observer = new ResizeObserver(draw);
    observer.observe(el.parentElement.parentElement);
    draw();
    return () => observer.disconnect();
  }, [note]);
  function down(e) {
    if (disabled || editable || e.button !== 0) return;
    const el = e.currentTarget;
    el.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    const { width, height } = el.parentElement.getBoundingClientRect();
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      width,
      height,
      note,
      resize: !!e.target.closest(".pn-handle"),
    };
    select();
  }
  function move(e) {
    const start = drag.current;
    if (!start || start.id !== e.pointerId || disabled) return;
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) < 2 && !start.moved) return;
    start.moved = true;
    update(
      moveNote(start.note, dx / start.width, dy / start.height, start.resize),
    );
  }
  function key(e) {
    if (disabled || editable) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const arrows = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (arrows[e.key]) update(moveNote(note, ...arrows[e.key], e.altKey));
    else if (e.key === "Delete" || e.key === "Backspace") remove();
    else if (e.key === "Enter") edit(true);
    else return;
    e.preventDefault();
  }
  const percent = (n) => n * 100 + "%";
  return (
    <div
      className={"pn-note" + (active ? " selected" : "")}
      role="group"
      aria-label="文本框"
      aria-description={note.text || undefined}
      title={editable || disabled ? undefined : tr("双击编辑")}
      tabIndex={disabled ? -1 : 0}
      style={{
        left: percent(note.x),
        top: percent(note.y),
        width: percent(note.w),
        height: percent(note.h),
      }}
      onFocus={select}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(e) => {
        const start = drag.current;
        if (
          start &&
          start.id === e.pointerId &&
          !start.moved &&
          !start.resize &&
          !disabled &&
          (!note.text || (e.pointerType === "touch" && active))
        )
          edit(true);
        drag.current = null;
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onKeyDown={key}
      onDoubleClick={() => {
        if (!disabled) edit(true);
      }}
    >
      <canvas ref={canvas} />
      {!note.text && !editable && <span className="pn-hint">编辑</span>}
      {editable ? (
        <textarea
          autoFocus
          aria-label="文字内容"
          value={note.text}
          onChange={(e) => update({ ...note, text: e.target.value })}
          onBlur={() => edit(false)}
          onKeyDown={(e) => {
            if (
              !e.nativeEvent.isComposing &&
              (e.key === "Escape" ||
                (e.key === "Enter" && (e.ctrlKey || e.metaKey)))
            ) {
              e.preventDefault();
              e.currentTarget.parentElement.focus({ preventScroll: true });
              edit(false);
            }
          }}
        />
      ) : (
        active &&
        !disabled && <span className="pn-handle" title="调整文本框大小" />
      )}
    </div>
  );
}

function noteActions({ notes, onChange, onSelect }, id) {
  return {
    update: (note) => onChange(notes.map((n) => (n.id === id ? note : n))),
    select: () => onSelect(id),
    remove: () => {
      onChange(notes.filter((n) => n.id !== id));
      onSelect(null);
    },
  };
}
const stop = (e) => e.stopPropagation();
export function PrintNotes(props) {
  const { notes = [], selected, disabled } = props;
  return (
    <div
      className="print-notes"
      onKeyDown={stop}
      onDoubleClick={stop}
      onPointerDown={stop}
      onPointerMove={stop}
      onPointerUp={stop}
      onClick={stop}
    >
      {notes.map((note) => (
        <Note
          key={note.id}
          note={note}
          active={note.id === selected}
          disabled={disabled}
          {...noteActions(props, note.id)}
        />
      ))}
    </div>
  );
}
export function NoteControls(props) {
  const { notes = [], selected, disabled } = props;
  const note = notes.find((n) => n.id === selected);
  if (!note) return null;
  const { update, remove } = noteActions(props, selected);
  return (
    <fieldset className="pn-controls" disabled={disabled}>
      <legend>文本框</legend>
      <textarea
        aria-label="文字内容"
        rows={3}
        placeholder="文字内容"
        value={note.text}
        onChange={(e) => update({ ...note, text: e.target.value })}
      />
      <label className="pn-size">
        字号
        <input
          type="range"
          aria-label="字号"
          aria-valuetext={note.size + "%"}
          min={1}
          max={12}
          step={0.5}
          value={note.size}
          onChange={(e) => update({ ...note, size: +e.target.value })}
        />
        <span aria-hidden="true">{note.size}%</span>
      </label>
      <small>字号按纸张短边计算，文字过长时自动缩小。</small>
      <label>
        文字颜色
        <input
          type="color"
          value={note.color}
          onChange={(e) => update({ ...note, color: e.target.value })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={note.paper}
          onChange={(e) => update({ ...note, paper: e.target.checked })}
        />
        白色底板
      </label>
      <button
        type="button"
        aria-label="删除文本框"
        title="删除文本框"
        onClick={remove}
      >
        <Trash2 size={16} />
        删除文本框
      </button>
      <small className="pn-key-help">
        方向键移动，Alt + 方向键缩放，Enter 编辑。
      </small>
    </fieldset>
  );
}
