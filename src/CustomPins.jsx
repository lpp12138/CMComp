import React, { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mapProgress } from "./progress.js";
import { groupPins } from "./groupPins.js";

function PinChoices({ rows, label, onSelect, dismiss }) {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  // Keep scrolling outside the map's native wheel and touch handlers.
  return createPortal(
    <dialog
      ref={dialog}
      className="cv-pin-choices"
      aria-label={label}
      onCancel={dismiss}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <h2>{label}</h2>
      {rows.map((booth) => (
        <button
          key={booth.id}
          type="button"
          onClick={() => {
            dismiss();
            onSelect(booth.id);
          }}
        >
          <b>{booth.space}</b> {booth.name}
        </button>
      ))}
      <button type="button" onClick={dismiss}>
        关闭
      </button>
    </dialog>,
    document.body,
  );
}

export default memo(function CustomPins({ booths, placing, progress, onSelect, label }) {
  const groups = useMemo(() => groupPins(booths), [booths]);
  const [open, setOpen] = useState(null);
  const choices = groups.get(open);
  return (
    <>
      {Array.from(groups, ([key, rows]) => {
        const [first] = rows;
        const multiple = rows.length > 1;
        const title = multiple ? label + " · " + rows.length : first.name;
        return (
          <button
            type="button"
            key={key}
            className="cv-pin"
            data-bought={progress && rows.every((b) => mapProgress(b) === "bought") || undefined}
            style={{ left: +first.x + "%", top: +first.y + "%" }}
            disabled={placing}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => multiple ? setOpen(key) : onSelect(first.id)}
            aria-haspopup={multiple ? "dialog" : undefined}
            aria-label={title}
          >
            <span>{multiple ? rows.length : first.space}</span>
            <strong>{title}</strong>
          </button>
        );
      })}
      {!placing && choices?.length > 1 && (
        <PinChoices
          rows={choices}
          label={label}
          onSelect={onSelect}
          dismiss={() => setOpen(null)}
        />
      )}
    </>
  );
});
