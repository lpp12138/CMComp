import test from "node:test";
import assert from "node:assert/strict";
import { fetchBoothSocial } from "../src/circleSync.js";
import { mobileCatalog } from "../src/mobileCatalog.js";
import { mapRequest } from "../agent/webcatalog.mjs";
test("explicit profile survives queued viewport change, or immediately retries", async () => {
  const booth = {
    day: 1,
    hall: "东1",
    space: "ケ54a",
    id: "test-queue",
    webId: "941",
    name: "Test",
  };
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers(),
    calls = [];
  const plugin = {
    async run({ input }) {
      calls.push(input.target?.profileId || input.target?.url);
      if (calls.length === 1) {
        started.resolve();
        await gate.promise;
      }
      return {
        result: {
          status: "ready",
          rows: input.target?.profileId
            ? [{ ...booth, socialUrl: "https://x.com/Test" }]
            : [],
        },
      };
    },
  };
  const request = (_, input) =>
    mobileCatalog(input, null, plugin, { mapRequest });
  const viewport = (space) =>
    request(null, { action: "mapCuts", day: 1, block: "ケ", spaces: [space] });
  const tap = () =>
    fetchBoothSocial({ booth, request, api: async () => ({ changed: true }) });
  const first = viewport("ケ53");
  await started.promise;
  const detail = tap();
  const next = viewport("ケ55");
  gate.resolve();
  await Promise.all([first, next]);
  const saved = await detail;
  const retry = await tap();
  assert.ok(saved || retry);
});
