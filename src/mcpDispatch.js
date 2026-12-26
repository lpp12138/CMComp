import { sharedReads } from "./mcpRead.js";
import { listItems } from "./mcpItems.js";
// External clients use separate read-only workflows from the interactive chat.
import { publicLink } from "./mcpLinks.js";
import { tools, valid } from "../agent/mcpTools.js";
import { searchProvider, supportsWebSearch } from "../agent/webSearch.js";
import { dispatchTool } from "./agent.js";
import { events } from "./events.js";
import { menuScope } from "./chatMenuGroup.js";
import { menuProvider } from "./menuSearch.js";
import { findGroupMenus } from "./mcpMenus.js";
import { verifyMenuPost } from "./mcpPost.js";
import { discoverCircles } from "./mcpDiscovery.js";

function context(ctx, args) {
  const { t, capabilities = {}, preferences = {} } = ctx;
  const settings = ctx.modelSettings?.() || {};
  const provider = menuProvider(settings);
  const search = searchProvider(settings);
  const modes = capabilities.scan === false ? [] : ["auto", "reader"];
  if (modes.length && provider && provider !== "reader") modes.push("name");
  if (modes.length && provider === "xai") modes.push("explore");
  if (provider && capabilities.menuAgent && capabilities.scan)
    modes.push("tools");
  return {
    workspace: ctx.viewGit ? "merged" : ctx.isLocal ? "personal" : "team",
    event: t.event,
    dates: events[t.event]?.dates,
    writable: !!ctx.writable && !ctx.viewGit,
    favorites: menuScope(t.booths),
    preferences: {
      learning: !!preferences.learn,
      hasInclude: !!preferences.include?.trim(),
      hasExclude: !!preferences.exclude?.trim(),
      colors: preferences.colors || [],
      ...(args.includePreferences && {
        include: preferences.include || "",
        exclude: preferences.exclude || "",
      }),
    },
    capabilities: {
      catalog: !!ctx.isLocal && !!capabilities.catalog,
      profile: !!ctx.profileForChat,
      webSearch:
        capabilities.webSearch !== false &&
        supportsWebSearch(settings) &&
        search !== "gemini",
      menuSearch:
        capabilities.scan === false ? "offline" : provider || "readerOnly",
      vision: modes.includes("tools"),
      previewModes: modes,
      groupModes: modes.filter((mode) => mode !== "name" && mode !== "explore"),
    },
    note: "能力仅反映配置，登录、额度和实时可用性以调用结果为准。readerOnly 需手动核对原帖。",
  };
}

// Settings are immutable React snapshots. Never put credentials in a key,
// or share searches across providers, tabs or later workspace revisions.
const services = new WeakMap();
async function publicSearch(query, ctx, signal) {
  const settings = ctx.modelSettings?.();
  if (searchProvider(settings) === "gemini")
    throw Error(
      "Google 搜索结果仅在内置助手展示。可查实时目录或使用外部客户端的公开搜索。",
    );
  if (!settings || !supportsWebSearch(settings))
    throw Error("当前接口未启用联网搜索");
  let read = services.get(settings);
  if (!read) {
    read = sharedReads();
    services.set(settings, read);
  }
  const t = ctx.t;
  const response = await read(t, query.trim(), signal, (abort) =>
    dispatchTool(
      "web_search",
      { query },
      { t, modelSettings: () => settings },
      abort,
    ),
  );
  if (response.grounding) throw Error("该搜索结果仅供内置助手展示");
  return response;
}

export async function dispatchMcp(name, args = {}, ctx, signal) {
  const tool = tools.find((t) => t.name === name);
  if (!tool || !valid(args, tool.inputSchema))
    throw Error("请核对工具名称和参数");
  signal?.throwIfAborted();
  switch (name) {
    case "get_circle":
    case "search_circles":
    case "recommend_circles": {
      const data = await dispatchTool(name, args, ctx, signal);
      for (const row of data.results || [data]) {
        for (const key of ["menuUrl", "socialUrl", "circleUrl", "imageUrl"]) {
          if (row[key]) row[key] = publicLink(row[key]);
        }
        if (row.socialUrls)
          row.socialUrls = row.socialUrls.map(publicLink).filter(Boolean);
      }
      return data;
    }
    case "list_items":
      return listItems(ctx.t, args);
    case "get_context":
      return context(ctx, args);
    case "preview_menus":
      return dispatchTool("scan_menus", { ...args, apply: false }, ctx, signal);
    case "search_catalog":
      return dispatchTool(
        "web_catalog",
        { ...args, apply: false },
        ctx,
        signal,
      );
    case "list_saved_menus":
      return (await import("./mcpSaved.js")).listSavedMenus(args, ctx, signal);
    case "get_catalog_profile":
      return (await import("./mcpProfile.js")).getCatalogProfile(
        args,
        ctx,
        signal,
      );
    case "find_group_menus":
      return findGroupMenus(args, ctx, signal);
    case "read_menu_image":
      return (await import("./mcpImage.js")).readMenuImage(args, ctx, signal);
    case "verify_menu_post":
      return verifyMenuPost(args, ctx, signal);
    case "web_search":
      return publicSearch(args.query, ctx, signal);
    case "discover_circles":
      return discoverCircles(args, ctx, signal, {
        search: (query, abort) => publicSearch(query, ctx, abort),
        catalog: (params, abort) =>
          dispatchTool("web_catalog", params, ctx, abort),
      });
    default:
      return dispatchTool(name, args, ctx, signal);
  }
}

// React replaces the workspace object on each refresh. Long searches must
// compare their snapshot to the current view before reporting or applying it.
export async function dispatchInWorkspace(name, args, current, signal) {
  const start = current();
  const { id, event, me } = start.t;
  const member = me?.id;
  function active() {
    signal?.throwIfAborted();
    const latest = current();
    if (
      !latest ||
      latest.t.id !== id ||
      latest.t.event !== event ||
      latest.t.me?.id !== member ||
      latest.viewGit !== start.viewGit ||
      latest.isLocal !== start.isLocal
    ) {
      throw Error("当前工作区已切换，请重新查询。若有写入，请先核对原清单。");
    }
    return latest;
  }
  const ctx = {
    ...start,
    get t() {
      return active().t;
    },
    get writable() {
      return start.writable && active().writable;
    },
    api(path, method = "GET", ...rest) {
      const latest = active();
      if (
        method !== "GET" &&
        (!start.writable || !latest.writable || latest.viewGit)
      )
        throw Error("当前 MCP 连接只读，请先核对原清单");
      return latest.api(path, method, ...rest);
    },
  };
  const result = await dispatchMcp(name, args, ctx, signal);
  active();
  return result;
}
