import { MenuScanSettings } from "./MenuScanTimeout.jsx";
import { MenuReaderSettings } from "./MenuReaderSettings.jsx";
import { currentTag, releaseNumber, releasePage } from "./release.js";
import { OfflinePack } from "./OfflinePack.jsx";
import { CacheSettings } from "./CacheSettings.jsx";
import { menuCachePolicy, saveMenuCachePolicy } from "./menuCache.js";
import {
  expansionPolicy,
  expansionTimes,
  expansionTimeout,
} from "../agent/expansion.js";
import { DetailLogSettings } from "./DetailLogSettings.jsx";
import { SearchHistorySettings } from "./SearchHistorySettings.jsx";
import { WebSearchSettings } from "./WebSearchSettings.jsx";
import { ModelPicker } from "./ModelPicker.jsx";
import { tr } from "./i18n.js";
import { desktop, mobile, modelProxy } from "./runtime.js";
import { XConnection } from "./XConnection.jsx";
import React, { useState, useEffect, useRef } from "react";
import {
  ScrollText,
  ShieldCheck,
  Brain,
  Database,
  Palette,
  MapPin,
  LayoutGrid,
  Search,
  ArrowLeft,
  Sparkles,
  ChevronRight,
  BookOpen,
  Settings2,
  RefreshCw,
  Copy,
  Check,
  Eye,
  EyeOff,
  Plug,
  WandSparkles,
} from "lucide-react";
import { agentRequest } from "./agent.js";
import { McpEndpoint } from "./McpEndpoint.jsx";
import { McpCheck } from "./McpCheck.jsx";
import { tools } from "../agent/mcpTools.js";
import { nativeModelTransport } from "../agent/modelFetch.js";
import { chatURL, modelBase, reasoningPolicy } from "../agent/model.js";
import { Preferences, LanguagePreference } from "./Preferences.jsx";
import { GoogleOAuthSettings } from "./SheetsTeam.jsx";
import "./settings.css";

const sections = [
  ["model", "模型", Brain],
  ["search", "搜索", Search],
  ["connections", "服务连接", Plug],
  ["cache", "缓存", Database],
  ["display", "界面", Palette],
  ["catalog", "浏览偏好", LayoutGrid],
  ["trip", "地图与预算", MapPin],
  ["logs", "详细日志", ScrollText],
  ["updates", "更新", RefreshCw],
];

const efforts = {
  auto: "自动适配",
  default: "模型默认",
  none: "关闭思考",
  low: "低强度",
  medium: "中强度",
  high: "高强度",
  max: "最高强度",
};
function Thinking({ value, set }) {
  const policy = reasoningPolicy(value);
  const current = value.reasoningEffort || "auto";
  return (
    <div className="thinking-choice">
      <label>
        {tr("对话思考强度")}
        <select
          aria-label={tr("对话思考强度")}
          className="model-choice"
          value={current}
          onChange={(e) => set({ reasoningEffort: e.target.value })}
        >
          {Object.entries(efforts)
            .filter(([id]) => policy.supported.includes(id) || id === current)
            .map(([id, name]) => (
              <option
                key={id}
                value={id}
                disabled={!policy.supported.includes(id)}
              >
                {tr(name)}
              </option>
            ))}
        </select>
      </label>
      <small role="status">
        {policy.supported.length === 2
          ? tr("此接口或模型未识别出可调强度，将使用模型默认值。")
          : tr("实际请求") + " · " + tr(policy.label)}
      </small>
    </div>
  );
}

function Secret({ label, value, set, placeholder, inputRef }) {
  const [visible, toggle] = useState(false);
  return (
    <label>
      {label}
      <div className="secret-entry">
        <input
          ref={inputRef}
          type={visible ? "text" : "password"}
          placeholder={placeholder}
          value={value || ""}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => set(e.target.value)}
        />
        <button
          type="button"
          title={tr(visible ? "隐藏" : "显示")}
          onClick={() => toggle(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </label>
  );
}
function modelBaseError(base) {
  if (!base) return "";
  if (!/^https?:\/\/[^/\\\s]/i.test(base) || !URL.canParse(base))
    return "请输入有效的 HTTP 或 HTTPS 接口地址，或留空。";
  try {
    modelBase(base);
    return "";
  } catch (error) {
    return error.message;
  }
}

function newKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
// Wait until explicitly opened before scanning images across a large catalog.
// Keep a started download alive if the user collapses the panel.
function ListCache({ t, expanded }) {
  const [loaded, setLoaded] = useState(expanded);
  return (
    <details
      className="panel offline-list-cache"
      open={expanded}
      onToggle={(e) => {
        if (e.currentTarget.open) setLoaded(true);
      }}
    >
      <summary>{tr("清单与图片")}</summary>
      {loaded && <OfflinePack t={t} />}
    </details>
  );
}

export function LocalSettings({
  precache,
  memorySettings,
  accountSettings,
  socialSettings,
  catalogSettings,
  tripSettings,
  extensionStatus,
  updates,
  checkingTransport,
  section,
  select,
  preference,
  onLanguage,
  inherit,
  local,
  t,
  onChat,
  options,
  save,
  status,
  onBack,
  onScan,
  onExplore,
}) {
  const nav = useRef(null);
  const [narrowTabs] = useState(() =>
    globalThis.matchMedia?.("(max-width: 740px)"),
  );
  const [horizontal, setHorizontal] = useState(narrowTabs?.matches ?? false);
  useEffect(() => {
    if (!narrowTabs) return;
    const sync = () => setHorizontal(narrowTabs.matches);
    narrowTabs.addEventListener("change", sync);
    sync();
    return () => narrowTabs.removeEventListener("change", sync);
  }, [narrowTabs]);
  const [dirty, mark] = useState(false);
  const [cache, editCache] = useState(null);
  const [saving, setSaving] = useState(false);
  const [cacheError, setCacheError] = useState(false);
  const baseInput = useRef(null);
  const bridgeInput = useRef(null);
  const modelInput = useRef(null);
  const keyInput = useRef(null);
  const activeTest = useRef(null);
  useEffect(() => () => activeTest.current?.abort(), []);
  async function store(afterSave) {
    if (value.enabled && !/^[!-~]+$/.test(value.bridgeKey || "")) {
      choose("connections");
      requestAnimationFrame(() => bridgeInput.current?.focus());
      return;
    }
    if (invalidBase) {
      if (section !== "model") choose("model");
      requestAnimationFrame(() => baseInput.current?.focus());
      return;
    }
    if (cache) {
      setSaving(true);
      try {
        await saveMenuCachePolicy(cache);
        editCache(null);
        setCacheError(false);
      } catch {
        setCacheError(true);
        return;
      } finally {
        setSaving(false);
      }
    }
    try {
      save(value);
    } catch {
      say("本机设置未能完全保存，请检查浏览器存储权限和剩余空间后重试。");
      return;
    }
    mark(false);
    say("");
    afterSave?.();
  }
  function choose(id) {
    select(id);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const [value, update] = useState({ expandSearch: true, ...options }),
    [info, found] = useState(),
    [saveError, say] = useState(""),
    [keyCleared, setKeyCleared] = useState(false),
    [report, setReport] = useState(""),
    [testing, wait] = useState(false),
    [copied, copy] = useState(null);
  useEffect(() => {
    if (!copied?.success) return;
    const timer = setTimeout(() => copy(null), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copyMcp(type, text) {
    try {
      await navigator.clipboard.writeText(text);
      copy({ success: type });
    } catch {
      copy(
        type === "address" ? { manualAddress: true } : { manualConfig: text },
      );
    }
  }
  const baseError = modelBaseError(value.base);
  const invalidBase = !!baseError;
  const endpoint = value.base && !invalidBase ? chatURL(value.base) : null;
  const modelReady = !!value.base && !invalidBase && !!value.model;
  function loadInfo() {
    found(undefined);
    agentRequest("info", undefined, AbortSignal.timeout(5000))
      .then((data) =>
        found(
          typeof data.command === "string" &&
            data.command.trim() &&
            typeof data.path === "string" &&
            data.path.trim()
            ? data
            : null,
        ),
      )
      .catch(() => found(null));
  }
  useEffect(() => {
    if (desktop) loadInfo();
  }, []);
  const bridgeSaved =
    options.enabled &&
    value.bridgeKey &&
    value.bridgeKey === options.bridgeKey &&
    !!value.writable === !!options.writable &&
    !!value.rememberBridge === !!options.rememberBridge;
  const set = (patch) => {
    if (
      ["base", "model", "key", "reasoningEffort"].some((key) => key in patch)
    ) {
      activeTest.current?.abort();
      wait(false);
      setReport("");
    }
    mark(true);
    update((old) => ({ ...old, ...patch }));
    say("");
    copy(null);
  };
  async function test() {
    const controller = new AbortController();
    activeTest.current = controller;
    wait(true);
    setReport("");
    try {
      const result = await agentRequest(
        "chat",
        {
          base: value.base,
          model: value.model,
          key: value.key,
          reasoningEffort: value.reasoningEffort,
          messages: [{ role: "user", content: "Reply with OK." }],
        },
        controller.signal,
      );
      if (!controller.signal.aborted)
        setReport("已连接 · " + result.text.slice(0, 32));
    } catch (e) {
      if (!controller.signal.aborted) setReport(e.message);
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  const check = (name, title) => (
    <label className="check">
      <input
        type="checkbox"
        checked={!!value[name]}
        onChange={(e) =>
          set({
            [name]: e.target.checked,
            ...(name === "enabled" && e.target.checked && !value.bridgeKey
              ? { bridgeKey: newKey() }
              : {}),
          })
        }
      />
      {tr(title)}
    </label>
  );
  const bridgeBase = desktop ? location.origin : "";
  function config(type) {
    const command = info.command,
      args = [info.path],
      env = { CMCOMP_URL: bridgeBase, CMCOMP_BRIDGE_KEY: value.bridgeKey };
    const code =
      type !== "TOML"
        ? JSON.stringify(
            {
              mcpServers: {
                cmcomp: {
                  command,
                  args,
                  env,
                  ...(type === "CLI" && { timeout: 320000 }),
                },
              },
            },
            null,
            2,
          )
        : "[mcp_servers.cmcomp]\ncommand = " +
          JSON.stringify(command) +
          "\nargs = " +
          JSON.stringify(args) +
          "\ntool_timeout_sec = 320\n[mcp_servers.cmcomp.env]\n" +
          Object.entries(env)
            .map(([k, v]) => k + " = " + JSON.stringify(v))
            .join("\n");
    return copyMcp(type, code);
  }
  return (
    <section className="agent-local">
      <div className="settings-title">
        <button
          type="button"
          aria-label={tr("返回")}
          title={tr("返回")}
          onClick={onBack}
        >
          <ArrowLeft />
        </button>
        <div>
          <small>CMComp · 当前设备</small>
          <h1>本地设置</h1>
        </div>
        {dirty && (
          <small className="settings-dirty" role="status">
            {tr(saving ? "保存中…" : "尚未保存")}
          </small>
        )}
        <button
          type="button"
          className="primary"
          disabled={saving}
          onClick={() => store()}
        >
          <Check />
          保存设置
        </button>
      </div>
      {cacheError && (
        <p role="alert">{tr("缓存设置未能完全应用，请重新保存。")}</p>
      )}
      {saveError && <p role="alert">{tr(saveError)}</p>}
      <div className="settings-layout">
        <div
          role="tablist"
          ref={nav}
          className="settings-tabs panel"
          aria-orientation={horizontal ? "horizontal" : "vertical"}
          aria-label={tr("设置分类")}
          onKeyDown={(e) => {
            const i = sections.findIndex(([id]) => id === section);
            const direction = {
              [horizontal ? "ArrowLeft" : "ArrowUp"]: -1,
              [horizontal ? "ArrowRight" : "ArrowDown"]: 1,
              Home: -i,
              End: sections.length - 1 - i,
            }[e.key];
            if (direction == null) return;
            e.preventDefault();
            const index = (i + direction + sections.length) % sections.length;
            choose(sections[index][0]);
            nav.current.children[index].focus({ preventScroll: true });
          }}
        >
          {sections.map(([id, title, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={"tab-" + id}
              aria-controls={"panel-" + id}
              aria-selected={section === id}
              tabIndex={section === id ? 0 : -1}
              onClick={() => choose(id)}
            >
              <Icon aria-hidden="true" />
              {tr(title)}
              {id === "updates" && updates?.available && (
                <i className="update-dot" title={tr("发现新版本")} />
              )}
            </button>
          ))}
        </div>
        <div className="settings-content">
          <div
            role="tabpanel"
            id="panel-model"
            aria-labelledby="tab-model"
            hidden={section !== "model"}
          >
            <section className="panel agent-box">
              <h3>
                <Sparkles />
                模型接口
              </h3>
              <small>兼容支持工具调用的 Chat Completions 接口。</small>
              <label>
                接口地址
                <input
                  ref={baseInput}
                  inputMode="url"
                  aria-invalid={invalidBase}
                  aria-describedby={
                    invalidBase ? "model-base-error" : undefined
                  }
                  value={value.base || ""}
                  placeholder="https://api.openai.com/v1 或本机接口"
                  onChange={(e) => {
                    if (value.key) setKeyCleared(true);
                    set({
                      base: e.target.value.trim(),
                      key: undefined,
                      searchMode: ["off", "exa"].includes(value.searchMode)
                        ? value.searchMode
                        : "auto",
                    });
                  }}
                />
              </label>
              {endpoint && (
                <small>
                  POST{" "}
                  <code className="model-endpoint">
                    {endpoint.origin + endpoint.pathname}
                  </code>
                </small>
              )}
              {invalidBase && (
                <small id="model-base-error" role="alert">
                  {tr(baseError)}
                </small>
              )}
              <div className="model-fields">
                <label>
                  模型名称
                  <input
                    ref={modelInput}
                    placeholder="服务商提供的模型 ID"
                    value={value.model || ""}
                    onChange={(e) => set({ model: e.target.value.trim() })}
                  />
                </label>
                <Secret
                  inputRef={keyInput}
                  label="API Key"
                  value={value.key}
                  placeholder="本机免密服务可留空"
                  set={(key) => {
                    setKeyCleared(false);
                    set({ key: key.trim() });
                  }}
                />
              </div>
              {keyCleared && (
                <small role="status">
                  {tr("接口地址已更改，已清空 API Key。如需密钥，请重新填写。")}
                </small>
              )}
              {!invalidBase && !modelReady && (
                <small role="status">
                  {tr(
                    !value.base ? "请填写完整的模型接口地址" : "请填写模型名称",
                  )}
                </small>
              )}
              <ModelPicker value={value} set={set} invalidBase={invalidBase} />
              {section === "model" && (
                <WebSearchSettings
                  value={value}
                  set={set}
                  invalidBase={invalidBase}
                />
              )}
              <Thinking value={value} set={set} />
              <button disabled={testing || !modelReady} onClick={test}>
                <Plug />
                {testing ? "测试中…" : "测试模型连接"}
              </button>
              {report && <p role="status">{tr(report)}</p>}
              <small>
                {checkingTransport
                  ? "正在检测模型连接方式…"
                  : modelProxy
                    ? "通过本机服务访问模型。"
                    : nativeModelTransport
                      ? "通过设备直接访问模型。"
                      : "浏览器直接访问模型，接口需允许本站跨域访问。"}
                品书助手可以搜索官网和本地清单。发送品书原图或修改数据前会先询问。
              </small>
              <button
                className="primary"
                disabled={saving}
                onClick={() => store(onChat)}
              >
                <Sparkles />
                保存并打开品书助手
              </button>
            </section>
            <section className="panel agent-box">
              <h3>
                <ShieldCheck />
                {tr("助手权限")}
              </h3>
              {check("remember", "在这台设备记住模型密钥")}
              <small>
                默认仅本次窗口使用。勾选后以明文保存在此客户端本地存储，个人备份不含密钥。
              </small>
              {check("starredCuts", "允许助手读取星标社团头图")}
              <small>
                {
                  "分析偏好时，开启后自动向模型发送星标社团头图样本。关闭时仅提供社团名，助手可据此搜索 Circle.ms。"
                }
              </small>
            </section>
            {memorySettings && (value.base || "") !== (options.base || "") && (
              <small role="status">
                {tr("接口地址尚未保存。下方仍是原服务的本地记忆。")}
              </small>
            )}
            {memorySettings}
          </div>
          <div
            role="tabpanel"
            id="panel-search"
            aria-labelledby="tab-search"
            hidden={section !== "search"}
          >
            {section === "search" && (
              <section className="panel agent-box">
                <h3>
                  <Search />
                  {tr("联网搜索协议")}
                </h3>
                <WebSearchSettings
                  value={value}
                  set={set}
                  invalidBase={invalidBase}
                  inSearch
                  onConfigure={(field) => {
                    choose("model");
                    const input = {
                      base: baseInput,
                      model: modelInput,
                      key: keyInput,
                    }[field];
                    requestAnimationFrame(() => input.current?.focus());
                  }}
                />
              </section>
            )}
            <section className="panel agent-box">
              <h3>
                <Search />
                {tr("社团搜索")}
              </h3>{" "}
              {check("expandSearch", "社团列表扩展搜索")}
              <small>
                配置模型后，自动补充日文原名和常用别称。仅向模型发送搜索词。
              </small>
              {value.expandSearch && (
                <>
                  {modelReady ? (
                    <small>
                      {tr("扩词模型")} · {value.model}
                    </small>
                  ) : (
                    <>
                      <small role="status">
                        {tr(
                          "扩展搜索尚不可用，请先填写有效的接口地址和模型名称。",
                        )}
                      </small>
                      <button
                        type="button"
                        onClick={() => {
                          choose("model");
                          const input =
                            !value.base || invalidBase ? baseInput : modelInput;
                          requestAnimationFrame(() => input.current?.focus());
                        }}
                      >
                        {tr("前往模型设置")}
                        <ChevronRight />
                      </button>
                    </>
                  )}
                  <label>
                    {tr("扩词思考强度")}
                    <select
                      aria-label={tr("扩词思考强度")}
                      className="model-choice"
                      value={value.expandEffort ?? "auto"}
                      onChange={(e) => set({ expandEffort: e.target.value })}
                    >
                      <option value="auto">
                        {tr("优先关闭，否则用最低强度")}
                      </option>
                      <option value="low">{tr("低强度")}</option>
                      <option value="default">{tr("模型默认")}</option>
                    </select>
                  </label>
                  <small>
                    {tr("扩词请求设置")} · {tr(expansionPolicy(value).label)}
                  </small>
                  <label>
                    {tr("扩词等待时间")}
                    <select
                      aria-label={tr("扩词等待时间")}
                      className="model-choice"
                      value={expansionTimeout(value.expandTimeout)}
                      onChange={(e) =>
                        set({ expandTimeout: Number(e.target.value) })
                      }
                    >
                      {expansionTimes.map((s) => (
                        <option key={s} value={s}>
                          {s} s
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </section>{" "}
            <section className="panel agent-box">
              <h3>
                <WandSparkles />
                内置技能
              </h3>
              {onExplore && (
                <button disabled={saving} onClick={() => store(onExplore)}>
                  按标记偏好筛选社团
                  <ChevronRight />
                </button>
              )}
              {onScan && section === "search" && <MenuScanSettings />}
              {onScan && (
                <button disabled={saving} onClick={() => store(onScan)}>
                  <Sparkles size={16} />
                  从社交媒体寻找品书
                  <ChevronRight />
                </button>
              )}
              <small>
                启动技能时会保存当前设置。自动关联仅补全可确定届次和来源的空白品书。
              </small>
            </section>
            {section === "search" && <SearchHistorySettings />}
          </div>
          <div
            role="tabpanel"
            id="panel-connections"
            aria-labelledby="tab-connections"
            hidden={section !== "connections"}
          >
            {section === "connections" && accountSettings}
            <section className="panel agent-box">
              <h3>
                <RefreshCw />
                社交媒体
              </h3>
              {socialSettings}
              {!mobile && (
                <>
                  <small>
                    {globalThis.cmcompNativeLinks
                      ? "使用「连接 X 网页」时，专用窗口会在登录成功后自动关闭。"
                      : "已登录的 Chrome 可通过扩展读取社团原帖和配图。"}
                  </small>
                  <XConnection extensionStatus={extensionStatus} />
                </>
              )}
              <small>
                Bluesky 使用公开接口。采集仅处理已填主页的社团，每批最多 10
                个新账号。相同结果缓存 6 小时。
              </small>
            </section>
            {!mobile && (
              <section className="panel agent-box">
                <h3>
                  <BookOpen />
                  Google 表格
                </h3>
                <GoogleOAuthSettings />
              </section>
            )}{" "}
            <section className="panel agent-box">
              <h3>
                <Settings2 />
                MCP 工具连接
              </h3>
              {!desktop ? (
                <small>
                  当前使用浏览器内置工具。外部 MCP 连接需要本机完整版。
                </small>
              ) : (
                <>
                  <small>
                    转发到此窗口当前清单。请保持窗口打开。连接密钥单独保存在本机，持有者可以读取社团、备注和购买记录。
                  </small>
                  {check("enabled", "开启本机 MCP 连接")}
                  {!value.enabled && options.enabled && (
                    <small role="status">{tr("保存设置后才会断开 MCP")}</small>
                  )}
                  {value.enabled && (
                    <McpEndpoint
                      base={bridgeBase}
                      copied={copied}
                      copyAddress={() => copyMcp("address", bridgeBase)}
                      info={info}
                      retry={loadInfo}
                      status={status}
                      saved={bridgeSaved}
                      active={options.enabled}
                    />
                  )}
                  {check("rememberBridge", "在这台设备记住 MCP 连接密钥")}
                  {value.enabled && (
                    <>
                      {check("writable", "允许 MCP 写入当前清单")}
                      <Secret
                        inputRef={bridgeInput}
                        label="MCP 连接密钥"
                        value={value.bridgeKey}
                        set={(bridgeKey) =>
                          set({ bridgeKey: bridgeKey.trim() })
                        }
                      />
                      <button onClick={() => set({ bridgeKey: newKey() })}>
                        重新生成密钥
                      </button>
                      {!/^[!-~]+$/.test(value.bridgeKey || "") && (
                        <small role="alert">
                          {tr("请重新生成密钥，或填写不含空格的 ASCII 字符。")}
                        </small>
                      )}
                      {bridgeSaved && status === "MCP 已连接" && (
                        <McpCheck
                          key={[t?.id, t?.event, !!options.writable].join("/")}
                          token={options.bridgeKey}
                        />
                      )}
                      {info && bridgeSaved && status === "MCP 已连接" && (
                        <>
                          <div className="agent-buttons">
                            {["TOML", "CLI", "JSON"].map((type) => (
                              <button key={type} onClick={() => config(type)}>
                                <Copy size={15} />
                                {copied?.success === type
                                  ? "已复制"
                                  : type === "TOML"
                                    ? "复制 Codex 配置"
                                    : type === "CLI"
                                      ? tr("复制 Gemini CLI 配置")
                                      : tr("复制 JSON")}
                              </button>
                            ))}
                          </div>
                          <small>
                            配置包含连接密钥，粘贴到自己的 MCP 客户端。
                          </small>
                          <small>
                            {tr(
                              "关闭此标签页后，未记住的密钥将失效。更换密钥后请重新复制配置。",
                            )}
                          </small>
                          {copied?.manualConfig && (
                            <>
                              <textarea
                                readOnly
                                value={copied.manualConfig}
                                onFocus={(e) => e.target.select()}
                              />
                              <button type="button" onClick={() => copy(null)}>
                                {tr("隐藏")}
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
              <details>
                <summary>可调用的 {tools.length} 个工具</summary>
                {tools.map((tool) => (
                  <p key={tool.name}>
                    <code>{tool.name}</code>　{tr(tool.description)}
                  </p>
                ))}
              </details>
            </section>
          </div>
          <div
            role="tabpanel"
            id="panel-cache"
            aria-labelledby="tab-cache"
            hidden={section !== "cache"}
          >
            {section === "cache" && precache}
            {section === "cache" && t && (
              <ListCache
                key={JSON.stringify([t.event, t.id, t.me?.id])}
                t={t}
                expanded={!precache}
              />
            )}
            {section === "cache" && (
              <CacheSettings
                policy={cache || menuCachePolicy()}
                saving={saving}
                change={(patch) => {
                  editCache({ ...(cache || menuCachePolicy()), ...patch });
                  mark(true);
                  say("");
                }}
              />
            )}
          </div>
          <div
            role="tabpanel"
            id="panel-display"
            aria-labelledby="tab-display"
            hidden={section !== "display"}
          >
            <Preferences local={local} t={t} inherit={inherit} />
            <LanguagePreference
              preference={preference}
              onLanguage={onLanguage}
            />
          </div>
          <div
            role="tabpanel"
            id="panel-catalog"
            aria-labelledby="tab-catalog"
            hidden={section !== "catalog"}
          >
            {section === "catalog" && catalogSettings}
            {section === "catalog" && <MenuReaderSettings />}
          </div>
          <div
            role="tabpanel"
            id="panel-trip"
            aria-labelledby="tab-trip"
            hidden={section !== "trip"}
          >
            {section === "trip" && tripSettings}
          </div>
          <div
            role="tabpanel"
            id="panel-logs"
            aria-labelledby="tab-logs"
            hidden={section !== "logs"}
          >
            {section === "logs" && <DetailLogSettings />}
          </div>
          <div
            role="tabpanel"
            id="panel-updates"
            aria-labelledby="tab-updates"
            hidden={section !== "updates"}
          >
            {updates && <ReleaseSettings {...updates} />}
          </div>
        </div>
      </div>
    </section>
  );
}

function ReleaseSettings({
  auto,
  days,
  setDays,
  online,
  nextCheck,
  storageError,
  toggle,
  check,
  latest,
  checked,
  status,
  available,
}) {
  const numbered = !!releaseNumber(currentTag);
  return (
    <section className="panel agent-box">
      <h3>
        <RefreshCw />
        CMComp · GitHub Releases
      </h3>
      <div>
        {tr("当前版本")} · {numbered ? currentTag : tr("未标记的构建")}
      </div>
      {!numbered && (
        <small>{tr("此构建没有版本标签，无法自动比较版本。")}</small>
      )}
      {latest && (
        <div>
          {tr("最新发布")} · {latest}
          {checked > 0 && (
            <small>
              {" "}
              · {tr("上次成功检查")} {new Date(checked).toLocaleString()}
            </small>
          )}
        </div>
      )}
      <div role="status">
        {status === "checking"
          ? tr("正在检查更新…")
          : status === "error"
            ? tr("检查更新失败，请稍后重试。")
            : !latest
              ? tr("尚未检查更新")
              : available
                ? tr("发现新版本")
                : numbered && latest
                  ? tr("暂无新版本")
                  : null}
      </div>
      <button
        type="button"
        className="primary"
        disabled={!online || status === "checking"}
        onClick={check}
      >
        <RefreshCw />
        {tr("检查更新")}
      </button>
      {!online && (
        <small role="status">{tr("当前离线，联网后再检查更新。")}</small>
      )}
      <a
        href={
          releasePage + (latest && status !== "error" ? "/tag/" + latest : "")
        }
        target="_blank"
        rel="noopener noreferrer"
      >
        {tr("查看发布说明和下载项")} ↗
      </a>
      <label className="check">
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) => toggle(e.target.checked)}
        />
        {tr("自动检查 GitHub 更新")}
      </label>
      {auto && (
        <>
          <label>
            {tr("检查频率")}
            <select
              className="model-choice"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value={1}>{tr("每天")}</option>
              <option value={7}>{tr("每周")}</option>
            </select>
          </label>
          {online && status !== "checking" && nextCheck > Date.now() && (
            <small>
              {tr("下次自动检查")} · {new Date(nextCheck).toLocaleString()}
            </small>
          )}
        </>
      )}
      {storageError && (
        <small role="alert">
          {tr("更新设置未能保存，仅在本次使用期间生效。")}
        </small>
      )}
      <small>{tr("仅在使用时检查，设置立即生效。不会自动下载或安装。")}</small>
    </section>
  );
}
