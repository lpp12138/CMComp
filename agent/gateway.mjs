import { publicProfile } from "./publicProfile.js";
import { menuSearch } from "./menuSearch.js";
import { createExtension, extensionOrigin } from "./x-extension.mjs";
import { fileURLToPath } from "node:url";
import { scanMenus } from "./social.mjs";
import { createBridge } from "./bridge.mjs";

const local = new Set(["127.0.0.1", "localhost", "[::1]"]);
import { searchWeb } from "./webSearch.js";
import { complete } from "./model.js";
import { listModels } from "./modelList.js";
export { complete, chatURL } from "./model.js";
export function createGateway() {
  const bridge = createBridge();
  const extension = createExtension();
  let scanning = false;
  let pixivRetry = 0;
  async function handle(req, res, path, json, readBody) {
    const origin = req.headers.origin;
    const extensionRoute = path === "/api/agent/x-extension";
    const host = req.headers.host;
    if (
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      ) ||
      !local.has(URL.parse("http://" + host)?.hostname) ||
      (extensionRoute
        ? origin !== extensionOrigin
        : origin && URL.parse(origin)?.host !== host)
    )
      return json(403, { error: "请在本机打开 CMComp 使用 Agent 服务" });
    // Older cached frontends must never launch Playwright on behalf of
    // the Mac shell, including indirect X lookups during menu discovery.
    if (
      /CMCompMac\//.test(req.headers["user-agent"] || "") &&
      /^\/api\/agent\/(webcatalog|scan|x|menus)$/.test(path)
    )
      return json(409, { error: "请重新载入 CMComp 以使用内置网页" });
    if (path.startsWith("/api/agent/bridge/"))
      return bridge.handle(req, res, path, json, readBody);
    if (path === "/api/agent/info" && req.method === "GET")
      return json(200, {
        modelTools: true,
        command: process.execPath,
        path: fileURLToPath(new URL("./mcp.mjs", import.meta.url)),
      });
    if (
      req.method !== "POST" ||
      !req.headers["content-type"]?.includes("application/json")
    )
      return json(400, { error: "请使用 JSON 请求" });
    const data = await readBody(
      req,
      path === "/api/agent/chat" ? 16 * 1024 * 1024 : undefined,
    );
    if (res.destroyed || req.aborted) return;
    const ctrl = new AbortController();
    res.once("close", () => ctrl.abort());
    try {
      if (extensionRoute)
        return json(200, await extension.exchange(data, ctrl.signal));
      if (path === "/api/agent/x") {
        if (extension.connected())
          return json(200, { connected: true, open: true, stage: "extension" });
        return json(200, { connected: false, open: false, stage: "offline" });
      }
      if (path === "/api/agent/public-profile") {
        if (
          !data ||
          Object.keys(data).length !== 1 ||
          !Object.hasOwn(data, "pixivId")
        )
          return json(400, { error: "请只提供 Pixiv 作者 ID" });
        if (Date.now() < pixivRetry)
          return json(429, { error: "Pixiv 限流，请稍后重试" });
        try {
          return json(200, await publicProfile(data, ctrl.signal));
        } catch (error) {
          if (error.status === 429) {
            pixivRetry = Date.now() + 60000;
            return json(429, { error: "Pixiv 限流，请稍后重试" });
          }
          throw error;
        }
      }
      if (path === "/api/agent/menus")
        return json(200, await menuSearch(data, ctrl.signal));
      if (path === "/api/agent/models")
        return json(200, await listModels(data, ctrl.signal));
      if (path === "/api/agent/websearch")
        return json(200, await searchWeb(data, ctrl.signal));
      if (path === "/api/agent/webcatalog")
        return json(409, { error: "请在当前浏览器连接 CMComp 扩展" });
      if (path === "/api/agent/chat")
        return json(200, await complete(data, ctrl.signal));
      if (path === "/api/agent/scan") {
        if (scanning)
          return json(409, { error: "已有采集任务正在运行，请稍后再试" });
        scanning = true;
        try {
          return json(
            200,
            await scanMenus(
              data,
              ctrl.signal,
              extension.connected() ? extension.read : null,
            ),
          );
        } finally {
          scanning = false;
        }
      }
      json(404, { error: "未找到此功能" });
    } catch (err) {
      if (!res.destroyed) json(400, { error: err.message });
    }
  }
  return {
    handle,
    async close() {
      extension.stop();
      bridge.close();
    },
  };
}
