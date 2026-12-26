import React, { useEffect, useRef, useState } from "react";
import { agentRequest } from "./agent.js";
import { tr } from "./i18n.js";
import {
  supportsWebSearch,
  searchNames,
  searchProvider,
} from "../agent/webSearch.js";

export function ModelPicker({ value, set, invalidBase }) {
  const { base, key, model, searchMode = "auto" } = value;
  const active = useRef(null);
  const [models, list] = useState([]),
    [filter, find] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    list([]);
    find("");
    wait(false);
    fail("");
    return () => active.current?.abort();
  }, [base, key]);
  async function load() {
    active.current?.abort();
    const controller = (active.current = new AbortController());
    wait(true);
    fail("");
    list([]);
    find("");
    try {
      const data = await agentRequest(
        "models",
        { base, key },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!data.models?.length) throw Error();
      list(data.models);
    } catch (e) {
      if (!controller.signal.aborted)
        fail(
          tr("无法获取列表，请检查接口和密钥，或手动填写模型 ID。") +
            (e.message?.match(/HTTP \d{3}/)?.[0] || ""),
        );
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  const matches = models.filter(({ id, name }) =>
    (id + " " + (name || ""))
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <button type="button" disabled={!base || invalidBase || busy} onClick={load}>
        {tr(busy ? "正在获取模型…" : "获取模型列表")}
      </button>
      {error && <small role="alert">{error}</small>}
      {!!models.length && (
        <>
          <input
            type="search"
            aria-label={tr("筛选模型")}
            placeholder={tr("筛选模型")}
            value={filter}
            onChange={(e) => find(e.target.value)}
          />
          <select
            className="model-choice"
            aria-label={tr("选择模型")}
            disabled={!matches.length}
            value={matches.some((m) => m.id === model) ? model : ""}
            onChange={(e) => set({ model: e.target.value })}
          >
            <option disabled value="">
              {tr("选择模型")} ({matches.length})
            </option>
            {matches.map(({ id, name }) => (
              <option key={id} value={id}>
                {name && name !== id ? name + " · " + id : id}
              </option>
            ))}
          </select>
        </>
      )}
      <label>
        {tr("联网搜索协议")}
        <select
          className="model-choice"
          value={
            searchMode === "openai" && searchProvider(value) === "ollama"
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
      {base && model && (
        <small role="status">
          {searchMode === "exa"
            ? tr("仅向 Exa 发送搜索词，无需额外密钥，有频率限制。")
            : supportsWebSearch(value)
              ? searchNames[searchProvider(value)] +
                " · " +
                tr("搜索可用性和费用取决于平台及套餐。")
              : tr("当前接口未启用联网搜索，仍可查询已连接的目录和本地清单。")}
        </small>
      )}
    </>
  );
}
