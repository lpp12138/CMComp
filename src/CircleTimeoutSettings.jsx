import React, { useState, useSyncExternalStore } from "react";
import { nativeCatalog } from "./runtime.js";
import { tr } from "./i18n.js";
import {
  circleTimeouts,
  connectionSeconds,
  loginMinutes,
  saveTimeouts,
  snapshot,
  subscribe,
} from "./circleTimeout.js";

export function CircleTimeoutSettings({ waiting = false }) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const { seconds, minutes } = circleTimeouts(raw);
  const [failed, report] = useState(false);
  function change(patch) {
    try {
      saveTimeouts(patch);
      report(false);
    } catch {
      report(true);
    }
  }
  return (
    <>
      <label>
        {tr("Circle.ms 连接超时")}
        <select
          className="model-choice"
          value={seconds}
          onChange={(e) => change({ seconds: Number(e.target.value) })}
        >
          <option value={0}>
            {tr("跟随各服务默认值")} (
            {nativeCatalog && import.meta.env?.MODE !== "windows" ? 55 : 60} s)
          </option>
          {connectionSeconds.map((n) => (
            <option key={n} value={n}>
              {n} s
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr("Circle.ms 登录等待时间")}
        <select
          className="model-choice"
          value={minutes}
          disabled={waiting}
          onChange={(e) => change({ minutes: Number(e.target.value) })}
        >
          {loginMinutes.map((n) => (
            <option key={n} value={n}>
              {n} min
            </option>
          ))}
        </select>
      </label>
      <small>
        {tr(
          "连接超时按每次目录请求计时。登录等待从出现登录提示开始。修改立即保存，下次请求生效。",
        )}
      </small>
      {failed && (
        <small role="alert">
          {tr("设置未保存，请检查本机存储空间后重试。")}
        </small>
      )}
    </>
  );
}
