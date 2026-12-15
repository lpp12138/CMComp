import assert from "node:assert/strict";
import test from "node:test";
import { fetchVisibleCuts, missingVisibleCut } from "../src/useVisibleCuts.js";

const booth = { day: 1, space: "ケ55ab", name: "Example", webId: "123" };

test("reader and grid accept web-only circles and require both images for AB", () => {
  const partial = { ...booth, thumbnailUrl: "a" };
  assert.equal(missingVisibleCut(booth), true);
  assert.equal(missingVisibleCut(partial), true);
  assert.equal(
    missingVisibleCut({ ...partial, secondThumbnailUrl: "b" }),
    false,
  );
  assert.equal(missingVisibleCut({ ...partial, space: "ケ55a" }), false);
  assert.equal(missingVisibleCut({ ...booth, corporate: true }), false);
  assert.equal(missingVisibleCut({ ...booth, webId: undefined }), false);
  assert.equal(missingVisibleCut({ sourceId: "C109:1", space: "ケ55a" }), true);
  assert.equal(missingVisibleCut(undefined), false);
});

test("a partial AB reload does not loop, new desks load and retries recover", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100000 });
  const calls = [];
  const read = async ({ day, spaces, query }) => {
    calls.push({ day, spaces, query });
    return { matched: 1, missing: 1 };
  };
  const partial = { ...booth, thumbnailUrl: "a" };
  const other = { ...booth, webId: "234", space: "ケ54a" };
  await fetchVisibleCuts([booth], { query: booth.name }, read);
  await fetchVisibleCuts([partial, other, other], {}, read);
  await fetchVisibleCuts([partial], {}, read);
  assert.deepEqual(calls, [
    { day: 1, spaces: ["ケ55ab"], query: booth.name },
    { day: 1, spaces: ["ケ54a"], query: undefined },
  ]);
  t.mock.timers.tick(30001);
  await fetchVisibleCuts([partial], {}, read);
  assert.equal(calls.length, 3);
});

test("scroll cancellation permits immediate retry but a failed read backs off", async () => {
  const row = { ...booth, webId: "456", space: "ケ53a" };
  const ctrl = new AbortController();
  await assert.rejects(
    fetchVisibleCuts([row], { signal: ctrl.signal }, async () => {
      ctrl.abort();
      ctrl.signal.throwIfAborted();
    }),
    { name: "AbortError" },
  );
  const read = async () => {
    throw Error("offline");
  };
  await assert.rejects(fetchVisibleCuts([row], {}, read), /offline/);
  await fetchVisibleCuts([row], {}, read);
});
