import React, { useEffect, useState } from "react";
import { Plus, Minus } from "lucide-react";
import { tr } from "./i18n.js";
import "./gallery-selection.css";

export function useGallerySelection({ scope, booths, sharing, busy, submit }) {
  const [selection, setSelection] = useState(null);
  useEffect(() => setSelection(null), [scope]);
  if (!scope) return null;
  if (!selection || selection.scope !== scope)
    return {
      start: (
        <button
          type="button"
          disabled={busy || !booths.length}
          onClick={() => setSelection({ scope, ids: new Set() })}
        >
          多选
        </button>
      ),
    };

  const { ids } = selection;
  const add = [],
    withdraw = [];
  for (const booth of booths) {
    if (ids.has(booth.id)) (sharing.shared(booth) ? withdraw : add).push(booth);
  }
  const count = add.length + withdraw.length;
  function change(rows, checked) {
    if (busy) return;
    const next = new Set(ids);
    for (const { id } of rows) checked ? next.add(id) : next.delete(id);
    setSelection({ scope, ids: next });
  }
  function apply(remove) {
    const remaining = remove ? add : withdraw;
    submit(remove ? withdraw : add, remove, () => {
      // Keep the other group selected without selecting the just-updated shares.
      setSelection((current) =>
        current !== selection
          ? current
          : remaining.length
            ? { scope, ids: new Set(remaining.map((b) => b.id)) }
            : null,
      );
    });
  }
  const toggle = (b) => change([b], !ids.has(b.id));
  return {
    toggle,
    choice: (b) => (
      <label className="check gallery-choice" data-shared={sharing.shared(b)}>
        <input
          type="checkbox"
          aria-label={tr("选择 {name}").replace("{name}", () => b.name)}
          disabled={busy}
          checked={ids.has(b.id)}
          onChange={() => toggle(b)}
        />
        {sharing.shared(b) ? "已分享" : ids.has(b.id) ? "已选" : "选择"}
      </label>
    ),
    toolbar(rows) {
      const visible = rows.filter((b) => ids.has(b.id)).length;
      const all = visible > 0 && visible === rows.length;
      const hidden = count - visible;
      return (
        <div className="gallery-selection" aria-busy={busy}>
          <div className="gallery-selection-tools">
            <strong aria-live="polite">
              {tr("已选 {n}").replace("{n}", count)}
              {hidden > 0 && tr("（含隐藏 {n}）").replace("{n}", hidden)}
            </strong>
            <button
              type="button"
              disabled={busy || !rows.length}
              onClick={() => change(rows, !all)}
            >
              {all ? "取消匹配项" : "全选匹配项"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setSelection(null)}
            >
              取消
            </button>
          </div>
          <div className="gallery-selection-actions">
            <button
              type="button"
              className="primary"
              disabled={busy || !add.length}
              onClick={() => apply(false)}
            >
              <Plus />
              {tr("加入队伍 ({n})").replace("{n}", add.length)}
            </button>
            <button
              type="button"
              className="gallery-withdraw"
              disabled={busy || !withdraw.length}
              onClick={() => apply(true)}
            >
              <Minus />
              {tr("移出队伍 ({n})").replace("{n}", withdraw.length)}
            </button>
          </div>
          <small>
            {sharing.target.name} ·{" "}
            {busy
              ? "正在同步"
              : tr("未分享 {a} · 已分享 {b}，仅移出我的分享")
                  .replace("{a}", add.length)
                  .replace("{b}", withdraw.length)}
          </small>
        </div>
      );
    },
  };
}
