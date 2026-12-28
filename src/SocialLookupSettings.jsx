import React, { useState } from "react";
import { socialTimeouts, socialTimeout } from "../agent/socialTimeout.js";
import { tr } from "./i18n.js";

const key = "cmcomp.socialLookup";
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return {
      auto: saved?.auto !== false,
      seconds: socialTimeout(saved?.seconds),
    };
  } catch {
    return { auto: true, seconds: 0 };
  }
}

export function useSocialLookup() {
  const [value, set] = useState(load);
  const [failed, report] = useState(false);
  function change(patch) {
    const next = { ...value, ...patch };
    try {
      localStorage.setItem(key, JSON.stringify(next));
      set(next);
      report(false);
    } catch {
      report(true);
    }
  }
  return { ...value, change, failed };
}

export function SocialLookupSettings({ prefs, available, event }) {
  const { auto, seconds, change, failed } = prefs;
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) => change({ auto: e.target.checked })}
        />
        {tr("自动查找社交媒体链接")}
      </label>
      <small>
        {tr(
          auto
            ? "点选地图摊位或打开摊位详情时核对官网链接。已保存的链接会先显示。"
            : "已停止自动查找。仍可在摊位详情点「刷新链接」。",
        )}
      </small>
      {!available && (
        <small role="status">
          {tr(
            event === "C109"
              ? "需要联网并连接 Circle.ms 目录。"
              : "仅 C109 的 Circle.ms 社团支持查找链接。",
          )}
        </small>
      )}
      <label>
        {tr("社交链接查找超时")}
        <select
          className="model-choice"
          value={seconds}
          onChange={(e) => change({ seconds: Number(e.target.value) })}
        >
          <option value={0}>{tr("跟随各服务默认值")}</option>
          {socialTimeouts.map((s) => (
            <option key={s} value={s}>
              {s} s
            </option>
          ))}
        </select>
      </label>
      <small>
        {tr(
          "自动查找和手动刷新共用。每次请求单独计时，服务可能提前结束。默认 Pixiv 和 X 补全各等 8 秒。",
        )}
      </small>
      <small>{tr("修改会立即保存到本机。")}</small>
      {failed && (
        <small role="alert">
          {tr("设置未保存，请检查本机存储空间后重试。")}
        </small>
      )}
    </>
  );
}
