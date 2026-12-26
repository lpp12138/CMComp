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

async function read(handle, signal, status = null) {
  const thread = status !== null;
  if (
    thread
      ? typeof status !== "string" || !/^\d{1,20}$/.test(status)
      : typeof handle !== "string" || !/^\w{1,15}$/.test(handle)
  )
    return { error: "x-unavailable" };
  const tab = await chrome.tabs.create({
    active: false,
    url: "https://x.com/" + (thread ? "i/status/" + status : handle),
  });
  async function closeReader() {
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (!current || current.active) return;
    const url = URL.parse(current.pendingUrl || current.url);
    if (url?.origin !== "https://x.com") return;
    // X redirects /i/status/<id> to /<author>/status/<id>.
    const matches = thread
      ? /^\/\w{1,15}\/status\/(\d+)\/?$/.exec(url.pathname)?.[1] === status
      : url.pathname.replace(/\/$/, "").toLowerCase() === "/" + handle.toLowerCase();
    if (matches) await chrome.tabs.remove(tab.id).catch(() => {});
  }
  // Abort and finally must share the same ownership check.
  let closing;
  const close = () => (closing ??= closeReader());
  signal.addEventListener("abort", close, { once: true });
  try {
    await waitForPage(tab.id, signal);
    signal.throwIfAborted();
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (name) => {
        globalThis.cmcompTarget = name;
      },
      args: [thread ? { status } : handle],
    });
    signal.throwIfAborted();
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["reader.js"],
    });
    if (thread && result?.post !== undefined) return { post: result.post };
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
// A reconnect grants only new calls. In-flight calls retain their old grant.
const grants = new Map();
async function releaseTab(id) {
  grants.delete(id);
  const key = activeKey(id);
  const state = await chrome.storage.session.get(null);
  if (!state[key]) return;
  await chrome.storage.session.remove(key);
  grants.delete(id);
  if (Object.keys(state).some((k) => k !== key && k.startsWith("pages:")))
    return;
  for (const name of ["mapReader", "companyReader", "chatReader"]) {
    const reader = state[name];
    if (!reader) continue;
    const tab = await chrome.tabs.get(reader.id).catch(() => null);
    await chrome.storage.session.remove(name);
    if (
      tab &&
      !tab.active &&
      !tab.pendingUrl &&
      globalThis.sameReaderURL(tab.url, reader.url)
    )
      await chrome.tabs.remove(tab.id).catch(() => {});
  }
}
chrome.tabs.onRemoved.addListener(releaseTab);
chrome.tabs.onUpdated.addListener(async (id, change) => {
  if (!change.url && change.status !== "complete") return;
  const key = activeKey(id);
  const origin = (await chrome.storage.session.get(key))[key];
  if (!origin) return;
  const tab = await chrome.tabs.get(id).catch(() => null);
  const current = change.url || tab?.pendingUrl || tab?.url;
  if (!staticSite(current) || URL.parse(current)?.origin !== origin) {
    await releaseTab(id);
    if (tab)
      await chrome.action.setBadgeText({ tabId: id, text: "" }).catch(() => {});
  }
});
async function setEnabled(id, origin, enabled) {
  const key = activeKey(id);
  if (enabled) {
    await chrome.storage.session.set({ [key]: origin });
    const tab = await chrome.tabs.get(id).catch(() => null);
    const current = tab?.pendingUrl || tab?.url;
    if (!staticSite(current) || URL.parse(current)?.origin !== origin) {
      await releaseTab(id);
      throw Error("请在 CMComp 站点重新连接");
    }
  } else await releaseTab(id);
  await chrome.action.setBadgeText({ tabId: id, text: enabled ? "ON" : "" });
}

// Installed windows have no extension toolbar. Keep approval in the extension
// and scope it to the requesting tab, just like clicking the toolbar icon.
const approvals = new Map();
function askToConnect(sender, language) {
  const id = sender.tab.id;
  if (!approvals.has(id)) {
    approvals.set(
      id,
      requestApproval(sender, language).finally(() => approvals.delete(id)),
    );
  }
  return approvals.get(id);
}

async function requestApproval(sender, language) {
  const origin = new URL(sender.url).origin;
  const params = new URLSearchParams({ origin, language });
  const popup = await chrome.windows.create({
    type: "popup",
    width: 440,
    height: 270,
    focused: true,
    url: chrome.runtime.getURL("connect.html") + "#" + params,
  });
  return new Promise((resolve, reject) => {
    const finish = (allowed) => {
      clearTimeout(timeout);
      chrome.windows.onRemoved.removeListener(closed);
      chrome.runtime.onMessage.removeListener(answer);
      if (!allowed) return resolve({ enabled: false });
      setEnabled(sender.tab.id, origin, true).then(
        () => resolve({ enabled: true }),
        reject,
      );
    };
    const closed = (id) => {
      if (id === popup.id) finish(false);
    };
    const answer = (message, source) => {
      if (source.tab?.windowId !== popup.id || message.action !== "allow")
        return;
      finish(true);
      chrome.windows.remove(popup.id).catch(() => {});
    };
    const timeout = setTimeout(() => {
      finish(false);
      chrome.windows.remove(popup.id).catch(() => {});
    }, 45000);
    chrome.windows.onRemoved.addListener(closed);
    chrome.runtime.onMessage.addListener(answer);
  });
}
async function fromSite(request, sender) {
  if (!sender.tab || sender.frameId !== 0 || !staticSite(sender.url))
    throw Error("请在 CMComp 站点连接");
  const key = activeKey(sender.tab.id);
  const enabled =
    (await chrome.storage.session.get(key))[key] === new URL(sender.url).origin;
  if (request.action === "status")
    return { enabled, canConnect: true, menuPost: true, reusableMap: true, companies: true, directoryPages: true, chatReader: true };
  if (request.action === "connect")
    return enabled ? { enabled } : askToConnect(sender, request.language);
  if (request.action === "disconnect") {
    await setEnabled(sender.tab.id, new URL(sender.url).origin, false);
    return { enabled: false };
  }
  if (!enabled) throw Error("请在 CMComp 标签页点击扩展图标");
  if (request.action === "catalog") {
    const id = sender.tab.id;
    if (!grants.has(id)) grants.set(id, {});
    const grant = grants.get(id);
    return globalThis.cmcompCatalog(request.input, () => {
      if (grants.get(id) !== grant) throw Error("CMComp 已断开连接");
    });
  }
  if (request.action === "post")
    return read(null, AbortSignal.timeout(12000), request.status);
  if (request.action === "read")
    return read(request.handle, AbortSignal.timeout(30000));
  throw Error("不支持此操作");
}
chrome.runtime.onMessageExternal.addListener((request, sender, reply) => {
  fromSite(request, sender).then(reply, (err) => reply({ error: err.message }));
  return true;
});
// A restarted MV3 worker has no running poll. Reset its global badge.
show("", "连接本机 CMComp");
chrome.action.onClicked.addListener(async (tab) => {
  if (staticSite(tab.url)) {
    const key = activeKey(tab.id),
      origin = new URL(tab.url).origin;
    const wasOn = (await chrome.storage.session.get(key))[key] === origin;
    await setEnabled(tab.id, origin, !wasOn);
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
