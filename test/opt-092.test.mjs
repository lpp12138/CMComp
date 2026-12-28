import { personalOrder } from "../src/mapOrders.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../src/main.jsx", import.meta.url),
  "utf8",
);
function appFunction(name) {
  const start = source.search(
    new RegExp("^  (?:async )?function " + name + "\\(", "m"),
  );
  assert.ok(start >= 0);
  return source.slice(start, source.indexOf("\n  }", start) + 4);
}

// Exercise the real mutation and reload control flow with a failing workspace.
function workspace(edit = { id: "1" }) {
  const state = {
    writes: 0,
    reads: 0,
    warning: false,
    team: "old",
    modal: "edit",
  };
  const scope = {
    personalOrder,
    form: true,
    modal: "编辑物品",
    b: { id: "b1", day: 1 },
    day: 1,
    edit,
    fromList: { current: false },
    page: 1,
    FormData: class extends Map {
      constructor(fields) {
        super(Object.entries(fields));
      }
      getAll(name) {
        return [this.get(name)];
      }
    },
    notify() {},
    select() {},
    isLocal: true,
    viewGit: false,
    team: state.team,
    version: { current: 0 },
    readingTeam: { current: null },
    run: (action) => {
      state.pending = action();
    },
    open: (modal) => {
      state.modal = modal;
    },
    setTeam: (team) => {
      state.team = team;
    },
    setOffline: (value) => {
      state.offline = value;
    },
    setSavedRefreshFailed: (value) => {
      state.warning = value;
    },
    writeWorkspace: async (path, method, patch) => {
      state.last = { path, method, patch };
      state.writes++;
      if (state.rejectWrite) throw Error("write failed");
    },
    api: async (path) => {
      assert.equal(path, "team");
      if (++state.reads <= 2) throw Error("read failed");
      return "new";
    },
  };
  const code = ["load", "mutate", "submit"].map(appFunction).join("\n");
  const retry = source.match(
    /const refreshWarning[\s\S]*?onClick=\{([^}]+)\}/,
  )[1];
  return Object.assign(
    state,
    new Function(
      ...Object.keys(scope),
      code + "\nreturn {load, mutate, submit, retry: " + retry + "}",
    )(...Object.values(scope)),
  );
}

test("committed cuts patch only matching records and supersede a stale in-flight team read", async () => {
  const currentPersonal = {};
  const rows = [{ id: "a" }, { id: "b" }];
  const initial = { personal: true, event: "C109", booths: rows };
  const updated = { id: "a", thumbnailUrl: "blob:current" };
  const pending = Promise.withResolvers();
  let team = initial,
    reads = 0;
  const scope = {
    version: { current: 0 },
    readingTeam: { current: null },
    currentPersonal,
    activeEvent: () => "C109",
    api: () =>
      ++reads === 1
        ? pending.promise
        : { ...initial, booths: [updated, rows[1]] },
    setTeam: (value) => {
      team = typeof value === "function" ? value(team) : value;
    },
    setOffline() {},
    setSavedRefreshFailed() {},
  };
  const { load, showSavedCuts } = new Function(
    ...Object.keys(scope),
    appFunction("load") +
      "\n" +
      appFunction("showSavedCuts") +
      "\nreturn { load, showSavedCuts }",
  )(...Object.values(scope));
  currentPersonal.current = load;
  await showSavedCuts({ cutUpdates: [updated] });
  assert.equal(reads, 0);
  assert.equal(team.booths[0], updated);
  assert.equal(team.booths[1], rows[1]);
  const stale = load();
  await showSavedCuts({ cutUpdates: [updated] });
  assert.equal(reads, 2);
  pending.resolve(initial);
  await stale;
  assert.equal(team.booths[0], updated);
  assert.equal(scope.readingTeam.current, null);
});

test("saved mutation exposes a persistent read-only retry until reload succeeds", async () => {
  const app = workspace();
  app.mutate("items/1", "PATCH", { quantity: 2 });
  await app.pending;
  assert.equal(app.modal, "");
  assert.equal(app.warning, true);
  assert.equal(app.team, "old");
  app.retry();
  await app.pending;
  assert.equal(app.warning, true);
  app.retry();
  await app.pending;
  assert.equal(app.warning, false);
  assert.equal(app.team, "new");
  assert.equal(app.reads, 3);
  assert.equal(app.writes, 1);
});

test("write failure leaves the editor open without claiming a save", async () => {
  const app = workspace();
  app.rejectWrite = true;
  app.mutate("items/1", "PATCH", { quantity: 2 });
  await assert.rejects(app.pending, /write failed/);
  assert.equal(app.warning, false);
  assert.equal(app.modal, "edit");
  assert.equal(app.reads, 0);
});

test("an ordinary read failure does not claim a save", async () => {
  const app = workspace();
  await app.load();
  assert.equal(app.warning, false);
  assert.equal(app.offline, true);
});

test("editing an item reports a failed refresh even after returning to booth details", async () => {
  const app = workspace();
  app.submit({
    preventDefault() {},
    nativeEvent: {},
    currentTarget: { name: "book", boothId: "b1", quantity: "2", price: "500" },
  });
  await app.pending;
  assert.equal(app.modal, "摊位详情");
  assert.equal(app.warning, true);
  assert.equal(app.writes, 1);
  assert.equal(app.reads, 1);
});

test("an item price edit leaves a concurrent checkout or booth move intact", async () => {
  const app = workspace({
    id: "1", boothId: "b1", name: "book", quantity: 4, price: 300, purchased: null,
  });
  app.submit({
    preventDefault() {},
    nativeEvent: {},
    currentTarget: {
      name: "book", boothId: "b1", quantity: "4", price: "500",
      purchased: "", limit: "", bundle: "",
    },
  });
  await app.pending;
  assert.deepEqual(app.last, {
    path: "items/1", method: "PATCH", patch: { price: 500 },
  });
});
