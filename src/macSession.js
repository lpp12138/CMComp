import { mobileCatalog } from "./mobileCatalog.js";
import { mapRequest } from "./catalogRequest.js";
import { browserScan } from "./browserScan.js";
import { menuSearch } from "../agent/menuSearch.js";

// Only the main local WKWebView has this handler. The native side owns
// the scripts and target origins; never forward JavaScript from the client.
async function send(request, signal) {
  signal?.throwIfAborted();
  const channel = globalThis.webkit?.messageHandlers?.cmcompSession;
  if (!channel) throw Error("请更新并重新打开 CMComp 以使用内置网页");
  const id = request.requestId ?? crypto.randomUUID();
  const cancel = () => channel.postMessage({ cancel: id }).catch(() => {});
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const result = await channel.postMessage(
      JSON.parse(JSON.stringify({ ...request, id })),
    );
    signal?.throwIfAborted();
    if (result?.error)
      throw Object.assign(Error(result.error), { code: result.error });
    return result;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

// Each native slot has one active navigation. Queue its reads so a
// parallel lookup never cancels a different circle's request.
const pending = new Map();
function readSlot(slot, input, signal) {
  const prev = pending.get(slot) || Promise.resolve();
  const task = prev.then(() => send({ slot, input }, signal));
  const settled = task.catch(() => {});
  pending.set(slot, settled);
  return task.finally(() => {
    if (pending.get(slot) === settled) pending.delete(slot);
  });
}
export async function macRequest(route, body, signal) {
  if (route === "webcatalog")
    return mobileCatalog(
      body.action === "read" ? { ...body, action: "resume" } : body,
      signal,
      {
        canResumeDirectory: true,
        // The local service can update before the running Mac shell restarts.
        // Older shells route profile URLs to their own page within "work".
        legacyWorkSlot: !globalThis.cmcompDetailSlot,
        separateProfiles: globalThis.cmcompDetailReader === true,
        cancel: ({ requestId }) =>
          globalThis.webkit?.messageHandlers?.cmcompSession?.postMessage({
            cancel: requestId,
          }),
        run: async (request) => ({
          result: await send(
            request,
            request.requestId || body.action === "favorite"
              ? undefined
              : signal,
          ),
        }),
      },
      { mapRequest },
    );
  if (route === "x")
    return send({ slot: "x", input: { action: body.action } }, signal);
  if (route === "profile-links")
    return readSlot(
      "profile",
      { handle: body.handle, timeline: true, profileOnly: true },
      signal,
    );
  if (route === "timeline")
    return (
      await readSlot("profile", { handle: body.handle, timeline: true }, signal)
    ).feed;
  if (route === "menu-post")
    return (
      await readSlot("post", { status: body.status, includeText: true }, signal)
    ).post;
  if (route === "scan")
    return browserScan(
      body,
      async (handle, ctrl) =>
        (await readSlot("profile", { handle }, ctrl)).feed,
      signal,
    );
  if (route === "menus")
    return menuSearch(
      body,
      signal,
      async (status, ctrl) => (await readSlot("post", { status }, ctrl)).post,
    );
  throw Error("不支持的内置网页操作");
}
