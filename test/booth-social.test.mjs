import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { fetchBoothSocial } from "../src/circleSync.js";
import { personalApi } from "../src/personal.js";

const at = { day: 1, hall: "东1", space: "ケ54a", webId: "941", name: "Test" };
const profile = "https://x.com/Test";
const social = {
  ...at,
  socialUrl: profile,
  socialUrls: [
    profile,
    "https://pixiv.net/users/99",
    "https://twitter.com/Test",
  ],
  menuUrl: "https://example.net/menu",
};

test("a tapped preview enriches just its own side and leaves private changes intact", async () => {
  const booth = await personalApi("booths", "POST", {
    ...at,
    marked: true,
    color: 5,
    genre: "原作",
    note: "keep",
    circleNote: "memo",
  });
  const response = Promise.withResolvers();
  let calls = 0;
  const request = (type, input) => {
    calls++;
    assert.equal(type, "webcatalog");
    assert.deepEqual(input, {
      action: "mapCuts",
      day: 1,
      block: "ケ",
      spaces: ["ケ54"],
      profileId: "941",
    });
    return response.promise;
  };
  const pending = [
    fetchBoothSocial({ booth, request }),
    fetchBoothSocial({ booth, request }),
  ];
  await personalApi("booths/" + booth.id, "PATCH", { note: "edited" });
  response.resolve({
    status: "ready",
    rows: [
      { ...at, space: "ケ54b", socialUrl: "https://x.com/wrong" },
      { ...at, day: 2, socialUrl: "https://x.com/wrong" },
      { ...at, webId: "942", socialUrl: "https://x.com/wrong" },
      { ...social, favoriteColor: 0, note: "replace", circleNote: "old" },
    ],
  });
  assert.deepEqual(await Promise.all(pending), [true, true]);
  assert.equal(await fetchBoothSocial({ booth, request }), false);
  assert.equal(calls, 1);
  const { booths } = await personalApi("team");
  assert.deepEqual(booths, [
    {
      ...booth,
      note: "edited",
      socialUrl: profile,
      socialUrls: [profile, "https://pixiv.net/users/99"],
      menuUrl: social.menuUrl,
    },
  ]);
});

test("no request for a local entry or companies, and a negative result is cached", async () => {
  const booth = { ...at, id: "tapped" };
  let calls = 0;
  const request = async () => {
    calls++;
    return { status: "ready", rows: [{ ...social, space: "ケ54b" }] };
  };
  for (const change of [
    { corporate: true },
    { webId: null },
    { space: "unknown" },
  ])
    assert.equal(
      await fetchBoothSocial({ booth: { ...booth, ...change }, request }),
      false,
    );
  assert.equal(calls, 0);
  for (let i = 0; i < 2; i++)
    assert.equal(await fetchBoothSocial({ booth, request }), false);
  assert.equal(calls, 1);
});

test("a delayed lookup cannot resurrect a deleted booth or replace a newly entered link", async () => {
  for (const method of ["PATCH", "DELETE"]) {
    const booth = await personalApi("booths", "POST", at);
    const request = async () => {
      await personalApi("booths/" + booth.id, method, {
        socialUrl: "https://x.com/edited",
        menuUrl: "https://example.net/edited",
      });
      return { status: "ready", rows: [social] };
    };
    assert.equal(await fetchBoothSocial({ booth, request }), false);
    const row = (await personalApi("team")).booths.find(
      (b) => b.id === booth.id,
    );
    if (method === "DELETE") assert.equal(row, undefined);
    else assert.equal(row.socialUrl, "https://x.com/edited");
  }
});

test("a cancelled detail read never persists stale links and can be retried", async () => {
  const booth = { ...at, id: "aborted" };
  const ctrl = new AbortController();
  let writes = 0;
  const options = {
    booth,
    request: async () => ({ status: "ready", rows: [social] }),
    api: async () => {
      writes++;
      return { changed: true };
    },
  };
  const read = fetchBoothSocial({ ...options, signal: ctrl.signal });
  ctrl.abort();
  await assert.rejects(read, { name: "AbortError" });
  assert.equal(writes, 0);
  assert.equal(await fetchBoothSocial(options), true);
  assert.equal(writes, 1);
});

test("partial profiles keep personal sites and add other official links", async () => {
  const booth = await personalApi("booths", "POST", {
    ...at,
    socialUrl: "https://booth.pm/shop",
  });
  assert.equal(
    await fetchBoothSocial({
      booth,
      request: async () => ({ status: "ready", rows: [social] }),
    }),
    true,
  );
  const saved = (await personalApi("team")).booths.find(
    (b) => b.id === booth.id,
  );
  assert.equal(saved.socialUrl, booth.socialUrl);
  assert.deepEqual(saved.socialUrls, [
    booth.socialUrl,
    profile,
    "https://pixiv.net/users/99",
  ]);
  assert.equal(saved.menuUrl, social.menuUrl);
});
