import React from "react";
import { Copy } from "lucide-react";
import { tr } from "./i18n.js";

export function McpEndpoint({
  base,
  copied,
  copyAddress,
  info,
  retry,
  status,
  saved,
  active,
}) {
  return (
    <div className="mcp-endpoint">
      <div className="agent-buttons">
        <strong>{tr("本机接口")} · stdio</strong>
        <small role="status">
          {saved
            ? tr(status)
            : active
              ? tr("更改尚未保存，仍使用原配置")
              : tr("请先保存设置，再复制配置")}
        </small>
      </div>
      <div className="agent-buttons">
        <div>
          <small>CMCOMP_URL</small>
          <code>{base}</code>
        </div>
        <button type="button" onClick={copyAddress}>
          <Copy size={15} />
          {tr(copied?.success === "address" ? "已复制" : "复制本机地址")}
        </button>
      </div>
      {copied?.manualAddress && (
        <small role="status">{tr("请选中上方地址手动复制")}</small>
      )}
      <small>
        {tr("客户端请选择 stdio。下方 HTTP 接口仅供本机桥接使用。")}
      </small>
      <code>
        POST {base}
        <wbr />
        /api/agent/bridge/call
      </code>
      {info ? (
        <dl>
          <dt>command</dt>
          <dd>
            <code>{info.command}</code>
          </dd>
          <dt>args[0]</dt>
          <dd>
            <code>{info.path}</code>
          </dd>
        </dl>
      ) : info === null ? (
        <div className="agent-buttons">
          <small role="alert">{tr("无法读取启动路径，请检查本机服务。")}</small>
          <button type="button" onClick={retry}>
            {tr("重新读取本机配置")}
          </button>
        </div>
      ) : (
        <small role="status">{tr("正在读取")}…</small>
      )}
    </div>
  );
}
