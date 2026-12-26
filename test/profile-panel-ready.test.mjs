import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { catalogPanel } from "../agent/webcatalog.mjs";

test("a partially rendered profile yields only its own social links before banner load", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ serviceWorkers: "block" });
  const banner = Promise.withResolvers();
  const deadline = setTimeout(banner.resolve, 10000);
  t.after(async () => {
    clearTimeout(deadline);
    banner.resolve();
    await browser.close();
  });
  const origin = "https://webcatalog.circle.ms";
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (url === origin + "/banner.png") {
      await banner.promise;
      return route.abort();
    }
    if (url !== origin + "/circle/941") return route.abort();
    return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><meta charset="utf-8"><title>C109</title>
        <img src="/banner.png">
        <section class="circle">
          <div class="circle-base-information"></div>
          <aside class="circle-announcement-image">
            <a href="https://ad.example.org/">Paid promotion</a>
          </aside>
        </section>
        <section class="circle"><a href="https://neighbor.booth.pm/">Other circle</a></section>
        <footer><a href="https://footer.example.org/">Footer</a></footer>`,
    });
  });
  await page.goto(origin + "/circle/941", { waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: "window.readProfile = " + catalogPanel });
  const result = await page.evaluate(async () => {
    const pending = window.readProfile({
      action: "mapCuts",
      profileId: "941",
      day: 1,
      block: "ケ",
      spaces: ["ケ54"],
    });
    // The SPA mounts an empty panel before the actual circle data arrives.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const base = document.querySelector(".circle-base-information");
    base.textContent = "1日目 東1 ケ54a";
    await new Promise((resolve) => setTimeout(resolve, 16));
    base.innerHTML += `
      <a href="https://www.pixiv.net/users/941">Pixiv</a>
      <a id="booth">BOOTH</a>
      <a href="/circle/941">Circle.ms</a>`;
    await new Promise((resolve) => setTimeout(resolve, 55));
    document.querySelector("#booth").href = "https://example.booth.pm/";
    await new Promise((resolve) => setTimeout(resolve, 80));
    document
      .querySelector("#booth")
      .insertAdjacentHTML(
        "afterend",
        '<a href="https://example.fanbox.cc/">FANBOX</a>',
      );
    return { panel: await pending, state: document.readyState };
  });
  assert.equal(result.state, "interactive");
  assert.deepEqual(result.panel, {
    status: "ready",
    rows: [
      {
        webId: "941",
        day: 1,
        space: "ケ54a",
        socialUrls: [
          "https://www.pixiv.net/users/941",
          "https://example.booth.pm/",
          "https://example.fanbox.cc/",
        ],
      },
    ],
  });
  banner.resolve();
  await page.waitForLoadState("load");
});
