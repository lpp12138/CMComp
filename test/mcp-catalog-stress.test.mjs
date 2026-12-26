import test from "node:test";
import assert from "node:assert/strict";
import { catalogScreen } from "../src/mcpCatalog.js";
import { getCatalogProfile } from "../src/mcpProfile.js";

const card = { webId: "135", name: "白昼", day: 1, space: "ケ54a" };
const makeCtx = () => ({
  isLocal: true,
  t: { id: "team", event: "C109" },
  api: () => assert.fail("unexpected import"),
  load: () => {},
});
const screen = (rows, args = {}, ctx = makeCtx()) =>
  catalogScreen(args, ctx, undefined, async () => ({ rows }));

test("duplicate placements merge evidence before limit and import, preserving day, side and ID", async () => {
  const first = { ...card, webId: 135 };
  const second = {
    ...card,
    author: "明",
    images: ["private pixels"],
    favoriteColor: 0,
  };
  const rows = [
    first,
    ...Array(250).fill(second),
    { ...card, webId: "136" },
    { ...card, day: 2 },
    { ...card, space: "ケ54b" },
  ];
  const imported = [];
  const result = await screen(
    rows,
    { limit: 2, apply: true },
    {
      ...makeCtx(),
      api: (route, method, body) => {
        imported.push(...body.rows);
        return { added: body.rows.length };
      },
    },
  );
  assert.equal(result.matched, 4);
  assert.equal(result.saved.added, 2);
  assert.deepEqual(
    result.results.map((x) => x.webId),
    ["135", "136"],
  );
  assert.equal(result.results[0].author, "明");
  assert.equal(result.results[0].marked, false);
  assert.equal(result.results[0].cuts, 1);
  assert.equal(imported[0].images[0], "private pixels");
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.equal(first.author, undefined);
});

test("blank authors do not conflict with a populated duplicate in either order", async () => {
  const blank = { ...card, author: " 　" };
  const known = { ...card, author: "明" };
  for (const rows of [
    [blank, known],
    [known, blank],
  ]) {
    const result = await screen(rows);
    assert.equal(result.results[0].author, "明");
    assert.equal(result.invalid, undefined);
  }
});

test("duplicate cards fill missing images only for the same menu before import", async () => {
  const menuUrl = "https://example.org/menu";
  const imageUrl = "https://example.org/image.jpg";
  const first = { ...card, menuUrl };
  const imported = [];
  const result = await screen(
    [first, { ...first, imageUrl }],
    { apply: true },
    {
      ...makeCtx(),
      api: (route, method, body) => {
        imported.push(...body.rows);
        return { added: body.rows.length };
      },
    },
  );
  assert.equal(result.results[0].imageUrl, imageUrl);
  assert.equal(imported[0].imageUrl, imageUrl);
  assert.equal(first.imageUrl, undefined);
  const other = await screen([
    first,
    { ...card, menuUrl: menuUrl + "2", imageUrl },
  ]);
  assert.equal(other.results[0].imageUrl, undefined);
});

test("conflicting duplicates never bypass explicit unmarked filters or override earlier evidence", async () => {
  const a = { ...card, author: "A", favoriteColor: 0 };
  for (const patch of [{ author: "B" }, { name: "C" }, { favoriteColor: 2 }]) {
    const out = await screen(
      [a, { ...a, ...patch }, a, { ...a, webId: "136" }],
      { marked: false },
    );
    assert.equal(out.matched, 1);
    assert.equal(out.invalid, 1);
    assert.equal(out.results[0].webId, "136");
  }
});

test("60 multilingual results fit one bridge reply even with six long URLs and original image URLs per placement", async () => {
  const urls = Array.from(
    { length: 6 },
    (_, i) => "https://example.org/" + i + "/" + "x".repeat(1800),
  );
  const rows = Array.from({ length: 60 }, (_, i) => ({
    ...card,
    webId: String(i + 1),
    name: "🌞".repeat(20),
    description: "字".repeat(599) + "🌞",
    author: "字".repeat(99) + "🌞",
    genre: "題材".repeat(50),
    socialUrls: urls,
    menuUrl: urls[0],
    imageUrl: urls[1],
  }));
  const result = await screen(rows);
  assert.equal(result.compact, true);
  assert.equal(result.results.length, 60);
  assert.ok(
    Buffer.byteLength(JSON.stringify({ id: crypto.randomUUID(), result })) <
      256 * 1024,
  );
  for (const row of result.results) {
    assert.ok(row.description.isWellFormed());
    assert.ok(row.author.isWellFormed());
    assert.ok(row.description.startsWith("字".repeat(599)));
    assert.ok(row.circleUrl.endsWith("/" + row.webId));
  }
  await assert.rejects(
    screen([{ ...card, name: "字".repeat(100000) }], { apply: true }),
    /limit/,
  );
});

test("catalog and profile avoid private links and stop parsing a large social list once full", async () => {
  const privateUrls = [
    "http://127.0.0.1/private",
    "https://example.org/?token=private",
    "https://localhost/private",
    "https://user:private@example.org",
  ];
  const links = Array.from({ length: 8 }, (_, i) => "https://example.org/" + i);
  const urls = [...privateUrls, ...links];
  Object.defineProperty(urls, urls.length, {
    get: () => assert.fail("read after enough links"),
  });
  const row = {
    ...card,
    socialUrls: urls,
    menuUrl: privateUrls[1],
    hall: { note: "private" },
  };
  const directory = await screen([row]);
  const profile = await getCatalogProfile(card, {
    ...makeCtx(),
    profileForChat: async () => row,
  });
  assert.deepEqual(directory.results[0].socialUrls, links.slice(0, 6));
  assert.deepEqual(profile.socialUrls, links);
  assert.doesNotMatch(JSON.stringify([directory, profile]), /private/);
});

test("failed, stale and cancelled screens cannot expose stale cards or import results", async () => {
  const ctx = makeCtx();
  await assert.rejects(
    catalogScreen({}, ctx, AbortSignal.abort(), () =>
      assert.fail("unexpected request"),
    ),
    { name: "AbortError" },
  );
  for (const status of ["unknown", "constructor", "__proto__"]) {
    await assert.rejects(
      catalogScreen({ apply: true }, ctx, undefined, async () => ({
        status,
        rows: [card],
        message: "private",
      })),
      /官网目录暂不可用/,
    );
  }
  await assert.rejects(
    catalogScreen({ apply: true }, ctx, undefined, async () => {
      ctx.t.id = "switched";
      return { rows: [card] };
    }),
    /切换/,
  );
  ctx.profileForChat = async () => {
    ctx.t.id = "other";
    return { author: "private" };
  };
  await assert.rejects(getCatalogProfile(card, ctx), /切换/);
});
