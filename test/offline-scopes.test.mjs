import test from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { loadScopes, saveScope, removeScope } from "../src/offlineScopes.js";
import { packKeys, savePack } from "../src/offline.js";

const team = { id: "team:a", event: "C109" };
const booth = {
  id: "abc",
  day: 1,
  hall: "東1",
  space: "イ29b",
  name: "テスト",
  author: "Example",
  marked: true,
  color: 18,
  circleNote: "13:00",
  genre: "ゲーム",
  note: "拿两本",
  imageUrl: "https://cdn.example/menu.jpg",
};

test("offline scopes retain a detached subset across reopen without workspace credentials or ephemeral URLs", async () => {
  const row = {
    ...booth,
    rawRow: ["private"],
    favoritePending: { marked: false },
    apiKey: "private",
    thumbnailUrl: "blob:http://localhost/temp",
    secondThumbnailUrl: "https://user:private@example.org/cut",
    circleUrl: "https://example.org/?token=private",
    menuUrl: "https://example.org/api/team/private",
    socialUrls: [
      "https://example.org/test",
      "javascript:bad()",
      "data:private",
    ],
  };
  const t = { ...team, booths: [row, { id: "other" }], token: "private" };
  const id = await saveScope(t, [row], "东馆");
  row.color = 1;
  const { loadScopes: reopen } = await import("../src/offlineScopes.js?reopen");
  const [scope] = await reopen(team);
  assert.equal(scope.id, id);
  assert.equal(scope.label, "东馆");
  assert.ok(Number.isSafeInteger(scope.savedAt));
  assert.deepEqual(scope.booths, [
    { ...booth, socialUrls: ["https://example.org/test"] },
  ]);
  assert.ok(!JSON.stringify(scope).includes("private"));
  await removeScope(team, id);
});

test("same filter replaces translated scope, distinct ranges and workspaces are isolated", async () => {
  const id = await saveScope(team, [booth], "东馆", "east");
  assert.equal(
    await saveScope(team, [{ ...booth, color: 6 }], "East", "east"),
    id,
  );
  assert.equal((await loadScopes(team))[0].booths[0].color, 6);
  const other = await saveScope(team, [booth], "East", "specific");
  assert.notEqual(other, id);
  for (const next of [
    { ...team, id: "b" },
    { ...team, personal: true },
    { ...team, event: "C110" },
  ]) {
    assert.deepEqual(await loadScopes(next), []);
    const separate = await saveScope(next, [booth], "East", "east");
    assert.notEqual(separate, id);
    await removeScope(next, id);
    assert.equal((await loadScopes(team)).length, 2);
    await removeScope(next, separate);
    assert.deepEqual(await loadScopes(next), []);
  }
  await removeScope(team, other);
  await removeScope(team, id);
});

test("deleting a scope keeps shared downloads and prunes only its unreferenced images", async () => {
  const id = await saveScope(team, [booth], "all");
  const second = await saveScope(team, [booth], "starred");
  await savePack(id, new Map([[booth.imageUrl, new Blob(["image"])]]));
  await removeScope(team, id);
  assert.deepEqual(await packKeys(), [booth.imageUrl]);
  await saveScope(team, [{ ...booth, imageUrl: "" }], "starred");
  assert.deepEqual(await packKeys(), []);
  await removeScope(team, second);
});

test("empty selections cannot overwrite a saved range", async () => {
  const id = await saveScope(team, [booth], "starred");
  await assert.rejects(saveScope(team, [], "starred"));
  await assert.rejects(saveScope({}, [booth], "starred"));
  assert.deepEqual((await loadScopes(team))[0].booths, [booth]);
  await removeScope(team, id);
});

test("another member cannot read or remove a team member's saved ranges", async () => {
  const mine = { ...team, me: { id: "me" } };
  const other = { ...team, me: { id: "other" } };
  const id = await saveScope(mine, [booth], "private");
  assert.deepEqual(await loadScopes(other), []);
  await removeScope(other, id);
  assert.equal((await loadScopes(mine)).length, 1);
  await removeScope(mine, id);
});
