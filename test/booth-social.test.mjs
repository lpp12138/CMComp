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

test("profile refresh replaces cached details but preserves concurrent edits", async () => {
  const booth = await personalApi("booths", "POST", {
    ...at,
    author: "Old",
    description: "Old description",
  });
  const request = async () => {
    await personalApi("booths/" + booth.id, "PATCH", { description: "Edited" });
    return {
      status: "ready",
      rows: [
        { ...at, name: "Updated", author: "New", description: "Official" },
      ],
    };
  };
  assert.equal(await fetchBoothSocial({ booth, request }), true);
  const saved = (await personalApi("team")).booths.find(
    (b) => b.id === booth.id,
  );
  assert.equal(saved.name, "Updated");
  assert.equal(saved.author, "New");
  assert.equal(saved.description, "Edited");
});

test("repeated profile links skip the workspace transaction, including X aliases", async () => {
  const booth = { ...social, id: "already-linked" };
  for (const [i, links] of [
    [profile, "https://pixiv.net/users/99"],
    ["https://twitter.com/TEST/"],
  ].entries()) {
    const changed = await fetchBoothSocial({
      booth: { ...booth, id: booth.id + i },
      request: async () => ({
        status: "ready",
        rows: [{ ...at, socialUrls: links }],
      }),
      api: () => assert.fail("duplicate links must not open IndexedDB"),
    });
    assert.equal(changed, false);
  }
});

test("duplicate links do not suppress an author update", async () => {
  const booth = { ...at, socialUrl: profile, id: "new-author" };
  const changed = await fetchBoothSocial({
    booth,
    request: async () => ({
      status: "ready",
      rows: [{ ...at, socialUrl: profile, author: "New" }],
    }),
    api: async (route, method, data) => {
      assert.equal(route, "booth-social");
      assert.equal(method, "PATCH");
      assert.deepEqual(data.previousLinks, [profile]);
      assert.deepEqual(data.fields.author, { previous: "", value: "New" });
      return { changed: true };
    },
  });
  assert.equal(changed, true);
});

test("links in a new description do not hide other profile links or override a concurrent edit", async () => {
  const links = [
    profile,
    "https://www.pixiv.net/users/99",
    "https://test.booth.pm/",
    "https://test.fanbox.cc/",
  ];
  const description = "Artist " + profile;
  const personal = "https://x.com/Edited";
  for (const edit of [false, true]) {
    const booth = await personalApi("booths", "POST", {
      ...at,
      note: "keep",
      description: "Old https://x.com/Old",
    });
    const request = async () => {
      if (edit)
        await personalApi("booths/" + booth.id, "PATCH", {
          socialUrl: personal,
        });
      return {
        status: "ready",
        rows: [{ ...at, description, socialUrls: links }],
      };
    };
    assert.equal(await fetchBoothSocial({ booth, request }), true);
    const saved = (await personalApi("team")).booths.find(
      (b) => b.id === booth.id,
    );
    assert.equal(saved.note, "keep");
    assert.equal(saved.description, description);
    assert.equal(saved.socialUrl, edit ? personal : profile);
    assert.deepEqual(saved.socialUrls ?? [], edit ? [] : links);
  }
});

test("only explicit profiles trigger enrichment while credited links remain visible", async () => {
  const owner = "https://www.pixiv.net/users/78";
  const guest = "https://x.com/guest";
  const lookups = [];
  for (const [index, fields] of [
    { socialUrl: guest, socialUrls: [guest, owner], profileUrls: [owner] },
    { socialUrl: owner },
    { socialUrl: guest, profileUrls: [] },
    {},
  ].entries()) {
    const booth = { ...at, id: "credits-" + index };
    const displayed = [];
    const row = { ...at, description: "Guest " + guest, ...fields };
    await fetchBoothSocial({
      booth,
      request: async () => ({ status: "ready", rows: [row] }),
      api: async (_, __, { links }) => {
        displayed.push(...links);
        return { changed: true, committedLinks: links };
      },
      enrich: ({ links }) => {
        lookups.push(links);
        return [];
      },
    });
    assert.ok(displayed.includes(guest));
  }
  assert.deepEqual(lookups, [[owner], [owner]]);
});

test("failed cross-platform reads and writes can retry immediately without losing the official result", async () => {
  const booth = { ...at, id: "cross-retry" };
  const failures = [];
  let count = 0;
  const read = () =>
    fetchBoothSocial({
      booth,
      request: async () => ({ status: "ready", rows: [social] }),
      onUnavailable: (stage) => failures.push(stage),
      api: async (_, __, { links, returnLinks }) => {
        if (!returnLinks && count === 2) throw new Error("write failed");
        return { changed: true, committedLinks: links };
      },
      enrich: () => {
        if (++count === 1) throw new Error("lookup failed");
        return ["https://skeb.jp/@Test"];
      },
    });
  assert.equal(await read(), true);
  assert.equal(await read(), true);
  assert.equal(await read(), true);
  assert.equal(await read(), false);
  assert.equal(count, 3);
  assert.deepEqual(failures, ["cross", "cross"]);
});
