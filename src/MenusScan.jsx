import { searchNames } from "../agent/webSearch.js";
import { tr } from "./i18n.js";
import { XConnection } from "./XConnection.jsx";
import React, { useState, useRef, useEffect } from "react";
import { ExternalLink, Sparkles, Settings2 } from "lucide-react";
import "./scan.css";

const labels = {
  missing: "未填社交主页",
  unsupported: "请手动查看主页",
  "x-login": "需登录 X",
  "x-unavailable": "X 账号不可用",
  blocked: "平台暂不可用或已限流",
  deferred: "待下一批",
  empty: "近期未找到品书",
  ready: "有候选",
};
const uploaded = (url) =>
  /^(blob:|\/media\/|https?:\/\/(?!pbs\.twimg\.com\/)[^/]+\/media\/)/.test(url);

function Candidate({ post, b, save, busy }) {
  const [image, choose] = useState(
    post.images.length === 1 ? post.images[0] : "",
  );
  const [failed, setFailed] = useState([]);
  const keep = uploaded(b.imageUrl);
  return (
    <div className="ms-post">
      <a href={post.menuUrl} target="_blank" rel="noreferrer">
        查看原帖 {post.date?.slice(0, 10)} <ExternalLink size={14} />
      </a>
      <p>{post.text}</p>
      <small>{tr(post.reason)}</small>
      {!keep && post.images.length > 0 && (
        <div className="ms-photos">
          {post.images.map((src, i) =>
            failed.includes(src) ? (
              <a key={src} href={post.menuUrl} target="_blank" rel="noreferrer">
                {tr("配图加载失败，查看原帖")} <ExternalLink size={14} />
              </a>
            ) : (
              <button
                type="button"
                key={src}
                title={"选择配图 " + (i + 1)}
                aria-pressed={image === src}
                onClick={() => choose(image === src ? "" : src)}
              >
                <img
                  src={src}
                  alt={"配图 " + (i + 1)}
                  loading="lazy"
                  onError={() => {
                    setFailed((old) => [...old, src]);
                    choose((old) => (old === src ? "" : old));
                  }}
                  referrerPolicy="no-referrer"
                />
              </button>
            ),
          )}
        </div>
      )}
      {keep && <small>保留上传的品书图</small>}
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          save([
            {
              id: b.id,
              menuUrl: post.menuUrl,
              ...(!keep && image ? { imageUrl: image } : {}),
            },
          ])
        }
      >
        {b.menuUrl && b.menuUrl !== post.menuUrl ? "替换原帖" : "关联原帖"}
        {!keep && image ? "和所选配图" : ""}
      </button>
    </div>
  );
}

export default function MenusScan({
  provider,
  model,
  booths,
  event,
  scan,
  apply,
  onSettings,
  onClose,
}) {
  const [source, setSource] = useState("auto");
  const canSearch = provider && provider !== "reader";
  const online = canSearch && source !== "reader";
  const [group, show] = useState("");
  const [pending, stage] = useState([]);
  const [circleId, selectCircle] = useState("");
  const [missing, emptyOnly] = useState(
    booths.length > 1 &&
      booths.some((b) => !b.menuUrl && !b.imageUrl && b.marked),
  );
  const [marked, only] = useState(() => booths.some((b) => b.marked));
  const [rows, setRows] = useState([]);
  const [phase, setPhase] = useState("");
  const [message, say] = useState("");
  const [error, fail] = useState("");
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  const targets = booths.filter(
    (b) => (!marked || b.marked) && (!missing || (!b.imageUrl && !b.menuUrl)),
  );
  const selected = targets.find((b) => String(b.id) === circleId);
  const scope = selected ? [selected] : targets;
  const byId = new Map(targets.map((b) => [b.id, b]));
  const counts = {};
  for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
  const busy = !!phase;
  const actionable = pending.filter((item) => {
    const b = byId.get(item.id);
    return b && !b.imageUrl && !b.menuUrl;
  });
  const available = new Set(actionable.map((b) => b.id));
  const groups = { fill: [], review: [], other: [] };
  for (const row of rows) {
    if (!byId.has(row.id)) continue;
    groups[
      !row.candidates.length
        ? "other"
        : available.has(row.id)
          ? "fill"
          : "review"
    ].push(row);
  }
  const active = groups[group]?.length
    ? group
    : groups.fill.length
      ? "fill"
      : groups.review.length
        ? "review"
        : "other";
  function reset() {
    setRows([]);
    stage([]);
    show("");
    say("");
    fail("");
  }

  async function save(batch) {
    setPhase("写入中…");
    fail("");
    try {
      const count = await apply(batch);
      say("已更新 " + count + " 个摊位。");
    } catch (err) {
      fail(err.message);
    } finally {
      setPhase("");
    }
  }
  const lastMode = useRef(false);
  async function run(auto) {
    lastMode.current = auto;
    const request = new AbortController();
    controller.current = request;
    reset();
    setPhase("正在寻找品书…");
    try {
      const results = await scan(
        scope,
        request.signal,
        online ? source : "reader",
        setPhase,
      );
      request.signal.throwIfAborted();
      setRows(results);
      const batch = [];
      for (const { id, candidates } of results) {
        const b = byId.get(id);
        const posts = candidates.filter((c) => c.confident);
        if (!b || posts.length !== 1 || b.menuUrl || b.imageUrl) continue;
        const post = posts[0];
        batch.push({ id, menuUrl: post.menuUrl, imageUrl: post.images[0] });
      }
      stage(batch);
      if (auto && batch.length) await save(batch);
      else
        say(
          auto
            ? "本批没有可自动补齐的品书，已有内容未改动。"
            : "已完成预览，未写入。",
        );
    } catch (err) {
      if (request.signal.aborted) say("已停止查找，可从缓存继续。");
      else fail(err.name === "TimeoutError" ? "品书搜索超时" : err.message);
    } finally {
      controller.current = null;
      setPhase("");
    }
  }
  return (
    <section className="ms-scan">
      <div className="ms-model">
        <Sparkles size={20} />
        <div>
          <strong>{provider ? model : tr("网页查找")}</strong>
          <small>
            {online
              ? searchNames[provider] + " · " + tr("联网查找并核对原帖")
              : provider
                ? tr("读取社交主页，由 AI 核对原帖")
                : tr("配置模型后可用 AI 核对品书")}
          </small>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onSettings}
          aria-label={tr("接口设置")}
          title={tr("接口设置")}
        >
          <Settings2 />
        </button>
      </div>
      <div className="ms-line ms-scope">
        <strong>
          {event} · {scope.length} {tr("个摊位")}
        </strong>
        <label className="check">
          <input
            type="checkbox"
            disabled={busy}
            checked={marked}
            onChange={(e) => {
              only(e.target.checked);
              selectCircle("");
              reset();
            }}
          />
          仅星标
        </label>
        <label className="check">
          <input
            type="checkbox"
            disabled={busy}
            checked={missing}
            onChange={(e) => {
              emptyOnly(e.target.checked);
              selectCircle("");
              reset();
            }}
          />
          仅缺少品书
        </label>
      </div>
      {booths.length > 1 && (
        <select
          aria-label={tr("查找范围")}
          disabled={busy}
          value={selected ? circleId : ""}
          onChange={(e) => {
            selectCircle(e.target.value);
            reset();
          }}
        >
          <option value="">{tr("全部符合条件的摊位")}</option>
          {targets.map((b) => (
            <option key={b.id} value={b.id}>
              {b.space} · {b.name}
            </option>
          ))}
        </select>
      )}
      {canSearch && (
        <div className="ms-groups">
          {Object.entries({
            auto: "自动查找",
            name: "按社团名",
            reader: "社交主页",
          }).map(([value, label]) => (
            <button
              type="button"
              key={value}
              aria-pressed={value === source}
              disabled={busy}
              onClick={() => {
                setSource(value);
                reset();
              }}
            >
              {tr(label)}
            </button>
          ))}
        </div>
      )}
      {provider && (
        <small>
          {tr(
            "仅发送届次、社团名、摊位号、公开账号和候选帖摘要。搜索和核对可能计费。",
          )}
        </small>
      )}
      {provider && (
        <small>
          {tr(
            online && source === "name"
              ? "按社团名匹配，请核对账号和摊位"
              : "仅自动补齐已核实的空白品书，已有内容不变。",
          )}
        </small>
      )}
      {!busy && (
        <div className="ms-actions">
          {online && source === "name" ? null : !provider ? (
            <button className="primary" type="button" onClick={onSettings}>
              {tr("接口设置")}
            </button>
          ) : actionable.length ? (
            <button
              type="button"
              className="primary"
              onClick={() => save(actionable)}
            >
              <Sparkles />
              {tr("补齐已核实项")} · {actionable.length}
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={!scope.length}
              onClick={() => run(true)}
            >
              <Sparkles />
              {tr(counts.deferred ? "继续查找" : "寻找并补齐品书")}
            </button>
          )}
          <button
            type="button"
            className={online && source === "name" ? "primary" : undefined}
            disabled={!scope.length}
            onClick={() => run(false)}
          >
            {tr(counts.deferred ? "预览下一批" : "仅预览")}
          </button>
        </div>
      )}
      {phase && (
        <div role="status" className="ms-line ms-progress">
          <span>{tr(phase)}</span>
          {phase !== "写入中…" && (
            <button type="button" onClick={() => controller.current?.abort()}>
              停止
            </button>
          )}
        </div>
      )}
      {rows.some((row) => row.fallback) && (
        <small>{tr("联网查找失败，已改用社交主页")}</small>
      )}
      {error && <p role="alert">{tr(error)}</p>}
      {message && <p role="status">{tr(message)}</p>}
      {!!rows.length && (
        <div className="ms-groups">
          {Object.entries({
            fill: "可补齐",
            review: "需核对",
            other: "其他摊位",
          }).map(([id, title]) => (
            <button
              key={id}
              type="button"
              aria-pressed={active === id}
              disabled={!groups[id].length}
              onClick={() => show(id)}
            >
              {tr(title)} <b>{groups[id].length}</b>
            </button>
          ))}
        </div>
      )}
      {rows.length > 0 && active === "other" && (
        <small>
          {Object.entries(counts)
            .filter(([k]) => k !== "ready")
            .map(([k, v]) => tr(labels[k] || k) + " " + v)
            .join(" · ")}
        </small>
      )}
      {!!counts["x-login"] && (
        <XConnection disabled={busy} resume={() => run(lastMode.current)} />
      )}
      {!!counts.missing && <p>未填主页的摊位可在摊位详情补充社交链接。</p>}
      {!!counts.blocked && (
        <p>平台限制或接口异常，请稍后重试。已完成的账号会使用缓存。</p>
      )}
      {active !== "other" &&
        groups[active].map((r, i) => {
          const b = byId.get(r.id);
          return (
            <details key={r.id} open={i === 0}>
              <summary>
                {b.hall} {b.space} · {b.name}（{r.candidates.length}）
                {tr(
                  b.menuUrl || b.imageUrl
                    ? "已有品书"
                    : active === "fill"
                      ? "可补齐"
                      : "待核对",
                )}
              </summary>
              {r.candidates.map((p) => (
                <Candidate
                  key={p.menuUrl}
                  b={b}
                  post={p}
                  busy={busy}
                  save={save}
                />
              ))}
            </details>
          );
        })}
      {active === "other" && groups.other.length > 0 && (
        <details open>
          <summary>查看其他摊位状态</summary>
          {rows
            .filter((r) => byId.has(r.id) && !r.candidates.length)
            .map((r) => {
              const b = byId.get(r.id);
              return (
                <p key={r.id}>
                  {b.space} · {b.name} · {tr(labels[r.status] || r.status)}{" "}
                  {b.socialUrl && (
                    <a href={b.socialUrl} target="_blank" rel="noreferrer">
                      主页
                      <ExternalLink size={14} />
                    </a>
                  )}
                </p>
              );
            })}
        </details>
      )}
      <button
        type="button"
        disabled={phase === "写入中…"}
        onClick={() => {
          controller.current?.abort();
          onClose();
        }}
      >
        关闭
      </button>
    </section>
  );
}
