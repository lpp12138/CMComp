import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { connectGithub, offlineGithub } from "../src/github.js";
import { changes, publishChanges, refreshed } from "../src/gitSync.js";
import { readSnapshot } from "../src/githubCache.js";
import { makeTable } from "../src/tables.js";

const local = {
  id: "a",
  sourceId: "C109:1",
  name: "社团",
  note: "我的私有备注",
  imageUrl: "blob:photo",
  day: 1,
};
const personal = {
  personal: true,
  booths: [local],
  items: [{ id: "本", boothId: "a", price: 1200, quantity: 1, status: "open" }],
};
const original = makeTable(personal, new Set([local.sourceId]));
const remote = {
  id: "r",
  sourceId: "C109:remote",
  name: "仅仓库",
  note: "已分享",
};
const previous = {
  version: 1,
  booths: [...original.booths, remote],
  items: [...original.items, { id: "2", boothId: "r", price: 100 }],
};
const connection = {
  client: { login: "me" },
  repo: "Team/Test",
  auto: { ids: ["a"], notes: false },
  records: [{ login: "me", sha: "old", table: previous }],
};

test("only a personal ID explicitly published this session can change the member table", () => {
  assert.equal(changes(connection, personal), null);
  assert.equal(changes({ ...connection, auto: null }, personal), null);
  assert.equal(changes(connection, { ...personal, personal: false }), null);
  const data = structuredClone(personal);
  data.booths.push({
    ...remote,
    id: "another",
    name: "同名新导入",
    note: "私有",
  });
  data.items.push({ id: "secret", boothId: "another", name: "未选购" });
  assert.equal(changes(connection, data), null);
  data.booths[0].progress = "bought";
  const next = changes(connection, data);
  assert.equal(next.booths[0].progress, "bought");
  assert.deepEqual(next.booths[1], remote);
  assert.deepEqual(next.items[1], previous.items[1]);
  assert.doesNotMatch(JSON.stringify(next), /私有|未选购|同名新导入|blob:/);
  assert.throws(() => changes(connection, { ...data, booths: [] }), /移除/);
});
test("reconnect publishes with the expected version, rejects stale writes and pauses on a conflicting pull", async () => {
  const next = structuredClone(previous);
  next.booths[0].progress = "other";
  const newer = [{ login: "me", sha: "new", table: next }];
  const client = {
    login: "me",
    async write(table, sha) {
      assert.equal(sha, "old");
      assert.equal(table, next);
    },
    rows: () => newer,
  };
  const done = await publishChanges({ ...connection, client }, next);
  assert.equal(done.team.booths[0].progress, "other");
  assert.equal(done.records[0].sha, "new");
  assert.equal(done.auto, connection.auto);
  const conflict = refreshed(connection, newer);
  assert.equal(conflict.auto, null);
  assert.match(conflict.warning, /暂停/);
  client.write = async () => {
    throw Error("冲突");
  };
  await assert.rejects(publishChanges({ ...connection, client }, next), /冲突/);
  assert.equal(connection.records[0].sha, "old");
});
test("offline merge reads encrypted snapshots without network, secret or token persistence", async (t) => {
  const values = {
    repo: "test/Repo",
    branch: "event",
    secret: "共享口令",
    token: "personal_token",
  };
  let offline = false;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(offline, false);
    const path = new URL(url).pathname;
    if (path === "/user") return Response.json({ login: "me" });
    if (path.endsWith("/git/ref/heads/event"))
      return Response.json({ object: { sha: "commit" } });
    if (path.endsWith("/members")) return Response.json([]);
    if (init.method === "PUT")
      return Response.json({ content: { sha: "new" } });
    return Response.json({ default_branch: "main" });
  });
  const github = await connectGithub(values);
  await github.write(previous, null);
  offline = true;
  const saved = await readSnapshot(values.repo, [values.branch, "C109"]);
  assert.doesNotMatch(
    JSON.stringify(saved),
    /共享口令|personal_token|已分享|社团/,
  );
  const noToken = { ...values, token: undefined };
  const cache = await offlineGithub(noToken);
  assert.equal(cache.offline, true);
  assert.deepEqual(await cache.read(), [
    { login: "me", sha: "new", table: JSON.parse(JSON.stringify(previous)) },
  ]);
  assert.equal(cache.write, undefined);
  await assert.rejects(offlineGithub({ ...noToken, secret: "wrong" }), /解密/);
  await assert.rejects(offlineGithub({ ...noToken, branch: "other" }), /尚无/);
  await cache.clearSnapshot();
  assert.equal(cache.cachedAt, null);
  await assert.rejects(offlineGithub(noToken), /尚无/);
});

test("team-side edits and deletions survive background publication", async () => {
  const { preserveTeamEdits } = await import("../src/teamCloud.js");
  const prior = {
    ...connection,
    team: { items: [{ sourceItem: "本", id: "me:本" }] },
  };
  const auto = preserveTeamEdits(prior, {
    path: "items/me:本",
    method: "PATCH",
  });
  const remoteEdit = structuredClone(previous);
  remoteEdit.items[0].quantity = 5;
  const updated = {
    ...connection,
    auto,
    records: [{ login: "me", sha: "2", table: remoteEdit }],
  };
  const next = changes(updated, personal) || remoteEdit;
  assert.equal(next.items.find((i) => i.id === "本").quantity, 5);
  remoteEdit.items.shift();
  assert.ok(
    !(changes(updated, personal) || remoteEdit).items.some(
      (i) => i.id === "本",
    ),
  );
});
