import { catalogSearchUrl as searchUrl } from "./directoryUrl.js";
const origin = "https://webcatalog.circle.ms";
const list = origin + "/circle/list";
const login = "请在当前窗口登录 Circle.ms，登录后自动同步。";
const idle = { status: "idle", rows: [], visibleIds: [], more: false, url: "" };
const queues = {};
let lastList = list;
let mapReady = false;
let viewport = 0;
let cancelViewport;
let loginRequired = false;
let loginVisible = false;
let limitedUntil = 0;

// Native list, tile and work views use the same Circle.ms session. Check at
// dispatch time so queued reads also respect a limit seen in another view.
function checkLimit() {
  const remaining = limitedUntil - Date.now();
  if (remaining > 0)
    throw Object.assign(
      Error("Circle.ms 已限流，请在 " + Math.ceil(remaining / 1000) + " 秒后再试"),
      { status: 429, retryAfter: Math.ceil(remaining / 1000) },
    );
}

// Native pages share the device session, never the scroll position.
// A cancelled navigation may still finish natively. Drain it before reusing
// its page, including both halves of an edit + readback.
export async function mobileCatalog(input, signal, plugin, reader) {
  const { action, query, day, known } = input;
  const map = action === "mapCuts";
  if (map) signal?.throwIfAborted();
  // Keep detail navigation independent of scrolling, including its tile cache.
  const detail = map && (input.detailCut === true || !!input.profileId);
  // Repairs own their AbortSignal. They neither supersede a map gesture
  // nor lose a useful in-flight response when the canvas moves.
  const repair = input.repairCuts || input.visibleCuts;
  const sequence = map && !detail && !repair ? ++viewport : 0;
  if (sequence) cancelViewport?.();
  const chat = input.chat && ["search", "watch"].includes(action);
  const dedicated = detail && !plugin.legacyWorkSlot;
  const slot = dedicated ? "detail" : chat
    ? "chat"
    : action === "companies"
      ? "companies"
      : map || ["favorite", "refreshFavorites"].includes(action)
        ? "work"
        : "list";
  const queue = input.profileId && map && plugin.separateProfiles ? "detail" : slot;
  function check() {
    signal?.throwIfAborted();
  }
  async function run() {
    check();
    reader ??= (await import("virtual:mobile-reader")).default;
    if (sequence && sequence !== viewport) return idle;
    async function page(body, url, show = false) {
      checkLimit();
      // Once a write starts, drain both the edit and its confirmation.
      if (action !== "favorite" || !body.patch.inspect) check();
      const listRead =
        signal && slot === "list" && !loginVisible && action !== "open";
      const requestId =
        plugin.cancel && (listRead || sequence || (map && signal))
          ? crypto.randomUUID()
          : null;
      let cancelled = false;
      const cancel = async () => {
        if (cancelled) return;
        cancelled = true;
        // A tile read never navigates. Native shells which retired their
        // page return idle on the next probe, then fall back to navigation.
        if (slot === "work" && map && body.action !== "tiles") mapReady = false;
        try {
          await plugin.cancel({ slot, requestId });
        } catch {
          // Older native bridges may only support draining the original call.
        }
      };
      if (requestId && sequence) cancelViewport = cancel;
      let result;
      // On mobile a hard cancellation destroys the WebView and its index.
      // Drain bounded preview reads and check the signal before publishing.
      const interrupt = requestId && !(repair && body.action === "tiles");
      if (interrupt) signal?.addEventListener("abort", cancel, { once: true });
      try {
        ({ result } = await plugin.run({
          slot,
          ...(requestId ? { requestId } : {}),
          ...(url ? { url } : {}),
          show,
          input: input.connectionSeconds
            ? { ...body, connectionSeconds: input.connectionSeconds }
            : body,
        }));
      } catch (error) {
        check();
        if (sequence && sequence !== viewport) return idle;
        throw error;
      } finally {
        if (cancelViewport === cancel) cancelViewport = undefined;
        if (interrupt) signal?.removeEventListener("abort", cancel);
      }
      if (result?.status === "limited") {
        const retry = String(result.retryAfter ?? "").trim();
        const now = Date.now();
        const end = /^\d+$/.test(retry)
          ? now + Number(retry) * 1000
          : Date.parse(retry);
        limitedUntil = Math.max(
          limitedUntil,
          Number.isFinite(end) && end > now ? end : now + 60_000,
        );
        checkLimit();
      }
      if (action !== "favorite") check();
      if (sequence && sequence !== viewport) return idle;
      if (result?.error) throw Error(result.error);
      if (!result) throw Error("无法读取官网，请确认目录已加载");
      if (result.status === "login") {
        if (action !== "companies") loginRequired = true;
        return {
          ...idle,
          status: "login",
          message: show || loginVisible ? login : "请连接 Circle.ms 后重试",
        };
      }
      if (result.status === "ready" && action !== "companies") loginRequired = false;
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
      // An explicit booth search can revalidate a session after a failed read.
      if (loginRequired && !input.force && (!input.lookup || loginVisible))
        return { ...idle, status: "login", message: login };
      const target = reader.mapRequest(input);
      if (!target) return idle;
      if (queue === "detail") return page({ action, target }, target.url);
      if ((mapReady || input.visibleCuts) && input.tiles && !input.query && !input.force) {
        const tiles = await page({ action: "tiles", target });
        if (tiles.status === "ready") {
          mapReady = true;
          return tiles;
        }
        if (tiles.status === "login") return tiles;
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
      const { value, changed, memoAfterColor } = await lookup(input);
      if (
        typeof value.webId !== "string" ||
        !/^\d+$/.test(value.webId) ||
        (input.webId != null && String(input.webId) !== value.webId) ||
        typeof value.marked !== "boolean"
      )
        throw Error("Circle.ms 回读结果与修改不一致，未确认同步");
      if (!changed) {
        check();
        return value;
      }
      if (typeof memoAfterColor === "string") {
        check();
        await lookup({
          ...input,
          webId: value.webId,
          color: value.color,
          circleNote: value.circleNote,
          memoAfterColor,
        });
      }
      const { value: confirmed } = await lookup({
        ...input,
        webId: value.webId,
        inspect: true,
      });
      if (
        confirmed.webId !== value.webId ||
        confirmed.marked !== value.marked
      )
        throw Error("Circle.ms 回读结果与修改不一致，未确认同步");
      if (confirmed.color !== value.color)
        throw Error("Circle.ms 回读的收藏色不一致，未确认同步");
      if (confirmed.circleNote !== value.circleNote)
        throw Error("Circle.ms 回读的官网备注不一致，未确认同步");
      check();
      return confirmed;
    }
    if (!["open", "resume", "search", "next", "watch"].includes(action))
      return idle;
    const search = action === "search";
    const request = { action, known };
    if (chat) {
      if (loginVisible) return { ...idle, status: "login", message: login };
      return page(request, search ? searchUrl(query, day) : undefined);
    }
    // Keep the login sheet open until sign-in completes.
    if (loginVisible && ["search", "next"].includes(action)) {
      // Remember explicit directory choices while the sign-in page owns
      // the native view. A background chat search must not replace them.
      if (action === "search" && input.directory)
        lastList = searchUrl(query, day, input.directoryFilters);
      return { ...idle, status: "login", message: login };
    }
    if (input.directory) {
      const { directoryUrl, offset, focusId } = input;
      Object.assign(request, {
        directory: true,
        ...(input.precacheCuts === true ? { precacheCuts: true } : {}),
        ...(plugin.canResumeDirectory === true ? { canResume: true } : {}),
        ...(Number.isSafeInteger(input.resumeLimit) && input.resumeLimit > 0
          ? { resumeLimit: input.resumeLimit }
          : {}),
        directoryUrl,
        offset,
        focusId,
      });
      const saved = URL.parse(directoryUrl);
      if (
        action === "resume" &&
        !loginVisible &&
        saved?.origin === origin &&
        saved.pathname === "/circle/list"
      )
        lastList = saved.href;
    }
    if (search) lastList = searchUrl(query, day, input.directoryFilters);
    const show = action === "resume" || action === "open";
    if (action === "open") lastList = list;
    let result = await page(
      request,
      search || action === "open" ? lastList : undefined,
      show,
    );
    if (
      result.status === "released" &&
      input.directory &&
      plugin.canResumeDirectory === true &&
      (action === "watch" || action === "next")
    ) {
      // The native inactivity timer can fire while WebKit suspends JS in
      // a minimized window. Revalidate the prefix without opening login.
      const saved = URL.parse(input.directoryUrl);
      if (saved?.origin !== origin || saved.pathname !== "/circle/list")
        return idle;
      lastList = saved.href;
      const resumed = await page(
        { ...request, action: "resume", offset: 0, focusId: undefined },
        lastList,
        false,
      );
      return { ...resumed, restarted: true };
    }
    if (result.status === "idle" && action === "resume")
      result = await page(request, lastList, true);
    const wrongList =
      loginVisible &&
      input.directory &&
      result.status === "ready" &&
      result.url !== lastList;
    if (wrongList || (result.status === "redirect" && (loginVisible || show))) {
      result = await page(
        { ...request, action: "resume", offset: 0, focusId: undefined },
        lastList,
        show,
      );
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
  const task = (queues[queue] || Promise.resolve()).then(run);
  queues[queue] = task.then(
    () => {},
    () => {},
  );
  return task;
}
