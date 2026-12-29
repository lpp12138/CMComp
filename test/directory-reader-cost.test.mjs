import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { readCards } from "../agent/webcatalog.mjs";

test("a directory page scans PR siblings per wrapper and measures only the focused card", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.evaluate(() => {
    const card = (id) => '<div data-webcatalog-wcid="' + id + '">Circle ' + id + '</div>';
    const promo = (id, name) =>
      '<div id="e' + id + '_' + name + '"><img width="20" height="20"></div>';
    document.body.innerHTML =
      "<main>" + Array.from({ length: 199 }, (_, i) => card(i + 1)).join("") +
      promo(101, "first") + promo(1010, "other") + promo(101, "last") +
      "<aside>" + promo(101, "nested") + "</aside></main><section>" +
      card(200) + promo(101, "wrong") + promo(200, "end") + "</section>";
    for (const img of document.images)
      Object.defineProperties(img, {
        currentSrc: { value: "https://example.org/" + img.parentElement.id },
        naturalWidth: { value: 20 },
      });
    window.counts = { scans: 0, measures: 0 };
    const query = Element.prototype.querySelectorAll;
    Element.prototype.querySelectorAll = function (selector) {
      if (selector.startsWith(":scope")) counts.scans++;
      return query.call(this, selector);
    };
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      if (this.hasAttribute("data-webcatalog-wcid")) counts.measures++;
      return rect.call(this);
    };
  });
  const opts = { selector: "[data-webcatalog-wcid]", pageStart: 100, limit: 100 };
  const result = await page.evaluate(readCards, opts);
  assert.equal(result.total, 100);
  assert.deepEqual(result.cards[0].pr, [
    "https://example.org/e101_first",
    "https://example.org/e101_last",
  ]);
  assert.deepEqual(result.cards.at(-1).pr, ["https://example.org/e200_end"]);
  assert.deepEqual(await page.evaluate(() => counts), { scans: 2, measures: 0 });
  await page.evaluate(readCards, { ...opts, focusId: "166" });
  assert.deepEqual(await page.evaluate(() => counts), { scans: 4, measures: 1 });
});

test("a double cut retries failed encoding without swapping sides or polling indefinitely", async (t) => {
  const { runInNewContext } = await import("node:vm");
  const origin = "https://webcatalog.circle.ms";
  const photos = ["left", "right"].map((side) => ({
    complete: true,
    currentSrc: origin + "/Spa/CachedImage/" + side,
    clientWidth: 90, clientHeight: 128, naturalWidth: 90, naturalHeight: 128,
  }));
  const card = {
    parentElement: { querySelectorAll: () => [] },
    getAttribute: () => "123",
    innerText: "3日目 東「ア」16ab\nCircle",
    querySelectorAll: (query) => query === "img" ? photos : [],
  };
  let draws = 0;
  let fail = 0;
  const document = {
    scrollingElement: {},
    querySelector: () => card,
    querySelectorAll: () => [card],
    createElement() {
      let index;
      return {
        getContext: () => ({ drawImage(img) { draws++; index = photos.indexOf(img); } }),
        toDataURL: () => index === fail ? "data:," : ["left", "right"][index],
      };
    },
  };
  const read = (revision) => runInNewContext(
    "(" + readCards.toString() + ")(opts)",
    {
      URL, location: { origin }, document, innerHeight: 720, innerWidth: 480,
      opts: { selector: "[data-webcatalog-wcid]", pageStart: 0, limit: 100, known: { 123: revision } },
    },
  ).cards[0];
  const first = read();
  assert.equal(first.images.length, 0);
  assert.equal(draws, 1);
  fail = 1;
  const second = read(first.revision);
  assert.deepEqual([...second.images], ["left"]);
  assert.equal(read(second.revision), undefined);
  assert.equal(read(second.revision), undefined);
  assert.equal(draws, 5);
  fail = -1;
  card.innerText += " updated";
  const final = read(second.revision);
  assert.deepEqual([...final.images], ["left", "right"]);
  assert.equal(read(final.revision), undefined);
  assert.equal(draws, 7);
});
