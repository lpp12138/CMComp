import { setTimeout as wait } from "node:timers/promises";

const messages = {
  "x-login": "请在 CMComp 的 X 窗口登录后继续",
  "x-unavailable": "此 X 账号或帖子不可用",
  blocked: "X 暂时无法读取或已限制访问，请稍后再试",
};
function failure(code) {
  return Object.assign(new Error(messages[code]), { code });
}

// Playwright serializes this function into the profile page. Sample the
// rendered header before X virtualizes it away during a timeline read.
function screen(target) {
  const headerOnly = typeof target?.profile === "string";
  if (headerOnly) target = target.profile;
  const profile =
    typeof target === "string"
      ? target
      : location.pathname.split("/")[1]?.toLowerCase();
  if (
    typeof target !== "string" &&
    (location.origin !== "https://x.com" ||
      !/^\w{1,15}$/.test(profile) ||
      location.pathname.split("/")[3] !== target.id)
  )
    return { error: "x-unavailable" };
  if (/^\/(?:i\/flow\/login|login)(?:\/|$)/i.test(location.pathname))
    return { error: "x-login" };
  const visible = (node) =>
    node.getClientRects().length &&
    getComputedStyle(node).visibility !== "hidden";
  const has = (selector) =>
    Array.from(document.querySelectorAll(selector)).some(visible);
  const notices = [
    ...document.querySelectorAll(
      '[role="alert"],[role="dialog"],[data-testid="emptyState"],[data-testid="error-detail"],[data-testid="primaryColumn"] h2,[data-testid="primaryColumn"] [dir="auto"]',
    ),
  ]
    .filter(
      (n) =>
        !n.closest(
          'article,[data-testid="UserDescription"],[data-testid="UserName"]',
        ) &&
        !n.querySelector("article") &&
        visible(n),
    )
    .map((n) => n.innerText)
    .join("\n");
  const loadError = /something went wrong|出错了|問題が発生/i.test(notices);
  if (
    (loadError && !headerOnly) ||
    /rate limit|too many requests|verify you are human|访问频率|超过速率|请求过多|しばらくしてから|回数制限/i.test(
      notices,
    )
  )
    return { error: "blocked" };
  if (
    !has(
      'a[href="/home"],[data-testid="AppTabBar_Home_Link"],[data-testid="SideNav_AccountSwitcher_Button"]',
    )
  ) {
    if (
      has(
        'a[href^="/login"],a[href^="/i/flow/login"],[data-testid="loginButton"]',
      )
    )
      return { error: "x-login" };
    return loadError ? { error: "blocked" } : { loading: true };
  }
  if (location.pathname.split("/")[1]?.toLowerCase() !== profile)
    return { error: "x-unavailable" };
  if (
    has('[data-testid="UserName"] [data-testid="icon-lock"]') ||
    /posts are protected|account (?:doesn.t exist|suspended)|账号不存在|账号已被冻结|帖子受保护|非公開|アカウントは存在しません|アカウントは凍結/i.test(
      notices,
    )
  )
    return { error: "x-unavailable" };
  function headerLinks() {
    if (
      typeof target !== "string" ||
      location.origin !== "https://x.com" ||
      location.pathname.toLowerCase().replace(/\/$/, "") !== "/" + profile
    )
      return;
    const column = document.querySelector('[data-testid="primaryColumn"]');
    if (!column) return;
    const inHeader = (node) =>
      !node.closest(
        'article,aside,[role="dialog"],[data-testid="UserCell"],[data-testid="HoverCard"],[data-testid="placementTracking"]',
      ) && visible(node);
    const names = Array.from(
      column.querySelectorAll('[data-testid="UserName"]'),
    ).filter(inHeader);
    // A client-side navigation may change the URL before the old header.
    // The display name itself can also mention another account.
    if (names.length !== 1) return;
    const owner = names[0].innerText
      .split(/\s+/)
      .filter((word) => /^@\w{1,15}$/.test(word))
      .at(-1);
    if (owner?.slice(1).toLowerCase() !== profile) return;
    const links = new Set();
    for (const a of column.querySelectorAll(
      '[data-testid="UserDescription"] a[href],a[data-testid="UserUrl"][href],[data-testid="UserUrl"] a[href]',
    )) {
      if (!inHeader(a)) continue;
      const short = a.hostname === "t.co";
      const candidates = short
        ? [a.getAttribute("data-expanded-url"), a.title, a.innerText]
        : [a.href];
      for (const candidate of candidates) {
        const text = candidate?.trim();
        if (!text || text.length > 2048 || /\s|…|\.\.\./.test(text)) continue;
        const url = URL.parse(
          /^https?:\/\//i.test(text) ? text : "https://" + text,
        );
        if (
          !url ||
          !/^https?:$/.test(url.protocol) ||
          url.username ||
          url.password ||
          !url.hostname.includes(".") ||
          /(^|\.)(?:x\.com|twitter\.com|t\.co)$/i.test(url.hostname)
        )
          continue;
        links.add(url.href);
        break;
      }
      if (links.size >= 16) break;
    }
    return [...links];
  }
  const profileLinks = headerLinks();
  // A timeline can fail independently of its already rendered profile.
  // Only retain links from a verified owner, never an empty failed read.
  if (loadError && !profileLinks?.length) return { error: "blocked" };
  if (headerOnly) return { profileLinks };
  const posts = [];
  let expectedPhotos = 0;
  const articles = [
    ...document.querySelectorAll('article[data-testid="tweet"]'),
  ].filter(visible);
  for (const article of articles) {
    if (
      article.parentElement.closest("article") ||
      article.closest('[data-testid="placementTracking"]') ||
      article.querySelector(
        '[data-testid="promotedIndicator"],[data-testid="adMetadata"]',
      )
    )
      continue;
    const context = article
      .querySelector('[data-testid="socialContext"]')
      ?.innerText?.trim();
    if (
      context &&
      !/^(pinned|已置顶|置顶|置頂|已置頂|固定|固定されたポスト)$/i.test(context)
    )
      continue;
    // The author's time link belongs to the outer article. Quoted posts may
    // contain their own text and media even when rendered without an article.
    const main = (el) =>
      el.closest("article") === article &&
      !el.closest('div[role="link"],[data-testid="quoteTweet"]');
    const time = [...article.querySelectorAll("time")].find(main);
    const path = time?.closest("a")?.pathname;
    const match = path?.match(/^\/(\w+)\/status\/(\d+)\/?$/);
    if (!match) continue;
    const handle = match[1].toLowerCase();
    if (
      typeof target === "string"
        ? handle !== profile
        : match[2] !== target.id || handle === "i"
    )
      continue;
    const text = [...article.querySelectorAll('[data-testid="tweetText"]')]
      .find(main)
      ?.innerText.trim();
    const photoPrefix = "/" + handle + "/status/" + match[2] + "/photo/";
    function photoNumber(anchor) {
      const path = anchor?.pathname?.toLowerCase();
      if (!path?.startsWith(photoPrefix)) return 0;
      const suffix = path.slice(photoPrefix.length);
      return /^[1-9]\d*\/?$/.test(suffix) ? parseInt(suffix, 10) : 0;
    }
    // X can render the link before inserting the photo or setting its src.
    if (typeof target !== "string") {
      for (const anchor of article.querySelectorAll("a[href]"))
        if (main(anchor))
          expectedPhotos = Math.max(expectedPhotos, photoNumber(anchor));
    }
    const photos = new Map();
    for (const img of article.querySelectorAll(
      '[data-testid="tweetPhoto"] img',
    )) {
      const number = photoNumber(img.closest("a"));
      if (!number || !main(img)) continue;
      const url = URL.parse(img.currentSrc || img.src);
      if (
        url?.origin === "https://pbs.twimg.com" &&
        url.pathname.startsWith("/media/")
      )
        photos.set(number, url.href);
    }
    const images = new Set(
      [...photos.keys()].sort((a, b) => a - b).map((n) => photos.get(n)),
    );
    if (!text && !images.size) continue;
    posts.push({
      text: text || "",
      date: time.dateTime,
      menuUrl: "https://x.com/" + handle + "/status/" + match[2],
      images: [...images],
    });
  }
  return {
    profileLinks,
    expectedPhotos,
    posts,
    loaded: articles.length > 0,
    empty: has('[data-testid="emptyState"]'),
    y: window.scrollY,
    bottom:
      window.scrollY + innerHeight >= document.documentElement.scrollHeight - 1,
  };
}

// Match the exact status, not another post or a reply in its thread.
export async function readStatus(page, id, signal, includeText = false) {
  let textOnly, best;
  let expected = 0;
  for (let i = 0; i < 16; i++) {
    signal.throwIfAborted();
    const view = await page.evaluate(screen, { id });
    if (view.error) throw failure(view.error);
    const post = view.posts?.find((item) =>
      item.menuUrl.endsWith("/status/" + id),
    );
    expected = Math.max(expected, view.expectedPhotos || 0);
    if (post?.images.length) {
      // Allow one more render for siblings whose links aren't mounted yet.
      const sampled = Boolean(best);
      if (!best || post.images.length >= best.images.length) best = post;
      if (sampled && best.images.length >= expected) break;
    }
    if (includeText && post?.text) textOnly = post;
    if (view.empty || i === 15) break;
    await wait(200, undefined, { signal });
  }
  // Wait for delayed photos first. Only the agent can use a text-only
  // original as evidence for a new search, never as a menu image.
  const result = best || textOnly;
  if (result)
    return {
      ...result,
      handle: new URL(result.menuUrl).pathname.split("/")[1],
    };
}

export async function readX(page, handle, signal, options = {}) {
  signal?.throwIfAborted();
  const name = String(handle).replace(/^@/, "").toLowerCase();
  if (!/^\w{1,15}$/.test(name)) throw failure("x-unavailable");
  const deadline = Date.now() + 12000;
  const feed = new Map();
  const headerOnly = options.profileOnly === true;
  let profileLinks;
  const result = () =>
    headerOnly || options.timeline === true
      ? { feed: [...feed.values()], profileLinks: profileLinks || [] }
      : [...feed.values()];
  let steps = 0,
    stuck = 0,
    previous = -1,
    loaded = false;
  // A background WebView can resume a timer after the deadline. Inspect
  // the rendered page one last time before reporting a loading failure.
  while (true) {
    signal?.throwIfAborted();
    const view = await page.evaluate(
      screen,
      headerOnly ? { profile: name } : name,
    );
    signal?.throwIfAborted();
    if (view.error) throw failure(view.error);
    if (view.profileLinks) {
      // Allow a separate render for the profile's website field.
      if (
        headerOnly &&
        profileLinks &&
        profileLinks.join("\n") === view.profileLinks.join("\n")
      )
        return result();
      profileLinks = view.profileLinks;
    }
    if (view.empty && !view.loaded) return result();
    if (view.loaded) {
      loaded = true;
      const oldSize = feed.size;
      for (const post of view.posts) {
        const old = feed.get(post.menuUrl);
        if (!old || post.images.length >= old.images.length)
          feed.set(post.menuUrl, post);
        if (feed.size >= 30) return result();
      }
      stuck = previous === view.y && oldSize === feed.size ? stuck + 1 : 0;
      previous = view.y;
      if (stuck >= 3 || steps >= 22 || Date.now() >= deadline) break;
      if (!view.bottom) {
        await page.evaluate(() =>
          window.scrollBy({
            top: Math.floor(innerHeight * 0.85),
            behavior: "instant",
          }),
        );
        steps++;
      }
    }
    if (Date.now() >= deadline) break;
    await wait(view.bottom ? 300 : 200, undefined, { signal });
  }
  if (headerOnly && profileLinks) return result();
  if (!loaded) throw failure("blocked");
  return result();
}

// The extension runs this as one isolated script. Its final expression resolves
// to the scan result for chrome.scripting.executeScript.
export function extensionScript() {
  return `(async()=>{
    const messages=${JSON.stringify(messages)};
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    ${failure}
    ${screen}
    ${readX}
    ${readStatus}
    try {
      const handle=globalThis.cmcompTarget;
      if(handle?.status) return {post:await readStatus({evaluate:async(fn,arg)=>fn(arg)},handle.status,new AbortController().signal) || null};
      const feed=await readX({evaluate:async(fn,arg)=>fn(arg)},handle);
      return {feed:feed.filter(post=>/品書|しながき|品がき|menu|頒布物|価格表|お品かき|ラインナップ/i.test(post.text.normalize('NFKC')))};
    }catch(err){return {error:err.code||"blocked"}}
  })()`;
}

// Fixed script bundled in the native app, never supplied by the caller.
export function macSocialScript() {
  return `
    const messages=${JSON.stringify(messages)};
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    ${failure}
    ${screen}
    ${readX}
    ${readStatus}
    if(location.origin!=="https://x.com") return {error:"x-login"};
    const page={evaluate:async(fn,arg)=>fn(arg)};
    try {
      if(input.handle && (input.timeline===true || input.profileOnly===true)) return await readX(page,input.handle,undefined,input);
      if(input.handle) return {feed:await readX(page,input.handle)};
      if(input.status) return {post:await readStatus(page,input.status,new AbortController().signal,input.includeText===true) || null};
      const connected=!!document.querySelector('a[href="/home"],[data-testid="AppTabBar_Home_Link"],[data-testid="SideNav_AccountSwitcher_Button"]');
      return {connected,open:!connected,stage:connected?"ready":"login"};
    } catch(err){return {error:err.code||"blocked"}}
  `;
}
