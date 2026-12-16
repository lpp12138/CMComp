import React, { useEffect, useState } from "react";
import { Database, Trash2 } from "lucide-react";
import { activeEvent } from "./events.js";
import { locale, tr } from "./i18n.js";
import { tripImageCache } from "./offline.js";
import {
  clearMenuCache,
  menuCacheDays,
  menuCacheLimits,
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
  const [stats, setStats] = useState();
  const [legacy, setLegacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, report] = useState("");
  useEffect(() => {
    let active = true;
    if (saving) return;
    menuCacheStats().then(
      (value) => active && setStats(value),
      () => active && report("无法读取图片缓存"),
    );
    globalThis.caches?.has(tripImageCache).then(
      (found) => active && setLegacy(found),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [saving]);

  async function clear() {
    setBusy(true);
    report("");
    try {
      await clearMenuCache();
      setStats(await menuCacheStats());
      if (legacy) {
        await caches.delete(tripImageCache);
        setLegacy(false);
      }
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
          : tr("关闭并保存后会清空自动缓存，查看在线图片需要联网。")}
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
      <div className="thinking-choice">
        <strong>{stats ? usage(stats) : "…"}</strong>
        {legacy && <small>{tr("另有旧版离线图片，清空时将一并删除。")}</small>}
        <small>
          {tr("仅清理本届图片缓存，保留上传原图、清单和购买记录。")}
        </small>
      </div>
      <div className="agent-buttons">
        <button type="button" onClick={clear} disabled={busy || saving}>
          <Trash2 />
          {tr("清空图片缓存")}
        </button>
        <small role="status">{tr(message)}</small>
      </div>
    </section>
  );
}
