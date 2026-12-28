import React, { useState } from "react";
import { BookOpen } from "lucide-react";
import { tr } from "./i18n.js";
import {
  readerPreferences,
  setReaderPreference,
} from "./menuReaderPreferences.js";

const fields = [
  [
    "resume",
    "记住连续浏览位置",
    "关闭后从第一家开始，不更新原位置。已看标记和未读筛选会保留。",
  ],
  [
    "preload",
    "预加载上一家和下一家的品书图",
    "预下载在线品书需开启图片自动缓存。关闭预加载不影响可见图片。",
  ],
  [
    "fillCuts",
    "自动补查当前社团的缺失头图",
    "仅在个人清单连接 Circle.ms 时查询。省流模式下会暂停补查和预加载。",
  ],
];

export function MenuReaderSettings() {
  const [prefs, setPrefs] = useState(readerPreferences);
  function toggle(name, enabled) {
    try {
      setReaderPreference(name, enabled);
      setPrefs(readerPreferences());
    } catch {
      setPrefs({ ...prefs, failed: true });
    }
  }
  return (
    <section className="panel agent-box">
      <h3>
        <BookOpen />
        {tr("连续浏览品书")}
      </h3>
      <small>
        {tr("修改会立即保存到本机。")}
        {tr(
          "在品书页选择连续浏览。用 ← → 切换摊位，点「放大品书」后可双指缩放。",
        )}
      </small>
      {fields.map(([name, title, hint]) => (
        <React.Fragment key={name}>
          <label className="check">
            <input
              type="checkbox"
              checked={prefs[name]}
              onChange={(e) => toggle(name, e.target.checked)}
            />
            {tr(title)}
          </label>
          <small>{tr(hint)}</small>
        </React.Fragment>
      ))}
      {prefs.failed && (
        <small role="alert">
          {tr("显示设置未保存，请检查本机存储空间后重试。")}
        </small>
      )}
    </section>
  );
}
