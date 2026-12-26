import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { sheetQueue } from "../src/sheetQueue.js";
import { combined } from "../src/tables.js";

test("Sheets replays dependent progress edits after clock rollback and two restarts", async (t) => {
  const scope = ["sheet", "clock-rollback"];
  const login = "amy";
  const writes = [];
  let online = false;
  let rows = [
    {
      login,
      sha: "1",
      table: {
        version: 1,
        booths: [
          {
            id: "one",
            name: "Circle",
            day: 1,
            hall: "東",
            space: "A10",
            progress: "pending",
          },
        ],
        items: [],
      },
    },
  ];
  const client = {
    login,
    versionedWrite: true,
    rows: () => rows,
    async write(table, sha) {
      if (!online) throw Object.assign(Error("offline"), { status: 503 });
      writes.push(table.booths[0].progress);
      rows = [{ login, sha: String(Number(sha) + 1), table }];
    },
  };
  let now = Date.UTC(2026, 11, 26, 12);
  t.mock.method(Date, "now", () => now);

  async function restart(session, progress) {
    // Recreate the module-local action clock while retaining IndexedDB.
    const { storage, newAction } = await import(
      `../src/teamBoard.js?session093=${session}`
    );
    const store = storage(scope);
    const repo = scope[1];
    const initial = {
      repo,
      client,
      records: rows,
      kind: "sheets",
      team: combined(repo, login, rows),
    };
    let view = initial;
    const queue = sheetQueue({
      initial,
      store,
      active: () => true,
      receive: (next) => (view = next),
      report: () => {},
      pending: () => {},
    });
    await queue.resume();
    if (progress) {
      const booth = view.team.booths[0];
      await queue.send(
        newAction("booths/" + booth.id, "PATCH", {
          progress,
          expectedProgressAt: booth.progressAt || "",
        }),
      );
      await queue.resume();
      assert.equal(view.team.booths[0].progress, progress);
    }
    return store;
  }

  await restart(1, "queued");
  now -= 3600000;
  const offline = await restart(2, "bought");
  assert.equal((await offline.list()).length, 2);
  online = true;
  const restored = await restart(3);
  assert.deepEqual(writes, ["queued", "bought"]);
  assert.deepEqual(await restored.list(), []);
  assert.deepEqual(await restored.list(true), []);
});
