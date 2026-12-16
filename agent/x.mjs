import { launch } from "./webcatalog.mjs";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { readX, readStatus } from "./xpage.mjs";

const home =
  'a[href="/home"],[data-testid="AppTabBar_Home_Link"],[data-testid="SideNav_AccountSwitcher_Button"]';
const signedIn = async (page) =>
  !!page &&
  !page.isClosed() &&
  URL.parse(page.url())?.origin === "https://x.com" &&
  !/^\/(?:i\/flow|login|account\/access)(?:\/|$)/.test(
    URL.parse(page.url()).pathname,
  ) &&
  page
    .locator(home)
    .first()
    .isVisible()
    .catch(() => false);

// Login and scraping use the same dedicated persistent profile, never at
// the same time. Closing the visible context releases its profile lock.
export function createXReader(start, read, interval = 800) {
  let context,
    login,
    timer,
    ready = false;
  let queue = Promise.resolve();
  function exclusive(work) {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  }
  function forget(ctx) {
    if (ctx !== context) return;
    clearInterval(timer);
    context = login = timer = null;
  }
  async function release() {
    const ctx = context;
    if (!ctx) return;
    forget(ctx);
    await ctx.close();
  }
  async function browser(headless) {
    if (context) return context;
    const ctx = await start({ headless, profile: "x" });
    context = ctx;
    ctx.once("close", () => forget(ctx));
    return ctx;
  }

  async function state(page) {
    if (!page || page.isClosed())
      return { connected: false, open: false, stage: "closed" };
    const stage = await page
      .evaluate(() => {
        if (location.origin !== "https://x.com") return "other";
        const visible = (s) =>
          [...document.querySelectorAll(s)].some(
            (el) =>
              el.getClientRects().length &&
              getComputedStyle(el).visibility !== "hidden",
          );
        const field = [
          ...document.querySelectorAll(
            'input[autocomplete="username"],input[autocomplete="current-password"],input[name="text"],input[name="password"],input[autocomplete="one-time-code"],[data-testid="ocfEnterTextTextInput"]',
          ),
        ].find((el) => el.getClientRects().length && !el.disabled);
        if (field) {
          const rect = field.getBoundingClientRect();
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          return hit === field || field.contains(hit) ? "login" : "obstructed";
        }
        if (visible('iframe[src*="challenge"]')) return "login";
        if (
          visible(
            '[data-testid="error-detail"],[data-testid="errorButton"],[role="alert"]',
          ) ||
          /something went wrong|try again later|出错了|問題が発生/i.test(
            document.body.innerText.slice(0, 500),
          )
        )
          return "error";
        if (
          visible(
            'a[href^="/login"],a[href^="/i/flow/login"],[data-testid="loginButton"]',
          )
        )
          return "landing";
        return "loading";
      })
      .catch(() => "loading");
    return { connected: false, open: !page.isClosed(), stage };
  }
  const connected = { connected: true, open: false, stage: "ready" };
  async function check() {
    if (ready) return connected;
    if (context && login) {
      for (const page of context.pages()) {
        if (await signedIn(page)) {
          await release();
          ready = true;
          return connected;
        }
      }
      if (login.isClosed()) {
        await release();
      }
    }
    return state(login);
  }
  async function show(retry = false) {
    if (retry) {
      ready = false;
      await release();
    }
    if (!login) {
      await release();
      const ctx = await browser(false);
      login =
        ctx.pages().find((p) => p.url() === "about:blank") ||
        (await ctx.newPage());
      let polling = false;
      timer = setInterval(() => {
        if (polling || ctx !== context) return;
        polling = true;
        exclusive(check)
          .catch(() => {})
          .finally(() => {
            polling = false;
          });
      }, interval);
      timer.unref();
      await login
        .goto("https://x.com/i/flow/login", {
          waitUntil: "domcontentloaded",
          timeout: 20000,
        })
        .catch(async (error) => {
          await release();
          throw error;
        });
    }
    await login?.bringToFront().catch(() => {});
    return check();
  }
  function openX(action) {
    return exclusive(async () => {
      if (action === "retry") return show(true);
      const status = await check();
      if (status.connected || !["open", "retry"].includes(action))
        return status;
      return show();
    });
  }

  // Never use a visible login context for a background status lookup.
  async function readPost(id, signal) {
    signal.throwIfAborted();
    if (!/^\d+$/.test(id)) return;
    if (
      login ||
      (!context &&
        start === launch &&
        !existsSync(join(homedir(), ".cmcomp", "x", "Default")))
    )
      throw Object.assign(Error("X session unavailable"), { code: "x-login" });
    const ctx = await browser(true);
    if (
      !(await ctx.cookies("https://x.com")).some((c) => c.name === "auth_token")
    )
      throw Object.assign(Error("X session unavailable"), { code: "x-login" });
    signal.throwIfAborted();
    const page = await ctx.newPage();
    const close = () => page.close().catch(() => {});
    signal.addEventListener("abort", close, { once: true });
    let blocked = false;
    page.on("response", (res) => {
      if (res.status() === 429) blocked = true;
    });
    try {
      signal.throwIfAborted();
      await page.goto("https://x.com/i/status/" + id, {
        waitUntil: "domcontentloaded",
        timeout: 5000,
      });
      if (!blocked) return await readStatus(page, id, signal);
    } finally {
      signal.removeEventListener("abort", close);
      await close();
      if (blocked) throw Object.assign(Error("X 限流"), { code: "blocked" });
    }
  }
  async function readProfile(handle, signal) {
    signal?.throwIfAborted();
    if (login && !(await check()).connected)
      throw Object.assign(Error("请在 CMComp 窗口登录 X"), { code: "x-login" });
    const ctx = await browser(true);
    signal?.throwIfAborted();
    const page = await ctx.newPage();
    const close = () => page.close().catch(() => {});
    signal?.addEventListener("abort", close, { once: true });
    let until = 0;
    function limit(response) {
      if (
        response.status() !== 429 ||
        !/(^|\.)x\.com$/.test(URL.parse(response.url())?.hostname)
      )
        return;
      const after = response.headers()["retry-after"];
      until = Math.max(
        until,
        /^\d+$/.test(after)
          ? Date.now() + Number(after) * 1000
          : Date.parse(after) || Date.now() + 60000,
      );
    }
    page.on("response", limit);
    try {
      signal?.throwIfAborted();
      await page.goto("https://x.com/" + encodeURIComponent(handle), {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
      if (until) throw Error("X 限流");
      const feed = await read(page, handle, signal);
      if (until) throw Error("X 限流");
      ready = true;
      return feed;
    } catch (err) {
      signal?.throwIfAborted();
      if (until)
        throw Object.assign(Error("X 限流"), { code: "blocked", until });
      if (err.code === "x-login") {
        ready = false;
        await show().catch(() => {});
      }
      throw err;
    } finally {
      page.off("response", limit);
      signal?.removeEventListener("abort", close);
      await close();
    }
  }
  return {
    openX,
    readPost: (id, signal) => exclusive(() => readPost(id, signal)),
    readProfile: (handle, signal) =>
      exclusive(() => readProfile(handle, signal)),
    close: () =>
      exclusive(async () => {
        ready = false;
        await release();
      }),
  };
}
export const {
  openX,
  readPost,
  readProfile,
  close: closeX,
} = createXReader(launch, readX);
