import assert from "node:assert/strict";
import test from "node:test";
import { discoverCircles } from "../src/mcpDiscovery.js";
import { listSavedMenus } from "../src/mcpSaved.js";

test("saved profiles omit OAuth codes in queries and fragments", () => {
  const profile = "https://example.org/artist?artcode=1";
  const booth = {
    id: "artist",
    marked: true,
    socialUrl: "https://example.org/oauth/callback?code=sample&state=xyz",
    socialUrls: [
      "https://example.org/redirect#route?%63ode=sample",
      "https://example.org/login?%43ode=sample",
      profile,
    ],
  };
  const ctx = {
    t: { event: "C109", booths: [booth], items: [] },
    isLocal: true,
  };
  const { results } = listSavedMenus({ ids: [booth.id] }, ctx);
  assert.deepEqual(results[0].socialUrls, [profile]);
});

test("a duplicate supplying the first menu can only attach its own image", async () => {
  const booth = { name: "art", day: 1, space: "A01a", webId: "123" };
  const menuUrl = "https://example.org/post";
  for (const imageUrl of [undefined, "https://example.org/post.jpg"]) {
    const page = await discoverCircles(
      { query: "art", names: ["artist"], catalogOnly: true },
      { t: { event: "C109" }, isLocal: true },
      undefined,
      {
        catalog: async ({ query }) => ({
          status: "ready",
          results: [
            query === "art"
              ? { ...booth, imageUrl: "https://example.org/old.jpg" }
              : { ...booth, menuUrl, imageUrl },
          ],
        }),
      },
    );
    assert.equal(page.results.length, 1);
    assert.equal(page.results[0].menuUrl, menuUrl);
    assert.equal(page.results[0].imageUrl, imageUrl);
  }
});

test("later cards can fill the image only for the same menu", async () => {
  const menuUrl = "https://example.org/menu";
  const imageUrl = menuUrl + ".jpg";
  const booth = { name: "art", day: 1, space: "A01a", webId: "123", menuUrl };
  for (const same of [true, false]) {
    const page = await discoverCircles(
      { query: "art", names: ["artist"], catalogOnly: true },
      { t: { event: "C109" }, isLocal: true },
      undefined,
      {
        catalog: async ({ query }) => ({
          status: "ready",
          results: [
            query === "art"
              ? booth
              : { ...booth, menuUrl: same ? menuUrl : menuUrl + "2", imageUrl },
          ],
        }),
      },
    );
    assert.equal(page.results[0].menuUrl, menuUrl);
    assert.equal(page.results[0].imageUrl, same ? imageUrl : undefined);
  }
});
