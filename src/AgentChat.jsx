import { circleTranscript } from "./circleReply.js";
import { ChatMemory } from "./ChatMemory.jsx";
import {
  memoryKey,
  canKeepChat,
  readMemory,
  saveMemory,
  memoryCommand,
  notesForModel,
  maxNotes,
  maxNoteLength,
} from "./chatMemory.js";
import { chatMenuReader } from "./chatMenuReader.js";
import { agentRequest, linked } from "./agent.js";
import { swatches } from "./circle.js";
import { markInk } from "./markColor.js";
import { ChatMenuResults } from "./ChatMenuResults.jsx";
import { GoogleResult } from "./GoogleResult.jsx";
import { ChatLauncher } from "./ChatLauncher.jsx";
import { tr } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Brain,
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

const preferencePrompt = "分析我的收藏偏好，推荐 3 个新社团";
const examples = [
  "查找我收藏中已有品书的社团",
  "读取第一张收藏品书，列出商品和价格",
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
    marked: "收藏状态",
    color: "收藏色",
    circleNote: "官网备注",
    imageUrl: "图片",
    socialUrl: "社交主页",
    menuUrl: "品书原帖",
    query: "检索",
    ids: "摊位",
    allMarked: "全部收藏",
    priority: "优先级",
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
const shortcuts = ["偏好推荐", "收藏品书", "待购摊位"];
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
function favoriteLabel(marked, official) {
  return official
    ? tr(marked ? "收藏到 Circle.ms" : "取消 Circle.ms 收藏")
    : tr(marked ? "添加星标" : "取消星标");
}

function FavoriteReview({ review: { args, favorites, official } }) {
  const mark = args.marked !== false;
  return (
    <div className="ac-favorite-review">
      {favorites.map((b) => (
        <div key={b.id}>
          <strong>{b.name}</strong>
          <small>
            D{b.day} · {tr(b.hall)} {b.space}
          </small>
          <span>
            {b.marked ? tr("已收藏") : tr("未收藏")}
            {b.marked && b.official && !!b.color && " #" + b.color}
            {" → "}
            {favoriteLabel(mark, b.official)}
            {mark && !!args.color && (
              <span className="ac-next-color">
                <i style={{ background: swatches[args.color] }} />
                {tr("收藏色")} {args.color}
              </span>
            )}
          </span>
        </div>
      ))}
      {args.circleNote != null && (
        <div>
          {tr("官网备注")} · <span>{args.circleNote || tr("清空")}</span>
        </div>
      )}
      {!mark && official && <b>{tr("取消收藏可能同时删除官网备注。")}</b>}
    </div>
  );
}

function CircleNote({ text }) {
  if (!text) return null;
  const parts = Array.from(text);
  if (parts.length <= 100) return <p className="ac-note">{text}</p>;
  return (
    <details className="ac-note">
      <summary>
        <span>{parts.slice(0, 82).join("")}…</span>
        <span>{tr("收起")}</span>
      </summary>
      <p>{text}</p>
    </details>
  );
}

function BoothCards({
  matches,
  moreMatches,
  index,
  onDetails,
  onMap,
  menu,
  batch = 3,
  favorites,
}) {
  const [editing, setEditing] = useState(null);
  const actions = useRef(null);
  React.useLayoutEffect(() => {
    if (favorites?.busy) setEditing(null);
    else actions.current?.scrollIntoView({ block: "nearest" });
  }, [editing, favorites?.busy]);
  const [limit, expand] = useState(batch);
  const rows = [...matches, ...(moreMatches || [])].filter(
    (m) => m.directory || index.has(m.id),
  );
  if (!rows.length) return null;
  return (
    <section className="ac-cards">
      {rows.slice(0, limit).map((row) => {
        const { id, reasons, evidence, directory, preview } = row;
        if (preview || !index.has(id))
          return (
            <article className="ac-lead" key={id}>
              <strong>{directory.name}</strong>
              <span>
                D{directory.day} · {directory.space}
              </span>
              {preview && (
                <a href={preview} target="_blank" rel="noreferrer">
                  Circle.ms ↗
                </a>
              )}
              <CircleNote text={row.note} />
            </article>
          );
        const saved = index.get(id);
        const b = directory
          ? { ...saved, ...directory, marked: saved.marked }
          : saved;
        const official = favorites?.local && linked(saved);
        const editable = favorites && (!official || favorites.catalog);
        const active =
          editable &&
          editing === id &&
          !favorites.busy &&
          !saved.favoritePending;
        function draft(mark, color) {
          setEditing(null);
          favorites.prefill(saved, favoriteLabel(mark, official), color);
        }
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
                        aria-label={tr("已收藏")}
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
            <div className="ac-card-tools">
              {editable && (
                <button
                  type="button"
                  className="ac-favorite"
                  title={tr("编辑收藏")}
                  aria-label={tr("编辑收藏") + " · " + saved.name}
                  aria-expanded={!!active}
                  disabled={favorites.busy || !!saved.favoritePending}
                  onClick={() => setEditing(active ? null : id)}
                >
                  <Star
                    size={18}
                    fill={
                      saved.marked
                        ? swatches[saved.color] || "currentColor"
                        : "none"
                    }
                  />
                </button>
              )}
              <button
                type="button"
                className="ac-map"
                aria-label={tr("在地图定位") + " · " + b.name}
                title="在地图定位"
                disabled={!onMap}
                onClick={() => onMap(b)}
              >
                <MapPin size={18} />
              </button>
            </div>
            {active && (
              <div className="ac-actions" ref={actions}>
                <button type="button" onClick={() => draft(!saved.marked)}>
                  {favoriteLabel(!saved.marked, official)}
                </button>
                {official && (
                  <>
                    <small>{tr("收藏颜色")}</small>
                    <div>
                      {swatches.slice(1).map((background, i) => (
                        <button
                          key={background}
                          type="button"
                          aria-label={tr("收藏色") + " " + (i + 1)}
                          aria-pressed={!!saved.marked && saved.color === i + 1}
                          style={{ background, color: markInk(background) }}
                          onClick={() => draft(true, i + 1)}
                        >
                          {i + 1}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            <CircleNote text={row.note} />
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
          {moreMatches?.length ? tr("继续查看已核对的目录结果") : tr("更多")} · {limit}/{rows.length}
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
// Keep mounted cards and their local state while minimized. Always render
// the latest lines and handlers on reopen, before the scroll layout effect.
const ChatHistory = React.memo(
  function ChatHistory({ lines, children, mini }) {
    return mini ? null : lines.map(children);
  },
  (_, next) => next.mini,
);

export function AgentChat(props) {
  const storageKey = memoryKey(props.ctx, props.options.base);
  return <ScopedChat key={storageKey} storageKey={storageKey} {...props} />;
}
function ScopedChat({
  storageKey,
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
  React.useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (mini || !viewport) return;
    const { style } = panel.current;
    // Some mobile keyboards shrink and pan only the visual viewport.
    function fitPanel() {
      const bottom = window.innerHeight - viewport.offsetTop - viewport.height;
      style.setProperty("--ac-bottom", `${Math.max(0, bottom)}px`);
      style.setProperty("--ac-height", `${viewport.height}px`);
    }
    fitPanel();
    viewport.addEventListener("resize", fitPanel);
    viewport.addEventListener("scroll", fitPanel);
    return () => {
      viewport.removeEventListener("resize", fitPanel);
      viewport.removeEventListener("scroll", fitPanel);
      style.removeProperty("--ac-bottom");
      style.removeProperty("--ac-height");
    };
  }, [mini]);
  const index = React.useMemo(
    () => new Map(ctx.t.booths.map((b) => [b.id, b])),
    [ctx.t.booths],
  );
  const [memory, setMemory] = useState(() => readMemory(storageKey));
  const latestMemory = useRef(memory);
  const [lines, setLines] = useState(() => memory.history);
  const transcript = React.useMemo(() => circleTranscript(lines, index), [lines, index]);
  const restored = useRef(memory.history.length > 0);
  const [managing, manage] = useState(false);
  const [notice, say] = useState("");
  const storageError = "本地记忆无法保存，请检查设备存储空间和浏览器权限。";
  const unavailable = memory.unavailable ? storageError : notice;
  useEffect(() => {
    function refresh(event) {
      if (event.key !== null && event.key !== storageKey) return;
      const next = readMemory(storageKey);
      const keep = event.key !== null && canKeepChat(latestMemory.current, next);
      latestMemory.current = next;
      setMemory(next);
      if (keep) return;
      running.current?.abort();
      menuReader.clear();
      restored.current = next.history.length > 0;
      setLines(next.history);
      manage(false);
      say("");
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [storageKey]);
  function memoryCurrent() {
    const next = readMemory(storageKey);
    if (
      memory === latestMemory.current &&
      JSON.stringify(next) === JSON.stringify(memory)
    )
      return true;
    const keep =
      canKeepChat(latestMemory.current, next) && canKeepChat(memory, next);
    latestMemory.current = next;
    setMemory(next);
    if (keep) return true;
    restored.current = next.history.length > 0;
    setLines(next.history);
    manage(false);
    menuReader.clear();
    return false;
  }
  function updateMemory(patch, message = "") {
    if (!memoryCurrent()) return false;
    // A pending reply may still hold the state from before a storage event.
    const current = latestMemory.current;
    if (
      patch.notes &&
      JSON.stringify(current.notes) !== JSON.stringify(memory.notes)
    )
      return false;
    const reset =
      patch.enabled === false ||
      (patch.notes && memory.notes.some((n) => !patch.notes.includes(n)));
    try {
      const next = saveMemory(storageKey, {
        ...current,
        ...patch,
        history: reset ? [] : (patch.history ?? lines),
      });
      latestMemory.current = next;
      setMemory(next);
      if (reset) {
        restored.current = false;
        setLines([]);
        menuReader.clear();
      }
      say(message);
      return true;
    } catch {
      say(storageError);
      return false;
    }
  }
  function storeNote(value, previous = null) {
    const note = value.trim();
    if (!note || note.length > maxNoteLength) {
      say("每条记忆最多 240 个字符");
      return false;
    }
    if (memory.notes.includes(note) && note !== previous) {
      say("这条记忆已经存在");
      return false;
    }
    if (previous === null && memory.notes.length >= maxNotes) {
      say("记忆已满，请先删除一条");
      return false;
    }
    const notes =
      previous === null
        ? [note, ...memory.notes]
        : memory.notes.map((n) => (n === previous ? note : n));
    return updateMemory(
      { notes },
      memory.enabled ? "已保存到本地记忆" : "已保存，记忆已暂停使用",
    );
  }
  const menuReader = React.useMemo(
    () => chatMenuReader(agentRequest),
    [ctx.t.id, ctx.t.event, options.base, options.model],
  );
  // Keep the text in the textarea. Only the send button needs to know
  // whether it is empty, so typing need not rebuild the whole transcript.
  const [hasDraft, setHasDraft] = useState(false);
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
  const configured = !!(options.model?.trim() && options.base?.trim());
  const canMark = configured && !ctx.viewGit;
  const cards = {
    index,
    favorites: canMark && {
      local: ctx.isLocal,
      catalog: ctx.capabilities?.catalog,
      busy,
      prefill(b, action, color) {
        const draft = input.current;
        const request = [
          action,
          color && tr("收藏色") + " " + color,
          "D" + b.day,
          tr(b.hall),
          b.space,
          JSON.stringify(b.name),
          "(ID " + b.id + ")",
        ]
          .filter(Boolean)
          .join(" · ");
        draft.value += (draft.value ? "\n" : "") + request;
        setHasDraft(true);
        draft.focus();
        draft.setSelectionRange(draft.value.length, draft.value.length);
        draft.scrollTop = draft.scrollHeight;
      },
    },
    onDetails,
    onMap: review
      ? null
      : (b) => {
          setMini(true);
          ctx.showOnMap(b);
        },
  };
  const running = useRef(null),
    pane = useRef(null),
    input = useRef(null),
    latest = useRef(ctx);
  latest.current = ctx;
  const shortcutLabel = (i) =>
    i === 0 && !(configured && ctx.isLocal)
      ? tr(ctx.isLocal ? "品书库" : "队伍列表") + " · " + tr(shortcuts[i])
      : tr(shortcuts[i]);
  const displayed = useRef(null);
  const following = useRef(true);
  useEffect(() => () => running.current?.abort(), []);
  React.useLayoutEffect(() => {
    if (mini) return;
    function follow() {
      if (!pane.current) return;
      // The non-bubbling close event may be the only update after a reply.
      // Check again in case another dialog is still covering the chat.
      if (document.querySelector("dialog[open]")) {
        document.addEventListener("close", follow, {
          capture: true,
          once: true,
        });
        return;
      }
      // Reopening an unchanged conversation should preserve a scroll back.
      // Responses received while minimized still advance to the new result.
      const lastView = displayed.current;
      if (
        lastView?.lines === lines &&
        lastView.busy === busy &&
        lastView.review === review
      )
        return;
      displayed.current = { lines, busy, review };
      // Someone reading earlier messages during a request should not lose
      // their place to progress updates or the final answer.
      if (!following.current) return;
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
      } else if (last?.classList.contains("ac-circle-reply")) {
        log.scrollTop += last.getBoundingClientRect().top - log.getBoundingClientRect().top - 9;
      } else log.scrollTop = log.scrollHeight;
    }
    follow();
    return () => document.removeEventListener("close", follow, true);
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
    following.current = true;
    if (i === 0 && configured && ctx.isLocal) return send(tr(preferencePrompt));
    const matches = shortcutRows(i, ctx, index).map(({ id, reasons }) => ({
      id,
      reasons,
    }));
    append({ role: "user", content: shortcutLabel(i) });
    append({
      role: "step",
      title: shortcutLabel(i),
      menu: i === 1,
      matches,
      detail: matches.length
        ? String(matches.length)
        : tr(
            [
              "在社团列表设置偏好，或收藏喜欢的社团后再试。",
              "收藏社团暂无已收录的品书",
              "暂无待购摊位",
            ][i],
          ),
    });
  }
  function clearDraft() {
    input.current.value = "";
    setHasDraft(false);
  }
  async function send(text) {
    const question = (text ?? input.current.value).trim();
    if (!question || running.current) return;
    const command = memoryCommand(question);
    if (command) {
      if (command.show) {
        manage(true);
        say("");
      } else if (!storeNote(command.note)) return;
      if (text == null) clearDraft();
      return;
    }
    if (!configured || !memoryCurrent()) return;
    say("");
    following.current = true;
    const controller = (running.current = new AbortController());
    const lastMenus = lines.findLast((l) => l.role === "menus")?.group;
    const history = lines.slice(-12).flatMap((l) => {
      if (l.role === "assistant" || l.role === "user")
        return [{ role: l.role, content: l.content, targets: l.targets }];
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
    if (text == null) clearDraft();
    setPhase("思考中…");
    setStarted(performance.now());
    setSearchFailed(false);
    try {
      let results;
      const targets = new Set();
      const answer = await runAgentTurn({
        question,
        analyzeStars: question === tr(preferencePrompt),
        history,
        memories: notesForModel(memory),
        resumed: restored.current && history.length > 0,
        lastMenus,
        onMenus: (group) => {
          if (controller.signal.aborted) return;
          setLines((old) => [
            ...(old.at(-1)?.role === "menus" ? old.slice(0, -1) : old),
            { role: "menus", group },
          ]);
        },
        signal: controller.signal,
        getContext: () => ({ ...latest.current, menuRequest: menuReader.read }),
        async approve(review, signal) {
          const accepted = await approve(review, signal);
          if (accepted)
            for (const row of review.favorites || []) targets.add(row.id);
          return accepted;
        },
        onPhase: setPhase,
        onGrounding: (grounding) => append({ role: "grounding", grounding }),
        onSearchFailure: () => setSearchFailed(true),
        complete: (body, signal) => {
          if (!memoryCurrent()) controller.abort();
          controller.signal.throwIfAborted();
          return chatCompletion(options, body, signal);
        },
        report: (line) => {
          results = line;
        },
      });
      controller.signal.throwIfAborted();
      const response = {
        role: "assistant",
        content: answer,
        targets: [...targets],
      };
      append(response);
      if (memory.resume)
        updateMemory({
          history: [...lines, { role: "user", content: question }, response],
        });
      if (results) append({ role: "step", ...results });
    } catch (err) {
      append({
        role: "error",
        content: controller.signal.aborted
          ? err.partialSummary || "已停止。此前完成的操作已保留。"
          : err.message,
      });
    } finally {
      running.current = null;
      setStarted(null);
      setReview(null);
    }
  }
  const clear = () => {
    following.current = true;
    menuReader.clear();
    if (memory.resume && !updateMemory({ history: [] })) return;
    say("");
    restored.current = false;
    setLines([]);
    clearDraft();
    setSearchFailed(false);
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
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (e.key === "Escape" && !review) {
            if (managing) manage(false);
            else setMini(true);
          }
        }}
      >
        {managing && (
          <ChatMemory
            data={memory}
            hasChat={lines.length > 0 || memory.history.length > 0}
            storeNote={storeNote}
            update={updateMemory}
            back={() => manage(false)}
            notice={unavailable}
          />
        )}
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
            className={
              "ac-memory-open" +
              (memory.enabled && memory.notes.length ? " active" : "")
            }
            title={tr("本地记忆")}
            aria-label={tr("本地记忆")}
            disabled={busy}
            onClick={() => {
              say("");
              manage(true);
            }}
          >
            <Brain />
          </button>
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
        <div
          ref={pane}
          className="ac-scroll"
          role="log"
          aria-live="polite"
          onScroll={({ currentTarget: log }) => {
            if (busy && !mini)
              following.current =
                log.scrollHeight - log.scrollTop - log.clientHeight < 32;
          }}
        >
          {!lines.length && (
            <div className="ac-welcome">
              <strong>
                {configured ? "想先看看哪些社团？" : "先连接支持工具调用的模型"}
              </strong>
              <p>
                {tr(
                  memory.resume
                    ? "提问和查询结果会发给模型。本机将保留最近 12 条对话文字。"
                    : "提问和查询结果会发给模型。关闭助手会清空对话。",
                )}
              </p>
              <small>
                {tr(
                  "输入“记住：我喜欢原创画集”保存偏好。启用的记忆会随问题发给模型。",
                )}
              </small>
              {canMark && ctx.isLocal && ctx.capabilities?.catalog && (
                <small>
                  {tr(
                    "点击结果中的星标可拟好收藏请求，也可以直接说“把前 3 个社团设为 5 号色”。发送后确认修改。",
                  )}
                </small>
              )}
              {ctx.capabilities?.menuAgent && (
                <small>
                  查找品书会联网读取公开资料、X
                  原帖和配图，可能计费。保存前会显示改动。
                </small>
              )}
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
          <ChatHistory mini={mini} lines={transcript}>
            {(line, i) =>
            line.role === "menus" ? (
              <ChatMenuResults key={i} group={line.group} />
            ) : line.role === "grounding" ? (
              <GoogleResult key={i} grounding={line.grounding} />
            ) : line.role === "step" ? (
              <div
                key={i}
                className={"ac-result" + (line.failed ? " ac-fail" : "") + (line.circleReply ? " ac-circle-reply" : "")}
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
                    moreMatches={line.moreMatches}
                    menu={line.menu}
                    {...cards}
                  />
                )}
                {!!line.leads?.length && (
                  <section className="ac-cards">
                    <small>{tr("网页候选 · Circle.ms 尚未确认")}</small>
                    {line.leads.map(({ name, url, note }) => (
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
                        <CircleNote text={note} />
                      </article>
                    ))}
                  </section>
                )}
                {!!line.pending?.length && (
                  <section className="ac-cards">
                    {line.pending.map(({name, note}, n) => (
                      <article className="ac-lead" key={n}>
                        <strong>{name}</strong>
                        <small>{tr("待核实")}</small>
                        <CircleNote text={note} />
                      </article>
                    ))}
                  </section>
                )}
                {line.unmatched && (
                  <section className="ac-cards ac-unmatched">
                    <small>{tr("待核实")}</small>
                    <CircleNote text={line.unmatched} />
                  </section>
                )}
                {line.original && (
                  <details className="ac-original">
                    <summary>{tr("查看完整回复")}</summary>
                    <p>{line.original}</p>
                  </details>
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
            )}
          </ChatHistory>
        </div>
        {review && (
          <div className="ac-review">
            <strong>
              {review.imageUrl
                ? "发送给 " + options.model + " 识别？"
                : review.title + "？"}
            </strong>
            {!review.favorites && <div>{review.target}</div>}
            {review.official && <b>将同步修改真实 Circle.ms 收藏</b>}
            {review.favorites ? (
              <FavoriteReview review={review} />
            ) : review.imageUrl ? (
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
            {shortcuts.map((_, i) => (
              <button key={i} type="button" onClick={() => localAnswer(i)}>
                {shortcutLabel(i)}
              </button>
            ))}
          </div>
        )}
        <div className="ac-compose">
          {unavailable && <small role="status">{tr(unavailable)}</small>}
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
              onChange={(e) =>
                setHasDraft(
                  !!e.target.value.trim() &&
                    (configured || !!memoryCommand(e.target.value)),
                )
              }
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
                disabled={!hasDraft}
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
