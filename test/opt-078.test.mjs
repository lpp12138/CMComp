import test from "node:test";
import assert from "node:assert/strict";
import { appendScreen, settleChatScreen } from "../src/feed.js";

test("late menu images preserve directory order across duplicate viewport IDs and reverse publication dates", async () => {
  const url = "https://example.test/directory";
  const screen = appendScreen(
    { url, ids: ["a", "b"] },
    { url, visibleIds: ["b", "c"] },
  );
  assert.deepEqual(screen.ids, ["a", "b", "c"]);
  const rows = screen.ids.map((webId) => ({ webId }));
  const result = await settleChatScreen(
    { url, status: "ready", rows, visibleIds: screen.ids },
    async () => ({
      url,
      status: "ready",
      rows: [...rows].reverse().map(({ webId }, i) => ({
        webId,
        publishedAt: 300 - i,
        images: [webId + ".jpg"],
      })),
    }),
    new AbortController().signal,
  );
  assert.deepEqual(result.rows.map((row) => row.images[0]), [
    "a.jpg",
    "b.jpg",
    "c.jpg",
  ]);
});
