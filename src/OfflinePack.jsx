import React, { useEffect, useMemo, useRef, useState } from "react";
import { CloudDownload, Download, Trash2 } from "lucide-react";
import { clearPacks, packKeys, packedImage, tripImages } from "./offline.js";
import { offlineCompletion } from "./offlineCompletion.js";
import { clearMenuCache, updateTrip } from "./menuCache.js";
import { OfflineQuota } from "./OfflineQuota.jsx";
import {
  loadScope,
  loadScopeSummaries,
  removeScope,
  saveScope,
} from "./offlineScopes.js";
import {
  rangeError,
  scopeKey,
  scopeOptions,
  selectBooths,
} from "./offlineScope.js";
import { locale, tr } from "./i18n.js";
import { swatches } from "./circle.js";
import "./offline-pack.css";

function label({ day, hall, block, from, to, query, starred, color }) {
  return (
    [
      day && "D" + day,
      hall,
      block,
      (from || to) && (from || "…") + "–" + (to || "…"),
      query?.trim() && "「" + query.trim() + "」",
      color ? tr("收藏色") + " #" + color : starred && tr("仅星标"),
    ]
      .filter(Boolean)
      .join(" · ") || tr("全部")
  );
}

const matches = (n) => tr("匹配 {n} 个社团").replace("{n}", n);
const placement = (b) =>
  [b.day && "D" + b.day, b.hall, b.space].filter(Boolean).join(" ");

// Never request a remote image when opening an offline snapshot.
function OfflineImage({ url, title, saved }) {
  const [image, set] = useState();
  useEffect(() => {
    if (!url || url.startsWith("blob:")) return;
    let active = true,
      object;
    const key = URL.parse(url);
    if (!key) return;
    key.hash = "";
    if (!saved?.has(key.href)) return;
    packedImage(key.href)
      .then((blob) => {
        if (active && blob) {
          object = URL.createObjectURL(blob);
          set({ url, object, saved });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (object) URL.revokeObjectURL(object);
    };
  }, [url, saved]);
  const src = url?.startsWith("blob:")
    ? url
    : image && image.url === url && image.saved === saved
      ? image?.object
      : null;
  return src ? <img loading="lazy" alt={title} src={src} /> : null;
}

function ExpandedScope({ workspace, summary, current, saved }) {
  const [pack, setPack] = useState();
  const [attempt, reload] = useState(0);
  useEffect(() => {
    let live = true;
    setPack(undefined);
    loadScope(workspace, summary.id).then(
      (value) => live && setPack(value),
      () => live && setPack(null),
    );
    return () => {
      live = false;
    };
  }, [workspace, summary.id, attempt]);
  if (!pack)
    return pack === null ? (
      <div className="agent-buttons">
        <small role="alert">{tr("无法读取离线资料")}</small>
        <button type="button" onClick={() => reload((n) => n + 1)}>
          {tr("重新加载")}
        </button>
      </div>
    ) : (
      <small role="status">{tr("正在读取")}</small>
    );
  return <ScopeDetails pack={pack} current={current} saved={saved} />;
}

function ScopeDetails({ pack, current, saved }) {
  const [query, search] = useState("");
  const [limit, show] = useState(25);
  const rows = useMemo(
    () => selectBooths(pack.booths, { query }),
    [pack.booths, query],
  );
  return (
    <>
      <input
        type="search"
        aria-label={tr("搜索离线社团")}
        placeholder={tr("搜索离线社团")}
        value={query}
        onChange={(e) => {
          search(e.target.value);
          show(25);
        }}
      />
      <small>{rows.length ? matches(rows.length) : tr("没有匹配的社团")}</small>
      <ul>
        {rows.slice(0, limit).map((b, index) => {
          const live = current.get(b.id);
          return (
            <li key={b.id ?? index}>
              <strong>
                {b.marked && (
                  <span style={{ color: swatches[b.color] }}>
                    ★{b.color ? " #" + b.color : ""}{" "}
                  </span>
                )}
                {b.name}
              </strong>
              <small>
                {[placement(b), b.author, b.genre].filter(Boolean).join(" · ")}
              </small>
              {[
                ...new Set(
                  [b.description, b.circleNote, b.note].filter(Boolean),
                ),
              ].map((text) => (
                <p key={text}>{text}</p>
              ))}
              {["thumbnailUrl", "secondThumbnailUrl", "imageUrl"].map(
                (field) => (
                  <OfflineImage
                    key={field}
                    saved={saved}
                    url={
                      b[field] ||
                      (live?.[field]?.startsWith("blob:") ? live[field] : null)
                    }
                    title={tr(field === "imageUrl" ? "品书原图" : "社团头图")}
                  />
                ),
              )}
            </li>
          );
        })}
      </ul>
      {limit < rows.length && (
        <button type="button" onClick={() => show(limit + 25)}>
          {tr("更多")}
        </button>
      )}
    </>
  );
}

export function OfflinePack({ t }) {
  const [scope, select] = useState(() => ({
    starred: t.booths.some((b) => b.marked),
  }));
  const [packs, setPacks] = useState();
  const [attempt, reload] = useState(0);
  const [previous, undo] = useState(null);
  const fields = useRef(null);
  const [opened, open] = useState(null);
  const [saved, count] = useState();
  const [progress, report] = useState(null);
  const [failed, retry] = useState(null);
  const [notice, say] = useState("");
  const [actionName, run] = useState("");
  const running = !!actionName;
  const reading = saved === undefined || packs === undefined;
  const task = useRef(null);
  const options = useMemo(() => scopeOptions(t.booths), [t.booths]);
  const current = useMemo(
    () => new Map(t.booths.map((b) => [b.id, b])),
    [t.booths],
  );
  const selectedBooths = useMemo(
    () => selectBooths(t.booths, scope),
    [t.booths, scope],
  );
  const error = rangeError(scope);
  const links = useMemo(
    () => tripImages(t, false, selectedBooths),
    [t, selectedBooths],
  );
  const available = useMemo(() => {
    let n = 0;
    if (saved) for (const url of links) if (saved.has(url)) n++;
    return n;
  }, [links, saved]);
  const complete = available === links.length;
  const { id, event, personal } = t;
  const member = t.me?.id;
  const workspace = useMemo(
    () => ({ id, event, personal, me: { id: member } }),
    [id, event, personal, member],
  );
  useEffect(() => {
    let live = true;
    setPacks(undefined);
    count(undefined);
    loadScopeSummaries(workspace).then(
      (list) => live && setPacks(list),
      () => live && setPacks(null),
    );
    packKeys().then(
      (keys) => live && count(new Set(keys)),
      () => live && count(null),
    );
    return () => {
      live = false;
      task.current?.abort();
    };
  }, [workspace, attempt]);

  function change(next) {
    undo(null);
    select(next);
    retry(null);
    report(null);
    say("");
  }
  async function start(action, pack, clearAutomatic = false) {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    run(action);
    report(null);
    say("");
    let checked = false;
    let failure = "无法保存离线资料";
    try {
      if (action === "clear") {
        failure = "无法读取图片缓存";
        await clearPacks();
        retry(null);
        say("图片缓存已清空");
      } else if (action === "remove") {
        failure = "无法删除离线资料";
        await removeScope(t, pack.id);
        open(null);
        retry(null);
        say("已删除离线资料");
      } else {
        if (clearAutomatic) {
          failure = "图片缓存未完全清空，请重试";
          await clearMenuCache();
          controller.signal.throwIfAborted();
          failure = "无法保存离线资料";
        }
        const scopeId = await saveScope(
          t,
          selectedBooths,
          label(scope),
          scopeKey(scope),
        );
        undo(null);
        if (action === "data") {
          retry(null);
          say("社团资料已保存");
          return;
        }
        failure = "无法读取图片缓存";
        const downloaded = await updateTrip(t, {
          signal: controller.signal,
          selectedBooths,
          scopeId,
          refresh: complete || !!failed?.size,
          retry: failed,
          progress: report,
          deferPrune: true,
          onInterrupted: (remaining) =>
            retry(remaining.size ? remaining : null),
        });
        retry(downloaded.size ? downloaded : null);
        failure = "无法保存离线资料";
        await saveScope(t, selectedBooths, label(scope), scopeKey(scope), {
          failures: downloaded,
        });
        failure = "无法读取图片缓存";
        const { saved, failures } = await offlineCompletion(
          links,
          downloaded,
          controller.signal,
        );
        retry(failures.size ? failures : null);
        count(saved);
        checked = true;
        say(
          failures.size
            ? "部分图片未能下载，已保留原有图片。"
            : "离线资料已备妥",
        );
      }
    } catch (error) {
      say(
        controller.signal.aborted
          ? "已停止"
          : error.name === "QuotaExceededError"
            ? "设备存储空间不足"
            : failure,
      );
    } finally {
      try {
        setPacks(await loadScopeSummaries(t));
      } catch {
        setPacks(null);
      }
      try {
        if (!checked) count(new Set(await packKeys()));
      } catch {
        count(null);
      }
      task.current = null;
      run("");
    }
  }
  return (
    <section className="panel agent-box offline-pack">
      <h3>
        <CloudDownload />
        {tr("离线资料包")} · {t.personal ? tr("我的收藏") : t.name}
      </h3>
      <small>
        {tr("仅含当前清单中已浏览或导入的社团。相同范围再次保存时会更新资料。")}
      </small>
      {previous && (
        <div className="agent-buttons">
          <small role="status">
            {tr("已按当前清单重新筛选，尚未更新离线资料。")}
          </small>
          <button
            type="button"
            disabled={running}
            onClick={() => change(previous)}
          >
            {tr("撤销")}
          </button>
        </div>
      )}
      <fieldset
        ref={fields}
        disabled={running}
        className="offline-scope-fields"
      >
        {Object.entries({ day: "日期", hall: "展馆", block: "区块" }).map(
          ([key, title]) => (
            <label key={key}>
              {tr(title)}
              <select
                value={scope[key] || ""}
                onChange={(e) => change({ ...scope, [key]: e.target.value })}
              >
                <option value="">{tr("全部")}</option>
                {scope[key] && !options[key].includes(scope[key]) && (
                  <option value={scope[key]}>
                    {key === "day" ? "D" : ""}
                    {scope[key]}
                  </option>
                )}
                {options[key].map((value) => (
                  <option key={value} value={value}>
                    {key === "day" ? "D" + value : value}
                  </option>
                ))}
              </select>
            </label>
          ),
        )}
        {Object.entries({ from: "起始号", to: "结束号" }).map(
          ([key, title]) => (
            <label key={key}>
              {tr(title)}
              <input
                type="text"
                inputMode="numeric"
                aria-invalid={!!error}
                value={scope[key] || ""}
                onChange={(e) => change({ ...scope, [key]: e.target.value })}
              />
            </label>
          ),
        )}
        <label>
          {tr("收藏色")}
          <select
            value={scope.color || ""}
            onChange={(e) =>
              change({
                ...scope,
                color: e.target.value,
                starred: !!e.target.value || scope.starred,
              })
            }
          >
            <option value="">{tr("全部")}</option>
            {swatches.slice(1).map((color, index) => (
              <option key={color} value={index + 1}>
                #{index + 1}
              </option>
            ))}
          </select>
        </label>
        <label className="offline-scope-query">
          {tr("社团名、作者或摊位")}
          <input
            type="search"
            value={scope.query || ""}
            maxLength={120}
            onChange={(e) => change({ ...scope, query: e.target.value })}
          />
        </label>
        <div className="agent-buttons">
          <label className="check">
            <input
              type="checkbox"
              checked={!!scope.starred}
              onChange={(e) =>
                change({ ...scope, starred: e.target.checked, color: "" })
              }
            />
            {tr("仅星标")}
          </label>
          <button type="button" onClick={() => change({})}>
            {tr("重置范围")}
          </button>
        </div>
      </fieldset>
      <div className="offline-scope-preview" aria-live="polite">
        <strong>
          {error
            ? tr(error)
            : selectedBooths.length
              ? matches(selectedBooths.length)
              : tr("没有匹配的社团，试试移除条件。")}
        </strong>
        {!!selectedBooths.length && (
          <small>
            {selectedBooths
              .slice(0, 3)
              .map((b) => [placement(b), b.name].join(" "))
              .join(" · ")}
            {selectedBooths.length > 3 && " …"}
          </small>
        )}
      </div>
      <small>
        {tr("下载图片时一并保存社团资料，含品书、社团头图和自定义地图。")}
      </small>
      {reading ? (
        <small role="status">{tr("正在读取")}</small>
      ) : (
        (packs === null || saved === null) && (
          <div className="agent-buttons">
            {packs === null && (
              <small role="alert">{tr("无法读取离线资料")}</small>
            )}
            {saved === null && (
              <small role="alert">{tr("无法读取图片缓存")}</small>
            )}
            <button
              type="button"
              disabled={running}
              onClick={() => reload((n) => n + 1)}
            >
              {tr("重新加载")}
            </button>
          </div>
        )
      )}
      {!!selectedBooths.length &&
        (!links.length ? (
          <small>{tr("此范围没有可下载的图片，仍可保存社团资料。")}</small>
        ) : (
          saved && (
            <strong>
              {tr("已下载")} {available} / {links.length}
            </strong>
          )
        ))}
      <OfflineQuota
        links={links}
        saved={saved}
        failed={failed}
        running={running || reading}
        exhausted={notice === "设备存储空间不足"}
        resume={() => start("images", null, true)}
      />
      {running && (
        <progress
          style={{ width: "100%" }}
          aria-label={tr("离线资料包")}
          value={progress?.done}
          max={progress?.total || 1}
        />
      )}
      <div className="agent-buttons">
        {running ? (
          actionName === "images" && (
            <button type="button" onClick={() => task.current?.abort()}>
              {tr("停止")}
            </button>
          )
        ) : (
          <>
            <button
              type="button"
              className="primary"
              disabled={reading || !selectedBooths.length}
              onClick={() => start("data")}
            >
              {tr("保存社团资料")}
            </button>
            <button
              type="button"
              disabled={
                reading || !saved || !links.length || !selectedBooths.length
              }
              onClick={() => start("images")}
            >
              <Download />
              {tr(
                failed?.size
                  ? "重试"
                  : complete && links.length
                    ? "更新图片"
                    : "下载缺少的图片",
              )}
            </button>
          </>
        )}
      </div>
      <small role="status">
        {running && progress
          ? progress.done + " / " + progress.total
          : tr(notice)}
        {!running && failed?.size ? " (" + failed.size + ")" : ""}
      </small>
      {!!packs?.length && <strong>{tr("已保存的范围")}</strong>}
      {packs?.map((pack) => (
        <details
          className="offline-scope-saved"
          key={pack.id}
          open={opened === pack.id}
          onToggle={(e) => {
            if (e.currentTarget.open) open(pack.id);
            else open((id) => (id === pack.id ? null : id));
          }}
        >
          <summary>
            {pack.label} · {pack.count}
            <small>{new Date(pack.savedAt).toLocaleString(locale)}</small>
          </summary>
          {opened === pack.id && (
            <>
              {pack.filter && (
                <button
                  type="button"
                  disabled={
                    running ||
                    (scopeKey(scope) === scopeKey(pack.filter) && !error)
                  }
                  onClick={() => {
                    change(pack.filter);
                    undo(scope);
                    fields.current?.querySelector("select")?.focus();
                  }}
                >
                  {tr("复用筛选范围")}
                </button>
              )}
              <ExpandedScope
                key={pack.savedAt}
                workspace={workspace}
                summary={pack}
                current={current}
                saved={saved}
              />
              <button
                type="button"
                disabled={reading || running}
                onClick={() =>
                  confirm(tr("删除此范围的离线资料？原清单不受影响。")) &&
                  start("remove", pack)
                }
              >
                <Trash2 />
                {tr("删除资料")}
              </button>
            </>
          )}
        </details>
      ))}
      {!!saved?.size && (
        <div className="agent-buttons">
          <button
            type="button"
            disabled={reading || running}
            onClick={() =>
              confirm(tr("清除本届个人和队伍下载的全部图片？保留社团资料。")) &&
              start("clear")
            }
          >
            <Trash2 />
            {tr("清除全部离线图片")}
          </button>
        </div>
      )}
    </section>
  );
}
