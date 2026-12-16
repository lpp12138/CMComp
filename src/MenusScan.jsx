import { xHandle } from "./menuSearch.js";
import { tr } from "./i18n.js";
import { XConnection } from "./XConnection.jsx";
import React, { useState, useRef, useEffect } from "react";
import { ExternalLink, Sparkles, Settings2 } from "lucide-react";
import "./scan.css";

const labels = {
  "no-x": "未找到 X 账号",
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
          {post.images.map((src, i) => (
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
                referrerPolicy="no-referrer"
              />
            </button>
          ))}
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
  grokAvailable,
  booths,
  event,
  scan,
  apply,
  onSettings,
  onClose,
}) {
  const [grok, setGrok] = useState(!!grokAvailable);
  const [circleId, selectCircle] = useState("");
  const [missing, emptyOnly] = useState(false);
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
  const accountCount = grok
    ? new Set(targets.map(xHandle).filter(Boolean)).size
    : 0;
  const selected = grok && targets.find((b) => String(b.id) === circleId);
  const byId = new Map(targets.map((b) => [b.id, b]));
  const counts = {};
  for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
  const busy = !!phase;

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
    setRows([]);
    setPhase("正在寻找品书…");
    say("");
    fail("");
    try {
      const results = await scan(
        selected ? [selected] : targets,
        request.signal,
        selected ? "name" : grok,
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
      if (auto && batch.length) await save(batch);
      else
        say(
          auto
            ? "本批没有可自动补齐的品书，已有内容未改动。"
            : "已完成预览，未写入。",
        );
    } catch (err) {
      if (request.signal.aborted) say("已停止查找，可从缓存继续。");
      else fail(err.name === "TimeoutError" ? "Grok X 搜索超时" : err.message);
    } finally {
      controller.current = null;
      setPhase("");
    }
  }
  return (
    <section className="ms-scan">
      <div className="ms-line">
        <strong>
          {event} · {targets.length} 个摊位
        </strong>
        <label className="check">
          <input
            type="checkbox"
            disabled={busy}
            checked={marked}
            onChange={(e) => {
              only(e.target.checked);
              setRows([]);
              say("");
              fail("");
            }}
          />
          仅星标
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={missing}
            disabled={busy}
            onChange={(e) => {
              emptyOnly(e.target.checked);
              setRows([]);
              say("");
              fail("");
            }}
          />
          仅缺少品书
        </label>
      </div>
      {grokAvailable && (
        <label className="check">
          <input
            type="checkbox"
            checked={grok}
            disabled={busy}
            onChange={(e) => {
              setGrok(e.target.checked);
              setRows([]);
              fail("");
              say("");
            }}
          />
          {tr("使用 Grok 搜索 X")}
        </label>
      )}
      {grok && (
        <label>
          {tr("X 搜索范围")}
          <select
            style={{ width: "100%" }}
            disabled={busy}
            value={selected ? circleId : ""}
            onChange={(e) => {
              selectCircle(e.target.value);
              setRows([]);
              fail("");
              say("");
            }}
          >
            <option value="">{tr("按已知 X 账号批量查找")}</option>
            {targets
              .filter((b) => b.name)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.space} · {b.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {selected ? (
        <small>
          {tr("仅发送届次和所选社团名，可能产生搜索费用。请手动确认候选。")}
        </small>
      ) : grok ? (
        <small>
          {accountCount}{" "}
          {tr(
            "个 X 账号，每批最多 5 个。仅发送届次和公开账号，可能产生搜索费用，无需登录 X。",
          )}
        </small>
      ) : (
        <small>
          仅查询已填写的 Bluesky 或 X 账号，每批最多 10 个新账号，结果缓存 6
          小时。X 从 CMComp 已登录的网页读取原帖和配图。
        </small>
      )}
      {!selected && (
        <p>
          自动查找只补齐空白品书，优先核对本届原帖、品书关键词和单张配图。多图或版本不明时请手动选择。
        </p>
      )}
      <div className="ms-line">
        {!selected && (
          <button
            type="button"
            className="primary"
            disabled={
              busy || !targets.length || (grok && !selected && !accountCount)
            }
            onClick={() => run(true)}
          >
            <Sparkles />
            {counts.deferred ? "继续查找" : "寻找并补齐品书"}
          </button>
        )}
        <button
          type="button"
          disabled={
            busy || !targets.length || (grok && !selected && !accountCount)
          }
          onClick={() => run(false)}
        >
          {counts.deferred ? "预览下一批" : "仅预览"}
        </button>
        <button
          type="button"
          title="接口设置"
          disabled={busy}
          onClick={onSettings}
        >
          <Settings2 />
          设置
        </button>
      </div>
      {phase && (
        <div role="status" className="ms-line">
          {grok && phase === "正在寻找品书…"
            ? tr("Grok 正在搜索 X 并核对原帖…")
            : tr(phase)}
          {phase === "正在寻找品书…" && (
            <button type="button" onClick={() => controller.current?.abort()}>
              停止
            </button>
          )}
        </div>
      )}
      {error && <p role="alert">{tr(error)}</p>}
      {message && <p role="status">{tr(message)}</p>}
      {rows.length > 0 && (
        <small>
          {Object.entries(counts)
            .map(([k, v]) => tr(labels[k] || k) + " " + v)
            .join(" · ")}
        </small>
      )}
      {!!counts["x-login"] && (
        <XConnection disabled={busy} resume={() => run(lastMode.current)} />
      )}
      {!!counts["no-x"] && (
        <p>{tr("没有 X 账号时，可在搜索范围选择社团名预览。")}</p>
      )}
      {!!counts.missing && <p>未填主页的摊位可在摊位详情补充社交链接。</p>}
      {!!counts.blocked && (
        <p>平台限制或接口异常，请稍后重试。已完成的账号会使用缓存。</p>
      )}
      {rows
        .filter((r) => byId.has(r.id) && r.candidates.length > 0)
        .map((r) => {
          const b = byId.get(r.id);
          return (
            <details key={r.id}>
              <summary>
                {b.hall} {b.space} · {b.name}（{r.candidates.length}）
                {b.menuUrl || b.imageUrl ? " 已有品书" : " 待核对"}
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
      {rows.some((r) => !r.candidates.length) && (
        <details>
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
