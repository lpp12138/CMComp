import { tr, locale } from "./i18n.js";
import React, { useState } from "react";
import { Circle, Clock3, CheckCircle2, MessageSquareText } from "lucide-react";
import { mapProgress, progressLabels } from "./progress.js";
import "./progress.css";
export const progressIcons = {
  pending: Circle,
  queued: Clock3,
  bought: CheckCircle2,
  other: MessageSquareText,
};
export function Progress({ b, onChange, busy, compact = false, orderPhase }) {
  const [draft, edit] = useState(null);
  const current = compact ? mapProgress(b) : b.progress || "pending";
  const Icon = progressIcons[current] || Circle;
  const when = b.progressAt ? new Date(b.progressAt) : null;
  const by = b.progressBy
    ? tr("修改人 ") + b.progressBy
    : b.owner
      ? tr("归属 @") + b.owner
      : "";
  const info = [
    by,
    when && Number.isFinite(+when)
      ? when.toLocaleString(locale, {
          month: "numeric",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const note = current === "other" ? b.progressNote : "";
  function save(progress, progressNote = "") {
    edit(null);
    if (progress !== current || progressNote !== (note || ""))
      onChange(b, { progress, progressNote });
  }
  const badge = (
    <span
      className={"progress-badge p-" + current}
      title={[note, info].filter(Boolean).join(" · ")}
    >
      <Icon size={15} />
      {compact &&
      current === "pending" &&
      b.hasItems &&
      b.remaining > 0 &&
      b.remaining < b.quantity
        ? tr("已购") + " " + (b.quantity - b.remaining) + "/" + b.quantity
        : tr(progressLabels[current])}
      {compact && (b.owner || b.progressBy) && (
        <span> · {b.progressBy || b.owner}</span>
      )}
    </span>
  );
  if (compact) return badge;
  return (
    <div className="booth-progress">
      {orderPhase && orderPhase !== current && (
        <small>
          <span className={"progress-badge p-" + orderPhase}>
            {tr("购买清单")} · {tr(orderPhase === "bought" ? "已买齐" : "待购")}
          </span>{" "}
          {tr("摊位进度")} · {tr(progressLabels[current])}
        </small>
      )}
      {onChange ? (
        <div
          role="group"
          aria-label={b.name + " 摊位进度"}
          className="progress-options"
        >
          {Object.entries(progressLabels).map(([key, label]) => {
            const Mark = progressIcons[key];
            return (
              <button
                type="button"
                key={key}
                disabled={busy}
                className={"p-" + key}
                aria-pressed={current === key}
                onClick={() => (key === "other" ? edit(note || "") : save(key))}
              >
                <Mark size={16} />
                {tr(label)}
              </button>
            );
          })}
        </div>
      ) : (
        badge
      )}
      {draft !== null ? (
        <div className="progress-note">
          <input
            autoFocus
            aria-label="进度备注"
            placeholder="例如 13 点补货、仅剩套装"
            value={draft}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (draft.trim()) save("other", draft.trim());
              }
            }}
          />
          <button
            type="button"
            disabled={busy || !draft.trim()}
            className="primary"
            onClick={() => save("other", draft.trim())}
          >
            保存
          </button>
          <button type="button" onClick={() => edit(null)}>
            取消
          </button>
        </div>
      ) : (
        note && <div className="progress-comment">{note}</div>
      )}
      {info && <small className="progress-by">{info}</small>}
    </div>
  );
}
