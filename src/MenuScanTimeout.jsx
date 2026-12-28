import React, { useState, useSyncExternalStore } from "react";
import { tr } from "./i18n.js";

const timeoutKey = "cmcomp.menuScanSeconds";
const timeoutChoices = [0, 30, 60, 120, 300, 600];
function savedTimeout() {
  try {
    const seconds = Number(localStorage.getItem(timeoutKey));
    return timeoutChoices.includes(seconds) ? seconds : 0;
  } catch {
    return 0;
  }
}

// A scan dialog can open over the settings page. Keep both selectors in sync.
const listeners = new Set();
function subscribe(notify) {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", notify);
  };
}

export function useMenuScanTimeout(inSettings = false) {
  const saved = useSyncExternalStore(subscribe, savedTimeout, savedTimeout);
  const [temporary, setTemporary] = useState(null);
  function change(next) {
    try {
      localStorage.setItem(timeoutKey, String(next));
      setTemporary(null);
      for (const notify of listeners) notify();
    } catch {
      setTemporary(inSettings ? "failed" : next);
    }
  }
  return {
    seconds: typeof temporary === "number" ? temporary : saved,
    temporary: temporary !== null,
    change,
  };
}

export function MenuScanTimeout({ timeout, disabled, inSettings }) {
  const { seconds, temporary, change } = timeout;
  return (
    <div>
      <label className={inSettings ? undefined : "ms-line"}>
        {tr("本批品书查找超时")}
        <select
          value={seconds}
          disabled={disabled}
          className={inSettings ? "model-choice" : undefined}
          onChange={(e) => change(Number(e.target.value))}
        >
          {timeoutChoices.map((limit) => (
            <option value={limit} key={limit}>
              {limit ? limit + " s" : tr("不限制总时长")}
            </option>
          ))}
        </select>
      </label>
      <small>
        {tr(
          "时间适用于本次及后续每批查找，不含写入。各服务的单次请求可能更早超时。",
        )}
      </small>
      {inSettings && <small>{tr("修改会立即保存到本机。")}</small>}
      {temporary && (
        <p role="alert">
          {tr(
            inSettings
              ? "设置未保存，请检查本机存储空间后重试。"
              : "超时设置未能保存，仅在此窗口关闭前有效。",
          )}
        </p>
      )}
    </div>
  );
}

export function MenuScanSettings() {
  const timeout = useMenuScanTimeout(true);
  return <MenuScanTimeout timeout={timeout} inSettings />;
}
