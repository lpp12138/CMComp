import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createXReader } from "../agent/x.mjs";

function fake(read) {
  const contexts = [];
  const x = createXReader(
    async ({ profile, headless }) => {
      assert.equal(profile, "x");
      const ctx = Object.assign(new EventEmitter(), {
        headless,
        opened: [],
        closed: false,
        pages() {
          return this.opened.filter((p) => !p.closed);
        },
        async newPage() {
          const page = Object.assign(new EventEmitter(), {
            href: "about:blank",
            closed: false,
            url() {
              return this.href;
            },
            isClosed() {
              return this.closed;
            },
            async goto(url) {
              this.href = url;
            },
            async close() {
              this.closed = true;
            },
            async bringToFront() {},
            async evaluate() {
              return "login";
            },
            locator() {
              return {
                first() {
                  return this;
                },
                async isVisible() {
                  return true;
                },
              };
            },
          });
          this.opened.push(page);
          return page;
        },
        async close() {
          this.closed = true;
          for (const page of this.pages()) await page.close();
          this.emit("close");
        },
      });
      contexts.push(ctx);
      return ctx;
    },
    read,
    15,
  );
  return { contexts, x };
}
test("X closes only its sign-in browser, retries without leaving windows and resumes hidden", async (t) => {
  const { contexts, x } = fake(async (page) => {
    assert.equal(page.url(), "https://x.com/alice");
    return ["post"];
  });
  t.after(x.close);
  assert.equal((await x.openX("open")).stage, "login");
  const original = contexts[0];
  assert.equal(original.headless, false);
  assert.equal((await x.openX("retry")).stage, "login");
  assert.ok(original.closed);
  assert.equal(contexts.length, 2);
  const signIn = contexts[1];
  const auth = await signIn.newPage();
  await auth.goto("https://x.com/home");
  const ready = await x.openX("status");
  assert.deepEqual(ready, { connected: true, open: false, stage: "ready" });
  assert.ok(signIn.closed);
  assert.deepEqual(await x.openX("open"), ready);
  assert.equal(contexts.length, 2);
  assert.deepEqual(await x.readProfile("alice"), ["post"]);
  assert.equal(contexts[2].headless, true);
  assert.equal(contexts[2].pages().length, 0);
});
test("X expiry reopens login, blocked scans never show a login prompt", async (t) => {
  let expired = true;
  const { contexts, x } = fake(async (page) => {
    if (expired) throw Object.assign(Error(), { code: "x-login" });
    page.emit("response", {
      status: () => 429,
      url: () => "https://x.com/alice",
      headers: () => ({ "retry-after": "90" }),
    });
    return [];
  });
  t.after(x.close);
  await assert.rejects(x.readProfile("alice"), { code: "x-login" });
  assert.deepEqual(
    contexts.map((c) => c.headless),
    [true, false],
  );
  await assert.rejects(x.readProfile("alice"), { code: "x-login" });
  assert.equal(contexts.length, 2);
  expired = false;
  await contexts[1].pages()[0].goto("https://x.com/home");
  await assert.rejects(
    x.readProfile("alice"),
    (e) => e.code === "blocked" && e.until > Date.now() + 89000,
  );
  assert.deepEqual(
    contexts.map((c) => c.headless),
    [true, false, true],
  );
  assert.ok(contexts[1].closed);
});
test("auto-close persists login across browser restart even without UI polling", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium) return t.skip("Chromium unavailable");
  const path = await mkdtemp(join(tmpdir(), "cmcomp-x-login-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  let channel, first;
  for (const candidate of [undefined, "chrome", "msedge"]) {
    try {
      first = await chromium.launchPersistentContext(path, {
        channel: candidate,
        headless: true,
      });
      channel = candidate;
      break;
    } catch {}
  }
  if (!first) return t.skip("Chromium unavailable");
  const modes = [];
  const x = createXReader(
    async ({ headless }) => {
      modes.push(headless);
      const ctx =
        modes.length === 1
          ? first
          : await chromium.launchPersistentContext(path, {
              channel,
              headless: true,
            });
      await ctx.route("**/*", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: route.request().url().endsWith("/home")
            ? '<script>localStorage.setItem("demo","ok")</script><a href="/home">Home</a>'
            : '<input autocomplete="username">',
        }),
      );
      return ctx;
    },
    async (page) => page.evaluate(() => localStorage.getItem("demo")),
    75,
  );
  t.after(x.close);
  try {
    assert.equal((await x.openX("open")).stage, "login");
    const closed = once(first, "close", { signal: AbortSignal.timeout(5000) });
    await first.pages()[0].goto("https://x.com/home");
    await closed;
    assert.equal((await x.openX("status")).open, false);
    assert.equal(await x.readProfile("alice"), "ok");
    assert.deepEqual(modes, [false, true]);
  } finally {
    await x.close();
  }
});
