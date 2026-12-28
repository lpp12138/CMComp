import React, { useEffect, useRef, useState } from "react";
import {
  searchNames,
  searchProvider,
  missingSearchSetting,
} from "../agent/webSearch.js";
import { agentRequest } from "./agent.js";
import { tr } from "./i18n.js";

export function WebSearchSettings({
  value,
  set,
  invalidBase,
  inSearch,
  onConfigure,
}) {
  const { base, key, model, searchMode = "auto" } = value;
  const provider = searchProvider(value);
  const independent = provider === "exa";
  const missing = missingSearchSetting(value);
  const ready = (independent || !invalidBase) && !missing;
  const active = useRef(null);
  const [result, report] = useState("");
  useEffect(() => {
    report("");
    return () => active.current?.abort();
  }, [base, key, model, searchMode]);

  async function test() {
    const controller = new AbortController();
    active.current = controller;
    report("正在联网搜索…");
    try {
      const query = "Comic Market";
      const response = await agentRequest(
        "websearch",
        independent
          ? { searchMode, query }
          : { base, key, model, searchMode, query },
        controller.signal,
      );
      if (!controller.signal.aborted)
        report(
          response?.grounding || response?.results?.length
            ? "测试通过，已收到搜索结果"
            : "已收到响应，但没有搜索结果",
        );
    } catch {
      if (!controller.signal.aborted)
        report("测试失败，请检查网络、协议和服务额度。");
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  const field = !base || invalidBase ? "base" : missing;
  function hint() {
    if (searchMode === "off")
      return "当前接口未启用联网搜索，仍可查询已连接的目录和本地清单。";
    if (independent) return "仅向 Exa 发送搜索词，无需额外密钥，有频率限制。";
    if (field === "base") return "请填写完整的模型接口地址";
    if (field === "provider")
      return "未识别搜索服务。可选 Exa，或按服务商说明选择兼容协议。";
    if (field === "key") return "此搜索服务需要模型 API Key";
    if (field === "model") return "请填写模型名称";
    return "搜索可用性和费用取决于平台及套餐。";
  }
  return (
    <>
      <label>
        {!inSearch && tr("联网搜索协议")}
        <select
          aria-label={tr("联网搜索协议")}
          className="model-choice"
          value={
            searchMode === "openai" && provider === "ollama"
              ? "auto"
              : searchMode
          }
          onChange={(e) => set({ searchMode: e.target.value })}
        >
          <option value="auto">{tr("按接口自动识别")}</option>
          <option value="exa">Exa MCP · {tr("独立网页搜索")}</option>
          <option value="openai">OpenAI Responses · Web Search</option>
          <option value="xai">Grok Responses · Web + X</option>
          <option value="off">{tr("关闭")}</option>
        </select>
      </label>
      {(inSearch ||
        independent ||
        searchMode === "off" ||
        (field !== "model" && field !== "base")) && (
        <small role="status">
          {provider &&
            !independent &&
            !invalidBase &&
            searchNames[provider] + " · "}
          {tr(hint())}
        </small>
      )}
      {inSearch && !ready && searchMode !== "off" && field !== "provider" && (
        <button type="button" onClick={() => onConfigure(field)}>
          {tr("配置搜索服务")} ·{" "}
          {field === "key"
            ? "API Key"
            : tr(field === "model" ? "模型名称" : "接口地址")}
        </button>
      )}
      {provider === "gemini" && (
        <small>{tr("Google 搜索结果仅在内置助手展示。")}</small>
      )}
      {inSearch && ready && (
        <>
          <small>{tr("测试会向所选服务发送 “Comic Market”，可能计费。")}</small>
          {result === "正在联网搜索…" ? (
            <button
              type="button"
              onClick={() => {
                active.current?.abort();
                report("已取消");
              }}
            >
              {tr("取消")}
            </button>
          ) : (
            <button type="button" onClick={test}>
              {tr("测试联网搜索")}
            </button>
          )}
          {result && <small role="status">{tr(result)}</small>}
        </>
      )}
    </>
  );
}
