import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { connectGithub } from "../src/github.js";
import { storage, newAction } from "../src/teamBoard.js";

Object.defineProperty(globalThis, "localStorage", {
  value: { "cmcomp.lang": "zh-CN" },
  configurable: true,
});
const { createCloudSync } = await import("../src/useTeamList.js");
const { syncLanguage } = await import("../src/i18n.js");
syncLanguage();

test("Git outbox reports all unreadable operations before replay or enqueue", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) =>
    Response.json(
      url.endsWith("/user") ? { login: "alice" } : { default_branch: "main" },
    ),
  );
  const connect = (secret) =>
    connectGithub({ repo: "example/queue", token: "test", secret });
  const client = await connect("current");
  const previous = await connect("previous");
  const scope = [client.teamId, client.login, client.event];
  const store = storage(scope, client);
  const old = storage(scope, previous);
  const raw = storage(scope);
  const action = () =>
    newAction("share", "POST", { source: "a", remove: true, previous: [] });
  const entries = [action(), action(), action()];
  for (const [index, entry] of entries.entries())
    await (index === 2 ? store : old).put("op:" + entry.id, entry);
  const before = await raw.list();
  let requests = 0;
  client.read = client.write = async () => {
    requests++;
    throw Error("unexpected replay");
  };
  const messages = [];
  const sync = createCloudSync({
    store,
    active: { current: { store } },
    connection: { current: { client, records: [] } },
    report: (message) => messages.push(message),
    received: () => assert.fail("unexpected update"),
  });
  const error = { code: "QUEUE_DECRYPTION", count: 2 };
  await assert.rejects(sync(), error);
  await assert.rejects(sync(action()), error);
  assert.match(messages.at(-1), /2.*暂停/);
  assert.equal(requests, 0);
  await assert.rejects(store.list(true), error);
  assert.deepEqual(await raw.list(), before);
  for (const entry of entries.slice(0, 2)) {
    const key = "op:" + entry.id;
    const restored = await old.read(key);
    assert.equal(restored.id, entry.id);
    await store.put(key, restored);
  }
  assert.deepEqual(
    (await store.list()).map((row) => row.id),
    entries.map((row) => row.id),
  );
});
