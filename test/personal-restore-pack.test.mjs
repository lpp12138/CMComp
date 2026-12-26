import "./company-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { personalApi as api } from "../src/personal.js";
import { savePack, packedImage, packKeys } from "../src/offline.js";

test("restore validates downloads first and publishes them only after workspace commit", async (t) => {
  const url = "https://example.invalid/shared.gif";
  const extra = "https://example.invalid/extra.gif";
  const original = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  const replacement = "R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAUwAOw==";
  const blob = new Blob([Buffer.from(original, "base64")], {
    type: "image/gif",
  });
  const read = async () =>
    Buffer.from(await (await packedImage(url)).arrayBuffer()).toString(
      "base64",
    );
  const name = async () => (await api("team")).booths[0].name;
  await api("booths", "POST", {
    name: "original",
    day: 3,
    hall: "东1",
    space: "ア16ab",
    imageUrl: url,
  });
  await savePack("team-a", new Map([[url, blob]]));
  const next = await api("backup");
  next.workspace.booths[0].name = "replacement";
  next.workspace.booths[0].thumbnailUrl = extra;
  next.downloads = [url, extra].map((url) => ({
    url,
    type: "image/gif",
    base64: replacement,
  }));

  const invalid = structuredClone(next);
  invalid.downloads[1].type = "text/plain";
  await assert.rejects(api("restore", "POST", invalid), /备份缺少图片/);
  assert.equal(await name(), "original");

  const put = IDBObjectStore.prototype.put;
  const workspaceFailure = t.mock.method(
    IDBObjectStore.prototype,
    "put",
    function (...args) {
      if (this.name === "workspace") throw Error("workspace failure");
      return put.apply(this, args);
    },
  );
  await assert.rejects(api("restore", "POST", next), /workspace failure/);
  workspaceFailure.mock.restore();
  assert.equal(await name(), "original");
  assert.equal(await read(), original);
  assert.deepEqual(await packKeys(), [url]);

  const transaction = IDBDatabase.prototype.transaction;
  const packFailure = t.mock.method(
    IDBDatabase.prototype,
    "transaction",
    function (stores, mode) {
      if (stores.includes("owners") && mode === "readwrite")
        throw Error("pack failure");
      return transaction.apply(this, arguments);
    },
  );
  const result = await api("restore", "POST", next);
  packFailure.mock.restore();
  assert.equal(result.downloadsFailed, true);
  assert.equal(await name(), "replacement");
  assert.equal(await read(), original);
  assert.deepEqual(await packKeys(), [url]);

  assert.deepEqual(await api("restore", "POST", next), { ok: true });
  assert.equal(await read(), replacement);
  assert.ok(await packedImage(extra));
});
