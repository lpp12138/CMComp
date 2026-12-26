import { menuPatch } from "./menuDecision.js";
import { cacheMenuImage } from "./menuCache.js";
import { menuSearch } from "../agent/menuSearch.js";
import { listModels } from "../agent/modelList.js";
import { searchWeb, supportsWebSearch } from "../agent/webSearch.js";
import { missingCompanies } from "./companies.js";
import { socialLinks } from "./social.js";
import { browserRequest } from "./browserTools.js";
import { desktop, mobile, modelProxy } from "./runtime.js";
import { complete } from "../agent/model.js";
import { listBooths } from "./library.js";
import { searchCircles } from "./discovery.js";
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
    return { ...saved, ...tab.modelSettings, ...tab.bridgeSettings };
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
  if (
    globalThis.cmcompNativeLinks &&
    ["webcatalog", "scan", "x", "menus", "profile-links"].includes(route)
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
  if (route === "menus" && !modelProxy) return menuSearch(body, signal);
  if (route === "models" && !modelProxy) return listModels(body, signal);
  if (route === "websearch" && !modelProxy) return searchWeb(body, signal);
  if (route === "chat" && !modelProxy) return complete(body, signal);
  if (
    !desktop ||
    (typeof window !== "undefined" && ["scan", "webcatalog", "x"].includes(route))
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
  return result;
}
export const linked = (b) => !!(b?.webId || b?.sourceId);
export async function syncFavorite(api, b, patch, signal) {
  const data = await agentRequest(
    "webcatalog",
    {
      action: "favorite",
      webId: b.webId,
      name: b.rawRow?.[10] || b.name,
      day: b.day,
      space: b.space,
      ...patch,
    },
    signal,
  );
  if (
    !data.webId ||
    typeof data.marked !== "boolean" ||
    (b.webId && String(b.webId) !== String(data.webId)) ||
    (patch.marked != null && patch.marked !== data.marked) ||
    (patch.color != null && patch.color !== data.color) ||
    (patch.circleNote != null &&
      patch.circleNote.replace(/\r\n?/g, "\n") !==
        data.circleNote?.replace(/\r\n?/g, "\n"))
  )
    throw Error("官网回读与本次修改不一致，请核对 Circle.ms 收藏");
  if (!patch.inspect) {
    const result = await api("confirmed/" + b.id, "PATCH", {
      ...data,
      revision: b.favoritePending?.revision,
    });
    if (result?.favoritePending) throw Error("收藏已再次修改，请核对最新状态");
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
export async function applyMenus(rows, { api, viewGit, load, t }, signal) {
  if (!rows.length) return 0;
  if (viewGit) throw Error("合并地图只读，请返回个人版");
  const current = await api("team");
  if (current.id !== t.id) throw Error("当前清单已切换");
  let count = 0,
    virtual;
  try {
    for (const row of rows) {
      signal?.throwIfAborted();
      const before = t.booths.find((v) => v.id === row.id);
      let b = current.booths.find((v) => v.id === row.id);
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
      await api("booths/" + b.id, "PATCH", patch);
      if (patch.imageUrl) void cacheMenuImage(patch.imageUrl);
      count++;
    }
  } finally {
    if (count) await load();
  }
  return count;
}
export async function dispatchTool(name, args = {}, ctx, signal) {
  const { t, preferences, showOnMap, api, load, isLocal, viewGit, scan } = ctx;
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
  if (name === "web_search") {
    const { base, key, model, searchMode } = ctx.modelSettings?.() ?? {};
    if (!supportsWebSearch({ base, key, model, searchMode }))
      throw Error("当前接口未启用联网搜索");
    return agentRequest(
      "websearch",
      { base, key, model, searchMode, query: args.query },
      signal,
    );
  }
  if (name === "web_catalog") {
    if (!isLocal) throw Error("请在个人版使用网页目录");
    const query = args.query?.trim();
    const { rows, message } = await agentRequest(
      "webcatalog",
      query || args.day
        ? { action: "search", query, day: args.day, chat: true }
        : { action: "read" },
      signal,
    );
    signal?.throwIfAborted();
    const saved =
      args.apply && rows.length
        ? await api("webcatalog", "POST", { rows })
        : null;
    if (saved) await load();
    return {
      message,
      saved,
      results: rows.map(({ images, ...row }) => ({
        ...row,
        cuts: images?.length || 0,
      })),
    };
  }
  if (name === "search_circles" || name === "recommend_circles") {
    const { limit, ...params } = args;
    const options =
      name === "recommend_circles" ? { ...params, preferred: true } : params;
    const found = searchCircles(
      listBooths(t, isLocal),
      t.items,
      options,
      preferences,
    ).filter(
      (b) =>
        (args.marked !== false || !b.marked) &&
        (args.hasMenu !== false || !(b.imageUrl || b.menuUrl)),
    );
    const offset = Math.max(0, Number(args.offset) || 0);
    return {
      scope: t.name,
      event: t.event,
      total: found.length,
      results: found
        .slice(offset, offset + Math.min(100, limit || 30))
        .map(brief),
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
  if (name === "list_items")
    return t.items
      .filter((i) => !args.boothId || i.boothId === args.boothId)
      .map((i) => {
        const {
          progress = "pending",
          progressNote,
          progressBy,
          progressAt,
        } = t.booths.find((b) => b.id === i.boothId) ?? {};
        return { ...i, progress, progressNote, progressBy, progressAt };
      });
  if (name === "locate_circle") {
    const b = booth(args.id);
    showOnMap(b);
    return brief(b);
  }
  if (name === "scan_menus") {
    const targets = args.ids
      ? [...new Set(args.ids)].map(booth)
      : t.booths.filter((b) => b.marked);
    const results = await scan(targets, signal);
    const batch = [];
    if (args.apply)
      for (const r of results) {
        const b = booth(r.id);
        const patch = menuPatch(b, r.candidates);
        if (b.marked && patch) batch.push(patch);
      }
    if (batch.length && ctx.approveMenus) await ctx.approveMenus(batch);
    const updated = await applyMenus(batch, ctx, signal);
    return {
      updated,
      results: results.map((r) => ({
        ...r,
        candidates: r.candidates.slice(0, 3).map((c) => ({
          ...c,
          text: c.text.slice(0, 300),
          images: c.images.slice(0, 4),
        })),
      })),
    };
  }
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
    );
  } else if (name === "set_mark") {
    if (typeof args.marked !== "boolean") throw Error("请指定星标状态");
    const target = booth(args.id);
    if (isLocal && linked(target)) {
      if (ctx.capabilities?.catalog === false)
        throw Error("请连接 Circle.ms 后重试");
      await syncFavorite(api, target, { marked: args.marked }, signal);
    } else await api("booths/" + target.id, "PATCH", { marked: args.marked });
  }
  await load();
  return { ok: true, id: args.id || args.boothId };
}
