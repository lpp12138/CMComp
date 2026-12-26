import React, { useEffect, useRef, useState } from "react";
import { tr } from "./i18n.js";

const issues = {
  start: "无法启动 MCP，请检查 Node 和脚本路径。",
  tools: "工具清单不一致，请重启本机服务并刷新窗口。",
  timeout: "自检超时，请保持窗口在前台再试。",
  busy: "自检进行中，请稍后重试。",
  workspace: "无法读取清单，请检查连接状态并等待清单加载。",
};
const workspaces = { personal: "个人版", team: "队伍", merged: "合并地图" };

export function McpCheck({ token }) {
  const [result, report] = useState(null);
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function run() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    report("pending");
    try {
      const response = await fetch("/api/agent/bridge/check", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(12000),
        ]),
      });
      const data = response.ok ? await response.json() : null;
      if (!controller.signal.aborted)
        report(
          data ?? { stage: response.status === 429 ? "busy" : "workspace" },
        );
    } catch (error) {
      if (!controller.signal.aborted)
        report({
          stage: error.name === "TimeoutError" ? "timeout" : "workspace",
        });
    } finally {
      pending.current = null;
    }
  }
  return (
    <>
      <button type="button" onClick={run} disabled={result === "pending"}>
        {tr(result === "pending" ? "正在自检…" : "本机 MCP 自检")}
      </button>
      {result && result !== "pending" && (
        <small role="status">
          {result.ok
            ? [
                tr("自检通过"),
                "Tools × " + result.tools,
                result.event,
                tr(workspaces[result.workspace]),
                tr(result.writable ? "可写" : "只读"),
              ].join(" · ")
            : tr(issues[result.stage] || issues.workspace)}
        </small>
      )}
      <small>
        {tr(
          "自检只读取当前清单概况。外部客户端连接后，请调用 get_context 核对。",
        )}
      </small>
    </>
  );
}
