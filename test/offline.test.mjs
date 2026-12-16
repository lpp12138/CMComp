import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";

async function serve(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return "http://127.0.0.1:" + server.address().port;
}

async function openBrowser(t) {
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
  return browser;
}

for (const scope of ["/", "/CMComp/"]) {
  test(
    "retiring the old worker removes only its shell at " + scope,
    async (t) => {
      const browser = await openBrowser(t);
      if (!browser) return;
      let script =
        'self.addEventListener("activate", e => e.waitUntil(self.clients.claim()))';
      const host = await serve(t, (req, res) => {
        if (req.url === scope + "sw.js") {
          res.setHeader("Content-Type", "text/javascript");
          res.setHeader("Cache-Control", "no-store");
          res.end(script);
        } else {
          res.setHeader("Content-Type", "text/html");
          res.end('<input value="initial">');
        }
      });
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(host + scope);
      const keep = [
        "cmcomp-shell-/other/:a",
        "cmcomp-images-v1:" + scope,
        "cmcomp-images-v1:" + scope + ".C110",
      ];
      const legacy = "cmcomp-shell-0123456789ab";
      if (scope !== "/") keep.push(legacy);
      const drop = [
        "cmcomp-shell-" + scope + ":a",
        "cmcomp-shell-" + scope + ":b",
      ];
      if (scope === "/") drop.push(legacy);
      await page.evaluate(
        async (names) => {
          await Promise.all(names.map((name) => caches.open(name)));
          await navigator.serviceWorker.register("./sw.js");
          await navigator.serviceWorker.ready;
        },
        [...keep, ...drop],
      );
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await page.fill("input", "unsaved");
      script = readFileSync("public/sw.js", "utf8");
      await page.evaluate(async () =>
        (await navigator.serviceWorker.ready).update(),
      );
      await t.waitFor(
        async () => {
          assert.equal(
            await page.evaluate(
              async () =>
                (await navigator.serviceWorker.getRegistrations()).length,
            ),
            0,
          );
        },
        { timeout: 8000 },
      );
      assert.equal(await page.inputValue("input"), "unsaved");
      assert.deepEqual(
        (await page.evaluate(() => caches.keys())).sort(),
        keep.sort(),
      );
      await page.reload();
      assert.equal(
        await page.evaluate(() => navigator.serviceWorker.controller),
        null,
      );
    },
  );
}
