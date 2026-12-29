import React, { useEffect, useRef, useState } from "react";
import { Database, Trash2 } from "lucide-react";
import { activeEvent } from "./events.js";
import { locale, tr } from "./i18n.js";
import { tripImageCache } from "./offline.js";
import {
  clearMenuCache,
  menuCacheDays,
  menuCacheLimits,
  menuCachePolicy,
  menuCacheStats,
} from "./menuCache.js";

function usage({ count, bytes }) {
  const unit = bytes >= 1048576 ? "MB" : bytes >= 1024 ? "KB" : "B";
  const size = bytes / { MB: 1048576, KB: 1024, B: 1 }[unit];
  return (
    tr("已缓存 {n} 张图片").replace("{n}", count) +
    " · " +
    size.toLocaleString(locale, { maximumFractionDigits: 1 }) +
    " " +
    unit
  );
}

export function CacheSettings({ policy, change, saving }) {
  const currentPolicy = menuCachePolicy();
  const changed = Object.keys(currentPolicy).some(
    (key) => currentPolicy[key] !== policy[key],
  );
  const [attempt, retry] = useState(0);
  const [stats, setStats] = useState();
  const [legacy, setLegacy] = useState(false);
  const revision = useRef(0);
  const [busy, setBusy] = useState(false);
  const [message, report] = useState("");
  useEffect(() => {
    if (saving) return;
    setStats(undefined);
    report("");
    const current = revision.current;
    const active = () => current === revision.current;
    menuCacheStats().then(
      (value) => active() && setStats(value),
      () => active() && setStats(null),
    );
    Promise.resolve()
      .then(() => globalThis.caches?.has(tripImageCache))
      .then(
        (found) => active() && setLegacy(found),
        () => {},
      );
    return () => {
      revision.current++;
    };
  }, [saving, attempt]);

  async function clear() {
    revision.current++;
    setBusy(true);
    report("");
    try {
      const results = await Promise.allSettled([
        clearMenuCache(),
        Promise.resolve().then(() => globalThis.caches?.delete(tripImageCache)),
      ]);
      if (results[1].status === "fulfilled") setLegacy(false);
      setStats(await menuCacheStats().catch(() => null));
      const failed = results.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
      report("图片缓存已清空");
    } catch {
      report("图片缓存未完全清空，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel agent-box">
      <h3>
        <Database />
        {tr("品书图片缓存")} · {activeEvent()}
      </h3>
      <label className="check">
        <input
          type="checkbox"
          checked={policy.enabled}
          disabled={saving}
          onChange={(e) => change({ enabled: e.target.checked })}
        />
        {tr("自动缓存在线品书图片")}
      </label>
      <small>
        {policy.enabled
          ? tr(
              "从下载当天起计算保留期限。超过容量上限时，优先清理较早下载的图片。",
            )
          : tr("关闭并保存后会清空自动缓存，已保存的资料和图片仍可使用。")}
      </small>
      <div className="model-fields">
        {[
          ["maxMB", tr("容量上限"), menuCacheLimits, "MB"],
          ["days", tr("保留期限"), menuCacheDays, tr("天")],
        ].map(([key, label, values, unit]) => (
          <label key={key}>
            {label}
            <select
              className="model-choice"
              value={policy[key]}
              disabled={saving || !policy.enabled}
              onChange={(e) => change({ [key]: Number(e.target.value) })}
            >
              {values.map((n) => (
                <option key={n} value={n}>
                  {n} {unit}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {changed && policy.enabled && !saving && (
        <small>{tr("保存后应用新设置，并清理过期或超出上限的图片。")}</small>
      )}
      <div className="thinking-choice">
        <strong aria-live="polite">
          {saving
            ? tr("保存中…")
            : stats === null
              ? tr("无法读取图片缓存")
              : stats
                ? usage(stats)
                : tr("正在读取图片缓存…")}
        </strong>
        {stats === null && !saving && (
          <button
            type="button"
            disabled={busy}
            onClick={() => retry((n) => n + 1)}
          >
            {tr("重试")}
          </button>
        )}
        <span>
          {currentPolicy.enabled
            ? tr("当前上限 {size} MB · 保留 {days} 天")
                .replace("{size}", currentPolicy.maxMB)
                .replace("{days}", currentPolicy.days)
            : tr("自动缓存已关闭")}
        </span>
        {legacy && <small>{tr("另有旧版离线图片，清空时将一并删除。")}</small>}
        <small>
          {tr("仅清理本届图片缓存，保留上传原图、清单和购买记录。")}{" "}
          {tr("清空会立即生效，不会更改自动缓存设置。")}
        </small>
      </div>
      <div className="agent-buttons">
        <button type="button" onClick={clear} disabled={busy || saving}>
          <Trash2 />
          {busy ? tr("正在清理图片…") : tr("清空图片缓存")}
        </button>
        <small role="status">{tr(message)}</small>
      </div>
    </section>
  );
}
