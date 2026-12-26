import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { packKeys, savePack } from "../src/offline.js";
import { updateTrip } from "../src/menuCache.js";

const urls = Array.from({ length: 205 }, (_, i) => "https://example.org/" + i);
const book = { id: "cancel", booths: urls.map((imageUrl) => ({ imageUrl })) };
const image = () =>
  new Response("new", { headers: { "Content-Type": "image/png" } });

test("interrupted refresh retries only failures and unfinished URLs even with old copies", async (t) => {
  const retry = new Set(urls.slice(0, -1));
  await savePack(book.id, new Map(urls.map((url) => [url, new Blob(["old"])])));
  const controller = new AbortController();
  let remaining;
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    if (remaining) {
      calls.push(url);
      return image();
    }
    if (url === urls[0]) return image();
    if (url === urls[1]) return new Response(null, { status: 500 });
    if (url === urls[4]) controller.abort();
    signal.throwIfAborted();
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason)),
    );
  });
  const progress = t.mock.fn();
  await assert.rejects(
    updateTrip(book, {
      signal: controller.signal,
      refresh: true,
      retry,
      progress,
      onInterrupted: (pending) => (remaining = pending),
    }),
    { name: "AbortError" },
  );
  assert.equal(progress.mock.callCount(), 0);
  assert.equal((await packKeys()).length, urls.length);
  assert.deepEqual(retry, new Set(urls.slice(0, -1)));
  assert.deepEqual(remaining, new Set(urls.slice(1, -1)));
  const failures = await updateTrip(book, {
    signal: new AbortController().signal,
    refresh: true,
    retry: remaining,
  });
  assert.equal(failures.size, 0);
  assert.deepEqual(calls, urls.slice(1, -1));
});

test("cancelling before workers start preserves the retry selection", async () => {
  await savePack(book.id, new Map(urls.map((url) => [url, new Blob(["old"])])));
  const retry = new Set(urls.slice(2, 4));
  let remaining;
  await assert.rejects(
    updateTrip(book, {
      signal: AbortSignal.abort(),
      retry,
      onInterrupted: (pending) => (remaining = pending),
    }),
    { name: "AbortError" },
  );
  assert.deepEqual(remaining, retry);
});
