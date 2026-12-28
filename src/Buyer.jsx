import { CircleTimeoutSettings } from "./CircleTimeoutSettings.jsx";
import { circleTimeouts } from "./circleTimeout.js";
import { language, locale, tr } from "./i18n.js";
import { dayNumbers } from "./events.js";
import React, { useState } from "react";
import { writeFavorites, favorites, readFavorites } from "./circle.js";
import { connectExtension, disconnectExtension } from "./browserTools.js";
import { nativeCatalog, mobile } from "./runtime.js";
import { agentRequest } from "./agent.js";
import { personalApi } from "./personal.js";
import { PrintOutput, requestDownload } from "./PrintOutput.jsx";
import { saveBackup } from "./saveBackup.js";
import { refreshCircle } from "./circleSync.js";
import {
  ExternalLink,
  Search,
  Upload,
  Download,
  RefreshCw,
  X,
} from "lucide-react";
async function readPackage(file, kind) {
  const text = await file.text();
  if (/^\uFEFF?Header,ComicMarketCD-ROMCatalog,/.test(text))
    throw Error("这是官方收藏 CSV，请使用上方的「选择官方 CSV」。");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error("无法读取文件，请选择 CMComp 的 JSON " + kind + "。");
  }
  if (kind === "社团图包" && data?.workspace)
    throw Error("这是个人备份，请在下方「备份或迁移个人数据」中恢复。");
  if (kind === "个人备份" && data?.format === "cmcomp-cuts-C109")
    throw Error("这是缩略图文件，请使用「导入社团图包」。");
  return data;
}
export function CircleRefresh({ event = "C109", onUpdated, onLogin }) {
  const ctrl = React.useRef(null);
  const [phase, set] = useState("");
  const [message, say] = useState("");
  React.useEffect(() => () => ctrl.current?.abort(), []);
  React.useEffect(() => {
    if (phase !== "done") return;
    const timer = setTimeout(() => {
      say("");
      set("");
    }, 6000);
    return () => clearTimeout(timer);
  }, [phase]);
  if (event !== "C109") return null;
  async function refresh() {
    if (ctrl.current) {
      ctrl.current.abort();
      return;
    }
    const request = new AbortController();
    ctrl.current = request;
    set("busy");
    try {
      const result = await refreshCircle({
        event,
        signal: request.signal,
        report: say,
      });
      request.signal.throwIfAborted();
      if (result.login) {
        set("login");
        say("请连接 Circle.ms 后重试");
        return;
      }
      const { added, updated, matched, skipped, partial } = result;
      set(partial || skipped ? "partial" : "done");
      say(
        (partial ? tr("仅更新当前可见收藏") + " · " : "") +
          tr(
            "新增 {added} · 更新 {updated} · 社交主页 {linked} · 配图 {matched}",
          )
            .replace("{added}", added)
            .replace("{updated}", updated)
            .replace("{linked}", result.linked)
            .replace("{matched}", matched) +
          (skipped ? " · " + tr("未匹配 ") + skipped : ""),
      );
    } catch (error) {
      set(request.signal.aborted ? "" : "error");
      say(request.signal.aborted ? "已取消更新" : error.message);
    } finally {
      ctrl.current = null;
      await onUpdated?.();
    }
  }
  return (
    <div className="circle-refresh">
      <button type="button" aria-busy={phase === "busy"} onClick={refresh}>
        {phase === "busy" ? <X /> : <RefreshCw />}
        {phase === "busy"
          ? "取消更新"
          : phase === "error"
            ? "重试从 Circle 更新"
            : "从 Circle 更新"}
      </button>
      {message && (
        <div
          className="circle-result"
          role={phase === "error" ? "alert" : "status"}
        >
          {tr(message)}
          {phase === "login" && onLogin && (
            <button type="button" onClick={onLogin}>
              连接
            </button>
          )}
          {phase !== "busy" && (
            <button
              type="button"
              className="flat"
              aria-label="关闭更新结果"
              onClick={() => {
                set("");
                say("");
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
export function CirclePanel({ t, run, done, initial, onSearch, extension }) {
  const [{ message: exportStatus, saving }, setBackup] = useState({});
  function setExportStatus(message, saving = false) {
    setBackup({ message, saving });
  }
  const [csvStatus, setCsvStatus] = useState("");
  React.useEffect(() => setCsvStatus(""), [t.booths]);
  const [csvFile, setCsvFile] = useState(null);
  const counts = React.useMemo(() => {
    let included = 0,
      missing = 0;
    if (t.personal && t.event === "C109") {
      for (const booth of t.booths) {
        if (booth.marked === false) continue;
        if (booth.rawRow?.[0] === "Circle") included++;
        else if (booth.sourceId) missing++;
      }
    }
    return { included, missing };
  }, [t.personal, t.event, t.booths]);
  function downloadFavorites() {
    try {
      const result = requestDownload(
        new Blob([writeFavorites(t.booths)], {
          type: "text/csv;charset=utf-8",
        }),
        "WebCatalog109-CMComp.csv",
      );
      if (result.status === "ready") {
        setCsvStatus("");
        setCsvFile(result);
      } else setCsvStatus(result.status);
    } catch {
      setCsvStatus("error");
    }
  }
  const checking = !nativeCatalog && extension === undefined;
  const probeError = !nativeCatalog && extension?.probeError;
  const outdated =
    !nativeCatalog && extension && !probeError && !extension.directoryPages;
  const ready =
    nativeCatalog || (extension?.enabled && extension.directoryPages);
  const [result, preview] = useState(initial);
  React.useEffect(() => {
    preview(initial);
  }, [initial]);
  const [keyword, type] = useState("");
  const [connection, report] = useState("");
  const [waiting, waitForLogin] = useState(false);
  React.useEffect(() => {
    if (!waiting) return;
    const request = new AbortController();
    let timer,
      failures = 0;
    const duration = circleTimeouts().minutes * 60000;
    const end = Date.now() + duration;
    function expire() {
      request.abort();
      clearTimeout(timer);
      report("登录等待超时，请重新连接。");
      waitForLogin(false);
    }
    const deadline = setTimeout(expire, duration);
    async function check() {
      if (Date.now() >= end) return expire();
      try {
        const result = await agentRequest(
          "webcatalog",
          { action: "watch" },
          request.signal,
        );
        if (request.signal.aborted) return;
        if (Date.now() >= end) return expire();
        failures = 0;
        if (result.status === "login") report(result.message);
        else {
          report(
            result.status === "ready"
              ? "已连接 Circle.ms，目录将在后台读取。"
              : result.status === "idle"
                ? "登录窗口已关闭，可重新连接。"
                : result.message,
          );
          waitForLogin(false);
          return;
        }
      } catch (error) {
        if (request.signal.aborted) return;
        if (++failures >= 3) {
          report(error.message);
          waitForLogin(false);
          return;
        }
      }
      timer = setTimeout(check, 2500);
    }
    timer = setTimeout(check, 2000);
    return () => {
      request.abort();
      clearTimeout(timer);
      clearTimeout(deadline);
    };
  }, [waiting]);
  return (
    <>
      {t.event === "C109" ? (
        <>
          {mobile ? (
            <p>
              {tr(
                "在本机登录 Circle.ms，登录成功后窗口自动关闭。收藏、颜色和备注会同步到官网。",
              )}
            </p>
          ) : nativeCatalog ? (
            <p>
              本机桌面版通过官网窗口直接同步收藏、颜色和备注。取消收藏的范围沿用官网设置。CSV
              仅用于可选备份和历史数据导入。
            </p>
          ) : checking ? (
            <p role="status">正在检查浏览器扩展…</p>
          ) : probeError ? (
            <p role="alert">{tr(probeError)}</p>
          ) : outdated ? (
            <p role="status">
              {tr("请更新 CMComp 扩展至 1.3.4 或更高版本，然后重新打开应用。")}
            </p>
          ) : (
            <p>
              {ready
                ? "已连接浏览器扩展"
                : "桌面版 Chrome 或 Edge 可在此窗口连接。手机和 Safari 暂不支持直连。"}
            </p>
          )}
          <CircleTimeoutSettings waiting={waiting} />
          <div className="links">
            {probeError ? (
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(new Event("cmcomp-extension"))
                }
              >
                重试
              </button>
            ) : (
              !checking &&
              !outdated && (
                <button
                  type="button"
                  onClick={() =>
                    run(async () => {
                      waitForLogin(false);
                      report("正在检查目录登录状态…");
                      try {
                        if (!nativeCatalog) await connectExtension(language);
                        const result = await agentRequest("webcatalog", {
                          action: "resume",
                        });
                        waitForLogin(result.status === "login");
                        report(
                          result.status === "ready"
                            ? "已连接 Circle.ms，目录将在后台读取。"
                            : result.message,
                        );
                      } catch (error) {
                        report(error.message);
                      }
                    })
                  }
                >
                  {ready ? "登录 Circle.ms" : "连接 Circle.ms"} <ExternalLink />
                </button>
              )
            )}
            {!nativeCatalog && extension?.enabled && (
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    waitForLogin(false);
                    await disconnectExtension();
                    report("");
                  })
                }
              >
                断开扩展
              </button>
            )}
            <a href={favorites} target="_blank" rel="noreferrer">
              官方收藏 <ExternalLink />
            </a>
          </div>
          {!nativeCatalog && (
            <a
              target="_blank"
              rel="noreferrer"
              href="https://github.com/lpp12138/CMComp/releases/latest/download/CMComp-X.zip"
            >
              下载 Chrome 扩展 <Download size={14} />
            </a>
          )}
          {connection && <small role="status">{tr(connection)}</small>}
          {onSearch && ready && (
            <div className="search">
              <input
                type="search"
                placeholder="搜索官方目录中的社团"
                value={keyword}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.nativeEvent.isComposing ||
                    e.nativeEvent.keyCode === 229
                  )
                    return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (keyword.trim()) onSearch(keyword.trim());
                  }
                }}
              />
              <button type="button" onClick={() => onSearch(keyword.trim())}>
                <Search />
                社团浏览器
              </button>
            </div>
          )}
          <details open={!!result}>
            <summary>导入已有 CSV（可选）</summary>
            <small>
              在官方收藏页选择「オプション → 外部連携 →
              CSVインポート・エクスポート →
              CSVを保存」。在下方选择导出的原始文件。
            </small>
            <label className="picker">
              <Upload size={18} /> 选择官方 CSV
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => {
                  const file = e.target.files[0];
                  e.target.value = "";
                  if (file)
                    run(async () => {
                      preview(null);
                      preview(readFavorites(await file.text()));
                    });
                }}
              />
            </label>
            {result && (
              <div className="preview">
                <strong>C109 · 共 {result.rows.length} 个收藏</strong>
                <p>
                  {dayNumbers(t.event)
                    .map(
                      (n) =>
                        "Day " +
                        n +
                        " · " +
                        result.rows.filter((b) => b.day === n).length,
                    )
                    .join("　")}
                </p>
                {result.skipped.length > 0 && (
                  <small>未匹配 {result.skipped.length} 条，已跳过</small>
                )}
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    run(async () => {
                      const r = await personalApi("favorites", "POST", {
                        rows: result.rows,
                      });
                      done(
                        tr("新增 ") +
                          r.added +
                          " 个，更新 " +
                          r.updated +
                          " 个",
                      );
                    })
                  }
                >
                  导入个人收藏
                </button>
              </div>
            )}
            <small>
              {t.importedAt
                ? "上次导入 " +
                  new Date(t.importedAt).toLocaleString(locale) +
                  "。"
                : ""}
              仅保存在当前设备的浏览器或应用内。重复导入会合并，保留购买记录和手动备注。不会写回官方或分享给队友。
            </small>
          </details>
          <h3>社团缩略图</h3>
          <small>
            官方 CSV 不含图片。导入后图片保存在个人库，列表和地图可离线查看。
            {t.personal &&
              "本机已有 " +
                t.booths.filter((b) => b.thumbnailUrl).length +
                " 个摊位配图。"}
          </small>
          <label className="picker">
            导入社团图包
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const file = e.target.files[0];
                e.target.value = "";
                if (file)
                  run(async () => {
                    const { matched, skipped } = await personalApi(
                      "cuts",
                      "POST",
                      await readPackage(file, "社团图包"),
                    );
                    if (!matched)
                      throw Error("没有对应摊位，请先导入同届官方收藏");
                    done(
                      "已匹配 " +
                        matched +
                        " 个摊位缩略图，跳过 " +
                        skipped +
                        " 个",
                    );
                  });
              }}
            />
          </label>
          {(counts.included > 0 || counts.missing > 0) && (
            <>
              <h3>导出 Circle 收藏</h3>
              <small>
                可选备份，仅包含原 CSV
                中仍收藏的社团。完整个人库请使用下方个人备份。
              </small>
              <small>
                {tr("可导出 {count} 个收藏").replace(
                  "{count}",
                  counts.included,
                )}
              </small>
              {counts.missing > 0 && (
                <small>
                  {tr(
                    "另有 {count} 个收藏缺少官方 CSV 资料，本次将跳过。",
                  ).replace("{count}", counts.missing)}{" "}
                  可在品书库点击「从 Circle 更新」补全官方收藏资料。
                </small>
              )}
              <button
                type="button"
                disabled={!counts.included || saving}
                onClick={() => run(downloadFavorites)}
              >
                <Download />
                导出收藏 CSV
              </button>
              {csvFile && (
                <PrintOutput result={csvFile} close={() => setCsvFile(null)} />
              )}
              {csvStatus && (
                <small role={csvStatus === "error" ? "alert" : "status"}>
                  {csvStatus === "error"
                    ? tr("收藏 CSV 导出失败，请重试。")
                    : tr("已请求下载收藏 CSV，请检查下载列表。")}
                </small>
              )}
            </>
          )}
        </>
      ) : (
        <p>本届官方目录尚未开放，可使用本地备份。</p>
      )}
      <details>
        <summary>备份或迁移个人数据</summary>
        <button
          type="button"
          disabled={saving}
          aria-busy={saving}
          onClick={() =>
            run(async () => {
              setExportStatus(tr("正在保存…"), true);
              let backup;
              try {
                backup = await personalApi("backup");
              } catch (error) {
                setExportStatus("");
                throw error;
              }
              try {
                const status = await saveBackup(backup);
                setExportStatus(
                  status === "saved"
                    ? tr("个人备份已保存")
                    : status === "cancelled"
                      ? tr("已取消保存个人备份")
                      : tr("已请求下载个人备份，请在浏览器中确认。"),
                );
              } catch {
                setExportStatus(tr("个人备份保存失败，请检查存储空间后重试。"));
              }
            })
          }
        >
          <Download />
          导出个人备份
        </button>
        {exportStatus && <small role="status">{exportStatus}</small>}
        <label>
          从备份恢复
          <input
            type="file"
            disabled={saving}
            accept=".json"
            onChange={(e) => {
              const f = e.target.files[0];
              e.target.value = "";
              if (f && confirm("将用备份替换本机个人数据，确定恢复？"))
                run(async () => {
                  const restored = await personalApi(
                    "restore",
                    "POST",
                    await readPackage(f, "个人备份"),
                  );
                  done(
                    restored.downloadsFailed
                      ? "已恢复个人数据，但离线图片保存失败。请保留备份。"
                      : "已恢复个人数据",
                  );
                });
            }}
          />
        </label>
      </details>
    </>
  );
}
