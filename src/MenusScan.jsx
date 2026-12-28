import { MenuScanTimeout, useMenuScanTimeout } from "./MenuScanTimeout.jsx";
import { menuFinding } from "./menuFinding.js";
import { identity, sharedAccounts } from "./mcpScan.js";
import { profile } from "./browserScan.js";
import { menuScope } from "./menuSearch.js";
import { usePreview } from "./ImagePreview.jsx";
import { menuPatch, samePost } from "./menuDecision.js";
import { useMenuImage } from "./menuCache.js";
import { searchNames } from "../agent/webSearch.js";
import { tr } from "./i18n.js";
import { XConnection } from "./XConnection.jsx";
import React, { useState, useRef, useEffect } from "react";
import { ExternalLink, Sparkles, Settings2 } from "lucide-react";
import "./scan.css";

// An existing /i/status link can hide the handle of the matched post.
function sharedPost(item, candidates, shared) {
  return (
    shared.has(profile(item.menuUrl)?.join("/")) ||
    candidates?.some(
      (p) =>
        samePost(p.menuUrl, item.menuUrl) &&
        shared.has(profile(p.menuUrl)?.join("/")),
    )
  );
}

const labels = {
  incomplete: "搜索未完成",
  missing: "未填社交主页",
  unsupported: "请手动查看主页",
  "x-login": "需登录 X",
  "x-unavailable": "X 账号不可用",
  blocked: "平台暂不可用或已限流",
  deferred: "待下一批",
  empty: "近期未找到品书",
  ready: "有候选",
};
// A reader may ignore cancellation. Stop waiting and reject late progress
// before a previous batch can reach automatic writes or replace a retry.
async function searchBatch(request, seconds, scan, progress) {
  const { signal } = request;
  const expired = () =>
    request.abort(new DOMException("timeout", "TimeoutError"));
  const deadline = seconds && Date.now() + seconds * 1000;
  const timer = seconds ? setTimeout(expired, seconds * 1000) : undefined;
  let searching = true;
  let stop;
  const stopped = new Promise((_, reject) => {
    stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
  });
  try {
    const rows = await Promise.race([
      stopped,
      scan((phase) => {
        if (searching && !signal.aborted) progress(phase);
      }),
    ]);
    if (deadline && Date.now() >= deadline) expired();
    signal.throwIfAborted();
    return rows;
  } finally {
    searching = false;
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

const uploaded = (url) =>
  /^(blob:|\/media\/|https?:\/\/(?!pbs\.twimg\.com\/)[^/]+\/media\/)/.test(url);

function Photo({ url, ...props }) {
  const ref = useRef(null);
  const src = useMenuImage(url, ref);
  return <img ref={ref} src={src} {...props} />;
}

function Saved({ b, posts }) {
  const extras = posts.flatMap((post) =>
    post.images
      .filter((url) => url !== b.imageUrl)
      .map((url) => ({ url, post })),
  );
  const images = [b.imageUrl, ...extras.map((item) => item.url)].filter(
    Boolean,
  );
  const preview = usePreview();
  const src = useMenuImage(b.imageUrl);
  return (
    <div className="ms-post">
      <a href={b.menuUrl} target="_blank" rel="noreferrer">
        {tr("查看原帖")} <ExternalLink size={14} />
      </a>
      {b.imageUrl ? (
        <>
          <small>
            {tr(
              !src
                ? "正在缓存品书…"
                : src.startsWith("blob:")
                  ? "品书已缓存到本机"
                  : "未缓存，使用在线图片",
            )}
          </small>
          <button
            className="preview-image"
            type="button"
            aria-label={tr("放大品书") + " · " + b.name}
            onClick={() => preview(b, images, 0, "品书原图")}
          >
            <img
              style={{ maxHeight: 320, objectFit: "contain" }}
              src={src}
              alt={b.name}
            />
          </button>
        </>
      ) : (
        <small>{tr("已关联原帖，暂未取得配图")}</small>
      )}
      {extras.map(({ url, post }, i) => (
        <div key={post.menuUrl + url}>
          <a href={post.menuUrl} target="_blank" rel="noreferrer">
            {tr("查看原帖")} <ExternalLink size={14} />
          </a>
          <button
            className="preview-image"
            type="button"
            aria-label={
              tr("放大品书") +
              " · " +
              b.name +
              " " +
              (i + Number(!!b.imageUrl) + 1)
            }
            onClick={() =>
              preview(b, images, i + Number(!!b.imageUrl), "品书原图")
            }
          >
            <Photo
              url={url}
              loading="lazy"
              referrerPolicy="no-referrer"
              style={{ maxHeight: 320, objectFit: "contain" }}
              alt={b.name + " " + (i + Number(!!b.imageUrl) + 1)}
            />
          </button>
        </div>
      ))}
    </div>
  );
}

function Candidate({
  post,
  b,
  save,
  busy,
  pendingItem,
  changePhoto,
  shared,
  multiple,
}) {
  const [localImage, setLocalImage] = useState(
    post.images.length === 1 || post.confident ? post.images[0] : "",
  );
  const staged =
    post.images.length > 1 &&
    post.confident &&
    post.verified !== false &&
    samePost(pendingItem?.menuUrl, post.menuUrl);
  const image = staged ? pendingItem.imageUrl : localImage;
  function choose(url) {
    if (staged) changePhoto(pendingItem, url);
    else setLocalImage(url);
  }
  const [failed, setFailed] = useState([]);
  const [checking, check] = useState("");
  const choice = JSON.stringify([
    b.id,
    b.day,
    b.hall,
    b.space,
    b.name,
    post.menuUrl,
    image,
  ]);
  const needsConfirmation = shared || multiple;
  const keep = uploaded(b.imageUrl);
  return (
    <div className="ms-post">
      <a href={post.menuUrl} target="_blank" rel="noreferrer">
        查看原帖 {post.date?.slice(0, 10)} <ExternalLink size={14} />
      </a>
      <p>{post.text}</p>
      <small>
        {tr(post.reason)}
        {post.evidence && " · " + post.evidence}
      </small>
      {!keep &&
        post.images.length > 1 &&
        post.confident &&
        image === post.images[0] && (
          <small>{tr("默认选中首图，可点击其他图片改选。")}</small>
        )}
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
                disabled={busy}
                title={tr("选择配图") + " " + (i + 1)}
                aria-pressed={image === src}
                onClick={() => choose(image === src ? "" : src)}
              >
                <Photo
                  url={src}
                  alt={"配图 " + (i + 1)}
                  loading="lazy"
                  onError={() => {
                    setFailed((old) => [...old, src]);
                    if (image === src) choose("");
                  }}
                  referrerPolicy="no-referrer"
                />
              </button>
            ),
          )}
        </div>
      )}
      {keep && <small>保留上传的品书图</small>}
      {keep &&
        post.images.map((src, i) => (
          <a key={src} href={src} target="_blank" rel="noreferrer">
            {tr("查看配图")} {i + 1}
          </a>
        ))}
      {shared && <small>{tr("同一账号关联多个摊位")}</small>}
      {needsConfirmation && checking === choice && (
        <strong>
          {b.name} · D{b.day} {b.hall} {b.space}
        </strong>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (needsConfirmation && checking !== choice) return check(choice);
          check("");
          save(
            [
              {
                id: b.id,
                menuUrl: post.menuUrl,
                ...(!keep && image ? { imageUrl: image } : {}),
              },
            ],
            { confirmed: shared && checking === choice },
          );
        }}
      >
        {needsConfirmation && checking === choice ? (
          tr("确认修改")
        ) : (
          <>
            {b.menuUrl && b.menuUrl !== post.menuUrl ? "替换原帖" : "关联原帖"}
            {!keep && image ? "和所选配图" : ""}
          </>
        )}
      </button>
    </div>
  );
}

export default function MenusScan({
  provider,
  model,
  booths,
  roster = booths,
  event,
  scan,
  apply,
  onSettings,
  onClose,
}) {
  const timeout = useMenuScanTimeout();
  const [source, setSource] = useState("auto");
  const canSearch = provider && provider !== "reader";
  const online = canSearch && source !== "reader";
  const explore = online && ["explore", "tools"].includes(source);
  const [group, show] = useState("");
  const [pending, stage] = useState([]);
  const [circleId, selectCircle] = useState("");
  const [missing, emptyOnly] = useState(
    booths.length > 1 && booths.some((b) => !b.imageUrl && b.marked),
  );
  const [marked, only] = useState(() => booths.some((b) => b.marked));
  const [rows, setRows] = useState([]);
  const [phase, setPhase] = useState("");
  const [message, say] = useState("");
  const [error, fail] = useState("");
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  const { targets, scope } = menuScope(booths, { marked, missing, circleId });
  const byId = new Map(booths.map((b) => [b.id, b]));
  const counts = {};
  for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
  const busy = !!phase;
  const latestRoster = useRef(roster);
  React.useLayoutEffect(() => {
    latestRoster.current = roster;
  }, [roster]);
  const candidatesById = new Map(rows.map((r) => [r.id, r.candidates]));
  const shared = React.useMemo(
    () => (rows.length ? sharedAccounts(roster) : new Set()),
    [rows, roster],
  );
  const actionable = pending.filter((item) => {
    const b = byId.get(item.id);
    return (
      b &&
      !b.imageUrl &&
      !sharedPost(item, candidatesById.get(item.id), shared) &&
      (!b.menuUrl || (item.imageUrl && samePost(b.menuUrl, item.menuUrl)))
    );
  });
  const available = new Set(actionable.map((b) => b.id));
  const pendingById = new Map(pending.map((item) => [item.id, item]));
  function changePhoto(item, imageUrl) {
    stage((batch) =>
      batch.map((patch) => {
        if (patch !== item) return patch;
        const { id, menuUrl } = patch;
        return imageUrl ? { ...patch, imageUrl } : { id, menuUrl };
      }),
    );
  }
  const groups = { fill: [], saved: [], hit: [], review: [], other: [] };
  for (const row of rows) {
    if (!byId.has(row.id)) continue;
    const b = byId.get(row.id);
    const linked = row.candidates.find((p) => samePost(b.menuUrl, p.menuUrl));
    if (
      linked &&
      !available.has(row.id) &&
      (b.imageUrl || !linked.images.length)
    ) {
      groups.saved.push(row);
      continue;
    }
    if (row.status === "ready" && !available.has(row.id)) {
      const candidates = row.candidates.map((post) => {
        const finding = menuFinding(post, b, event, shared);
        return finding
          ? {
              ...post,
              finding,
              reason: finding === "image" ? "模型命中" : "命中",
            }
          : post;
      });
      if (candidates.some((p) => p.finding)) {
        groups.hit.push({ ...row, candidates });
        continue;
      }
    }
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
      : groups.hit.length
        ? "hit"
        : groups.saved.length
          ? "saved"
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

  async function save(
    batch,
    { request = null, confirmed = false, sources = candidatesById } = {},
  ) {
    if (controller.current !== request) return;
    setPhase("写入中…");
    fail("");
    try {
      // Build the ownership index once from the fresh team read, even if
      // another client changed a different day after the preview.
      const menuGuard = (current) => {
        const owners = sharedAccounts(current);
        return (item, booth) =>
          identity(byId.get(item.id)) === identity(booth) &&
          (confirmed || !sharedPost(item, sources.get(item.id), owners));
      };
      const count = await apply(batch, menuGuard);
      if (count) show("saved");
      say(count ? "已更新 " + count + " 个摊位。" : "未发生更改");
    } catch (err) {
      fail(err.message);
    } finally {
      setPhase("");
    }
  }
  const lastMode = useRef(false);
  const singles = useRef(new Map());
  async function run(auto, target) {
    if (busy || controller.current) return;
    lastMode.current = auto;
    const request = new AbortController();
    controller.current = request;
    fail("");
    say("");
    setPhase("正在寻找品书…");
    try {
      const results = await searchBatch(
        request,
        timeout.seconds,
        (progress) =>
          scan(
            target ? [target] : scope,
            request.signal,
            target ? "name" : online ? source : "reader",
            progress,
          ),
        setPhase,
      );
      request.signal.throwIfAborted();
      if (target) {
        const match = results.find((row) => row.id === target.id);
        if (!match?.candidates.length) {
          say(labels.empty);
          return;
        }
        singles.current.set(target.id, match);
        setRows((old) => [match, ...old.filter((row) => row.id !== target.id)]);
        show("review");
        say("已完成预览，未写入。");
        return;
      }
      const nextRows = results.map((row) =>
        source === "auto" &&
        ["empty", "incomplete"].includes(row.status) &&
        singles.current.has(row.id)
          ? singles.current.get(row.id)
          : row,
      );
      const batch = [];
      const owners = sharedAccounts(latestRoster.current);
      for (const { id, candidates } of results) {
        const patch = menuPatch(byId.get(id), candidates);
        if (patch && !sharedPost(patch, candidates, owners)) batch.push(patch);
      }
      setRows(nextRows);
      stage(batch);
      show("");
      if (auto && batch.length)
        await save(batch, {
          request,
          sources: new Map(results.map((r) => [r.id, r.candidates])),
        });
      else
        say(
          auto
            ? "本批没有可自动补齐的品书，已有内容未改动。"
            : "已完成预览，未写入。",
        );
    } catch (err) {
      if (request.signal.reason?.name === "TimeoutError")
        fail("本批查找超时，未写入。请延长时间或缩小范围后重试。");
      else if (request.signal.aborted) say("已停止查找，可从缓存继续。");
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
          value={circleId}
          onChange={(e) => {
            selectCircle(e.target.value);
            reset();
          }}
        >
          <option value="">{tr("全部符合条件的摊位")}</option>
          {circleId && !scope.length && (
            <option disabled value={circleId}>
              {tr("没有匹配的社团，试试移除条件。")}
            </option>
          )}
          {targets.map((b) => (
            <option key={b.id} value={b.id}>
              {b.space} · {b.name}
            </option>
          ))}
        </select>
      )}
      <MenuScanTimeout timeout={timeout} disabled={busy} />
      {canSearch && (
        <div className="ms-groups">
          {Object.entries({
            auto: "自动查找",
            name: "按社团名",
            ...(provider === "xai" ? { explore: "Agent 自主查找" } : {}),
            ...(globalThis.cmcompNativeLinks
              ? { tools: "Agent 工具查找" }
              : {}),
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
      {provider && !explore && (
        <small>
          {tr(
            "仅发送届次、社团名、摊位号、公开账号和候选帖摘要。搜索和核对可能计费。",
          )}
        </small>
      )}
      {provider && (
        <small>
          {tr(
            source === "tools"
              ? "选择一个社团。模型可联网搜索、读取已登录的 X 时间线，接收社团资料、原帖和所选图片。仅预览，可能计费。"
              : explore
                ? "请选择一个社团。发送社团名、作者、届次、摊位及公开账号，多轮查找 X 和 Pixiv，仅预览，可能计费。"
                : online && source === "name"
                  ? "按社团名匹配，请核对账号和摊位"
                  : "高置信度品书自动保存到本机，保留已有图片。",
          )}
        </small>
      )}
      {!busy && (
        <div className="ms-actions">
          {online &&
          (source === "name" || explore) &&
          !actionable.length ? null : !provider ? (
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
            className={
              online && (source === "name" || explore) ? "primary" : undefined
            }
            disabled={!scope.length || (explore && scope.length !== 1)}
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
      {source === "tools" && rows[0]?.counts && (
        <small>
          {Object.entries(rows[0].counts)
            .map(([k, n]) => k + " × " + n)
            .join(" · ")}
          {" · "}
          {rows[0].reason}
          {rows[0].errors.map(({ tool, error }, i) => (
            <span key={i}>
              {" "}
              · {tool} {tr(labels[error] || error)}
            </span>
          ))}
        </small>
      )}
      {explore &&
        rows[0]?.accounts?.map((url) => (
          <a key={url} href={url} target="_blank" rel="noreferrer">
            {tr("候选账号")} · {url.replace(/^https:\/\/(www\.)?/, "")}{" "}
            <ExternalLink size={14} />
          </a>
        ))}
      {!!rows.length && (
        <div className="ms-groups">
          {Object.entries({
            fill: "可补齐",
            ...(groups.saved.length ? { saved: "已关联" } : {}),
            ...(groups.hit.length ? { hit: "命中" } : {}),
            review: "需核对",
            other: "其他摊位",
          }).map(([id, title]) => (
            <button
              key={id}
              type="button"
              aria-pressed={active === id}
              disabled={!groups[id].length}
              onClick={(event) => {
                show(id);
                // Keep the selected group and its first preview visible on
                // short screens so lazy image loading can start.
                const groups = event?.currentTarget.parentElement;
                if (groups)
                  requestAnimationFrame(() => {
                    if (groups.isConnected) groups.scrollIntoView({ block: "start" });
                  });
              }}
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
      {!!counts.incomplete && source !== "tools" && (
        <p role="alert">{tr("查找未完成，请重新搜索")}</p>
      )}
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
                  active === "saved"
                    ? "已关联"
                    : active === "hit"
                      ? "命中"
                      : b.imageUrl
                        ? "已有品书"
                        : active === "fill"
                          ? "可补齐"
                          : "待核对",
                )}
              </summary>
              {active === "saved" ? (
                <Saved b={b} posts={r.candidates} />
              ) : (
                r.candidates.map((p) => (
                  <Candidate
                    key={p.menuUrl + (p.images[0] || "")}
                    b={b}
                    post={p}
                    shared={sharedPost(p, r.candidates, shared)}
                    multiple={r.candidates.length > 1 || p.images.length > 1}
                    pendingItem={pendingById.get(b.id)}
                    changePhoto={changePhoto}
                    busy={busy}
                    save={save}
                  />
                ))
              )}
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
                  {online &&
                    provider === "xai" &&
                    source === "auto" &&
                    ["empty", "incomplete"].includes(r.status) &&
                    b.name && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => run(false, b)}
                      >
                        {tr("单独核对社团和摊位")}
                      </button>
                    )}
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
