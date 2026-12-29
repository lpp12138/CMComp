import { logCatalogRequest } from "./detailLog.js";
import { catalogResult } from "./cutState.js";
import { circleRequest } from "./circleTimeout.js";
import { listItems, rosterLookup } from "./mcpItems.js";
import { catalogScreen } from "./mcpCatalog.js";
import { runMenuScan } from "./mcpScan.js";
import { cacheMenuImage } from "./menuCache.js";
import { menuSearch, verifyPosts } from "../agent/menuSearch.js";
import { listModels } from "../agent/modelList.js";
import {
  searchWeb,
  supportsWebSearch,
  fetchMenuPage,
} from "../agent/webSearch.js";
import { missingCompanies } from "./companies.js";
import { socialLinks } from "./social.js";
import { browserRequest, menuPostReader } from "./browserTools.js";
import { desktop, mobile, modelProxy, modelTransportReady } from "./runtime.js";
import { complete } from "../agent/model.js";
import { listBooths } from "./library.js";
import { directoryHall, searchCirclePage } from "./discovery.js";
import { tools, valid } from "../agent/tools.js";
import genres from "./genres.json" with { type: "json" };

export const snapshot = (b) => ({
  ...b,
  genre: b.genre || genres[b.rawRow?.[9]] || "",
});
export function settings() {
  try {
    const saved = JSON.parse(localStorage["cmcomp.agent"] || "{}");
    const tab = JSON.parse(sessionStorage["cmcomp.agent"] || "{}");
    // Older builds persisted the bridge credential with the model key. Move
    // it into this session unless the user separately opted into persistence.
    if (saved.bridgeKey && !saved.rememberBridge) {
      tab.bridgeSettings ??= {
        bridgeKey: saved.bridgeKey,
        enabled: !!saved.enabled,
        writable: !!saved.writable,
        rememberBridge: false,
      };
      sessionStorage["cmcomp.agent"] = JSON.stringify(tab);
      delete saved.bridgeKey;
      localStorage["cmcomp.agent"] = JSON.stringify(saved);
    }
    // Old session keys have no endpoint binding. Never attach them to a
    // provider that might have been changed in another tab.
    const result = { ...saved, ...tab.modelSettings, ...tab.bridgeSettings };
    // A new tab must not inherit active switches from an expired session.
    if (!result.bridgeKey && (result.enabled || result.writable)) {
      result.enabled = false;
      result.writable = false;
    }
    return result;
  } catch {
    return {};
  }
}
export function saveSettings(value) {
  const { key, xToken, bridgeKey, ...options } = value;
  const tab = {};
  if (value.remember) options.key = key;
  else
    tab.modelSettings = {
      base: value.base ?? "",
      model: value.model ?? "",
      key: key ?? "",
      remember: false,
    };
  if (value.rememberBridge) options.bridgeKey = bridgeKey;
  else
    tab.bridgeSettings = {
      bridgeKey: bridgeKey ?? "",
      enabled: !!value.enabled,
      writable: !!value.writable,
      rememberBridge: false,
    };
  localStorage["cmcomp.agent"] = JSON.stringify(options);
  sessionStorage["cmcomp.agent"] = JSON.stringify(tab);
}
export async function agentRequest(route, body, signal) {
  if (route === "webcatalog") {
    const finish = logCatalogRequest(body);
    try {
      const result = await circleRequest(sendRequest, body, signal);
      finish?.(result);
      if (!signal?.aborted && body.action !== "companies")
        catalogResult(result?.status);
      return result;
    } catch (error) {
      finish?.(null, error);
      throw error;
    }
  }
  return sendRequest(route, body, signal);
}
async function sendRequest(route, body, signal) {
  if (
    globalThis.cmcompNativeLinks &&
    ["webcatalog", "scan", "x", "menus", "timeline", "menu-post", "profile-links"].includes(
      route,
    )
  ) {
    const { macRequest } = await import("./macSession.js");
    return macRequest(route, body, signal);
  }
  if (mobile && route === "webcatalog") {
    const { runCatalog } = await import("virtual:native-session");
    return runCatalog(
      body.action === "read" ? { ...body, action: "resume" } : body,
      signal,
    );
  }
  if (
    modelTransportReady &&
    ["menus", "models", "webfetch", "websearch", "chat"].includes(route)
  ) {
    await modelTransportReady;
    signal?.throwIfAborted();
  }
  if (route === "menus" && (!modelProxy || Array.isArray(body.links))) {
    const read = await menuPostReader(signal);
    if (!modelProxy || read) return menuSearch(body, signal, read);
  }
  if (route === "models" && !modelProxy) return listModels(body, signal);
  if (route === "webfetch" && !modelProxy) return fetchMenuPage(body, signal);
  if (route === "websearch" && !modelProxy) return searchWeb(body, signal);
  if (route === "chat" && !modelProxy) return complete(body, signal);
  if (
    !desktop ||
    (typeof window !== "undefined" &&
      ["scan", "webcatalog", "x"].includes(route))
  ) {
    return browserRequest(route, body, signal);
  }
  const response = await fetch("/api/agent/" + route, {
    signal,
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result)
    throw Error(result?.error || "请在本机服务打开 CMComp");
  const posts = body?.target ? result.posts : result;
  if (route === "menus" && Array.isArray(posts)) {
    const missing = posts.filter((p) => p.handle && !p.images?.length);
    const read = missing.length && (await menuPostReader(signal));
    if (read) {
      const originals = await verifyPosts(missing, signal, read, {
        publicLookup: false,
      });
      const byUrl = new Map(
        originals.filter((p) => p.verified).map((p) => [p.menuUrl, p]),
      );
      const checked = posts.map((p) => byUrl.get(p.menuUrl) ?? p);
      return body?.target ? { ...result, posts: checked } : checked;
    }
  }
  return result;
}
export const linked = (b) => !!(b?.webId || b?.sourceId);
function validWebId(id) {
  return typeof id === "string"
    ? /^\d+$/.test(id) && /[1-9]/.test(id)
    : Number.isSafeInteger(id) && id > 0;
}
export async function syncFavorite(api, b, patch, signal, refresh) {
  const { id, webId, favoritePending } = b;
  const revision = favoritePending?.revision;
  if (webId != null && !validWebId(webId))
    throw Error("请选择个人库中的 Circle 收藏");
  const data = await agentRequest(
    "webcatalog",
    {
      action: "favorite",
      webId,
      name: b.rawRow?.[10] || b.name,
      day: b.day,
      space: b.space,
      ...patch,
    },
    signal,
  );
  if (
    data?.error ||
    !validWebId(data?.webId) ||
    (webId != null && String(webId) !== String(data.webId)) ||
    typeof data.marked !== "boolean" ||
    // A confirmation replaces the entire official record, including fields
    // the user didn't edit. Missing fields must never clear local data.
    typeof data.circleNote !== "string" ||
    !Number.isInteger(data.color) ||
    (data.marked
      ? data.color < 1 || data.color > 18
      : data.color !== 0 || data.circleNote !== "") ||
    (patch.marked != null && patch.marked !== data.marked) ||
    (patch.color != null && patch.color !== data.color) ||
    (patch.circleNote != null &&
      patch.circleNote.replace(/\r\n?/g, "\n") !==
        data.circleNote.replace(/\r\n?/g, "\n"))
  )
    throw Error("官网回读与本次修改不一致，请核对 Circle.ms 收藏");
  if (!patch.inspect) {
    try {
      const result = await api("confirmed/" + id, "PATCH", {
        webId: String(data.webId),
        marked: data.marked,
        color: data.color,
        circleNote: data.circleNote,
        revision,
      });
      if (result?.favoritePending) throw Error("收藏已再次修改，请核对最新状态");
    } catch (cause) {
      // A refresh failure must not obscure an already verified remote write.
      try {
        await refresh?.();
      } catch {}
      throw new Error(
        "Circle.ms 官网已确认修改，本地同步未完成，请核对清单，勿重复提交。" +
          (cause?.message || ""),
        { cause },
      );
    }
  }
  return data;
}
export async function scanSocial(booths, event, signal) {
  return agentRequest(
    "scan",
    {
      event,
      booths: booths.map((b) => ({
        id: b.id,
        socialUrl:
          socialLinks(b).find(
            ({ label }) => label === "X" || label === "Bluesky",
          )?.href || b.socialUrl,
      })),
    },
    signal,
  );
}
const web = (s) => (/^https?:\/\//i.test(s) && URL.canParse(s) ? s : "");
function brief({
  id,
  name,
  author,
  genre,
  day,
  hall,
  space,
  marked,
  color,
  menuUrl,
  reasons,
  progress,
  progressNote,
  progressAt,
  progressBy,
  imageUrl,
}) {
  return {
    id,
    name,
    author,
    genre,
    day,
    hall,
    space,
    marked,
    color,
    progress: progress || "pending",
    progressNote,
    progressAt,
    progressBy,
    hasMenu: !!(menuUrl || imageUrl),
    reasons,
  };
}
export async function applyMenus(
  rows,
  { api, viewGit, load, t, menuGuard },
  signal,
) {
  if (!rows.length) return 0;
  if (viewGit) throw Error("合并地图只读，请返回个人版");
  const current = await api("team");
  if (current.id !== t.id) throw Error("当前清单已切换");
  const allowed = menuGuard?.(current.booths);
  let stale = false;
  const beforeById = rosterLookup(t.booths, rows.length);
  const currentById = rosterLookup(current.booths, rows.length);
  let count = 0,
    virtual;
  try {
    for (const row of rows) {
      signal?.throwIfAborted();
      const before = beforeById(row.id);
      let b = currentById(row.id);
      // A first menu can be the first write for a company. Check the latest
      // roster so a separately added booth at the same desk wins.
      if (!b && before?.corporate && current.event === "C109") {
        virtual ??= missingCompanies(current.booths);
        b = virtual.find((v) => v.id === row.id);
      }
      if (
        !b ||
        !before ||
        before.marked !== b.marked ||
        before.socialUrl !== b.socialUrl ||
        before.menuUrl !== b.menuUrl ||
        before.imageUrl !== b.imageUrl
      )
        continue;
      if (
        (!row.menuUrl && !row.socialUrl) ||
        (row.menuUrl && !web(row.menuUrl)) ||
        (row.socialUrl && !web(row.socialUrl)) ||
        (row.imageUrl && (!row.menuUrl || !web(row.imageUrl)))
      )
        throw Error("品书需要有效的网页链接");
      const patch = {};
      if (row.socialUrl && row.socialUrl !== b.socialUrl)
        patch.socialUrl = row.socialUrl;
      if (row.menuUrl && row.menuUrl !== b.menuUrl) patch.menuUrl = row.menuUrl;
      if (
        row.imageUrl &&
        row.imageUrl !== b.imageUrl &&
        !/^(blob:|\/media\/|https?:\/\/(?!pbs\.twimg\.com\/)[^/]+\/media\/)/.test(
          b.imageUrl,
        )
      )
        patch.imageUrl = row.imageUrl;
      if (!Object.keys(patch).length) continue;
      if (allowed && !allowed(row, b)) {
        stale = true;
        continue;
      }
      await api("booths/" + b.id, "PATCH", patch);
      if (patch.imageUrl) void cacheMenuImage(patch.imageUrl);
      count++;
    }
  } finally {
    if (count || stale) await load();
  }
  return count;
}
export async function dispatchTool(name, args = {}, ctx, signal) {
  const { t, preferences, showOnMap, api, load, isLocal, viewGit } = ctx;
  const tool = tools.find((v) => v.name === name);
  if (!tool) throw Error("未知工具");
  const booth = (id) => {
    const b = t.booths.find((v) => v.id === id);
    if (!b) throw Error("找不到当前清单中的摊位");
    return b;
  };
  const writing =
    !tool.annotations.readOnlyHint &&
    name !== "locate_circle" &&
    (!["scan_menus", "web_catalog"].includes(name) || args?.apply === true);
  if (writing && (viewGit || !ctx.writable))
    throw Error("当前 MCP 连接只读，请在本地设置开启写入");
  if (!valid(args, tool.inputSchema))
    throw Error("工具参数不正确，请核对字段和类型");
  signal?.throwIfAborted();
  // An agent must never acknowledge a manual edit it did not send.
  if (
    isLocal &&
    (name === "set_mark" || name === "edit_favorite") &&
    booth(args.id).favoritePending
  )
    throw Error("该社团有待同步的收藏修改，请先完成同步");
  if (name === "web_search") {
    const { base, key, model, searchMode } = ctx.modelSettings?.() ?? {};
    if (!supportsWebSearch({ base, key, model, searchMode }))
      throw Error("当前接口未启用联网搜索");
    return agentRequest(
      "websearch",
      searchMode === "exa"
        ? { searchMode, query: args.query }
        : { base, key, model, searchMode, query: args.query },
      signal,
    );
  }
  if (name === "web_catalog") {
    if (!isLocal) throw Error("请在个人版使用网页目录");
    signal?.throwIfAborted();
    return catalogScreen(args, ctx, signal, agentRequest);
  }
  if (name === "search_circles" || name === "recommend_circles") {
    const { limit = 30, offset = 0, aliases = [], ...params } = args;
    const preferred = name === "recommend_circles" || !!args.preferred;
    const terms = [args.query, ...aliases].filter((term) => term?.trim());
    // An empty alias would otherwise match every booth.
    if (terms.some((term) => !/[^\s,、・·]/u.test(term.normalize("NFKC"))))
      throw Error("请为每个查询提供有效关键词");
    const options = {
      ...params,
      preferred,
      query: terms[0],
      event: t.event,
      explain: true,
    };
    const hall = directoryHall({ hall: args.hall });
    if (args.hall && !hall) throw Error("请指定展馆，如东7");
    const side = /^[东西南]$/.test(hall);
    options.hall = side ? "" : hall;
    const genreOf = (b) => b.genre || genres[b.rawRow?.[9]] || "";
    const { rows: page, total, matchedTotal } = searchCirclePage(
      listBooths(t, isLocal),
      t.items,
      { ...options, limit },
      preferences,
      terms.slice(1),
      {
        offset,
        matchedOnly: args.matchedOnly,
        genreOf,
        accept: (b) =>
          (!ctx.libraryFilter || ctx.libraryFilter(b, genreOf(b))) &&
          (args.marked !== false || !b.marked) &&
          (args.hasMenu !== false || !(b.imageUrl || b.menuUrl)) &&
          (args.hasImage == null || !!b.imageUrl === args.hasImage) &&
          (args.priority == null || (b.priority || 0) === args.priority) &&
          (!args.progress || (b.progress || "pending") === args.progress) &&
          (!side || directoryHall(b).startsWith(hall)),
      },
    );
    return {
      scope: t.name,
      event: t.event,
      total,
      ...(preferred && { matchedTotal }),
      offset,
      nextOffset: offset + page.length < total ? offset + page.length : null,
      results: page.map((b) => ({
        ...brief(b),
        genre: genreOf(b),
        priority: b.priority || 0,
        hasImage: !!b.imageUrl,
        ...(web(b.menuUrl) && { menuUrl: b.menuUrl }),
        ...(b.match && { match: b.match }),
        ...(b.preferenceMatches && { preferenceMatches: b.preferenceMatches }),
      })),
    };
  }
  if (name === "get_circle") {
    const b = booth(args.id);
    return {
      ...brief(b),
      description: b.description,
      note: b.note,
      circleNote: b.circleNote,
      socialUrl: b.socialUrl,
      socialUrls: socialLinks(b).map((link) => link.href),
      menuUrl: b.menuUrl,
      circleUrl: b.circleUrl,
      imageUrl: web(b.imageUrl),
    };
  }
  if (name === "list_items") return listItems(t, args);
  if (name === "locate_circle") {
    const b = booth(args.id);
    showOnMap(b);
    return brief(b);
  }
  if (name === "scan_menus")
    return runMenuScan(args, ctx, signal, applyMenus);
  if (name === "update_menu")
    return { updated: await applyMenus([args], ctx, signal) };
  if (name === "add_items") {
    booth(args.boothId);
    await api("items/batch", "POST", {
      boothId: args.boothId,
      rows: args.rows,
    });
  } else if (name === "set_progress") {
    const progressNote =
      args.progress === "other" ? args.progressNote?.trim() : "";
    if (args.progress === "other" && !progressNote)
      throw Error("请填写进度备注");
    await api("booths/" + booth(args.id).id, "PATCH", {
      progress: args.progress,
      progressNote,
    });
  } else if (name === "edit_favorite") {
    if (!isLocal || !linked(booth(args.id)))
      throw Error("请选择个人库中的 Circle 收藏");
    if (ctx.capabilities?.catalog === false)
      throw Error("请连接 Circle.ms 后重试");
    if (args.color == null && args.circleNote == null)
      throw Error("请填写色号或备注");
    await syncFavorite(
      api,
      booth(args.id),
      { marked: true, color: args.color, circleNote: args.circleNote },
      signal,
      load,
    );
  } else if (name === "set_mark") {
    if (typeof args.marked !== "boolean") throw Error("请指定星标状态");
    const target = booth(args.id);
    if (isLocal && linked(target)) {
      if (ctx.capabilities?.catalog === false)
        throw Error("请连接 Circle.ms 后重试");
      await syncFavorite(api, target, { marked: args.marked }, signal, load);
    } else await api("booths/" + target.id, "PATCH", { marked: args.marked });
  }
  await load();
  return { ok: true, id: args.id || args.boothId };
}
