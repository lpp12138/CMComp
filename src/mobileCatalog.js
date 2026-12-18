const origin = "https://webcatalog.circle.ms";
const list = origin + "/circle/list";
const login = "请在当前窗口登录 Circle.ms，登录后自动同步。";
const idle = { status: "idle", rows: [], visibleIds: [], more: false, url: "" };
const queues = {};
let lastList = list;
let mapReady = false;
let viewport = 0;
let loginRequired = false;
let loginVisible = false;

function searchUrl(query, day) {
  const url = new URL(list);
  if (query?.trim()) url.searchParams.set("keyword", query.trim());
  if ([1, 2, 3].includes(day)) {
    url.searchParams.set("day", day);
    url.searchParams.set("view", "web");
  }
  if (query?.trim()) url.searchParams.set("sort", "2");
  return url.href;
}

// Native pages share the device session, never the scroll position.
// A cancelled navigation may still finish natively. Drain it before reusing
// its page, including both halves of an edit + readback.
export async function mobileCatalog(input, signal, plugin, reader) {
  const { action, query, day, known } = input;
  const map = action === "mapCuts";
  const sequence = map && !input.profileId ? ++viewport : 0;
  const slot =
    action === "companies"
      ? "companies"
      : map || ["favorite", "refreshFavorites"].includes(action)
        ? "work"
        : "list";
  function check() {
    signal?.throwIfAborted();
  }
  async function run() {
    check();
    reader ??= (await import("virtual:mobile-reader")).default;
    if (sequence && sequence !== viewport) return idle;
    async function page(body, url, show = false) {
      check();
      const { result } = await plugin.run({
        slot,
        ...(url ? { url } : {}),
        show,
        input: body,
      });
      check();
      if (result?.error) throw Error(result.error);
      if (result?.status === "limited")
        throw Error("Circle.ms 已限流，请稍后再试");
      if (!result) throw Error("无法读取官网，请确认目录已加载");
      if (result.status === "login") {
        loginRequired = true;
        return {
          ...idle,
          status: "login",
          message: show || loginVisible ? login : "请连接 Circle.ms 后重试",
        };
      }
      if (result.status === "ready") loginRequired = false;
      if (result.status === "empty" && action !== "companies")
        result.message = "没有匹配的摊位";
      return result;
    }
    if (action === "companies") {
      if (loginVisible) return { ...idle, status: "login", message: login };
      if (input.next) {
        const result = await page({ action, next: true });
        if (result.status !== "idle") return result;
      }
      return page({ action, next: false }, origin + "/booth/list");
    }
    if (map) {
      if (loginRequired && !input.force)
        return { ...idle, status: "login", message: login };
      const target = reader.mapRequest(input);
      if (!target) return idle;
      if (mapReady && input.tiles && !input.query && !input.force) {
        const tiles = await page({ action: "tiles", target });
        if (tiles.status === "ready") return tiles;
        if (sequence && sequence !== viewport) return idle;
      }
      mapReady = false;
      const result = await page({ action, target }, target.url);
      mapReady = result.status === "ready";
      return result;
    }
    if (action === "refreshFavorites") {
      mapReady = false;
      return page({ action }, origin + "/user/favorites");
    }
    if (action === "favorite") {
      mapReady = false;
      if (!input.name?.trim() || ![1, 2, 3].includes(+day))
        throw Error("需要社团名和参展日期来核对官网收藏");
      if (
        input.color != null &&
        (!Number.isInteger(+input.color) ||
          +input.color < 1 ||
          +input.color > 18)
      )
        throw Error("请选择 1 至 18 的收藏色");
      const url = searchUrl(input.name, +day);
      async function lookup(patch) {
        const result = await page({ action, patch }, url);
        if (!result.value)
          throw Error(result.message || "未识别官网收藏状态，请确认已登录");
        return result;
      }
      const { value, changed } = await lookup(input);
      if (!changed) return value;
      const { value: confirmed } = await lookup({
        ...input,
        webId: value.webId,
        inspect: true,
      });
      if (
        confirmed.color !== value.color ||
        confirmed.circleNote !== value.circleNote
      )
        throw Error("Circle.ms 回读结果与修改不一致，未确认同步");
      return confirmed;
    }
    if (!["open", "resume", "search", "next", "watch"].includes(action))
      return idle;
    // Chat searches share the directory. Never navigate away from an
    // unfinished sign-in or present a login sheet for a background task.
    if (loginVisible && ["search", "next"].includes(action))
      return { ...idle, status: "login", message: login };
    const search = action === "search";
    if (search) lastList = searchUrl(query, day);
    const show = action === "resume" || action === "open";
    if (action === "open") lastList = list;
    let result = await page(
      { action, known },
      search || action === "open" ? lastList : undefined,
      show,
    );
    if (result.status === "idle" && action === "resume")
      result = await page({ action, known }, lastList, true);
    if (result.status === "redirect" && (loginVisible || show)) {
      lastList = list;
      result = await page({ action: "resume", known }, list, show);
    }
    if (result.status === "redirect")
      return { ...idle, status: "login", message: "请连接 Circle.ms 后重试" };
    if (result.status === "login" && show) loginVisible = true;
    if (result.status === "ready" || result.status === "idle")
      loginVisible = false;
    // The SPA paints cards after the authentication redirect. Keep the
    // sign-in watcher alive until the native sheet can close.
    if (loginVisible && result.status === "empty")
      return { ...idle, status: "login", message: login };
    if (result.status === "idle") return idle;
    return result;
  }
  const task = (queues[slot] || Promise.resolve()).then(run);
  queues[slot] = task.then(
    () => {},
    () => {},
  );
  return task;
}
