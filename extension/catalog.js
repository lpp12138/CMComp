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
  let until = 0,
    busy,
    chatBusy,
    chatTabId,
    profileBusy,
    artworkBusy;
  // Observe only rate-limit responses for the catalog. No account headers or
  // private API responses are passed to CMComp.
  chrome.webRequest.onCompleted.addListener(
    ({ statusCode, responseHeaders }) => {
      if (statusCode !== 429) return;
      const retry = responseHeaders
        ?.find((h) => h.name.toLowerCase() === "retry-after")
        ?.value?.trim();

      cooldown(retry);
    },
    { urls: [origin + "/*"], types: ["main_frame", "xmlhttprequest", "image"] },
    ["responseHeaders"],
  );
  function cooldown(retryAfter) {
    const now = Date.now();
    const retry = retryAfter?.trim();
    const end = /^\d+$/.test(retry)
      ? now + Number(retry) * 1000
      : Date.parse(retry);
    until = Math.max(
      until,
      Number.isFinite(end) && end > now ? end : now + 60_000,
    );
    return chrome.storage.session.set({ limitedUntil: until });
  }
  function checkLimit() {
    if (until > Date.now())
      throw Error(
        "Circle.ms 已限流，请在 " +
          Math.ceil((until - Date.now()) / 1000) +
          " 秒后再试",
      );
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
  async function loaded(id, check, seconds) {
    const waitMs =
      Number.isInteger(seconds) && seconds >= 5 && seconds <= 120
        ? seconds * 1000
        : 20000;
    const end = Date.now() + waitMs;
    let tab;
    while (Date.now() < end) {
      checkLimit();
      check?.();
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
  async function catalog(input, saved, task) {
    const { action, query, known, day, directory, directoryUrl } = input;
    const restore =
      directory && action === "resume" && listing({ url: directoryUrl });
    const check = () => {
      if (task.superseded) throw Error("已切换社团列表");
    };
    // Only race read-only work. Finish tab creation and persistence in order.
    const reading = (work) =>
      Promise.race([work, task.stop.promise.then(check)]);
    const search = action === "search";
    const url = search
      ? catalogSearchUrl(query, day, input.directoryFilters)
      : restore
        ? directoryUrl
        : listing({ url: saved.lastList })
          ? saved.lastList
          : list;
    let tab = Number.isInteger(saved.catalogTab)
      ? await chrome.tabs.get(saved.catalogTab).catch(() => null)
      : null;
    // Never replace a user's unrelated official tab. Reuse this extension's
    // list across searches and worker shutdowns, or attach to an exact URL.
    const signingIn =
      tab &&
      saved.ownedTab === tab.id &&
      (!tab.url || URL.parse(tab.url)?.origin === "https://auth2.circle.ms");
    if (tab?.url && !official(tab) && !signingIn) tab = null;
    if (directory && tab && saved.ownedTab !== tab.id) tab = null;
    const passive = action === "watch" || action === "next";
    if (!tab && !passive && !directory) {
      const tabs = (await chrome.tabs.query({ url: origin + "/*" })).filter(
        // A concurrent chat search can create a tab after our session snapshot.
        (t) =>
          !chatBusy?.creating &&
          (!profileBusy || (profileBusy.tabId && t.id !== profileBusy.tabId)) &&
          (!artworkBusy || (artworkBusy.tabId && t.id !== artworkBusy.tabId)) &&
          t.id !== chatTabId &&
          t.id !== saved.mapReader?.id &&
          t.id !== saved.chatReader?.id,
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
      tab = await loaded(tab.id, check, input.connectionSeconds);
    } else if (
      (search || restore) &&
      (tab.url !== url || tab.pendingUrl) &&
      official(tab)
    ) {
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
      tab = await loaded(tab.id, check, input.connectionSeconds);
    } else if (saved.catalogTab !== tab.id) {
      await chrome.storage.session.set({ catalogTab: tab.id });
    }
    check();
    const login = {
      ...idle,
      status: "login",
      url: official(tab) ? tab.url : origin + "/",
      message: "请在 Circle.ms 标签页登录，登录后自动同步",
    };
    if (action === "open" || !official(tab)) {
      if (saved.ownedTab === tab.id || !official(tab)) {
        await chrome.storage.session.set({ loginTab: tab.id, lastList: url });
      }
      if (action === "open" || search || action === "resume") await bring(tab);
      if (official(tab)) login.message = "已打开 Circle.ms 目录窗口";
      return login;
    }
    if (search || action === "resume") await reading(ready(tab));
    check();
    const paged = directory && listing(tab);
    const offset =
      paged &&
      tab.url === directoryUrl &&
      Number.isSafeInteger(input.offset) &&
      input.offset >= 0
        ? input.offset
        : 0;
    const cursorUrl = offset ? directoryUrl : undefined;
    let restarted = false;
    if (paged) {
      if (action === "next" && offset) {
        checkLimit();
        await reading(
          runIn(tab, readCards, { selector, pageStart: offset, scroll: true, cursorUrl }),
        );
        checkLimit();
      }
      const painted = await reading(
        runIn(tab, directoryPaint, {
          selector, offset, size: directorySize, cursorUrl, watch: action === "watch",
          precacheCuts: input.precacheCuts === true,
        }),
      );
      if (input.precacheCuts) {
        if (painted?.status === "limited" && until <= Date.now()) await cooldown();
        checkLimit();
      }
      restarted = painted?.restarted === true;
    } else if (action === "next") {
      checkLimit();
      await runIn(tab, readCards, { selector, scroll: true });
      for (const delay of [20, 30, 40, 60, 80, 100, 120]) {
        if (await runIn(tab, readCards, { selector, probe: true })) break;
        await wait(delay);
      }
      checkLimit();
    }
    const frame = await reading(runIn(tab, readCards, {
      selector,
      limit: paged ? directorySize : 60,
      pageStart: restarted ? 0 : paged ? offset : undefined,
      cursorUrl,
      focusId: paged && !restarted && action === "watch" ? input.focusId : undefined,
      ...(paged && (action === "resume" || restarted) && input.resumeLimit
        ? { resumeLimit: input.resumeLimit, directoryUrl }
        : {}),
      passive: until > Date.now(),
      precacheCuts: paged && input.precacheCuts === true,
      known: known || {},
    }));
    check();
    if (!frame.total && frame.login) {
      await chrome.storage.session.set({ loginTab: tab.id, lastList: url });
      if (action === "resume") await bring(tab);
      return login;
    }
    if (saved.loginTab === tab.id && frame.total) {
      await chrome.storage.session.set({ loginTab: null });
      if (
        directory &&
        action === "watch" &&
        saved.ownedTab === tab.id &&
        tab.url !== url
      ) {
        check();
        return catalog(
          {
            ...input,
            action: "resume",
            directoryUrl: url,
            offset: 0,
            focusId: undefined,
          },
          { ...saved, loginTab: null },
          task,
        );
      }
    }
    if (listing(tab) && tab.url !== saved.lastList)
      await chrome.storage.session.set({ lastList: tab.url });
    if (paged && offset && !frame.total && !frame.exhausted)
      throw Error("官网暂未返回下一页，请稍后重试");
    if (saved.mapLoginRequired && frame.total)
      await chrome.storage.session.set({ mapLoginRequired: false });
    const result = screen(tab, frame, paged);
    if (restarted) result.restarted = true;
    return result;
  }
  function screen(tab, frame, paged) {
    const rows = frame.cards.map(parseCard).filter(Boolean);
    return {
      status: frame.total || frame.exhausted ? "ready" : "empty",
      url: tab.url,
      rows,
      ...(paged ? { pageSize: directorySize } : {}),
      ...(frame.verifiedIds
        ? { verifiedIds: frame.verifiedIds, verifiedMore: frame.verifiedMore }
        : {}),
      more: !!frame.more,
      atStart: !!frame.atStart,
      visibleIds: frame.visibleIds,
      message: !frame.total && !frame.exhausted
        ? "当前屏幕没有社团"
        : rows.length
          ? "已读取 " + rows.length + " 个社团"
          : "当前屏幕已同步",
    };
  }

  async function lookup(patch, checkGrant) {
    checkGrant?.();
    checkLimit();
    const work = await chrome.tabs.create({
      url: catalogSearchUrl(patch.name, +patch.day),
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
      checkGrant?.();
      const result = await runIn(tab, editor, { id, patch });
      checkLimit();
      if (result.error) throw Error(result.error);
      if (result.value?.webId !== id || typeof result.value.marked !== "boolean")
        throw Error("Circle.ms 回读结果与修改不一致，未确认同步");
      return result;
    } finally {
      await chrome.tabs.remove(work.id).catch(() => {});
    }
  }
  async function favorite(patch, checkGrant) {
    if (!patch.name?.trim() || ![1, 2, 3].includes(+patch.day))
      throw Error("需要社团名和参展日期来核对官网收藏");
    if (
      patch.color != null &&
      (!Number.isInteger(+patch.color) || +patch.color < 1 || +patch.color > 18)
    )
      throw Error("请选择 1 至 18 的收藏色");
    const { value, changed, memoAfterColor } = await lookup(patch, checkGrant);
    if (!changed) return value;
    if (typeof memoAfterColor === "string")
      await lookup({
        ...patch,
        webId: value.webId,
        color: value.color,
        circleNote: value.circleNote,
        memoAfterColor,
      }, checkGrant);
    // Once dispatched, finish only the read-back even if disconnected.
    const { value: confirmed } = await lookup({
      ...patch,
      webId: value.webId,
      inspect: true,
    });
    if (
      confirmed.webId !== value.webId ||
      confirmed.marked !== value.marked ||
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
  let mapSequence = 0,
    directorySequence = 0;
  globalThis.cmcompCatalog = async (input, checkGrant) => {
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
        "companies",
        "refreshFavorites",
      ].includes(input.action)
    )
      throw Error("请选择网页操作");
    // Chrome messages already in flight cannot be cancelled by the sender.
    // Discard superseded viewport reads before they can create more tabs.
    const detached = input.action === "mapCuts" && (input.profileId || input.detailCut);
    const artwork = detached && !input.profileId && !input.lookup;
    const viewport =
      input.action === "mapCuts" && !detached && !input.visibleCuts && !input.repairCuts
        ? ++mapSequence : null;
    const chat = input.chat && ["search", "watch"].includes(input.action);
    const listRead =
      !chat &&
      input.directory &&
      ["resume", "search", "watch", "next"].includes(input.action);
    if (input.action === "search" && !input.chat) {
      directorySequence++;
      if (busy?.listRead) {
        busy.superseded = true;
        busy.stop.resolve();
      }
    }
    const sequence = directorySequence;
    // Each reader serializes its own requests. All share the 429 cooldown.
    const current = () => artwork ? artworkBusy : detached ? profileBusy : chat ? chatBusy : busy;
    while (current()) {
      if (input.action === "watch" && !input.chat) throw Error("正在读取网页，请稍后再试");
      await current().promise;
      if (listRead && sequence !== directorySequence) return idle;
      if (viewport && viewport !== mapSequence) return idle;
    }
    checkGrant?.();
    const task = {
      ...Promise.withResolvers(),
      listRead,
      stop: Promise.withResolvers(),
    };
    if (artwork) artworkBusy = task;
    else if (detached) profileBusy = task;
    else if (chat) chatBusy = task;
    else busy = task;
    try {
      const saved = await chrome.storage.session.get([
        "catalogTab",
        "loginTab",
        "ownedTab",
        "lastList",
        "limitedUntil",
        "mapLoginRequired",
        "mapReader",
        "companyReader",
        "chatReader",
      ]);
      until = Math.max(until, saved.limitedUntil || 0);
      if (!["open", "read", "watch"].includes(input.action)) checkLimit();
      if (chat) {
        const url = catalogSearchUrl(input.query, input.day);
        const previous = saved.chatReader;
        let tab = previous && await chrome.tabs.get(previous.id).catch(() => null);
        // Leave a reader alone once the user takes it over.
        if (tab?.active || tab?.pendingUrl ||
            !globalThis.sameReaderURL(tab?.url, previous?.url)) tab = null;
        if (input.action === "watch") {
          if (!tab || !globalThis.sameReaderURL(tab.url, url)) return idle;
        } else {
          checkLimit();
          task.creating = !tab;
          tab = tab
            ? await chrome.tabs.update(tab.id, { url })
            : await chrome.tabs.create({ url, active: false });
          chatTabId = tab.id;
          task.creating = false;
          await chrome.storage.session.set({ chatReader: { id: tab.id, url } });
          tab = await loaded(tab.id);
          if (listing(tab)) await ready(tab);
        }
        const login = { ...idle, status: "login", message: "请连接 Circle.ms 后重试" };
        if (!listing(tab)) return login;
        const frame = await runIn(tab, readCards, { selector, limit: 60, known: {} });
        checkLimit();
        return frame.login ? login : screen(tab, frame, false);
      }
      if (input.action === "companies") {
        const url = origin + "/booth/list";
        const previous = saved.companyReader;
        let tab =
          previous && (await chrome.tabs.get(previous.id).catch(() => null));
        if (
          tab?.active ||
          tab?.pendingUrl ||
          !globalThis.sameReaderURL(tab?.url, url)
        )
          tab = null;
        const resume = !!input.next && !!tab;
        if (!resume) {
          tab = tab
            ? await chrome.tabs.update(tab.id, { url })
            : await chrome.tabs.create({ url, active: false });
          await chrome.storage.session.set({
            companyReader: { id: tab.id, url },
          });
        }
        let keep = false;
        const login = {
          ...idle,
          status: "login",
          message: "请连接 Circle.ms 后重试",
        };
        try {
          tab = await loaded(tab.id, undefined, input.connectionSeconds);
          if (!official(tab)) return login;
          const result = await runIn(tab, readCompanies, { next: resume });
          if (result.status === "limited" && until <= Date.now())
            await cooldown();
          checkLimit();
          if (result.status === "login") return login;
          keep = !!result.more;
          return result;
        } catch (err) {
          checkLimit();
          const current = await chrome.tabs.get(tab.id).catch(() => null);
          if (current && !official(current)) return login;
          throw err;
        } finally {
          if (!keep) {
            await chrome.storage.session.remove("companyReader");
            const current = await chrome.tabs.get(tab.id).catch(() => null);
            if (
              current &&
              !current.active &&
              !current.pendingUrl &&
              globalThis.sameReaderURL(current.url, tab.url)
            )
              await chrome.tabs.remove(tab.id).catch(() => {});
          }
        }
      }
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
        if (map && !detached && input.tiles === true && !input.query && !input.force) {
          const tabs = (await chrome.tabs.query({ url: origin + "/*" })).filter(
            (t) =>
              official(t) &&
              t.id !== profileBusy?.tabId &&
              t.id !== artworkBusy?.tabId &&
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
            if (tiles?.status === "limited") await cooldown(tiles.retryAfter);
            checkLimit();
            if (tiles?.status === "ready") return tiles;
          }
          if (viewport && viewport !== mapSequence) return idle;
        }
        // The extension was explicitly connected in this CMComp tab. Try
        // the regular Chrome session without activating any login window.
        checkGrant?.();
        const work = map && !detached
          ? await mapReader(saved, target.url, input.retry)
          : await chrome.tabs.create({
              url: detached ? target.url : origin + "/user/favorites",
              active: false,
            });
        if (!work) return { ...idle, status: "paused" };
        if (detached) task.tabId = work.id;
        try {
          const tab = await loaded(work.id, checkGrant, input.connectionSeconds);
          checkGrant?.();
          if (!official(tab)) return signedOut();
          if (detached && (tab.active || !globalThis.sameReaderURL(tab.url, target.url)))
            return { ...idle, status: "paused" };
          const result = await runIn(tab, catalogPanel, {
            action: input.action,
            ...target,
          });
          checkGrant?.();
          checkLimit();
          if (result.status === "login") return signedOut();
          if (target?.profileId) return result;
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
          if (detached) {
            const tab = await chrome.tabs.get(work.id).catch(() => null);
            // A disconnect or 429 can interrupt the initial navigation.
            // Keep the tab only if the user focused it or navigated away.
            if (
              tab &&
              !tab.active &&
              globalThis.sameReaderURL(tab.pendingUrl || tab.url, target.url)
            )
              await chrome.tabs.remove(work.id).catch(() => {});
          } else if (!map) await chrome.tabs.remove(work.id).catch(() => {});
        }
      }
      return input.action === "favorite"
        ? await favorite(input, checkGrant)
        : await catalog(input, saved, task);
    } finally {
      task.resolve();
      if (artwork) artworkBusy = null;
      else if (detached) profileBusy = null;
      else if (chat) chatBusy = null;
      else busy = null;
    }
  };
})();
