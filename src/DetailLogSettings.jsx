import React, { useEffect, useState } from "react";
import { Download, ScrollText } from "lucide-react";
import { PrintOutput, requestDownload } from "./PrintOutput.jsx";
import { tr } from "./i18n.js";
import {
  clearDetails,
  detailCount,
  detailCsv,
  detailEnabled,
  detailFailed,
  detailLimit,
  setDetailEnabled,
  watchDetails,
} from "./detailLog.js";

export function DetailLogSettings() {
  const [count, setCount] = useState(0);
  const [enabled, setEnabled] = useState(detailEnabled);
  const [failed, report] = useState(false);
  const [busy, wait] = useState(false);
  const [confirm, ask] = useState(false);
  const [output, show] = useState(null);
  useEffect(() => {
    function update() {
      setEnabled(detailEnabled());
      report(detailFailed);
      detailCount().then(setCount, () => report(true));
    }
    update();
    return watchDetails(update);
  }, []);

  async function perform(action) {
    report(false);
    wait(true);
    ask(false);
    show(null);
    try {
      await action();
    } catch {
      report(true);
    } finally {
      wait(false);
    }
  }
  async function download() {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    show(requestDownload(await detailCsv(), "CMComp-log-" + stamp + ".csv"));
  }

  return (
    <section className="panel agent-box">
      <h3>
        <ScrollText />
        {tr("详细日志")}
      </h3>
      <label className="check">
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(e) => perform(() => setDetailEnabled(e.target.checked))}
        />
        {tr("在本机记录详细日志")}
      </label>
      <small>
        {tr(
          "立即生效，只在本机保留最近 {n} 条。关闭后停止记录，已有日志会保留。",
        ).replace("{n}", detailLimit)}
      </small>
      <small>
        {tr(
          "记录时间、页面切换、地图操作、购买数量、同步结果和异常类型。不会记录姓名、商品名、密钥或请求内容，也不会自动上传。",
        )}
      </small>
      <small role="status">
        {tr("本机已保存 {n} 条日志").replace("{n}", count)}
      </small>
      {(failed || detailFailed) && (
        <small role="alert">
          {tr("日志读写失败，请检查本机存储权限和剩余空间。")}
        </small>
      )}
      <div className="agent-buttons">
        <button
          type="button"
          disabled={busy || !count}
          onClick={() => perform(download)}
        >
          <Download />
          {tr("导出日志 CSV")}
        </button>
        {confirm ? (
          <>
            <button type="button" onClick={() => ask(false)}>
              {tr("取消")}
            </button>
            <button type="button" onClick={() => perform(clearDetails)}>
              {tr("确认清空")}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy || !count}
            onClick={() => ask(true)}
          >
            {tr("清空日志")}
          </button>
        )}
      </div>
      {output && <PrintOutput result={output} close={() => show(null)} />}
    </section>
  );
}
