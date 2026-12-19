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
  const id = crypto.randomUUID();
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

export async function macRequest(route, body, signal) {
  if (route === "webcatalog")
    return mobileCatalog(
      body.action === "read" ? { ...body, action: "resume" } : body,
      signal,
      {
        run: async (request) => ({ result: await send(request, signal) }),
      },
      { mapRequest },
    );
  if (route === "x")
    return send({ slot: "x", input: { action: body.action } }, signal);
  if (route === "scan")
    return browserScan(
      body,
      async (handle, ctrl) =>
        (await send({ slot: "profile", input: { handle } }, ctrl)).feed,
      signal,
    );
  if (route === "menus")
    return menuSearch(
      body,
      signal,
      async (status, ctrl) =>
        (await send({ slot: "post", input: { status } }, ctrl)).post,
    );
  throw Error("不支持的内置网页操作");
}
