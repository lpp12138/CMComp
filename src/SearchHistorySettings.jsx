import React, { useEffect, useState } from "react";
import { History } from "lucide-react";
import { tr } from "./i18n.js";
import { activeEvent } from "./events.js";
import {
  forgetSearch,
  historyLimit,
  recordingSearches,
  savedSearches,
  setSearchRecording,
  watchSearchHistory,
} from "./searchHistory.js";

function snapshot() {
  return { enabled: recordingSearches(), count: savedSearches().length };
}

export function SearchHistorySettings() {
  const [{ enabled, count }, update] = useState(snapshot);
  const [confirm, ask] = useState(false);
  const [failed, report] = useState(false);
  useEffect(
    () =>
      watchSearchHistory(() => {
        update(snapshot());
        report(false);
        ask(false);
      }),
    [],
  );

  return (
    <section className="panel agent-box">
      <h3>
        <History />
        {tr("最近搜索")} · {activeEvent()}
      </h3>
      <label className="check">
        <input
          type="checkbox"
          checked={!!enabled}
          onChange={(e) => report(!setSearchRecording(e.target.checked))}
        />
        {tr("在本机记录本届搜索")}
      </label>
      <small>
        {tr(
          "地图和社团目录共用最近 {n} 条记录。关闭后立即停止记录并隐藏历史，已有记录会保留。",
        ).replace("{n}", historyLimit)}
      </small>
      {enabled !== null && (
        <small role="status">
          {tr("本届已保存 {n} 条搜索记录").replace("{n}", count)}
        </small>
      )}
      {failed || enabled === null ? (
        <small role="alert">
          {tr("无法更新搜索记录，请检查本机存储权限。")}
        </small>
      ) : null}
      {confirm ? (
        <div className="agent-buttons">
          <button type="button" onClick={() => ask(false)}>
            {tr("取消")}
          </button>
          <button type="button" onClick={() => report(!forgetSearch())}>
            {tr("确认清空")}
          </button>
        </div>
      ) : (
        <button type="button" disabled={!count} onClick={() => ask(true)}>
          {tr("清空本届搜索记录")}
        </button>
      )}
    </section>
  );
}
