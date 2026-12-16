import {
  expansionPolicy,
  expansionTimes,
  expansionTimeout,
} from "../agent/expansion.js";
import { ModelPicker } from "./ModelPicker.jsx";
import { tr } from "./i18n.js";
import { activeEvent, eventKey, dayNumbers } from "./events.js";
import { OfflinePack } from "./OfflinePack.jsx";
import { desktop, mobile, modelProxy } from "./runtime.js";
import { XConnection } from "./XConnection.jsx";
import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  X,
  Star,
  MapPin,
  ShoppingBag,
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
import CatalogGrid from "./CatalogGrid.jsx";
import WebCatalog, { Countdown, useEndScroll } from "./WebCatalog.jsx";
import Discovery, { QuickFilters } from "./Discovery.jsx";
import { swatches } from "./circle.js";
import { agentRequest } from "./agent.js";
import { tools } from "../agent/tools.js";
import "./circles.css";
import "./catalog-mobile.css";

const directoryPositions = new Map();

export function Circles({ scope = "personal", ...params }) {
  const { source, feed, filter } = params;
  const key = JSON.stringify([
    activeEvent(),
    scope,
    source,
    source === "web" ? feed.url : null,
    filter,
  ]);
  return (
    <Directory
      key={scope + ":" + (source || "local")}
      positionKey={key}
      scope={scope}
      {...params}
    />
  );
}
function Directory({
  scope,
  positionKey,
  onConnect,
  source,
  setSource,
  feed,
  onFavorite,
  booths,
  results,
  items,
  filter,
  change,
  aliases,
  expansionStatus,
  onQuery,
  prefs,
  setPrefs,
  onOpen,
  onLocate,
  star,
  onAdd,
  Art,
  readOnly,
}) {
  const [count, show] = useState(
    () => directoryPositions.get(positionKey)?.count || 40,
  );
  const online = source === "web";
  const [size, resize] = useState(
    () => localStorage["cmcomp.cards"] || "large",
  );
  const [prCount, setPr] = useState(() =>
    Number(localStorage["cmcomp.pr"] ?? 3),
  );
  const more = online ? feed.more : count < results.length;
  const next = online ? feed.next : () => show((n) => n + 40);
  const loading = online && (feed.busy || feed.paging || !!feed.until);
  const end = useEndScroll(more, loading, next, positionKey);
  const shown = online ? results : results.slice(0, count);
  const filterKey = eventKey("cmcomp.browser.filter." + scope);
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (online) return;
    if (!restored.current) {
      restored.current = true;
      if (!Object.keys(filter).length)
        try {
          const value = JSON.parse(sessionStorage.getItem(filterKey));
          if (value && Object.keys(value).length) {
            if (!dayNumbers(activeEvent()).includes(value.day))
              delete value.day;
            change(value);
            return;
          }
        } catch {}
    }
    try {
      sessionStorage.setItem(filterKey, JSON.stringify(filter));
    } catch {}
  }, [filterKey, online, filter]);
  const limit = useRef(count);
  limit.current = count;
  useLayoutEffect(() => {
    const saved = directoryPositions.get(positionKey);
    let y = saved?.y || 0;
    const scroll = () => {
      y = window.scrollY;
    };
    show(saved?.count || 40);
    const frame = requestAnimationFrame(() => {
      if (saved) window.scrollTo({ top: y, behavior: "instant" });
      window.addEventListener("scroll", scroll, { passive: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scroll);
      directoryPositions.set(positionKey, { y, count: limit.current });
      if (directoryPositions.size > 24)
        directoryPositions.delete(directoryPositions.keys().next().value);
    };
  }, [positionKey]);
  const byBooth = new Map();
  for (const i of items)
    byBooth.set(i.boothId, (byBooth.get(i.boothId) || 0) + 1);
  const applied = online
    ? URL.parse(feed.url)?.searchParams.get("keyword") || ""
    : filter.query;
  const day = online ? feed.day : filter.day;
  const chips = [
    ["query", applied?.trim()],
    ["day", day ? "Day " + day : ""],
    ["hall", tr(filter.hall)],
    ["genre", filter.genre],
    ["marked", filter.marked && tr("仅星标")],
    ["hasMenu", filter.hasMenu && tr("有品书")],
    ["color", filter.color ? tr("色号") + " " + filter.color : ""],
    ["preferred", filter.preferred && tr("偏好优先")],
  ].filter(([, label]) => label);
  const remote = (key) =>
    online && (key === "query" || key === "day" || (!key && (applied || day)));
  function remove(key) {
    if (remote(key)) {
      const query = key === "day" ? applied : "";
      feed.setKeyword(query);
      feed.searchDirectory(query, key === "query" ? day : 0);
    }
    if (!online && (!key || key === "query")) onQuery("");
    if (!key) {
      if (online && !remote(key)) feed.setKeyword("");
      change(filter.order ? { order: filter.order } : {});
    } else if (!remote(key)) {
      const next = { ...filter };
      delete next[key];
      change(next);
    }
  }
  return (
    <section className="panel directory">
      <div className="wc-tabs">
        {onConnect && (
          <button onClick={onConnect}>
            <Plug />
            连接 Circle.ms
          </button>
        )}
        {source && (
          <>
            <button aria-pressed={online} onClick={() => setSource("web")}>
              官网目录
            </button>
            <button aria-pressed={!online} onClick={() => setSource("local")}>
              本地社团 · {booths.length}
            </button>
          </>
        )}
        {online && <WebCatalog feed={feed} />}
        <div className="wc-view">
          <select
            aria-label="展示方式"
            value={size}
            onChange={(e) => {
              resize(e.target.value);
              localStorage["cmcomp.cards"] = e.target.value;
            }}
          >
            <option value="large">大图</option>
            <option value="small">小图</option>
            <option value="list">详细列表</option>
          </select>
          {size !== "list" && (
            <select
              aria-label="社团 PR 数量"
              value={prCount}
              onChange={(e) => {
                setPr(Number(e.target.value));
                localStorage["cmcomp.pr"] = e.target.value;
              }}
            >
              {[0, 1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n ? "PR · " + n + " 张" : "隐藏 PR"}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      {expansionStatus && (
        <div className="wc-status" role="status">
          {tr(expansionStatus)}
        </div>
      )}
      {online && feed.pendingAliases?.length > 0 ? (
        <div className="wc-status">
          {tr("翻到底自动查别名，也可点选直接搜索")}
          {feed.pendingAliases.map((word) => (
            <button
              type="button"
              key={word}
              disabled={feed.busy || !!feed.until}
              onClick={() => {
                feed.setKeyword(word);
                feed.run("search", word, feed.day);
              }}
            >
              {word}
            </button>
          ))}
        </div>
      ) : (
        aliases?.length > 0 && (
          <div className="wc-status">
            {tr("同时查找")} · {aliases.join(" · ")}
          </div>
        )
      )}
      {online ? (
        <>
          {(feed.until || feed.message) && (
            <div className="wc-status" role="status">
              {feed.until ? <Countdown until={feed.until} /> : feed.message}
            </div>
          )}
          <div className="discovery">
            <div className="discovery-tools">
              <QuickFilters
                booths={feed.rows}
                filter={filter}
                onChange={change}
              />
            </div>
          </div>
        </>
      ) : (
        <Discovery
          booths={booths}
          filter={filter}
          onChange={(next) => {
            if (next.query !== filter.query) onQuery(next.query);
            change(next);
          }}
          preferences={prefs}
          onPreferences={setPrefs}
        />
      )}
      <div className="dir-summary">
        <strong role="status" aria-live="polite">
          {tr("已匹配")} {results.length}{" "}
          <small>
            {" "}
            / {online ? feed.rows.length : booths.length}{" "}
            {tr(online ? "已加载社团" : "个本地社团记录")}
          </small>
        </strong>
        {!online && (
          <select
            aria-label="社团排序"
            value={filter.order || ""}
            onChange={(e) => change({ ...filter, order: e.target.value })}
          >
            <option value="">相关度</option>
            <option value="space">日期和摊位</option>
            <option value="name">社团名</option>
          </select>
        )}
        {(chips.length > 0 || (online && feed.keyword)) && (
          <button
            type="button"
            disabled={loading && !!remote()}
            className="flat"
            onClick={() => remove()}
          >
            清除筛选
          </button>
        )}
      </div>
      {chips.length > 0 && (
        <div className="dir-chips" role="group" aria-label={tr("已选条件")}>
          {chips.map(([key, label]) => (
            <button
              key={key}
              type="button"
              disabled={loading && remote(key)}
              onClick={() => remove(key)}
              aria-label={tr("移除条件") + " " + label}
            >
              <span>{label}</span>
              <X aria-hidden="true" size={15} />
            </button>
          ))}
        </div>
      )}
      {online && !loading && !results.length && feed.rows.length > 0 && (
        <p className="wc-status">
          {tr(
            more
              ? "已加载的社团中没有匹配项，可继续加载或移除条件。"
              : "没有匹配的社团，试试移除条件。",
          )}
        </p>
      )}
      {size !== "list" ? (
        <CatalogGrid
          rows={shown}
          items={items}
          onOpen={onOpen}
          onLocate={onLocate}
          onAdd={onAdd}
          star={star}
          readOnly={readOnly}
          onFavorite={onFavorite}
          size={size}
          prCount={prCount}
        />
      ) : (
        <div className="dir-rows">
          {shown.map((b) => (
            <article key={b.id} data-cut-id={b.id} className="dir-row">
              <button className="dir-main flat" onClick={() => onOpen(b)}>
                <Art b={b} />
                <div className="dir-copy">
                  <div>
                    <strong>{b.name}</strong>
                    {b.author && <small>{b.author}</small>}
                  </div>
                  <div className="dir-badges">
                    <span
                      style={{
                        borderLeftColor: swatches[b.color] || "#8584de",
                      }}
                    >
                      Day {b.day}　{b.hall} {b.space}
                    </span>
                    {b.genre && <small>{b.genre}</small>}
                    {b.owner && <small>@{b.owner}</small>}
                    {(b.imageUrl || b.menuUrl) && (
                      <small className="dir-has">
                        <BookOpen size={13} /> 有品书
                      </small>
                    )}
                    {b.reasons?.map((r, i) => (
                      <small key={i} className="dir-reason">
                        {r}
                      </small>
                    ))}
                  </div>
                  <p>
                    {b.description || b.note || b.circleNote || b.socialUrl}
                  </p>
                </div>
              </button>
              <div className="dir-btns">
                <button
                  onClick={() => onLocate(b)}
                  title={"在地图定位 " + b.name}
                >
                  <MapPin size={17} />
                  <span>定位</span>
                </button>
                {!readOnly && (
                  <>
                    <button
                      onClick={() => onAdd(b)}
                      title={"添加物品 " + b.name}
                    >
                      <ShoppingBag size={17} />
                      {byBooth.get(b.id) || <span>添加</span>}
                    </button>
                    <button
                      aria-label={(b.marked ? "取消星标 " : "星标 ") + b.name}
                      aria-pressed={b.marked}
                      onClick={() => star(b)}
                    >
                      <Star
                        size={18}
                        fill={b.marked ? "#ffc040" : "none"}
                        color={b.marked ? "#eba321" : "#8791a4"}
                      />
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <div ref={end} className="wc-end">
        {more ? (
          <button type="button" disabled={loading} onClick={() => next()}>
            {loading
              ? "正在加载下一屏…"
              : online && !results.length
                ? tr("加载下一屏")
                : "继续向下滑动加载"}
          </button>
        ) : results.length > 0 ? (
          "已到底"
        ) : (
          ""
        )}
      </div>
      {!online && !results.length && (
        <div className="empty">
          <h3>{booths.length ? "本地没有匹配的社团" : "当前清单还没有社团"}</h3>
          <p>
            {booths.length
              ? "试试社团名、作者、题材或摊位号。"
              : "导入收藏或摊位表后，可在这里跨日查找。"}
          </p>
        </div>
      )}
    </section>
  );
}

function Secret({ label, value, set, placeholder }) {
  const [visible, toggle] = useState(false);
  return (
    <label>
      {label}
      <div className="secret-entry">
        <input
          type={visible ? "text" : "password"}
          placeholder={placeholder}
          value={value || ""}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => set(e.target.value)}
        />
        <button
          type="button"
          title={visible ? "隐藏" : "显示"}
          onClick={() => toggle(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </label>
  );
}
function newKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export function LocalSettings({
  t,
  onChat,
  options,
  save,
  status,
  onBack,
  onScan,
  onExplore,
}) {
  const [value, update] = useState({ expandSearch: true, ...options }),
    [info, found] = useState(),
    [report, say] = useState(""),
    [testing, wait] = useState(false),
    [copied, copy] = useState("");
  useEffect(() => {
    if (!desktop) return;
    agentRequest("info")
      .then(found)
      .catch((e) => say(e.message));
  }, []);
  const set = (patch) => {
    update((old) => ({ ...old, ...patch }));
    say("");
    copy("");
  };
  async function test() {
    wait(true);
    say("");
    try {
      const result = await agentRequest("chat", {
        base: value.base,
        model: value.model,
        key: value.key,
        messages: [{ role: "user", content: "Reply with OK." }],
      });
      say("已连接 · " + result.text.slice(0, 32));
    } catch (e) {
      say(e.message);
    } finally {
      wait(false);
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
  async function config(type) {
    const command = info.command,
      args = [info.path],
      env = { CMCOMP_URL: location.origin, CMCOMP_BRIDGE_KEY: value.bridgeKey };
    const code =
      type === "JSON"
        ? JSON.stringify(
            { mcpServers: { cmcomp: { command, args, env } } },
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
    try {
      await navigator.clipboard.writeText(code);
      copy(type);
    } catch {
      copy(code);
    }
  }
  return (
    <section className="agent-local">
      <div className="settings-title">
        <div>
          <small>CMComp · 当前设备</small>
          <h1>本地设置</h1>
        </div>
        <button onClick={onBack}>返回</button>
        <button
          className="primary"
          onClick={() => {
            save(value);
            say("已保存本机设置");
          }}
        >
          <Check />
          保存设置
        </button>
      </div>
      <div className="settings-grid">
        <div>
          <section className="panel agent-box">
            <h3>
              <Sparkles />
              模型接口
            </h3>
            <small>兼容支持工具调用的 Chat Completions 接口。</small>
            <label>
              接口地址
              <input
                value={value.base || ""}
                placeholder="https://api.openai.com/v1 或本机接口"
                onChange={(e) =>
                  set({ base: e.target.value.trim(), searchMode: "auto" })
                }
              />
            </label>
            <label>
              模型名称
              <input
                placeholder="服务商提供的模型 ID"
                value={value.model || ""}
                onChange={(e) => set({ model: e.target.value.trim() })}
              />
            </label>
            <Secret
              label="API Key"
              value={value.key}
              placeholder="本机免密服务可留空"
              set={(key) => set({ key: key.trim() })}
            />
            <ModelPicker value={value} set={set} />
            {check("remember", "在这台设备记住模型密钥")}
            <small>
              默认仅本次窗口使用。勾选后以明文保存在此客户端本地存储，个人备份不含密钥。
            </small>
            {check("expandSearch", "社团列表扩展搜索")}
            <small>
              配置模型后，自动补充日文原名和常用别称。仅向模型发送搜索词。
            </small>
            {value.expandSearch && (
              <>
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
            {check("starredCuts", "允许助手读取星标社团头图")}
            <small>
              {
                "分析偏好时，开启后自动向模型发送星标社团头图样本。关闭时仅提供社团名，助手可据此搜索 Circle.ms。"
              }
            </small>
            <button disabled={testing} onClick={test}>
              <Plug />
              {testing ? "测试中…" : "测试模型连接"}
            </button>
            {report && <p role="status">{tr(report)}</p>}
            <small>
              {modelProxy
                ? "通过本机服务访问模型。"
                : "浏览器直接访问模型，接口需允许本站跨域访问。"}
              品书助手可以搜索官网和本地清单。发送品书原图或修改数据前会先询问。
            </small>
            <button
              className="primary"
              onClick={() => {
                save(value);
                onChat();
              }}
            >
              <Sparkles />
              保存并打开品书助手
            </button>
          </section>
          <section className="panel agent-box">
            <h3>
              <RefreshCw />
              社交媒体
            </h3>
            {!mobile && (
              <>
                <small>
                  已登录的 Chrome 可通过扩展读取社团原帖和配图。
                  {desktop
                    ? "使用「连接 X 网页」时，专用窗口会在登录成功后自动关闭。"
                    : "在本站点击扩展图标，开启 X 和 Circle.ms 网页连接。"}
                </small>
                <XConnection />
              </>
            )}
            <small>
              Bluesky 使用公开接口。采集仅处理已填主页的社团，每批最多 10
              个新账号。相同结果缓存 6 小时。
            </small>
          </section>
        </div>
        <div>
          {mobile ? (
            <small>
              应用和场馆地图已就绪。个人清单和本地图片保存在这台设备上。
            </small>
          ) : (
            <OfflinePack t={t} />
          )}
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
                {value.enabled && (
                  <>
                    {check("writable", "允许 MCP 写入当前清单")}
                    <Secret
                      label="MCP 连接密钥"
                      value={value.bridgeKey}
                      set={(bridgeKey) => set({ bridgeKey: bridgeKey.trim() })}
                    />
                    <button onClick={() => set({ bridgeKey: newKey() })}>
                      重新生成密钥
                    </button>
                    <small>
                      {value.bridgeKey !== options.bridgeKey || !options.enabled
                        ? "请先保存设置，再复制配置"
                        : tr(status)}
                    </small>
                    {info &&
                      value.bridgeKey &&
                      options.enabled &&
                      value.bridgeKey === options.bridgeKey && (
                        <>
                          <div className="agent-buttons">
                            {["TOML", "JSON"].map((type) => (
                              <button key={type} onClick={() => config(type)}>
                                <Copy size={15} />
                                {copied === type
                                  ? "已复制"
                                  : type === "TOML"
                                    ? "复制 Codex 配置"
                                    : "复制 JSON"}
                              </button>
                            ))}
                          </div>
                          <small>
                            配置包含连接密钥，粘贴到自己的 MCP 客户端。
                          </small>
                          {copied.length > 6 && (
                            <textarea readOnly value={copied} />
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
          <section className="panel agent-box">
            <h3>
              <WandSparkles />
              内置技能
            </h3>
            <button
              onClick={() => {
                save(value);
                onExplore();
              }}
            >
              按标记偏好筛选社团
              <ChevronRight />
            </button>
            {onScan && (
              <button
                onClick={() => {
                  save(value);
                  onScan();
                }}
              >
                <Sparkles size={16} />
                从社交媒体寻找品书
                <ChevronRight />
              </button>
            )}
            <small>
              启动技能时会保存当前设置。自动关联仅补全可确定届次和来源的空白品书。
            </small>
          </section>
        </div>
      </div>
    </section>
  );
}
