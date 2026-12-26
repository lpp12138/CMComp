import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { macSocialScript, readX } from "../agent/xpage.mjs";

test("the packaged X reader attributes profile links to the rendered owner", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({
    offline: true,
    serviceWorkers: "block",
  });
  await page.route("**/*", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({ contentType: "text/html", body: "<main></main>" })
      : route.abort(),
  );
  await page.goto("https://x.com/Artist");
  const run = (input) =>
    page.evaluate(
      ({ script, input }) =>
        new Function("input", "return (async()=>{" + script + "})()")(input),
      { script: macSocialScript(), input },
    );
  const home = '<a href="/home">Home</a>';
  const link =
    '<a href="https://skeb.jp/@wrong" data-testid="UserUrl">Wrong</a>';
  const owned = `<div data-testid="UserName"><div>Artist</div><div>@ARTIST</div></div>
    <div data-testid="UserDescription">
      <a href="https://t.co/fake">skeb.jp/@artist</a>
      <a href="https://skeb.jp/@artist">Duplicate link</a>
      <a href="https://t.co/truncated">skeb.jp/@wrong…</a>
      <a href="/Mention">@Mention</a>
      <a hidden href="https://skeb.jp/@hidden">Hidden</a>
      <a href="javascript:void(0)">skeb.jp/@inactive</a>
      <a href="https://example@skeb.jp/@spoof">Bad</a>
    </div>`;
  const site =
    '<a data-testid="UserUrl" href="https://t.co/site" title="https://www.pixiv.net/users/42">pixiv.net/users/4…</a>';
  const header = (body) =>
    home + '<main data-testid="primaryColumn">' + body + "</main>";
  const profile = { handle: "Artist", timeline: true, profileOnly: true };
  await t.test(
    "header-only mode skips scrolling and waits for a late website",
    async () => {
      await page.setContent(
        header(
          owned +
            `
       <aside>${link}</aside><div data-testid="UserCell">${link}</div>
       <div role="dialog">${link}</div>
       <article data-testid="tweet">${link}<div data-testid="UserDescription">${link}</div></article>
       <div style="height:300vh"></div>`,
        ) + link,
      );
      await page.evaluate(
        (site) =>
          setTimeout(
            () =>
              document
                .querySelector("main")
                .insertAdjacentHTML("afterbegin", site),
            50,
          ),
        site,
      );
      const result = await run(profile);
      assert.deepEqual(result.feed, []);
      assert.deepEqual([...result.profileLinks].sort(), [
        "https://skeb.jp/@artist",
        "https://www.pixiv.net/users/42",
      ]);
      assert.equal(await page.evaluate(() => window.scrollY), 0);
    },
  );
  await t.test(
    "timeline errors leave verified header links usable without suppressing restrictions",
    async () => {
      const error =
        '<div dir="auto">Something went wrong. Try reloading.</div>';
      await page.setContent(header(owned + error));
      assert.deepEqual((await run(profile)).profileLinks, [
        "https://skeb.jp/@artist",
      ]);
      assert.deepEqual(await run({ handle: "artist", timeline: true }), {
        error: "blocked",
      });
      await page.setContent(header(owned.replace("@ARTIST", "@Other") + error));
      assert.deepEqual(await run(profile), { error: "blocked" });
      for (const [text, code] of [
        ["Rate limit exceeded", "blocked"],
        ["Verify you are human", "blocked"],
        ["These posts are protected", "x-unavailable"],
      ]) {
        await page.setContent(
          header(owned + error + `<div role="alert">${text}</div>`),
        );
        assert.deepEqual(await run(profile), { error: code });
      }
    },
  );
  await t.test(
    "timeline response includes header links, legacy feed stays intact",
    async () => {
      await page.setContent(
        header(
          owned + site + '<div data-testid="emptyState">No posts yet</div>',
        ),
      );
      const result = await run({ handle: "artist", timeline: true });
      assert.deepEqual(result, {
        feed: [],
        profileLinks: [
          "https://skeb.jp/@artist",
          "https://www.pixiv.net/users/42",
        ],
      });
      assert.deepEqual(await run({ handle: "artist" }), { feed: [] });
    },
  );
  await t.test(
    "mismatched, hidden, ambiguous or non-profile headers provide no evidence",
    async () => {
      for (const body of [
        owned.replace("@ARTIST", "@Other"),
        owned.replace(
          'data-testid="UserName"',
          'hidden data-testid="UserName"',
        ),
        owned + owned,
      ]) {
        await page.setContent(
          header(body + '<div data-testid="emptyState">No posts yet</div>'),
        );
        const result = await run({ handle: "artist", timeline: true });
        assert.deepEqual(result.profileLinks, []);
      }
      await page.setContent(
        header(owned + '<div data-testid="emptyState">No posts yet</div>'),
      );
      await page.evaluate(() =>
        history.replaceState({}, "", "/artist/status/432"),
      );
      assert.deepEqual(
        (await run({ handle: "artist", timeline: true })).profileLinks,
        [],
      );
      await page.evaluate(() => history.replaceState({}, "", "/other"));
      assert.deepEqual(await run(profile), { error: "x-unavailable" });
    },
  );
  await t.test("cancels a pending header-only lookup", async () => {
    await page.evaluate(() => history.replaceState({}, "", "/artist"));
    await page.setContent(home);
    await assert.rejects(
      readX(page, "artist", AbortSignal.timeout(30), { profileOnly: true }),
      (e) => e.name === "AbortError" || e.name === "TimeoutError",
    );
  });
});
