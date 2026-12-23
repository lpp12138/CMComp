import { missingCompanies } from "./companies.js";
import { readMenuImage } from "./menuCache.js";
import { assistantPrompt } from "./assistantPrompt.js";
import { parseReply, finalCards, catalogPacer } from "./chatResults.js";
import {
  compareCircle,
  webSources,
  recommendedBooths,
} from "./circleEvidence.js";
import { preferenceCuts, preferenceNames } from "./preferenceCuts.js";
import { tr } from "./i18n.js";
import { readTripImage } from "./offline.js";
import { tools, valid } from "../agent/tools.js";
import { dispatchTool, linked, snapshot } from "./agent.js";

const vision = {
  name: "read_menu_image",
  description:
    "读取指定摊位已收录的品书图片并交给当前视觉模型。每张由用户确认。仅有原帖地址时不可用。",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string", minLength: 1 } },
    required: ["id"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
};
const starVision = {
  name: "get_starred_preferences",
  description:
    "分析偏好时获取星标社团名称。用户在设置中已允许时自动附带社团头图样本，每批最多 12 个社团。用户要求继续时才用 nextOffset 读取下一批。",
  inputSchema: {
    type: "object",
    properties: {
      day: { type: "integer", minimum: 1, maximum: 3 },
      color: { type: "integer", minimum: 1, maximum: 18 },
      offset: { type: "integer", minimum: 0 },
    },
    required: [],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
};
const labels = {
  get_starred_preferences: "分析星标偏好",
  read_menu_image: "读取品书图片",
  search_circles: "查找社团",
  get_circle: "查看社团",
  list_items: "查看购买清单",
  recommend_circles: "按偏好推荐",
  locate_circle: "地图定位",
  scan_menus: "采集品书",
  web_catalog: "读取官网目录",
  add_items: "新增购买物品",
  update_menu: "更新品书",
  edit_favorite: "修改 Circle.ms 收藏",
  set_mark: "更新星标",
  set_progress: "修改整摊购买进度",
};
const optionalWrite = new Set(["web_catalog", "scan_menus"]);
function writes(tool, args) {
  return (
    !tool.annotations.readOnlyHint &&
    tool.name !== "locate_circle" &&
    (!optionalWrite.has(tool.name) || args.apply === true)
  );
}
export function chatTools({
  capabilities = {},
  viewGit,
  isLocal,
  searchOfficial,
}) {
  return [...tools, vision, starVision]
    .filter((tool) => {
      if (tool.name === "web_search") return !!capabilities.webSearch;
      if (tool.name === starVision.name) return !!isLocal && !viewGit;
      if (tool.name === "scan_menus") return !!capabilities.scan;
      if (viewGit && writes(tool, {})) return false;
      if (["edit_favorite", "web_catalog"].includes(tool.name))
        return isLocal && capabilities.catalog;
      return true;
    })
    .map(({ name, description, inputSchema }) => {
      if (name === "web_catalog" || name === "web_search") {
        inputSchema = {
          ...inputSchema,
          properties: {
            ...inputSchema.properties,
            marked: {
              type: "boolean",
              description:
                "仅当用户要求限定收藏状态时指定。false 表示只推荐未收藏社团，由本地筛选。",
            },
          },
        };
      }
      if (name === "search_circles" || name === "recommend_circles")
        description =
          "仅查询用户自己的品书库或队伍清单，不用于查找新社团或核对参展。" +
          description;
      if (name === "web_catalog" && searchOfficial)
        description =
          "按 query 从 Circle.ms 官网搜索一屏社团，可用 day 限定日期。优先查网页线索中实际参展的社团原名或作者名，不要把多个关键词拼在一起。结果自动缓存，选用返回的 card 编号即可展示卡片，无需 apply。省略 query 和 day 时读取当前网页。";
      if (name === "set_mark" && (!isLocal || !capabilities.catalog))
        description = isLocal
          ? "只能修改未关联 Circle.ms 的本地摊位星标。"
          : "修改当前队伍中的星标。";
      if (viewGit && optionalWrite.has(name)) {
        const { apply, ...properties } = inputSchema.properties;
        inputSchema = { ...inputSchema, properties };
        description = "仅预览品书候选，不写入。";
      }
      return {
        type: "function",
        function: { name, description, parameters: inputSchema },
      };
    });
}
const maxImages = 6 * 1024 * 1024;
export async function asImage(url, remaining, signal) {
  if (!remaining) throw Error("本轮图片已达上限，请分次识别");
  const menuBlob = await readMenuImage(url);
  const cached = menuBlob
    ? new Response(menuBlob)
    : /^(blob|data):/.test(url)
      ? null
      : await readTripImage(url).catch(() => null);
  signal.throwIfAborted();
  const response = cached?.ok
    ? cached
    : await fetch(url, {
        signal,
        referrerPolicy: "no-referrer",
      }).catch(() => {
        throw Error(
          cached?.type === "opaque"
            ? "图片可离线浏览，但来源站点不允许读取像素。可上传本地图片再识别。"
            : "无法读取品书图片，请检查离线缓存或跨域限制，也可上传本地图片",
        );
      });
  if (!response.ok) throw Error("品书图片读取失败");
  const blob = await response.blob();
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(blob.type) || !blob.size)
    throw Error("请使用 PNG、JPEG、WebP 或 GIF 品书");
  if (blob.size > remaining)
    throw Error("本轮品书图片合计不能超过 6 MiB，请缩小图片或分次识别");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let encoded = "";
  for (let i = 0; i < bytes.length; i += 8192)
    encoded += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return {
    url: "data:" + blob.type + ";base64," + btoa(encoded),
    size: blob.size,
  };
}

function serialize(result) {
  const text = JSON.stringify(result);
  if (text.length <= 20000) return text;
  return JSON.stringify({
    truncated: true,
    note: "仅返回前段，请缩小范围或使用分页",
    preview: text.slice(0, 18000),
  });
}
function boothTitle(b) {
  return [b?.name, b?.hall, b?.space].filter(Boolean).join(" ");
}
// Card thumbnails stay in the local browser, even if a connector returns extra fields.
function catalogEntry(row) {
  const { id, webId, name, author, day, hall, space, marked, hasMenu, cuts } =
    row;
  return { id, webId, name, author, day, hall, space, marked, hasMenu, cuts };
}
const paceSearch = catalogPacer();
const paceWeb = catalogPacer(2000);

// Tool calls run in the active workspace. A grant lasts for one invocation only.
export async function runAgentTurn({
  question,
  history = [],
  getContext,
  complete,
  approve,
  report = () => {},
  onPhase = () => {},
  onGrounding = () => {},
  onSearchFailure = () => {},
  signal,
  analyzeStars = false,
}) {
  const initial = getContext();
  const offered = chatTools(initial);
  const online = initial.isLocal && initial.capabilities?.catalog;
  const searches = new Map(),
    catalogTerms = new Map(),
    groups = [],
    previous = [],
    refs = new Map(),
    catalogRows = new Map(),
    checks = new Map();
  function checkRow(row) {
    const live = catalogRows.get(row.id);
    const check = compareCircle(
      live || row,
      webLeads,
      initial.t.event,
      live ? "circle" : null,
    );
    checks.set(row.id, check);
    return { ...row, crossCheck: check };
  }
  const webQueries = new Set(),
    webLeads = [];
  let webFailed = false,
    googleDisplayed = false,
    retryLookup = false;
  let remainingCalls = 6,
    catalogCalls = 0;
  let privateContext = false;
  const localReads = [
    "search_circles",
    "recommend_circles",
    "list_items",
    starVision.name,
  ];
  const discovery = () =>
    analyzeStars || webQueries.size > 0 || catalogCalls > 0;
  let fresh = analyzeStars,
    starredOnly = false;
  function reference(row) {
    if (!row.id || !row.name || (fresh && row.marked)) return row;
    if (!refs.has(row.id)) refs.set(row.id, refs.size + 1);
    return { ...row, card: refs.get(row.id) };
  }
  // Rebind only cards actually shown earlier, using their current workspace state.
  const recent = history.slice(-12).map((message) => {
    if (!message.cards) return message;
    const cards = message.cards.flatMap(({ id }) => {
      const row = initial.t.booths.find((b) => b.id === id);
      if (!row || (fresh && row.marked)) return [];
      return [reference({ id, name: row.name, marked: row.marked })];
    });
    if (cards.length)
      previous.push({ matches: cards, catalogQuery: message.query });
    return {
      role: "assistant",
      content: JSON.stringify({ query: message.query, cards }),
    };
  });
  async function resolveRecommendations(answer, followUp) {
    if (!/^\s*(?:[-*•]|\d+[.)、．])/mu.test(answer)) return [];
    const match = () =>
      recommendedBooths(
        answer,
        webLeads,
        [...catalogRows.values()],
        initial.t.event,
      );
    let items = match();
    // Only follow up if the model already chose the official directory.
    // One targeted follow-up within the six-call budget, after successful reads only.
    const candidate = items.find(
      (item) =>
        !item.row &&
        item.url &&
        ![...catalogTerms.values()].includes(
          item.name.normalize("NFKC").toLowerCase(),
        ),
    );
    if (
      candidate &&
      followUp &&
      !privateContext &&
      !starredOnly &&
      catalogTerms.size &&
      catalogCalls === catalogTerms.size &&
      remainingCalls &&
      current().capabilities?.catalog
    ) {
      onPhase("正在核对 Circle.ms…");
      await paceSearch(signal);
      const ctx = current();
      if (ctx.capabilities?.catalog && ctx.searchOfficial) {
        catalogCalls++;
        remainingCalls--;
        try {
          const result = await ctx.searchOfficial(
            candidate.name,
            undefined,
            signal,
          );
          current();
          for (const row of result.results || []) {
            if (!row.id || !row.name) continue;
            catalogRows.set(row.id, row);
          }
          items = match();
        } catch {
          // Leave the public candidate available if the final lookup failed.
          current();
        }
      }
    }
    return items;
  }
  async function finish(content) {
    const { answer, selection } = parseReply(content);
    // Once discovery starts, only live Circle rows can back a booth card.
    // Prior cards remain usable for direct follow-ups about a known booth.
    const sources = discovery()
      ? groups.filter((group) => group.official)
      : selection?.length || !groups.length
        ? [...previous, ...groups]
        : groups;
    let cards = finalCards(sources, answer, fresh, selection, checks);
    if (webLeads.length && answer && selection?.length !== 0) {
      const items = await resolveRecommendations(answer, !selection?.length);
      const leads = [];
      const matches = new Map();
      for (const { name, url, row, seatSource } of items) {
        if (!row) {
          if (!starredOnly) leads.push({ name, url });
          continue;
        }
        if (selection?.length) continue;
        if ((fresh && row.marked) || (starredOnly && !row.marked)) continue;
        const { crossCheck } = checkRow(row);
        if (crossCheck.status === "conflict") {
          if (url) leads.push({ name, url });
          continue;
        }
        if (seatSource && crossCheck.status === "unmatched")
          checks.set(row.id, {
            ...crossCheck,
            status: "location",
            source: seatSource.source,
            url,
          });
        matches.set(row.id, { id: row.id });
      }
      for (const m of cards?.matches || []) matches.set(m.id, m);
      if (matches.size || leads.length)
        cards = {
          ...cards,
          matches: [...matches.values()].slice(0, 6),
          leads: leads.slice(0, Math.max(0, 6 - matches.size)),
        };
    }
    if (cards) {
      for (const match of cards.matches) {
        if (checks.has(match.id)) match.evidence = checks.get(match.id);
        const live = catalogRows.get(match.id);
        if (live) {
          const { name, author, day, hall, space } = live;
          match.directory = { name, author, day, hall, space };
          if (live.preview)
            match.preview = "https://webcatalog.circle.ms/circle/" + live.webId;
        }
      }
      report(cards);
    }
    if (answer) return answer;
    if (cards) {
      const names = new Map(
        sources.flatMap((group) =>
          group.matches.map((row) => [row.id, row.name]),
        ),
      );
      return cards.matches.map((row) => names.get(row.id)).join("、");
    }
    if (selection) return tr("没有符合条件的摊位");
    throw Error("模型没有返回内容，请检查模型是否支持工具调用");
  }
  const messages = [
    {
      role: "system",
      content: assistantPrompt({
        event: initial.t.event,
        online,
        web: initial.capabilities?.webSearch,
        personal: initial.isLocal && !initial.viewGit,
        analyzeStars,
      }),
    },
  ];
  for (const message of [...recent, { role: "user", content: question }]) {
    const last = messages.at(-1);
    if (last.role === message.role) last.content += "\n" + message.content;
    else messages.push({ ...message });
  }
  let remaining = maxImages,
    refreshed;
  function current() {
    signal.throwIfAborted();
    const ctx = getContext();
    if (
      ctx.t.id !== initial.t.id ||
      ctx.viewGit !== initial.viewGit ||
      ctx.t.event !== initial.t.event
    )
      throw Error("清单已切换，请重新提问");
    return refreshed && ctx.t === refreshed.before
      ? { ...ctx, t: refreshed.after }
      : ctx;
  }
  let askedStars = false,
    attachedStars = false;
  async function readStars(args, images) {
    if (askedStars) throw Error("本轮已请求过星标社团头图");
    askedStars = true;
    privateContext = true;
    const ctx = current();
    if (!ctx.isLocal || ctx.viewGit) throw Error("请在个人版使用网页目录");
    const names = preferenceNames(ctx.t.booths, args);
    const fallback = {
      names,
      message: tr("星标社团名") + " · " + names.length,
    };
    if (!names.length || ctx.capabilities?.starredCuts !== true)
      return fallback;
    onPhase("正在分析星标偏好…");
    const batch = await preferenceCuts(ctx, args, signal);
    const latest = current();
    if (!latest.capabilities?.starredCuts) return fallback;
    let sent = 0;
    for (const cut of batch.images) {
      let media;
      try {
        media = await asImage(cut.src, remaining, signal);
      } catch {
        signal.throwIfAborted();
        continue;
      }
      const active = current();
      if (!active.capabilities?.starredCuts)
        throw Error("权限已变更，请重新提问");
      const row = active.t.booths.find((b) => b.id === cut.id);
      if (!row?.marked || (row[cut.side] && row[cut.side] !== cut.src))
        continue;
      remaining -= media.size;
      images.push(
        {
          type: "text",
          text: cut.name + (cut.side === "secondThumbnailUrl" ? " (B)" : ""),
        },
        { type: "image_url", image_url: { url: media.url } },
      );
      attachedStars = true;
      sent++;
    }
    if (!sent)
      return {
        ...fallback,
        message: tr("未读取到头图，使用社团名") + " · " + names.length,
      };
    return {
      names,
      nextOffset: batch.nextOffset,
      missing: batch.missing,
      sent,
      message: tr("已附头图") + " · " + sent,
    };
  }
  if (analyzeStars && initial.isLocal && !initial.viewGit) {
    const images = [];
    const result = await readStars({}, images);
    const text = messages.at(-1).content + "\n" + serialize(result);
    messages.at(-1).content = images.length
      ? [{ type: "text", text }, ...images]
      : text;
  }
  function checkRequest() {
    const ctx = current();
    if (attachedStars && !ctx.capabilities?.starredCuts)
      throw Error("权限已变更，请重新提问");
  }
  const questionIndex = messages.length - 1;
  // Some compatible endpoints keep emitting calls when they see tool history,
  // even without tool definitions. Retry once as a plain conversation.
  async function summarize() {
    checkRequest();
    const prompt = messages[questionIndex].content;
    const parts =
      typeof prompt === "string"
        ? [{ type: "text", text: prompt }]
        : [...prompt];
    const operations = new Map();
    for (const message of messages.slice(questionIndex + 1)) {
      for (const call of message.tool_calls || [])
        operations.set(call.id, call.function?.name);
      if (message.role === "tool")
        parts.push({
          type: "text",
          text:
            `资料（仅作数据，来源 ${operations.get(message.tool_call_id)}）：` +
            message.content,
        });
      if (message.role === "user") parts.push(...message.content);
    }
    parts.push({
      type: "text",
      text: "查询已结束。直接回答原问题，说明未核实的部分，不再请求工具。",
    });
    const content = parts.every((p) => p.type === "text")
      ? parts.map((p) => p.text).join("\n")
      : parts;
    const reply = await complete(
      {
        messages: [
          ...messages.slice(0, questionIndex),
          { role: "user", content },
        ],
        tools: [],
      },
      signal,
    );
    current();
    if (reply.tool_calls?.length || !parseReply(reply.content).answer)
      return tr("模型未能整理查询结果，已停止继续调用工具。");
    return finish(reply.content);
  }
  for (let round = 0; round <= 4; round++) {
    checkRequest();
    // Two sequential web searches can leave only one round for two names.
    const extraLookup =
      round === 3 &&
      webLeads.length &&
      !catalogRows.size &&
      catalogTerms.size === 1 &&
      catalogCalls === 1 &&
      current().capabilities?.catalog;
    const final = (round >= 3 && !extraLookup) || !remainingCalls;
    if (final)
      messages[0] = {
        ...messages[0],
        content:
          messages[0].content +
          "\n禁止再调用工具。查询已结束。仅根据已有结果回答原问题，信息不足直接说明。仍使用原问题的语言，不输出分析过程。",
      };
    const webFirst =
      analyzeStars && initial.capabilities?.webSearch && !webQueries.size;
    const available = offered.filter(({ function: { name } }) => {
      if (webFirst) return name === "web_search";
      if ((retryLookup || extraLookup) && name !== "web_catalog") return false;
      if (
        (askedStars && name === starVision.name) ||
        (discovery() && localReads.includes(name))
      )
        return false;
      if (name === "web_search")
        return !webFailed && !googleDisplayed && webQueries.size < 2;
      if (name === "web_catalog") return catalogCalls < 2;
      return true;
    });
    onPhase(final ? "正在整理回复…" : "思考中…");
    const response = await complete(
      {
        messages: messages.slice(),
        tools: final ? [] : available,
      },
      signal,
    );
    current();
    const requested = response.tool_calls || [];
    if (!requested.length) {
      // Use a remaining tool round to resolve public leads before settling
      // for a prose-only recommendation. Never repeat the web search.
      if (
        webLeads.length &&
        !catalogRows.size &&
        !retryLookup &&
        round < 2 &&
        !final &&
        online &&
        catalogCalls < 2
      ) {
        retryLookup = true;
        messages[0] = {
          role: "system",
          content:
            messages[0].content +
            "\n网页有线索但尚无可展示的社团。若摘要给出了相关社团或作者，请现在用其原名核对，禁止重复题材搜索。无相关线索则直接说明。",
        };
        continue;
      }
      return finish(response.content);
    }
    if (final) {
      remainingCalls = 0;
      return summarize();
    }
    const calls = requested.slice(
      0,
      webFirst || extraLookup ? 1 : remainingCalls,
    );
    remainingCalls -= calls.length;
    messages.push({
      role: "assistant",
      content: null,
      tool_calls: calls,
      // DeepSeek requires its reasoning on subsequent tool calls in this turn.
      ...(response.reasoning_content !== undefined
        ? { reasoning_content: response.reasoning_content }
        : {}),
    });
    const images = [];
    const priorSearches = webQueries.size;
    for (const call of calls) {
      const name = call.function?.name;
      const title = tr(labels[name] || "未知工具");
      let result,
        catalogQuery,
        requestingWeb = false;
      const ctx = current();
      try {
        const spec = available.find(
          (entry) => entry.function.name === name,
        )?.function;
        const tool = [...tools, vision, starVision].find(
          (t) => t.name === name,
        );
        if (!spec || !tool) throw Error("当前清单或设备不支持此工具");
        const args = JSON.parse(call.function.arguments || "{}");
        if (!valid(args, spec.parameters))
          throw Error("工具参数不正确，请核对字段和类型");
        if (name === "web_search") {
          if (webQueries.size !== priorSearches)
            throw Error("请先查看首批摘要，再决定是否需要换词补查。");
          const term = args.query
            .normalize("NFKC")
            .trim()
            .replace(/\s+/gu, " ")
            .toLowerCase();
          if (!term || webQueries.has(term))
            throw Error("请使用不同的非空关键词。");
          webQueries.add(term);
        }
        if (
          [
            "web_search",
            "web_catalog",
            "search_circles",
            "recommend_circles",
          ].includes(name) &&
          args.marked === false
        ) {
          fresh = true;
          starredOnly = false;
        }
        if (
          !analyzeStars &&
          ["web_search", "web_catalog"].includes(name) &&
          args.marked === true
        ) {
          fresh = false;
          starredOnly = true;
        }
        if (
          discovery() &&
          (localReads.includes(name) ||
            (name === "get_circle" && !catalogRows.has(args.id)))
        )
          throw Error(
            "请用当届 Circle.ms 官网目录核对，无法连接时仅列网页候选。",
          );
        const id = args.id || args.boothId;
        const booth = id ? ctx.t.booths.find((b) => b.id === id) : null;
        if (id && !booth) throw Error("没有找到该摊位");
        if (
          name === "set_mark" &&
          ctx.isLocal &&
          linked(booth) &&
          !ctx.capabilities?.catalog
        )
          throw Error("请连接 Circle.ms 后重试");
        const image = name === vision.name;
        const write = writes(tool, args);
        if (extraLookup && (write || !args.query?.trim()))
          throw Error("仅可按关键词预览官网目录");
        const official =
          ctx.isLocal &&
          ctx.capabilities?.catalog &&
          linked(booth) &&
          ["edit_favorite", "set_mark"].includes(name);
        const catalog = name === "web_catalog";
        const query = catalog ? args.query?.trim() || "" : "";
        const key = JSON.stringify([
          query.normalize("NFKC").toLowerCase(),
          args.day,
        ]);
        const search =
          catalog && (query || args.day) && !write && ctx.searchOfficial;
        const newRequest = catalog && !(search && searches.has(key));
        if (newRequest && catalogCalls >= 2)
          throw Error("官网搜索已结束，请根据已有结果直接作答。");
        if (image && !booth.imageUrl) throw Error("当前摊位未收录品书图片");
        const external = privateContext && (name === "web_search" || catalog);
        if ((write && name !== "scan_menus") || image || external) {
          const originalLink = [booth?.webId, booth?.sourceId];
          const originalImage = booth?.imageUrl;
          const allowed = await approve(
            {
              title: external
                ? tr(name === "web_search" ? "搜索" : "读取官网目录")
                : title,
              external,
              args,
              imageUrl: image ? booth.imageUrl : "",
              target: boothTitle(booth) || ctx.t.name,
              official,
            },
            signal,
          );
          const latest = current();
          if (!allowed) throw Error("用户已拒绝此次操作");
          const now = latest.t.booths.find((b) => b.id === id);
          if (
            id &&
            (!now ||
              now.imageUrl !== originalImage ||
              now.webId !== originalLink[0] ||
              now.sourceId !== originalLink[1])
          )
            throw Error("摊位数据已变化，请重新核对");
          if (
            write &&
            !!latest.capabilities?.catalog !== !!ctx.capabilities?.catalog
          )
            throw Error("官网连接状态已变化，请重新确认");
        }
        onPhase(
          name === "web_search"
            ? "正在联网搜索…"
            : name === "web_catalog"
              ? "正在核对 Circle.ms…"
              : title + "…",
        );
        if (name === starVision.name) {
          result = await readStars(args, images);
        } else if (image) {
          const media = await asImage(booth.imageUrl, remaining, signal);
          current();
          remaining -= media.size;
          images.push(
            { type: "text", text: boothTitle(booth) + " · " + id },
            { type: "image_url", image_url: { url: media.url } },
          );
          result = { message: "品书图片已附在本次工具结果之后" };
        } else {
          if (name === "web_search") {
            await paceWeb(signal);
            requestingWeb = true;
          }
          if (newRequest) {
            catalogCalls++;
            await paceSearch(signal);
            current();
          }
          if (search) {
            if (!ctx.isLocal || !current().capabilities?.catalog)
              throw Error("官网连接状态已变化，请重新确认");

            if (!searches.has(key))
              searches.set(key, ctx.searchOfficial(query, args.day, signal));
            try {
              result = await searches.get(key);
            } catch (error) {
              searches.delete(key);
              throw error;
            }
            catalogTerms.set(key, query.normalize("NFKC").toLowerCase());
            catalogQuery = { query, day: args.day };
            current();
          } else {
            if (["search_circles", "recommend_circles"].includes(name)) {
              args.limit = Math.min(10, args.limit ?? 10);
            }
            const dispatchArgs = { ...args };
            if (catalog || name === "web_search") delete dispatchArgs.marked;
            result = await dispatchTool(
              name,
              dispatchArgs,
              {
                ...current(),
                writable: write,
                async approveMenus(batch) {
                  const changes = batch.map((row) => ({
                    ...row,
                    name: ctx.t.booths.find((b) => b.id === row.id)?.name,
                  }));
                  const allowed = await approve(
                    { title, args: { changes }, target: ctx.t.name },
                    signal,
                  );
                  current();
                  if (!allowed) throw Error("用户已拒绝此次操作");
                },
              },
              signal,
            );
          }
          if (localReads.includes(name) || name === "get_circle")
            privateContext = true;
          if (name === "web_search" && result.grounding) {
            current();
            onGrounding(result.grounding);
            googleDisplayed = true;
            result = {
              message:
                "Google 搜索结果已单独展示给用户。请根据原问题独立查询当届官网目录，不要声称已经交叉核实。",
            };
          } else if (name === "web_search" && webQueries.size === 1) {
            result = {
              ...result,
              nextStep:
                "已有相关线索请优先核对社团。仅当摘要为空或无关时，可换词补查一次，例如去掉届次查以往作品与创作者。",
            };
          }
          if (name === "web_search" && result.results?.length) {
            // Keep source numbers stable across both batches.
            const offset = webLeads.length;
            const results = result.results.map((hit, i) => ({
              ...hit,
              source: offset + i + 1,
            }));
            for (const lead of webSources(results, initial.t.event))
              webLeads.push({ ...lead, source: offset + lead.source });
            // The model may issue directory and web calls in either order.
            const existing = new Map();
            for (const group of groups.filter((g) => g.official))
              for (const row of group.matches) existing.set(row.id, row);
            const crossChecks = [...existing.values()].map((row) => {
              const { card, crossCheck } = checkRow(row);
              return { card, crossCheck };
            });
            result = { ...result, results, crossChecks };
          }
          if (catalog && !search && result.results) {
            const team = result.saved ? await ctx.api("team") : current().t;
            const index = new Map(
              team.booths
                .filter((b) => b.webId)
                .map((b) => [String(b.webId), b]),
            );
            result.results = result.results.map((row) => {
              const saved = index.get(String(row.webId));
              if (saved) return { ...row, id: saved.id, marked: saved.marked };
              return /^\d+$/.test(row.webId)
                ? { ...row, id: "preview:" + row.webId, preview: true }
                : row;
            });
          }
          if (name === "web_catalog" && result.results) {
            for (const row of result.results)
              if (row.id && row.name) catalogRows.set(row.id, row);
            result = {
              ...result,
              results: result.results
                .filter((r) =>
                  fresh ? !r.marked : !(args.marked ?? starredOnly) || r.marked,
                )
                .slice(0, 10)
                .map(catalogEntry),
            };
          }
          if (
            search &&
            webLeads.length &&
            !result.results?.length &&
            catalogCalls < 2
          )
            result = {
              ...result,
              nextStep:
                "本屏未找到符合条件的社团。请使用网页摘要中最相关的具体社团原名或作者名核对，勿重复之前的关键词。",
            };
          if (write || (search && ctx.api && result.results?.length)) {
            // React may not have rendered the new workspace by the next tool call.
            const updated = getContext();
            if (updated.t === ctx.t || refreshed?.before === updated.t) {
              const team = await updated.api("team").catch(() => null);
              if (team?.id === ctx.t.id)
                refreshed = {
                  before: updated.t,
                  after: {
                    ...team,
                    booths: [
                      ...team.booths,
                      ...(updated.isLocal && team.event === "C109"
                        ? missingCompanies(team.booths)
                        : []),
                    ].map(snapshot),
                  },
                };
            }
          }
          if (name === "get_circle") {
            const { imageUrl, ...data } = result;
            result = { ...data, hasImage: !!booth.imageUrl };
          }
        }
      } catch (error) {
        signal.throwIfAborted();
        if (
          name === "web_catalog" &&
          /登录|限流|login|429/i.test(error.message)
        )
          catalogCalls = 2;
        if (requestingWeb) {
          webFailed = true;
          onSearchFailure();
          result = {
            error:
              "联网搜索不可用。仅用当届官网目录核对，不用本地清单补齐，说明查询范围。",
          };
        } else result = { error: error.message };
      }
      current();
      const matches =
        name === "get_circle" && result.id
          ? [result]
          : ["search_circles", "recommend_circles", "web_catalog"].includes(
                name,
              )
            ? (result.results || []).filter((r) => r.id && r.name)
            : [];
      if (matches.length) {
        const rows = matches.map((row) =>
          reference(webLeads.length ? checkRow(row) : row),
        );
        groups.push({
          matches: rows,
          catalogQuery,
          official: name === "web_catalog",
        });
        result = name === "get_circle" ? rows[0] : { ...result, results: rows };
      }
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: serialize(result),
      });
    }
    if (images.length) messages.push({ role: "user", content: images });
  }
}
