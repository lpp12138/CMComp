// parseCard and readCards are bundled from the same reader as the desktop app.
(() => {
  const origin = "https://webcatalog.circle.ms";
  const list = origin + "/circle/list";
  const selector = "[data-webcatalog-wcid]";
  const idle = {
    status: "idle",
    rows: [],
    visibleIds: [],
    more: false,
    url: "",
    message: "等待网页目录",
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const official = (tab) => URL.parse(tab?.url)?.origin === origin;
  const listing = (tab) =>
    official(tab) && /^\/circle\/list\/?$/i.test(new URL(tab.url).pathname);
  const searchUrl = (query, day) => {
    const url = new URL(list);
    if (query?.trim()) url.searchParams.set("keyword", query.trim());
    if ([1, 2, 3].includes(day)) {
      url.searchParams.set("day", day);
      url.searchParams.set("view", "web");
    }
    if (query?.trim()) url.searchParams.set("sort", "2");
    return url.href;
  };

  let until = 0,
    limited = false,
    busy;
  // Observe only rate-limit responses for the catalog. No account headers or
  // private API responses are passed to CMComp.
  chrome.webRequest.onCompleted.addListener(
    ({ statusCode, responseHeaders }) => {
      if (statusCode !== 429) return;
      limited = true;
      const retry = responseHeaders
        ?.find((h) => h.name.toLowerCase() === "retry-after")
        ?.value?.trim();
      if (!retry) return;
      const end = /^\d+$/.test(retry)
        ? Date.now() + Number(retry) * 1000
        : Date.parse(retry);
      if (Number.isFinite(end) && end > until) {
        until = end;
        chrome.storage.session.set({ limitedUntil: until });
      }
    },
    { urls: [origin + "/*"], types: ["main_frame", "xmlhttprequest"] },
    ["responseHeaders"],
  );
  function checkLimit() {
    if (until > Date.now())
      throw Error(
        "Circle.ms 已限流，请在 " +
          Math.ceil((until - Date.now()) / 1000) +
          " 秒后再试",
      );
    if (limited) throw Error("Circle.ms 已限流，请稍后再试");
  }
  async function runIn(tab, func, arg) {
    if (!official(tab)) throw Error("请在 Circle.ms 标签页完成登录");
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      ...(func === catalogPanel && arg?.action === "refreshFavorites"
        ? { world: "MAIN" }
        : {}),
      func,
      args: [arg],
    });
    if (frame?.result === undefined)
      throw Error("无法读取官网，请确认目录已加载");
    return frame.result;
  }
  async function loaded(id) {
    const end = Date.now() + 20000;
    let tab;
    while (Date.now() < end) {
      checkLimit();
      tab = await chrome.tabs.get(id);
      if (tab.status === "complete" && !tab.pendingUrl) return tab;
      await wait(75);
    }
    if (official(tab)) return tab;
    throw Error("官网加载超时，请在目录窗口查看");
  }
  async function ready(tab) {
    if (!official(tab)) return;
    await runIn(
      tab,
      async (selector) => {
        const end = Date.now() + 8000;
        while (Date.now() < end) {
          if (
            document.querySelector(
              selector +
                ',input[type=password],a[href*="auth2.circle.ms/Account/Login"]',
            )
          )
            return true;
          await new Promise((resolve) => setTimeout(resolve, 75));
        }
        return false;
      },
      selector,
    );
    checkLimit();
  }
  async function bring(tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  }
  async function catalog({ action, query, known, day }, saved) {
    const search = action === "search";
    const url = search
      ? searchUrl(query, day)
      : listing({ url: saved.lastList })
        ? saved.lastList
        : list;
    let tab = Number.isInteger(saved.catalogTab)
      ? await chrome.tabs.get(saved.catalogTab).catch(() => null)
      : null;
    // Never replace a user's unrelated official tab. Reuse this extension's
    // list across searches and worker shutdowns, or attach to an exact URL.
    if (tab?.url && !official(tab)) tab = null;
    const passive = action === "watch" || action === "next";
    if (!tab && !passive) {
      const tabs = (await chrome.tabs.query({ url: origin + "/*" })).filter(
        (t) => t.id !== saved.mapReader?.id,
      );
      tab = tabs.find((t) => t.url === url) || (!search && tabs.find(listing));
    }
    if (!tab && passive) return idle;
    if (!tab) {
      checkLimit();
      // Let Chrome attach the new tab before navigating from an app window.
      if (action === "resume") {
        tab = await chrome.tabs.create({ url: "about:blank", active: false });
        try {
          tab = await chrome.tabs.update(tab.id, { url });
        } catch (error) {
          await chrome.tabs.remove(tab.id).catch(() => {});
          throw error;
        }
      } else tab = await chrome.tabs.create({ url, active: action === "open" });
      await chrome.storage.session.set({
        catalogTab: tab.id,
        ownedTab: tab.id,
        lastList: url,
      });
      tab = await loaded(tab.id);
    } else if (search && tab.url !== url && official(tab)) {
      checkLimit();
      tab =
        saved.ownedTab === tab.id && listing(tab)
          ? await chrome.tabs.update(tab.id, { url })
          : await chrome.tabs.create({ url, active: false });
      await chrome.storage.session.set({
        catalogTab: tab.id,
        ownedTab: tab.id,
        lastList: url,
      });
      tab = await loaded(tab.id);
    } else if (saved.catalogTab !== tab.id) {
      await chrome.storage.session.set({ catalogTab: tab.id });
    }
    const login = {
      ...idle,
      status: "login",
      url: official(tab) ? tab.url : origin + "/",
      message: "请在 Circle.ms 标签页登录，登录后自动同步",
    };
    if (action === "open" || !official(tab)) {
      if (action === "open" || search || action === "resume") await bring(tab);
      if (official(tab)) login.message = "已打开 Circle.ms 目录窗口";
      return login;
    }
    if (search || action === "resume") await ready(tab);
    if (listing(tab) && tab.url !== saved.lastList)
      await chrome.storage.session.set({ lastList: tab.url });
    if (action === "next") {
      checkLimit();
      await runIn(tab, readCards, { selector, scroll: true });
      for (const delay of [20, 30, 40, 60, 80, 100, 120]) {
        if (await runIn(tab, readCards, { selector, probe: true })) break;
        await wait(delay);
      }
      checkLimit();
    }
    const frame = await runIn(tab, readCards, {
      selector,
      limit: 60,
      known: known || {},
    });
    if (!frame.total && frame.login) {
      if (action === "resume") await bring(tab);
      return login;
    }
    if (saved.mapLoginRequired && frame.total)
      await chrome.storage.session.set({ mapLoginRequired: false });
    const rows = frame.cards.map(parseCard).filter(Boolean);
    return {
      status: frame.total ? "ready" : "empty",
      url: tab.url,
      rows,
      more: !!frame.more,
      atStart: !!frame.atStart,
      visibleIds: frame.visibleIds,
      message: !frame.total
        ? "当前屏幕没有社团"
        : rows.length
          ? "已读取 " + rows.length + " 个社团"
          : "当前屏幕已同步",
    };
  }

  function matches(row, target) {
    if (!row) return false;
    if (target.webId) return row.webId === String(target.webId);
    const normalize = (value) =>
      String(value ?? "")
        .normalize("NFKC")
        .replace(/[\s「」『』‐ー–—−·-]/gu, "");
    if (
      row.day !== +target.day ||
      normalize(row.name) !== normalize(target.name)
    )
      return false;
    const m = normalize(target.space).match(
      /([ァ-ヺぁ-ゖA-Za-z])(\d{1,2})([aAbB]{0,2})$/u,
    );
    if (!m) return false;
    const base = m[1] + m[2].padStart(2, "0"),
      side = m[3].toLowerCase();
    return (
      row.space === base + side ||
      (!side && [base + "a", base + "ab"].includes(row.space))
    );
  }

  // Isolated world on an extension-owned temporary search tab. Never type in
  // or close a user's active editor. Every change gets a fresh verification.
  async function editor({ id, patch }) {
    if (location.origin !== "https://webcatalog.circle.ms")
      return { error: "请在 Circle.ms 标签页完成登录" };
    const visible = (selector, root = document) =>
      [...root.querySelectorAll(selector)].find(
        (node) => node.getClientRects().length,
      );
    const button = (root, pattern) =>
      [...root.querySelectorAll("button")].find(
        (node) =>
          node.getClientRects().length &&
          pattern.test(
            (node.getAttribute("aria-label") || node.innerText).trim(),
          ),
      );
    const until = async (fn) => {
      const end = Date.now() + 4000;
      while (Date.now() < end) {
        const el = fn();
        if (el) return el;
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      throw Error("官网未响应，请核对收藏状态");
    };
    const card = () => visible('[data-webcatalog-wcid="' + id + '"]');
    const panel = () => visible(".menu-favorite-card-root");
    const open = async () => {
      if (!panel())
        (
          await until(() =>
            card()?.querySelector("button.circle-favorite-menu-button"),
          )
        ).click();
      return until(panel);
    };
    const current = () => {
      const cls =
        card()?.querySelector("button.menu-favorite")?.className || "";
      if (/\btext-neutralBase\b/.test(cls)) return 0;
      const color = Number(cls.match(/\btext-favorite(\d+)\b/)?.[1]);
      if (color >= 1 && color <= 18) return color;
      throw Error("未识别官网收藏状态，请确认已登录");
    };
    try {
      if (panel()) throw Error("请先关闭官网收藏面板");
      let p = await open();
      const previous = current();
      const note = previous
        ? (await until(() => visible("textarea", p))).value.replace(
            /\r\n?/g,
            "\n",
          )
        : "";
      const inspect =
        patch.inspect ||
        [patch.marked, patch.color, patch.circleNote].every((v) => v == null);
      const color = inspect
        ? previous
        : patch.marked === false
          ? 0
          : Number(patch.color ?? (previous || 1));
      const circleNote = inspect
        ? note
        : color
          ? String(patch.circleNote ?? note).replace(/\r\n?/g, "\n")
          : "";
      const value = { webId: id, marked: !!color, color, circleNote };
      if (previous === color && circleNote === note) return { value };
      if (previous !== color) {
        const icon = () =>
          visible(
            ".favorite-color-icon.text-favorite" + (color || previous),
            p,
          );
        if (!icon()) (await until(() => button(p, /^18色$/))).click();
        (await until(icon)).click();
        await until(() => current() === color);
      }
      if (color && note !== circleNote) {
        p = await open();
        const memo = await until(() => visible("textarea", p));
        memo.focus();
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          "value",
        ).set.call(memo, circleNote);
        memo.dispatchEvent(new Event("input", { bubbles: true }));
        memo.dispatchEvent(new Event("change", { bubbles: true }));
        memo.blur();
        button(p, /^(保存|更新|メモを保存)$/)?.click();
      }
      if (panel()) button(panel(), /^閉じる$/)?.click();
      // Allow debounced blur handlers to dispatch before closing the tab.
      await new Promise((resolve) => setTimeout(resolve, 600));
      return { value, changed: true };
    } catch (error) {
      return { error: error.message };
    }
  }

  async function lookup(patch) {
    checkLimit();
    const work = await chrome.tabs.create({
      url: searchUrl(patch.name, +patch.day),
      active: false,
    });
    try {
      const tab = await loaded(work.id);
      await ready(tab);
      const cards = await runIn(
        tab,
        (selector) =>
          [...document.querySelectorAll(selector)]
            .filter((el) => el.getClientRects().length)
            .map((el) => ({
              webId: el.getAttribute("data-webcatalog-wcid"),
              text: el.innerText,
            })),
        selector,
      );
      const rows = cards.map(parseCard).filter((row) => matches(row, patch));
      if (rows.length > 1)
        throw Error("官网有多个匹配的社团，请从官网目录定位到目标摊位");
      const id = rows[0]?.webId;
      if (!/^\d+$/.test(id))
        throw Error("未在官网确认目标社团，请确认登录状态及摊位信息");
      checkLimit();
      const result = await runIn(tab, editor, { id, patch });
      checkLimit();
      if (result.error) throw Error(result.error);
      return result;
    } finally {
      await chrome.tabs.remove(work.id).catch(() => {});
    }
  }
  async function favorite(patch) {
    if (!patch.name?.trim() || ![1, 2, 3].includes(+patch.day))
      throw Error("需要社团名和参展日期来核对官网收藏");
    if (
      patch.color != null &&
      (!Number.isInteger(+patch.color) || +patch.color < 1 || +patch.color > 18)
    )
      throw Error("请选择 1 至 18 的收藏色");
    const { value, changed } = await lookup(patch);
    if (!changed) return value;
    const { value: confirmed } = await lookup({
      ...patch,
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
  // Circle rewrites ?day=1&view=web&block=… to ?day=1&block=…&view=web.
  // Only parameter order and equivalent URL encodings may differ.
  function readerURL(value) {
    const url = URL.parse(value);
    if (!url) return null;
    url.searchParams.sort();
    return url.href;
  }
  globalThis.sameReaderURL = (actual, expected) =>
    !!actual && !!expected && readerURL(actual) === readerURL(expected);

  // Keep a single reader across viewport changes and MV3 worker restarts.
  // A missing saved tab means the user closed it. Only an explicit retry
  // may create a replacement, never a background repair or a zoom upgrade.
  async function mapReader(saved, url, retry) {
    const previous = saved.mapReader;
    let tab;
    if (previous) {
      tab = await chrome.tabs.get(previous.id).catch(() => null);
      if (tab?.active || tab?.pendingUrl) return null;
      if (!globalThis.sameReaderURL(tab?.url, previous.url)) {
        if (!retry) return null;
        tab = null;
      }
    }
    if (
      globalThis.sameReaderURL(tab?.url, url) &&
      !saved.mapLoginRequired &&
      !retry
    )
      return tab;
    tab = tab
      ? await chrome.tabs.update(tab.id, { url })
      : await chrome.tabs.create({ url, active: false });
    await chrome.storage.session.set({ mapReader: { id: tab.id, url } });
    return tab;
  }
  let mapSequence = 0;
  globalThis.cmcompCatalog = async (input) => {
    if (
      ![
        "open",
        "resume",
        "read",
        "watch",
        "search",
        "next",
        "favorite",
        "mapCuts",
        "refreshFavorites",
      ].includes(input.action)
    )
      throw Error("请选择网页操作");
    // Chrome messages already in flight cannot be cancelled by the sender.
    // Discard superseded viewport reads before they can create more tabs.
    const viewport = input.action === "mapCuts" ? ++mapSequence : null;
    while (busy) {
      if (input.action === "watch") throw Error("正在读取网页，请稍后再试");
      await busy.promise;
      if (viewport && viewport !== mapSequence) return idle;
    }
    busy = Promise.withResolvers();
    try {
      const saved = await chrome.storage.session.get([
        "catalogTab",
        "ownedTab",
        "lastList",
        "limitedUntil",
        "mapLoginRequired",
        "mapReader",
      ]);
      until = Math.max(until, saved.limitedUntil || 0);
      limited = false;
      if (!["open", "read", "watch"].includes(input.action)) checkLimit();
      if (input.action === "refreshFavorites" || input.action === "mapCuts") {
        const map = input.action === "mapCuts";
        const target = map ? mapRequest(input) : null;
        if (map && !target) return idle;
        if (map && saved.mapLoginRequired && !input.force)
          return { ...idle, status: "login" };
        const signedOut = async () => {
          await chrome.storage.session.set({ mapLoginRequired: true });
          return { ...idle, status: "login" };
        };
        // The map reader uses the site's index and tiles without scrolling,
        // focusing or navigating an existing WebCatalog tab.
        if (map && input.tiles === true && !input.query && !input.force) {
          const tabs = (await chrome.tabs.query({ url: origin + "/*" })).filter(
            (t) =>
              official(t) &&
              t.status === "complete" &&
              !t.pendingUrl &&
              !t.discarded,
          );
          const tab =
            tabs.find((t) => t.id === saved.catalogTab) ||
            tabs.find(
              (t) => listing(t) || new URL(t.url).pathname === "/map",
            ) ||
            tabs[0];
          if (tab) {
            // A tab may close mid-read or have no C109 index yet.
            const tiles = await runIn(tab, mapTiles, target).catch(() => null);
            if (tiles?.status === "limited") limited = true;
            checkLimit();
            if (tiles?.status === "ready") return tiles;
          }
          if (viewport !== mapSequence) return idle;
        }
        // The extension was explicitly connected in this CMComp tab. Try
        // the regular Chrome session without activating any login window.
        const work = map
          ? await mapReader(saved, target.url, input.retry)
          : await chrome.tabs.create({
              url: origin + "/user/favorites",
              active: false,
            });
        if (!work) return { ...idle, status: "paused" };
        try {
          const tab = await loaded(work.id);
          if (!official(tab)) return signedOut();
          const result = await runIn(tab, catalogPanel, {
            action: input.action,
            ...target,
          });
          checkLimit();
          if (result.status === "login") return signedOut();
          if (result.status === "wrongEvent") return { ...result, rows: [] };
          const { targetIds } = result;
          delete result.targetIds;
          const frame = await runIn(tab, readCards, {
            selector,
            limit: targetIds?.length ?? 60,
            targetIds,
          });
          if (frame.login) return signedOut();
          if (saved.mapLoginRequired && (frame.total || result.csv))
            await chrome.storage.session.set({ mapLoginRequired: false });
          return {
            ...result,
            rows: frame.cards.map(parseCard).filter(Boolean),
          };
        } catch (error) {
          checkLimit();
          const current = await chrome.tabs.get(work.id).catch(() => null);
          if (current && !official(current)) return signedOut();
          throw error;
        } finally {
          if (!map) await chrome.tabs.remove(work.id).catch(() => {});
        }
      }
      return input.action === "favorite"
        ? await favorite(input)
        : await catalog(input, saved);
    } finally {
      busy.resolve();
      busy = null;
    }
  };
})();
