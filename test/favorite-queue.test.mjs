import test from "node:test";
import assert from "node:assert/strict";
import { createFavoriteQueue } from "../src/favoriteQueue.js";

const edit = (revision, id = "a") => ({
  id,
  favoritePending: { revision, patch: { marked: true, circleNote: revision } },
});
const tick = () => new Promise((resolve) => setImmediate(resolve));

function fixture(t) {
  const requests = [];
  const events = [];
  const queue = createFavoriteQueue({
    send(booth, signal) {
      const pending = Promise.withResolvers();
      requests.push({ ...pending, booth, signal });
      return pending.promise;
    },
    onSuccess: (booth) => events.push([booth, "saved"]),
    onFailure: (booth, error) => events.push([booth, error]),
  });
  t.after(queue.dispose);
  return { ...queue, events, requests };
}

test("coalesces edits, serializes booths and suppresses obsolete responses", async (t) => {
  const { enqueue, events, requests } = fixture(t);
  const first = edit("2"),
    other = edit("3", "b"),
    latest = edit("5");
  enqueue(edit("1"));
  enqueue(first);
  assert.equal(requests.length, 0);
  await tick();
  enqueue(other);
  enqueue(edit("4"));
  enqueue(latest);
  enqueue({ ...first });
  await tick();
  assert.deepEqual(
    requests.map((r) => r.booth),
    [first],
  );
  requests[0].resolve();
  await tick();
  assert.deepEqual(events, []);
  assert.deepEqual(
    requests.map((r) => r.booth),
    [first, other],
  );
  requests[1].resolve();
  await tick();
  assert.deepEqual(
    requests.map((r) => r.booth),
    [first, other, latest],
  );
  requests[2].resolve();
  await tick();
  assert.deepEqual(events, [
    [other, "saved"],
    [latest, "saved"],
  ]);
});

test("failed requests require explicit retry and an older failure stays silent", async (t) => {
  const { enqueue, events, requests } = fixture(t);
  const latest = edit("2");
  const error = Error("offline");
  enqueue(edit("1"));
  await tick();
  enqueue(latest);
  requests[0].reject(error);
  await tick();
  enqueue({ ...latest });
  requests[1].reject(error);
  await tick();
  assert.equal(requests.length, 2);
  assert.deepEqual(events, [[latest, error]]);
  enqueue(latest);
  await tick();
  requests[2].resolve();
  await tick();
  assert.deepEqual(events, [
    [latest, error],
    [latest, "saved"],
  ]);
});

test("disposing a workspace cancels queued writes and ignores late replies", async (t) => {
  const { enqueue, dispose, events, requests } = fixture(t);
  enqueue(edit("1"));
  enqueue(edit("2", "b"));
  await tick();
  dispose();
  assert.equal(requests[0].signal.aborted, true);
  requests[0].resolve();
  enqueue(edit("3"));
  await tick();
  assert.equal(requests.length, 1);
  assert.deepEqual(events, []);
});

test("disposal before the worker starts makes no request", async (t) => {
  const { enqueue, dispose, requests } = fixture(t);
  enqueue(edit("1"));
  dispose();
  await tick();
  assert.equal(requests.length, 0);
});
