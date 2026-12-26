import test from "node:test";
import assert from "node:assert/strict";
import { profileTool } from "../agent/mcpProfile.js";
import { valid } from "../agent/tools.js";
import { dispatchMcp } from "../src/mcpDispatch.js";
import { getCatalogProfile } from "../src/mcpProfile.js";
import { discoveryProfile } from "../src/chatDiscovery.js";

const row = { webId: "123", day: 1, space: "ケ54a" };
function context(request) {
  return {
    t: { event: "C109", booths: [{ ...row, author: "Private" }] },
    isLocal: true,
    capabilities: { catalog: true },
    profileForChat: (input, signal) => discoveryProfile(input, request, signal),
  };
}

test("profile tool uses exact live public fields and never claims a verified menu", async () => {
  assert.equal(profileTool.annotations.readOnlyHint, true);
  assert.equal(valid(row, profileTool.inputSchema), true);
  for (const args of [
    { ...row, apply: true },
    { ...row, webId: 123 },
    { ...row, day: 4 },
    { ...row, space: " " },
    { webId: "123", day: 1 },
  ])
    assert.equal(valid(args, profileTool.inputSchema), false);
  const { signal } = new AbortController();
  const ctx = context(async (route, body, passed) => {
    assert.equal(passed, signal);
    assert.equal(route, "webcatalog");
    assert.deepEqual(body, {
      action: "mapCuts",
      profileId: row.webId,
      day: 1,
      block: "ケ",
      spaces: ["ケ54"],
    });
    return {
      status: "ready",
      rows: [
        {
          ...row,
          author: "Public",
          genre: "和風",
          description: "創作",
          circleNote: "Private",
          favoriteColor: 4,
          socialUrls: [
            "javascript:alert(1)",
            "https://user:pass@example.org",
            "https://x.com/test",
            "https://x.com/test",
          ],
          menuUrl: "https://x.com/test/status/1",
        },
      ],
    };
  });
  assert.deepEqual(await dispatchMcp(profileTool.name, row, ctx, signal), {
    status: "ready",
    event: "C109",
    ...row,
    hall: "东1",
    circleUrl: "https://webcatalog.circle.ms/circle/123",
    author: "Public",
    genre: "和風",
    description: "創作",
    socialUrls: ["https://x.com/test"],
    menuUrl: "https://x.com/test/status/1",
    menuVerified: false,
  });
});

test("a wrong identity, missing public fields or unusable URLs cannot yield profile evidence", async () => {
  for (const mismatch of [
    { day: 2 },
    { webId: "234" },
    { space: "ケ54b" },
    { space: "ケ54" },
    { space: "ケ52a" },
    {
      author: "",
      menuUrl: "data:text/html,foo",
      socialUrls: ["https://user:pw@example.org"],
    },
  ]) {
    const ctx = context(async () => ({
      status: "ready",
      rows: [{ ...row, author: "Wrong", ...mismatch }],
    }));
    const value = await getCatalogProfile(row, ctx);
    assert.equal(value.status, "unconfirmed");
    assert.deepEqual(value.requested, row);
    assert.equal(value.author, undefined);
    assert.equal(value.menuUrl, undefined);
  }
});

test("profile failures, cancellations and event changes remain distinct from missing evidence", async () => {
  const unused = context(() => assert.fail("unexpected request"));
  for (const patch of [
    { webId: "123/4" },
    { webId: "0" },
    { space: "?" },
    { day: 0 },
  ])
    await assert.rejects(
      getCatalogProfile({ ...row, ...patch }, unused),
      /webId/,
    );
  for (const patch of [
    { isLocal: false },
    { t: { event: "C110" } },
    { capabilities: { catalog: false } },
    { profileForChat: null },
  ])
    await assert.rejects(
      getCatalogProfile(row, { ...unused, ...patch }),
      /Circle.ms/,
    );
  await assert.rejects(
    getCatalogProfile(
      row,
      context(async () => ({ status: "login" })),
    ),
    /login/,
  );
  await assert.rejects(getCatalogProfile(row, unused, AbortSignal.abort()), {
    name: "AbortError",
  });
  const ctx = context(async () => {
    ctx.t.event = "C110";
    return { status: "ready", rows: [{ ...row, author: "Old" }] };
  });
  await assert.rejects(getCatalogProfile(row, ctx), /切换/);
});
