import { GoogleResult } from "./GoogleResult.jsx";
import { ChatLauncher } from "./ChatLauncher.jsx";
import { tr } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  ChevronDown,
  MapPin,
  Star,
  BookOpen,
  RotateCcw,
  Settings2,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { runAgentTurn } from "./agentChat.js";
import { chatCompletion } from "./model.js";
import { purchasedQuantity } from "./shopping.js";
import { Art } from "./Art.jsx";
import { listBooths } from "./library.js";
import { searchCircles } from "./discovery.js";
import { useVisibleCuts } from "./useVisibleCuts.js";
import "./agent-chat.css";

function TurnStatus({ phase, started }) {
  const [elapsed, tick] = useState(0);
  useEffect(() => {
    const update = () => tick(Math.floor((performance.now() - started) / 1000));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [started]);
  return (
    <small className="ac-progress">
      <span role="status">{tr(phase)}</span>{" "}
      <time aria-hidden="true">
        {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
      </time>
    </small>
  );
}

const preferencePrompt = "分析我的星标偏好，推荐 3 个新社团";
const examples = [
  "查找我星标中已有品书的社团",
  "读取第一张星标品书，列出商品和价格",
  "按社团汇总购买清单和预算",
];
function reviewText({ args }) {
  if (args.changes)
    return args.changes
      .map((row) =>
        [row.name, row.menuUrl, row.imageUrl].filter(Boolean).join("\n"),
      )
      .join("\n\n");
  if (args.rows)
    return args.rows
      .map(
        (r) =>
          r.name +
          " × " +
          r.quantity +
          " · ¥" +
          r.price.toLocaleString("ja-JP"),
      )
      .join("\n");
  const fields = {
    marked: "星标",
    color: "收藏色",
    circleNote: "官网备注",
    imageUrl: "图片",
    socialUrl: "社交主页",
    menuUrl: "品书原帖",
    query: "检索",
    ids: "摊位",
    apply: "写入结果",
  };
  return Object.entries(args)
    .filter(([key]) => key !== "id")
    .map(([key, value]) =>
      [
        tr(fields[key] || key),
        typeof value === "boolean"
          ? value
            ? tr("开启")
            : tr("关闭")
          : String(value) || tr("清空"),
      ].join("　"),
    )
    .join("\n");
}
const shortcuts = ["偏好推荐", "星标品书", "待购摊位"];
function reason(text) {
  const m = text.match(/^(偏好色|常标题材|常标颜色) (.+)$/);
  return m ? tr(m[1]) + " " + m[2] : tr(text);
}
function Evidence({ check }) {
  const labels = {
    local: "仅本地记录",
    space: "日期与摊位吻合",
    location: "日期与摊位吻合，名称不同",
    identity: "创作者信息吻合",
    partial: "仅名称线索",
    past: "往届资料",
    conflict: "参展信息有冲突",
    unmatched: "未匹配到网页资料",
  };
  return (
    <small className="ac-evidence" data-status={check.status}>
      <span>
        {check.origin === "circle"
          ? "Circle.ms · "
          : check.origin === "cache"
            ? tr("Circle 缓存") + " · "
            : ""}
        {tr(labels[check.status])}
        {check.edition && " " + check.edition}
      </span>
      {check.url && (
        <a href={check.url} target="_blank" rel="noreferrer">
          {tr("网页来源")} ↗
        </a>
      )}
    </small>
  );
}
function BoothCards({ matches, index, onDetails, onMap, menu, batch = 3 }) {
  const [limit, expand] = useState(batch);
  const rows = matches.filter((m) => m.preview || index.has(m.id));
  if (!rows.length) return null;
  return (
    <section className="ac-cards">
      {rows.slice(0, limit).map((row) => {
        const { id, reasons, evidence, directory, preview } = row;
        if (preview)
          return (
            <article className="ac-lead" key={id}>
              <strong>{directory.name}</strong>
              <span>
                D{directory.day} · {directory.space}
              </span>
              <a href={preview} target="_blank" rel="noreferrer">
                Circle.ms ↗
              </a>
            </article>
          );
        const b = directory
          ? { ...index.get(id), ...directory }
          : index.get(id);
        const hint = reasons?.length
          ? reasons.map(reason).join(" · ")
          : b.author || b.genre;
        return (
          <article className="ac-card" key={id} data-cut-id={id}>
            <button
              type="button"
              className="ac-open"
              aria-label={tr("查看摊位详情") + " · " + b.name}
              onClick={() => onDetails(b)}
            >
              <Art b={b} menu={menu} />
              <span className="ac-meta">
                <span className="ac-space">
                  D{b.day} · {tr(b.hall)} {b.space}
                </span>
                <strong>{b.name}</strong>
                {hint && <small>{hint}</small>}
                {b.favoritePending && (
                  <small role="status">
                    {tr(
                      b.syncing
                        ? "正在同步"
                        : b.syncError
                          ? "同步失败"
                          : "待同步",
                    )}
                  </small>
                )}
                {(b.marked || b.menuUrl || b.imageUrl) && (
                  <span className="ac-badges">
                    {b.marked && (
                      <Star
                        size={13}
                        fill="currentColor"
                        aria-label={tr("已星标")}
                      />
                    )}
                    {(b.menuUrl || b.imageUrl) && (
                      <>
                        <BookOpen size={13} />
                        {tr("已有品书")}
                      </>
                    )}
                  </span>
                )}
              </span>
            </button>
            <button
              type="button"
              className="ac-map"
              aria-label={tr("在地图定位") + " · " + b.name}
              title="在地图定位"
              onClick={() => onMap(b)}
            >
              <MapPin size={18} />
            </button>
            {evidence && <Evidence check={evidence} />}
          </article>
        );
      })}
      {rows.length > limit && (
        <button
          className="ac-more"
          type="button"
          onClick={() => expand((n) => n + batch)}
        >
          {tr("更多")} · {limit}/{rows.length}
        </button>
      )}
    </section>
  );
}
function shortcutRows(i, ctx, index) {
  const { booths, items } = ctx.t;
  if (i === 0)
    return searchCircles(
      listBooths(ctx.t, ctx.isLocal),
      items,
      { preferred: true },
      ctx.preferences,
    ).filter((b) => b.reasons.length);
  if (i === 1)
    return booths.filter((b) => b.marked && (b.menuUrl || b.imageUrl));
  const pending = new Set(
    items
      .filter(
        (item) =>
          purchasedQuantity(item, index.get(item.boothId)) < item.quantity,
      )
      .map((item) => item.boothId),
  );
  return booths.filter((b) => pending.has(b.id));
}
export function AgentChat({
  mini,
  setMini,
  options,
  ctx,
  onDetails,
  onCatalog,
  canLoadCuts,
  onSettings,
  onClose,
}) {
  const prompts = [
    ...(ctx.capabilities?.catalog
      ? ["在 Circle 搜索第二天的蔚蓝档案社团"]
      : []),
    ...(ctx.isLocal ? [preferencePrompt] : []),
    ...examples,
  ];
  const panel = useRef(null);
  const index = React.useMemo(
    () => new Map(ctx.t.booths.map((b) => [b.id, b])),
    [ctx.t.booths],
  );
  const [lines, setLines] = useState([]);
  const [draft, setDraft] = useState("");
  const [started, setStarted] = useState(null);
  const busy = started !== null;
  const [phase, setPhase] = useState("思考中…");
  const [searchFailed, setSearchFailed] = useState(false);
  const [review, setReview] = useState(null);
  // An outside tap should not cancel a running request or discard a draft.
  useEffect(() => {
    if (mini || review) return;
    function collapse(e) {
      if (
        !panel.current?.contains(e.target) &&
        !e.target.closest?.("dialog") &&
        !document.querySelector("dialog[open]")
      )
        setMini(true);
    }
    document.addEventListener("click", collapse, true);
    return () => document.removeEventListener("click", collapse, true);
  }, [mini, review, setMini]);
  useVisibleCuts(canLoadCuts && !mini, ctx.t.booths, ctx.load, panel);
  const cards = {
    index,
    onDetails,
    onMap: (b) => {
      setMini(true);
      ctx.showOnMap(b);
    },
  };
  const running = useRef(null),
    pane = useRef(null),
    input = useRef(null),
    latest = useRef(ctx);
  latest.current = ctx;
  const configured = !!(options.model?.trim() && options.base?.trim());
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => {
    if (pane.current && !mini && !document.querySelector("dialog[open]")) {
      const log = pane.current;
      const last = log.lastElementChild;
      const group = last?.previousElementSibling;
      // Keep the first recommendation in view alongside a longer reply.
      if (
        group?.classList.contains("ac-assistant") &&
        last?.querySelector(".ac-cards")
      ) {
        log.scrollTop +=
          group.getBoundingClientRect().top -
          log.getBoundingClientRect().top -
          9;
      } else log.scrollTop = log.scrollHeight;
    }
  }, [lines, busy, review, mini]);
  function approve(payload, signal) {
    setMini(false);
    return new Promise((resolve, reject) => {
      const cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      setReview({
        ...payload,
        answer(yes) {
          signal.removeEventListener("abort", cancel);
          setReview(null);
          resolve(yes);
        },
      });
    });
  }
  function append(line) {
    setLines((old) => [...old, line]);
  }
  function localAnswer(i) {
    if (i === 0 && configured && ctx.isLocal) return send(tr(preferencePrompt));
    const matches = shortcutRows(i, ctx, index).map(({ id, reasons }) => ({
      id,
      reasons,
    }));
    append({ role: "user", content: tr(shortcuts[i]) });
    append({
      role: "step",
      title: tr(shortcuts[i]),
      menu: i === 1,
      matches,
      detail: matches.length
        ? String(matches.length)
        : tr(
            [
              "在社团列表设置偏好，或星标喜欢的社团后再试。",
              "暂无已收录品书的星标摊位",
              "暂无待购摊位",
            ][i],
          ),
    });
  }
  async function send(text) {
    const question = (text ?? draft).trim();
    if (!question || running.current || !configured) return;
    const controller = (running.current = new AbortController());
    const history = lines.slice(-12).flatMap((l) => {
      if (l.role === "assistant" || l.role === "user")
        return [{ role: l.role, content: l.content }];
      if (!l.matches?.length) return [];
      const cards = l.matches
        .slice(0, 12)
        .map(({ id }) => index.get(id))
        .filter(Boolean)
        .map(({ id, name }) => ({ id, name }));
      return [
        {
          role: "assistant",
          query: l.catalogQuery,
          cards,
        },
      ];
    });
    append({ role: "user", content: question });
    if (text == null) setDraft("");
    setPhase("思考中…");
    setStarted(performance.now());
    setSearchFailed(false);
    try {
      let results;
      const answer = await runAgentTurn({
        question,
        analyzeStars: question === tr(preferencePrompt),
        history,
        signal: controller.signal,
        getContext: () => latest.current,
        approve,
        onPhase: setPhase,
        onGrounding: (grounding) => append({ role: "grounding", grounding }),
        onSearchFailure: () => setSearchFailed(true),
        complete: (body, signal) => chatCompletion(options, body, signal),
        report: (line) => {
          results = line;
        },
      });
      append({ role: "assistant", content: answer });
      if (results) append({ role: "step", ...results });
    } catch (err) {
      append({
        role: "error",
        content: controller.signal.aborted
          ? "已停止。此前完成的操作已保留。"
          : err.message,
      });
    } finally {
      running.current = null;
      setStarted(null);
      setReview(null);
    }
  }
  const clear = () => {
    setLines([]);
    setDraft("");
    input.current?.focus();
  };
  const close = () => {
    running.current?.abort();
    onClose();
  };
  return (
    <>
      {mini && (
        <ChatLauncher minimized busy={busy} onOpen={() => setMini(false)} />
      )}
      <section
        ref={panel}
        hidden={mini}
        className="ac-panel"
        aria-label="品书助手"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape" && !review) setMini(true);
        }}
      >
        <div className="ac-head">
          <Sparkles size={20} />
          <div>
            <strong>品书助手</strong>
            <small>
              <span>{ctx.t.name}</span> · {ctx.t.event}
            </small>
          </div>
          <button
            type="button"
            aria-label="清空对话"
            title="清空对话"
            disabled={busy}
            onClick={clear}
          >
            <RotateCcw />
          </button>
          <button
            type="button"
            aria-label="模型设置"
            title="模型设置"
            disabled={busy}
            onClick={() => {
              close();
              onSettings();
            }}
          >
            <Settings2 />
          </button>
          <button
            type="button"
            aria-label="收起助手"
            disabled={!!review}
            onClick={() => setMini(true)}
          >
            <ChevronDown />
          </button>
          <button type="button" aria-label="关闭助手" onClick={close}>
            <X />
          </button>
        </div>
        <div ref={pane} className="ac-scroll" role="log" aria-live="polite">
          {!lines.length && (
            <div className="ac-welcome">
              <strong>
                {configured ? "想先看看哪些社团？" : "先连接支持工具调用的模型"}
              </strong>
              <p>提问和查询结果会发给模型。关闭助手会清空对话。</p>
              {configured ? (
                prompts.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      send(tr(q));
                    }}
                  >
                    {tr(q)}
                  </button>
                ))
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    close();
                    onSettings();
                  }}
                >
                  前往模型设置
                </button>
              )}
            </div>
          )}
          {lines.map((line, i) =>
            line.role === "grounding" ? (
              <GoogleResult key={i} grounding={line.grounding} />
            ) : line.role === "step" ? (
              <div
                key={i}
                className={"ac-result" + (line.failed ? " ac-fail" : "")}
              >
                {line.title && (
                  <div>
                    <span>{tr(line.title)}</span>
                    <span>{line.detail}</span>
                  </div>
                )}
                {!!line.matches?.length && (
                  <BoothCards
                    batch={
                      line.explicitSelection ? line.matches.length : undefined
                    }
                    matches={line.matches}
                    menu={line.menu}
                    {...cards}
                  />
                )}
                {!!line.leads?.length && (
                  <section className="ac-cards">
                    <small>{tr("网页候选 · Circle.ms 尚未确认")}</small>
                    {line.leads.map(({ name, url }) => (
                      <article className="ac-lead" key={name}>
                        <strong>{name}</strong>
                        {url && (
                          <a href={url} target="_blank" rel="noreferrer">
                            {tr("网页来源")} ↗
                          </a>
                        )}
                        {ctx.capabilities?.catalog && (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={tr("在目录核对") + " · " + name}
                            onClick={() => {
                              setMini(true);
                              onCatalog(name, 0);
                            }}
                          >
                            {tr("在目录核对")}
                          </button>
                        )}
                      </article>
                    ))}
                  </section>
                )}
                {line.catalogQuery && ctx.capabilities?.catalog && (
                  <button
                    type="button"
                    className="ac-continue"
                    disabled={busy}
                    onClick={() => {
                      setMini(true);
                      onCatalog(line.catalogQuery.query, line.catalogQuery.day);
                    }}
                  >
                    在官网目录继续浏览
                  </button>
                )}
              </div>
            ) : (
              <div key={i} className={"ac-line ac-" + line.role}>
                {line.role === "error" ? tr(line.content) : line.content}
              </div>
            ),
          )}
        </div>
        {review && (
          <div className="ac-review">
            <strong>
              {review.imageUrl
                ? "发送给 " + options.model + " 识别？"
                : review.title + "？"}
            </strong>
            <div>{review.target}</div>
            {review.official && <b>将同步修改真实 Circle.ms 收藏</b>}
            {review.imageUrl ? (
              <img
                src={review.imageUrl}
                referrerPolicy="no-referrer"
                alt="待发送的品书图片"
              />
            ) : (
              <pre>{reviewText(review)}</pre>
            )}
            <div className="ac-decide">
              <button type="button" onClick={() => review.answer(false)}>
                拒绝本次
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => review.answer(true)}
              >
                <Check />
                {review.imageUrl
                  ? "发送这张图片"
                  : review.external
                    ? "搜索"
                    : "确认修改"}
              </button>
            </div>
          </div>
        )}
        {!busy && (
          <div className="ac-shortcuts">
            {shortcuts.map((label, i) => (
              <button key={i} type="button" onClick={() => localAnswer(i)}>
                {tr(label)}
              </button>
            ))}
          </div>
        )}
        <div className="ac-compose">
          {configured && (!ctx.capabilities?.webSearch || searchFailed) && (
            <small role="status">
              {tr(
                searchFailed ? "本次联网搜索不可用" : "当前接口未启用联网搜索",
              )}
            </small>
          )}
          {busy && !review ? (
            <TurnStatus phase={phase} started={started} />
          ) : (
            configured && (
              <small>
                {options.model} ·{" "}
                {ctx.viewGit ? "合并地图只读" : "可查清单，写入需确认"}
              </small>
            )
          )}
          <div>
            <textarea
              rows="2"
              ref={input}
              aria-label="向品书助手提问"
              placeholder="询问商品、价格或摊位…"
              value={draft}
              disabled={!configured}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.nativeEvent.keyCode !== 229
                ) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            {busy ? (
              <button
                type="button"
                aria-label="停止生成"
                onClick={() => running.current?.abort()}
              >
                <Square />
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                aria-label="发送问题"
                disabled={!configured || !draft.trim()}
                onClick={() => send()}
              >
                <ArrowUp />
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
