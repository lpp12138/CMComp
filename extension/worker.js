importScripts("catalog.js");
const endpoint = "http://127.0.0.1:4317/api/agent/x-extension";
let session;

async function send(body, signal) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(23000)]),
  });
  if (!response.ok) throw Error("CMComp unavailable");
  if (body.action === "poll") return response.json();
}

async function waitForPage(id, signal) {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
  limit.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers();
  const check = (tabId, info) => {
    if (tabId === id && info.status === "complete") resolve();
  };
  const removed = (tabId) => {
    if (tabId === id) reject(Error("Tab closed"));
  };
  const abort = () => reject(limit.reason);
  chrome.tabs.onUpdated.addListener(check);
  chrome.tabs.onRemoved.addListener(removed);
  limit.addEventListener("abort", abort);
  try {
    // The page may already have loaded before the listener was attached.
    chrome.tabs.get(id).then((tab) => check(id, tab), reject);
    await promise;
  } finally {
    chrome.tabs.onUpdated.removeListener(check);
    chrome.tabs.onRemoved.removeListener(removed);
    limit.removeEventListener("abort", abort);
  }
}

async function read(handle, signal) {
  if (!/^\w{1,15}$/.test(handle)) return { error: "x-unavailable" };
  const tab = await chrome.tabs.create({
    active: false,
    url: "https://x.com/" + handle,
  });
  const close = () => chrome.tabs.remove(tab.id).catch(() => {});
  signal.addEventListener("abort", close, { once: true });
  try {
    await waitForPage(tab.id, signal);
    signal.throwIfAborted();
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (name) => {
        globalThis.cmcompTarget = name;
      },
      args: [handle],
    });
    signal.throwIfAborted();
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["reader.js"],
    });
    if (Array.isArray(result?.feed)) return { feed: result.feed };
    return { error: result?.error || "blocked" };
  } catch {
    signal.throwIfAborted();
    return { error: "blocked" };
  } finally {
    signal.removeEventListener("abort", close);
    await close();
  }
}

function show(text, title) {
  chrome.action.setBadgeText({ text });
  chrome.action.setTitle({ title });
}

function staticSite(value) {
  const url = URL.parse(value);
  if (url?.protocol === "https:") {
    const { matches } = chrome.runtime.getManifest().externally_connectable;
    return matches.some(
      (pattern) =>
        pattern.startsWith("https://") &&
        (url.origin + url.pathname).startsWith(pattern.slice(0, -1)),
    );
  }
  return (
    url?.protocol === "http:" &&
    ["127.0.0.1", "localhost"].includes(url.hostname) &&
    ((url.port === "4317" && url.pathname === "/") ||
      url.pathname.startsWith("/CMComp/"))
  );
}
const activeKey = (id) => "pages:" + id;
chrome.tabs.onRemoved.addListener((id) =>
  chrome.storage.session.remove(activeKey(id)),
);
async function fromSite(request, sender) {
  if (!sender.tab || sender.frameId !== 0 || !staticSite(sender.url))
    throw Error("请在 CMComp 站点连接");
  const key = activeKey(sender.tab.id);
  const enabled =
    (await chrome.storage.session.get(key))[key] === new URL(sender.url).origin;
  if (request.action === "status") return { enabled };
  if (!enabled) throw Error("请在 CMComp 标签页点击扩展图标");
  if (request.action === "catalog")
    return globalThis.cmcompCatalog(request.input);
  if (request.action === "read")
    return read(request.handle, AbortSignal.timeout(30000));
  throw Error("不支持此操作");
}
chrome.runtime.onMessageExternal.addListener((request, sender, reply) => {
  fromSite(request, sender).then(reply, (err) => reply({ error: err.message }));
  return true;
});
chrome.action.onClicked.addListener(async (tab) => {
  if (staticSite(tab.url)) {
    const key = activeKey(tab.id),
      origin = new URL(tab.url).origin;
    const wasOn = (await chrome.storage.session.get(key))[key] === origin;
    if (wasOn) await chrome.storage.session.remove(key);
    else await chrome.storage.session.set({ [key]: origin });
    await chrome.action.setBadgeText({
      tabId: tab.id,
      text: wasOn ? "" : "ON",
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.dispatchEvent(new Event("cmcomp-extension")),
    });
    return;
  }
  if (session) {
    session.abort();
    return;
  }
  const controller = new AbortController();
  session = controller;
  const { signal } = controller;
  show("ON", "已连接 CMComp · 点击停止");
  try {
    while (!signal.aborted) {
      const { id, handle } = await send({ action: "poll" }, signal);
      signal.throwIfAborted();
      if (id == null) continue;
      const result = await read(handle, signal);
      signal.throwIfAborted();
      await send({ action: "result", id, ...result }, signal);
    }
  } catch {
    if (!signal.aborted) show("!", "无法连接 CMComp，请启动本机服务后点击重试");
  } finally {
    if (signal.aborted) {
      show("", "连接本机 CMComp");
      await send({ action: "stop" }, AbortSignal.timeout(1500)).catch(() => {});
    }
    session = undefined;
  }
});
