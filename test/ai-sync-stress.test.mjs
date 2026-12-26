import assert from "node:assert/strict";
import test from "node:test";
import { dispatchTool, syncFavorite } from "../src/agent.js";

const saved = {
  id: "local",
  webId: "123",
  day: 1,
  name: "桃",
  space: "イ29b",
  marked: true,
  color: 3,
  circleNote: "existing",
};
const verified = {
  webId: "123",
  marked: true,
  color: 18,
  circleNote: "existing",
};

function fixture(t, response, b = { ...saved }) {
  const requests = [],
    writes = [];
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert.equal(url, "/api/agent/webcatalog");
    requests.push(JSON.parse(body));
    return Response.json(
      typeof response === "function" ? response(b) : response,
    );
  });
  const ctx = {
    isLocal: true,
    writable: true,
    capabilities: { catalog: true },
    t: { booths: [b] },
    async api(...args) {
      writes.push(args);
    },
    async load() {},
  };
  return {
    requests,
    writes,
    mark: (marked) => dispatchTool("set_mark", { id: b.id, marked }, ctx),
    edit: (fields) =>
      dispatchTool("edit_favorite", { id: b.id, ...fields }, ctx),
    send: (patch) => syncFavorite(ctx.api, b, patch),
  };
}

for (const [name, invalid] of Object.entries({
  blankId: { webId: " " },
  arrayId: { webId: ["123"] },
  differentId: { webId: "124" },
  missingColor: { color: undefined },
  disabledColor: { color: 0 },
  numericString: { color: "18" },
  nonInteger: { color: 2.5 },
  invalidColor: { color: 19 },
  missingNote: { circleNote: undefined },
  nullNote: { circleNote: null },
  objectNote: { circleNote: {} },
  stringMark: { marked: "true" },
  errorWithStaleData: { error: "failed" },
})) {
  test(
    "a partial or malformed favorite cannot be confirmed: " + name,
    async (t) => {
      const f = fixture(t, { ...verified, ...invalid });
      await assert.rejects(f.mark(true), /回读/);
      assert.equal(f.requests.length, 1);
      assert.deepEqual(f.writes, []);
    },
  );
}

test("a missing note on a color-only edit must not erase a saved note", async (t) => {
  const f = fixture(t, { ...verified, circleNote: undefined });
  await assert.rejects(f.edit({ color: 18 }), /回读/);
  assert.deepEqual(f.writes, []);
});

test("a note-only edit requires a valid current color and note match", async (t) => {
  const f = fixture(t, { ...verified, color: undefined });
  await assert.rejects(f.edit({ circleNote: "existing" }), /回读/);
  assert.deepEqual(f.writes, []);
});

test("notes compare line breaks, never trim the user's words", async (t) => {
  const f = fixture(t, { ...verified, circleNote: "x\ny " });
  await f.edit({ circleNote: "x\r\ny " });
  await assert.rejects(f.edit({ circleNote: "x\ny" }), /回读/);
  assert.equal(f.writes.length, 1);
  assert.equal(f.writes[0][2].circleNote, "x\ny ");
});

test("a false mark with a nonzero color or leftover note is not a confirmed removal", async (t) => {
  const response = { ...verified, marked: false, circleNote: "" };
  const f = fixture(t, response);
  await assert.rejects(f.mark(false), /回读/);
  Object.assign(response, { color: 0, circleNote: "existing" });
  await assert.rejects(f.mark(false), /回读/);
  response.circleNote = "";
  await f.mark(false);
  assert.deepEqual(f.writes, [
    ["confirmed/local", "PATCH", { ...response, revision: undefined }],
  ]);
});

test("a CSV favorite may only bind to a valid Circle web ID", async (t) => {
  const response = { ...verified };
  const f = fixture(t, response, {
    ...saved,
    sourceId: "C109:7",
    webId: undefined,
  });
  for (const webId of [
    "abc",
    "0",
    -3,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    {},
    ["123"],
  ]) {
    response.webId = webId;
    await assert.rejects(f.mark(true), /回读/);
  }
  response.webId = "123";
  await f.mark(true);
  assert.equal(f.writes.length, 1);
  assert.equal(f.writes[0][2].webId, "123");
});

test("a malformed linked ID cannot dispatch even a first remote write", async (t) => {
  const f = fixture(t, verified, { ...saved, webId: ["123"] });
  await assert.rejects(f.mark(true));
  assert.deepEqual(f.requests, []);
});

test("an edit cannot acknowledge a later revision that arrived during the request", async (t) => {
  const f = fixture(
    t,
    (b) => {
      b.favoritePending = { revision: "later" };
      return verified;
    },
    { ...saved, favoritePending: { revision: "first" } },
  );
  await f.send({ marked: true, color: 18 });
  assert.equal(f.writes[0][2].revision, "first");
});

test("an inspection checks the readback without saving a local edit", async (t) => {
  const f = fixture(t, verified);
  assert.deepEqual(await f.send({ inspect: true }), verified);
  assert.deepEqual(f.writes, []);
});
