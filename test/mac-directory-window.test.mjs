import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

test("Mac directory keeps all 3,000 IDs and geometry while parking, backtracking and returning to a visible page", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  // Exercise the shipped entry point. Importing the helper directly would
  // pass even if the app stopped bundling or invoking it.
  const dir = await mkdtemp(join(tmpdir(), "cmcomp-mac-reader-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  execFileSync(process.execPath, [
    fileURLToPath(new URL("../scripts/mac-reader.mjs", import.meta.url)),
    dir,
  ]);
  const script = await readFile(join(dir, "catalog-reader.js"), "utf8");
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block" });
  const url = "https://webcatalog.circle.ms/circle/list?day=2&view=web";
  await page.route("**/*", (route) => {
    if (route.request().url() === url)
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><style>
          section { display:flex; flex-wrap:wrap; width:800px; padding:3px; border:1px solid }
          article { width:100px; height:36px }
        </style><main class="page-content"><div></div></main>`,
      });
    if (route.request().resourceType() === "image")
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"/>',
      });
    return route.abort();
  });
  await page.goto(url);
  await page.evaluate(() => {
    let id = 0;
    const parent = document.querySelector(".page-content > div");
    // The site's flex groups do not coincide with the 100-record batches.
    for (let i = 1; i <= 30; i++) {
      const group = document.createElement("section");
      group.id = "p" + i;
      for (let j = 0; j < (i % 2 ? 97 : 103); j++) {
        const card = document.createElement("article");
        card.dataset.webcatalogWcid = String(++id);
        card.innerHTML = '<div class="circle-placement">1日目 東ア01a</div><div class="circle-name">Example</div>';
        if (j === 0) {
          const img = document.createElement("img");
          img.src = "/cuts/" + id + ".svg";
          img.srcset = "/retina/" + id + ".svg 2x";
          if (i % 2 === 0) {
            const picture = document.createElement("picture");
            const source = document.createElement("source");
            source.srcset = "/picture/" + id + ".svg 1x";
            picture.append(source, img);
            card.append(picture);
          } else card.append(img);
        }
        group.append(card);
      }
      parent.append(group);
    }
  });

  async function move(offset, hidden) {
    await page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, value });
    }, hidden);
    const result = await page.evaluate(
      async ({ script, input }) => {
        const AsyncFunction = (async () => {}).constructor;
        return new AsyncFunction("input", script)(input);
      },
      {
        script,
        input: {
          directory: true,
          directoryUrl: url,
          action: "watch",
          offset,
        },
      },
    );
    assert.equal(result.status, "ready");
    return snapshot();
  }

  function snapshot() {
    return page.evaluate(async () => {
      const cards = [...document.querySelectorAll("[data-webcatalog-wcid]")];
      const rendered = cards.filter((card) => card.getClientRects().length);
      const images = rendered.flatMap((card) => [
        ...card.querySelectorAll("img"),
      ]);
      await Promise.all(images.map((image) => image.decode()));
      return {
        attributes: [...document.querySelectorAll("img,picture source")].map(
          (node) => ({
            id: Number(node.closest("article").dataset.webcatalogWcid),
            src: node.getAttribute("src"),
            srcset: node.getAttribute("srcset"),
          }),
        ),
        count: cards.length,
        ordered: cards.every(
          (card, i) => card.dataset.webcatalogWcid === String(i + 1),
        ),
        height: document.documentElement.scrollHeight,
        positions: [...document.querySelectorAll("section")].map(
          (group) => group.offsetTop,
        ),
        rendered: rendered.map((card) => Number(card.dataset.webcatalogWcid)),
        sources: images.map((image) => image.currentSrc),
      };
    });
  }

  const initial = await move(0, false);
  assert.equal(initial.count, 3000);
  assert.ok(initial.ordered);
  assert.equal(initial.rendered.length, 3000);
  assert.equal(initial.sources.length, 30);
  for (const offset of [2400, 2900, 100, 0]) {
    const state = await move(offset, true);
    assert.equal(state.count, initial.count);
    assert.ok(state.ordered);
    assert.equal(state.height, initial.height);
    assert.deepEqual(state.positions, initial.positions);
    assert.ok(state.rendered.length < 600);
    const active = new Set(state.rendered);
    for (let i = offset + 1; i <= offset + 100; i++)
      assert.ok(active.has(i), "missing active card " + i);
    assert.ok(!active.has(offset >= 2400 ? 1 : 2401));
    assert.deepEqual(
      state.attributes,
      initial.attributes.map((entry) =>
        active.has(entry.id)
          ? entry
          : { id: entry.id, src: null, srcset: null },
      ),
    );
    assert.deepEqual(
      state.sources,
      initial.sources.filter((src) =>
        active.has(Number(src.match(/(\d+)\.svg$/)[1])),
      ),
    );
  }
  // Showing the reader must restore the document without a new directory read.
  async function reveal() {
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: false,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
  await reveal();
  assert.deepEqual(await snapshot(), initial);

  await move(2400, true);
  await page.evaluate(() => {
    // The SPA may update one resource, or recycle a node for a different booth.
    document.querySelector("#p1 img").src = "/new.svg";
    document.querySelector("#p2 img").src = "/new-picture.svg";
    document.querySelector("#p3 img").srcset = "/new-retina.svg 1x";
    document.querySelector("#p4 article").dataset.webcatalogWcid = "9001";
  });
  await reveal();
  assert.deepEqual(
    await page.evaluate(async () => {
      const changed = [...document.querySelectorAll("#p1 img,#p2 img,#p3 img")];
      await Promise.all(changed.map((img) => img.decode()));
      return {
        sources: changed.map((img) => new URL(img.currentSrc).pathname),
        reused: document.querySelectorAll("#p4 [src],#p4 [srcset]").length,
      };
    }),
    { sources: ["/new.svg", "/new-picture.svg", "/new-retina.svg"], reused: 0 },
  );

  // Another read may park the replacement before the user sees it.
  await move(2400, true);
  await page.evaluate(() => {
    document.querySelector("#p6 img").src = "/replacement.svg";
  });
  await move(2500, true);
  await reveal();
  assert.equal(
    await page.evaluate(async () => {
      const img = document.querySelector("#p6 img");
      await img.decode();
      return new URL(img.currentSrc).pathname;
    }),
    "/replacement.svg",
  );
});
