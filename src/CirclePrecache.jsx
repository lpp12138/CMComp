import React, { useEffect, useMemo, useRef, useState } from "react";
import { CloudDownload } from "lucide-react";
import { agentRequest } from "./agent.js";
import { personalApi } from "./personal.js";
import { dayNumbers } from "./events.js";
import { directoryOptions, venues } from "./directoryFilters.js";
import { precacheDirectory } from "./precacheDirectory.js";
import { locale, tr } from "./i18n.js";

// Pace explicit downloads across tab switches. Keep the server's cooldown
// across restarts as well, even when the native reader has been recreated.
const limitKey = "cmcomp.precache.retryAt";
let limitedUntil = 0;
function cooldown() {
  try {
    const saved = Number(localStorage.getItem(limitKey));
    if (Number.isFinite(saved)) limitedUntil = Math.max(limitedUntil, saved);
  } catch {}
  return limitedUntil > Date.now() ? limitedUntil : 0;
}

let nextPageAt = 0;
async function requestPage(route, body, signal) {
  const delay = nextPageAt - Date.now();
  if (delay > 0) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      }, delay);
      function abort() {
        clearTimeout(timer);
        reject(signal.reason);
      }
      signal.addEventListener("abort", abort, { once: true });
    });
  }
  signal.throwIfAborted();
  const until = cooldown();
  if (until)
    throw Object.assign(Error("Circle.ms 已限流，请稍后再试"), {
      status: 429,
      retryAfter: Math.ceil((until - Date.now()) / 1000),
    });
  nextPageAt = Date.now() + 2000;
  return agentRequest(route, body, signal);
}

export function CirclePrecache({
  available,
  connected,
  connect,
  booths,
  refresh,
}) {
  const [scope, setScope] = useState({
    day: "",
    area: "",
    block: "",
    query: "",
  });
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");
  const [count, setCount] = useState(0);
  const [retryAt, setRetryAt] = useState(cooldown);
  const [incomplete, setIncomplete] = useState(0);
  useEffect(() => {
    if (!retryAt) return;
    const timer = setTimeout(() => setRetryAt(0), retryAt - Date.now());
    return () => clearTimeout(timer);
  }, [retryAt]);
  const task = useRef();
  useEffect(() => () => task.current?.abort(), []);
  const cached = useMemo(() => booths?.filter((b) => b.webId).length, [booths]);
  const { blocks } = useMemo(() => directoryOptions(+scope.day), [scope.day]);

  const needsLogin = notice === "请连接 Circle.ms 后重试";

  function change(patch) {
    setScope({ ...scope, ...patch });
    setCount(0);
    setIncomplete(0);
    if (!needsLogin && !retryAt) setNotice("");
  }

  async function start() {
    if (task.current || !available || retryAt) return;
    const controller = new AbortController();
    task.current = controller;
    setRunning(true);
    setNotice("");
    setCount(0);
    setIncomplete(0);
    let committed = 0,
      missing = 0;
    try {
      await precacheDirectory({
        ...scope,
        day: +scope.day,
        query: scope.query.trim(),
        signal: controller.signal,
        request: requestPage,
        async onPage(rows, cutReadAt) {
          controller.signal.throwIfAborted();
          const result = await personalApi(
            "webcatalog",
            "POST",
            { rows, directory: true, precacheCuts: true, cutReadAt },
            "C109",
          );
          committed += rows.length - (result.skipped || 0);
          setCount(committed);
          missing += result.incompleteCuts || 0;
          setIncomplete(missing);
          if (result.skipped) throw Error("未找到与 C109 会场匹配的摊位");
        },
      });
      controller.signal.throwIfAborted();
      setNotice(
        missing
          ? "社团资料已保存"
          : committed
            ? "预缓存完成"
            : "没有匹配的社团",
      );
    } catch (error) {
      // The extension reports its cooldown in the message, native readers
      // attach Retry-After directly. Never repeat a full scan automatically.
      const retry =
        error.retryAfter ?? error.message?.match(/请在 (\d+) 秒后/)?.[1];
      if (
        !controller.signal.aborted &&
        (error.status === 429 ||
          retry != null ||
          error.message?.includes("限流"))
      ) {
        const end = /^\d+$/.test(retry)
          ? Date.now() + Number(retry) * 1000
          : Date.parse(retry);
        limitedUntil =
          Number.isFinite(end) && end > Date.now() ? end : Date.now() + 60000;
        try {
          localStorage.setItem(limitKey, String(limitedUntil));
        } catch {}
        setRetryAt(limitedUntil);
        setNotice("Circle.ms 已限流，请稍后再试");
        return;
      }
      setNotice(
        controller.signal.aborted
          ? "已停止。此前完成的操作已保留。"
          : error.name === "QuotaExceededError"
            ? "设备存储空间不足"
            : error.message || "无法保存离线资料",
      );
    } finally {
      task.current = null;
      setRunning(false);
      // Refresh once even if navigation interrupted the last page.
      if (committed) refresh();
    }
  }

  return (
    <section className="panel agent-box offline-pack">
      <h3>
        <CloudDownload />
        Circle.ms · {tr("预缓存社团资料")}
      </h3>
      <small>
        {tr(
          "从官网逐页读取到本机个人目录。离线时可在「社团列表」查看，不会发布到队伍。",
        )}
      </small>
      {cached != null && (
        <strong>{tr("本机已有 {n} 个官网社团").replace("{n}", cached)}</strong>
      )}
      <fieldset
        disabled={running}
        className="offline-scope-fields precache-fields"
      >
        <label>
          {tr("日期")}
          <select
            value={scope.day}
            onChange={(e) => change({ day: e.target.value, block: "" })}
          >
            <option value="">{tr("全部")}</option>
            {dayNumbers("C109").map((d) => (
              <option key={d} value={d}>
                D{d}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr("展馆")}
          <select
            value={scope.area}
            onChange={(e) => change({ area: e.target.value })}
          >
            <option value="">{tr("全部展馆")}</option>
            {Object.entries(venues).map(([key, name]) => (
              <option key={key} value={key}>
                {tr(name)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr("区块")}
          <select
            value={scope.block}
            onChange={(e) => change({ block: e.target.value })}
          >
            <option value="">{tr("全部区块")}</option>
            {blocks.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        <label className="offline-scope-query">
          {tr("Circle.ms 网页关键词")}
          <input
            type="search"
            maxLength={120}
            value={scope.query}
            onChange={(e) => change({ query: e.target.value })}
          />
        </label>
      </fieldset>
      <small>
        {tr("范围越大，用时和流量越多。离开此页会停止，已缓存的社团会保留。")}
      </small>
      {running && <progress aria-label={tr("预缓存社团资料")} />}
      <div className="agent-buttons">
        {running ? (
          <button type="button" onClick={() => task.current?.abort()}>
            {tr("停止")}
          </button>
        ) : !connected ? (
          <small>{tr("请联网后再预缓存")}</small>
        ) : (
          <>
            {(!available || needsLogin) && (
              <button type="button" onClick={connect}>
                {tr("连接 Circle.ms")}
              </button>
            )}
            {available && (
              <button
                type="button"
                className="primary"
                disabled={!!retryAt}
                onClick={start}
              >
                {tr("预缓存社团资料")}
              </button>
            )}
          </>
        )}
        <small role="status">
          {[
            running ? tr("正在读取") : tr(notice),
            retryAt
              ? tr("重试") + " " + new Date(retryAt).toLocaleTimeString(locale)
              : "",
            count ? tr("本次已缓存 {n} 个社团").replace("{n}", count) : "",
            incomplete
              ? tr("{n} 个社团的头图未存全").replace("{n}", incomplete)
              : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </div>
    </section>
  );
}
