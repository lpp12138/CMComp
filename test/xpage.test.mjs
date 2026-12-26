import test from "node:test";
import assert from "node:assert/strict";
import { readX, extensionScript } from "../agent/xpage.mjs";

const home = '<a href="/home">Home</a>';
const date = "2026-12-10T01:23:45.000Z";
const image = "https://pbs.twimg.com/media/menu?format=jpg&name=small";
function tweet(id, extra = "", author = "Example") {
  return `<article data-testid="tweet">
    <a href="/${author}/status/${id}"><time datetime="${date}">now</time></a>
    <div data-testid="tweetText">C109 お品書き ${id}</div>
    ${extra}
  </article>`;
}

test("X reader on an offline simulated timeline", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  if (!browser) return t.skip("Chrome / Chromium unavailable");
  t.after(() => browser.close());
  const context = await browser.newContext({ offline: true });
  await context.route("**/*", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({ contentType: "text/html", body: "<main></main>" })
      : route.abort(),
  );
  const page = await context.newPage();
  await page.goto("https://x.com/Example");
  const read = () => readX(page, "example");
  await t.test(
    "packaged extension reads only menu candidates in a simulated profile",
    async () => {
      await page.setContent(
        home + tweet(1) + tweet(2).replace("お品書き", "news"),
      );
      await page.evaluate(() => {
        globalThis.cmcompTarget = "example";
      });
      const { feed } = await page.evaluate(extensionScript());
      assert.equal(feed.length, 1);
      assert.equal(feed[0].menuUrl, "https://x.com/example/status/1");
    },
  );
  await t.test("a photo-only post does not block a menu on the same timeline", async () => {
    const photo = (id) =>
      `<a href="/Example/status/${id}/photo/1"><div data-testid="tweetPhoto"><img src="${image}"></div></a>`;
    const noText = (id, extra) =>
      tweet(id, extra).replace(/<div data-testid="tweetText">.*?<\/div>/, "");
    await page.setContent(
      home + noText(7, photo(7)) + noText(8, "") + tweet(9, photo(9)),
    );
    await page.evaluate(() => {
      globalThis.cmcompTarget = "example";
    });
    const result = await page.evaluate(extensionScript());
    assert.equal(result.error, undefined);
    assert.deepEqual(result.feed.map((post) => post.menuUrl), [
      "https://x.com/example/status/9",
    ]);
    const posts = await read();
    assert.equal(posts.length, 2);
    assert.equal(posts[0].text, "");
    assert.deepEqual(posts[0].images, [image]);
  });
  await t.test(
    "deduplicates across scroll, ignores ads, reposts and quoted content, caps at 30",
    async () => {
      const photo = `<a href="/Example/status/1/photo/1"><div data-testid="tweetPhoto"><img src="${image}"></div></a>`;
      const pin = tweet(
        1,
        `<span data-testid="socialContext">固定</span>${photo}${photo}
       <div role="link">${tweet(42, photo, "Other")}</div>
       <a href="/Other/status/12/photo/1"><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/foreign"></div></a>`,
      );
      await page.setContent(
        home +
          `<main>${pin}${tweet(40, "", "Other")}
      ${tweet(41, '<span data-testid="socialContext">Reposted</span>')}
      ${tweet(43, '<span data-testid="promotedIndicator">Ad</span>')}
      <div hidden>${tweet(44)}</div>
      <div style="height:150vh"></div></main>`,
      );
      await page.evaluate(
        (html) =>
          window.addEventListener(
            "scroll",
            () => {
              document.querySelector("main").innerHTML = html;
            },
            { once: true },
          ),
        tweet(1) + Array.from({ length: 35 }, (_, i) => tweet(i + 2)).join(""),
      );
      const posts = await read();
      assert.equal(posts.length, 30);
      assert.deepEqual(posts[0], {
        text: "C109 お品書き 1",
        date,
        menuUrl: "https://x.com/example/status/1",
        images: [image],
      });
      assert.deepEqual(
        posts.map((p) => p.menuUrl.split("/").at(-1)),
        Array.from({ length: 30 }, (_, i) => String(i + 1)),
      );
    },
  );
  await t.test(
    "distinguishes login, protected or missing profile, empty state and throttling",
    async () => {
      for (const [html, code] of [
        ['<a href="/i/flow/login">Login</a>' + tweet(1), "x-login"],
        [
          home +
            '<div data-testid="emptyState">These posts are protected</div>',
          "x-unavailable",
        ],
        [
          home +
            '<div data-testid="emptyState">このアカウントは存在しません</div>',
          "x-unavailable",
        ],
        [home + '<div role="alert">Rate limit exceeded</div>', "blocked"],
      ]) {
        await page.setContent(html);
        await assert.rejects(read(), { code });
      }
      await page.setContent(
        home + '<div data-testid="emptyState">No posts yet</div>',
      );
      assert.deepEqual(await read(), []);
    },
  );
  await t.test("retains original image-only posts", async () => {
    const photo = `<a href="/Example/status/1/photo/1"><div data-testid="tweetPhoto"><img src="${image}"></div></a>`;
    await page.setContent(
      home +
        tweet(1, photo).replace(/<div data-testid="tweetText">.*?<\/div>/, ""),
    );
    const [post] = await readX(page, "example");
    assert.equal(post.text, "");
    assert.deepEqual(post.images, [image]);
  });
  await t.test("aborts while waiting for posts", async () => {
    await page.setContent(home);
    await assert.rejects(
      readX(page, "example", AbortSignal.timeout(30)),
      (e) => e.name === "AbortError" || e.name === "TimeoutError",
    );
  });
});

test("a late background timer still captures the loaded X profile", async (t) => {
  let now = 0,
    reads = 0;
  t.mock.method(Date, "now", () => now);
  const post = { menuUrl: "https://x.com/example/status/1", images: [] };
  const page = {
    evaluate: async () => {
      if (++reads === 1) {
        now = 11999;
        setTimeout(() => {
          now = 12500;
        }, 5);
        return { loading: true };
      }
      return { loaded: true, posts: [post], bottom: true };
    },
  };
  assert.deepEqual(await readX(page, "example"), [post]);
  assert.equal(reads, 2);
});
