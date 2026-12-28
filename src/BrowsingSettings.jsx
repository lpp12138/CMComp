import React, { useState } from "react";
import { tr } from "./i18n.js";
import "./browsing-settings.css";

function readCatalogView() {
  try {
    const size = localStorage.getItem("cmcomp.cards");
    const count = localStorage.getItem("cmcomp.pr");
    return {
      size: ["large", "small", "list"].includes(size) ? size : "large",
      prCount: /^[0-3]$/.test(count) ? Number(count) : 3,
    };
  } catch {
    return { size: "large", prCount: 3, failed: true };
  }
}

// Settings and the directory mount separately. Read the latest saved view
// when either opens, including an explicit zero for hidden PR images.
export function useCatalogView(preserveLayout) {
  const [view, setView] = useState(readCatalogView);
  function change(key, value) {
    try {
      localStorage.setItem(
        key === "size" ? "cmcomp.cards" : "cmcomp.pr",
        value,
      );
    } catch {
      setView({ ...view, failed: true });
      return;
    }
    preserveLayout?.();
    setView({ ...view, [key]: value, failed: false });
  }
  return { ...view, change };
}

export function CatalogViewControls({ view, compact = false }) {
  const { size, prCount, change, failed } = view;
  const title = tr(compact ? "展示方式" : "社团展示方式");
  return (
    <>
      <label>
        {!compact && title}
        <select
          aria-label={title}
          value={size}
          onChange={(e) => change("size", e.target.value)}
        >
          <option value="large">{tr("大图")}</option>
          <option value="small">{tr("小图")}</option>
          <option value="list">{tr("详细列表")}</option>
        </select>
      </label>
      {size !== "list" && (
        <label>
          {!compact && tr("社团 PR 数量")}
          <select
            aria-label={tr("社团 PR 数量")}
            value={prCount}
            onChange={(e) => change("prCount", Number(e.target.value))}
          >
            {[0, 1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n ? tr("PR · {n} 张").replace("{n}", n) : tr("隐藏 PR")}
              </option>
            ))}
          </select>
        </label>
      )}
      {failed && (
        <small role="alert">
          {tr("显示设置未保存，请检查本机存储空间后重试。")}
        </small>
      )}
    </>
  );
}

export function BrowsingSettings({
  reading,
  setReading,
  hideList,
  setHideList,
}) {
  const view = useCatalogView();
  return (
    <section className="panel preferences browsing-settings">
      <h3>{tr("浏览偏好")}</h3>
      <small>{tr("修改会立即保存到本机。")}</small>
      <div className="pref-options">
        <CatalogViewControls view={view} />
        <label>
          {tr("品书浏览方式")}
          <select
            value={reading ? "continuous" : "grid"}
            onChange={(e) => setReading(e.target.value === "continuous")}
          >
            <option value="grid">{tr("网格")}</option>
            <option value="continuous">{tr("连续浏览")}</option>
          </select>
        </label>
        <label>
          {tr("地图摊位列表")}
          <select
            value={hideList ? "hide" : "show"}
            onChange={(e) => setHideList(e.target.value === "hide")}
          >
            <option value="show">{tr("显示")}</option>
            <option value="hide">{tr("隐藏")}</option>
          </select>
        </label>
      </div>
    </section>
  );
}
