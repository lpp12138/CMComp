import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import vm from "node:vm";
import {
  personalHeaders,
  summaryHeaders,
  summaryFormula,
} from "../src/sheetsMacro.js";
import { encodeRows, decodeRows } from "../src/sheets.js";
import { gasSession } from "../src/gasClient.js";

const script = new vm.Script(
  readFileSync(
    new URL("../google-apps-script/Code.gs", import.meta.url),
    "utf8",
  ),
);
const deployment = "https://script.google.com/macros/s/test/exec";
class Tab {
  constructor(name) {
    this.name = name;
    this.metadata = [];
    this.cells = [];
    this.height = 2;
    this.width = 17;
    this.writes = 0;
  }
  getName() {
    return this.name;
  }
  getLastRow() {
    return (
      this.cells.findLastIndex((row) =>
        row?.some((c) => c && (c.formula || c.value !== "")),
      ) + 1
    );
  }
  getMaxRows() {
    return this.height;
  }
  getMaxColumns() {
    return this.width;
  }
  insertRowsAfter(start, n) {
    assert.equal(start, this.height);
    this.height += n;
  }
  insertColumnsAfter(start, n) {
    assert.equal(start, this.width);
    this.width += n;
  }
  getDeveloperMetadata() {
    return this.metadata;
  }
  addDeveloperMetadata(key, value, scope) {
    assert.equal(scope, "DOCUMENT");
    this.metadata.push({ getKey: () => key, getValue: () => value });
  }
  setFrozenRows() {}
  setColumnWidths() {}
  getRange(r, c, h = 1, w = 1) {
    assert.ok(
      r >= 1 &&
        c >= 1 &&
        h >= 1 &&
        w >= 1 &&
        r + h - 1 <= this.height &&
        c + w - 1 <= this.width,
    );
    const read = (field) =>
      Array.from({ length: h }, (_, i) =>
        Array.from(
          { length: w },
          (_, j) => this.cells[r - 1 + i]?.[c - 1 + j]?.[field] ?? "",
        ),
      );
    const write = (values) => {
      this.writes++;
      assert.equal(values.length, h);
      values.forEach((row, i) => {
        assert.equal(row.length, w);
        const dest = (this.cells[r - 1 + i] ??= []);
        row.forEach((value, j) => {
          dest[c - 1 + j] =
            typeof value === "string" && value.startsWith("=")
              ? { formula: value }
              : {
                  value:
                    typeof value === "string" ? value.replace(/^'/, "") : value,
                };
        });
      });
    };
    return {
      getSheet: () => this,
      getRow: () => r,
      getLastRow: () => r + h - 1,
      getColumn: () => c,
      getLastColumn: () => c + w - 1,
      setDataValidation: (rule) => {
        assert.equal(c, 8);
        assert.equal(r, 2);
        assert.equal(h, this.height - 1);
        this.dropdown = rule;
      },
      getValues: () => read("value"),
      getFormulas: () => read("formula"),
      getFormula: () => read("formula")[0][0],
      setFormula: (formula) => write([[formula]]),
      setValues(values) {
        write(values);
        return this;
      },
      setFontColor() {
        return this;
      },
      setFontWeight() {
        return this;
      },
      setBackground() {
        return this;
      },
    };
  }
}

function setup() {
  const tabs = [];
  const get = (name) =>
    tabs.find((s) => s.name.toLowerCase() === name.toLowerCase());
  const book = {
    getName: () => "队伍",
    getId: () => "fixed-id",
    getSpreadsheetLocale: () => "de_DE",
    getSheetByName: get,
    getSheets: () => tabs,
    insertSheet(name, index = tabs.length) {
      const sheet = new Tab(name);
      tabs.splice(index, 0, sheet);
      return sheet;
    },
  };
  const state = { held: false, answers: [deployment], prompts: 0, props: {} };
  const lock = {
    tryLock() {
      if (state.held) return false;
      state.held = true;
      state.flushed = false;
      return true;
    },
    releaseLock() {
      assert.ok(state.flushed);
      state.held = false;
    },
  };
  const ctx = vm.createContext({
    PropertiesService: {
      getUserProperties: () => ({
        getProperty: () => state.editor,
        setProperty: (_, name) => {
          state.editor = name;
        },
      }),
      getScriptProperties: () => ({
        getProperty: (k) => state.props[k],
        getProperties: () => state.props,
        setProperties: (values) => Object.assign(state.props, values),
      }),
    },
    Session: { getTemporaryActiveUserKey: () => "abcdefgh123" },
    LockService: { getScriptLock: () => lock },
    Utilities: {
      getUuid: randomUUID,
      DigestAlgorithm: { SHA_256: "sha256" },
      Charset: { UTF_8: "utf8" },
      computeDigest: (alg, data, enc) =>
        createHash(alg).update(data, enc).digest(),
      base64EncodeWebSafe: (d) => d.toString("base64url"),
    },
    SpreadsheetApp: {
      newDataValidation() {
        return {
          requireValueInList(labels, show) {
            assert.equal(show, true);
            this.labels = [...labels];
            return this;
          },
          setAllowInvalid() {
            return this;
          },
          build() {
            return this.labels;
          },
        };
      },
      DeveloperMetadataVisibility: { DOCUMENT: "DOCUMENT" },
      getActiveSpreadsheet: () => book,
      openById: (id) => {
        assert.equal(id, book.getId());
        return book;
      },
      flush() {
        state.flushed = true;
      },
      getUi: () => ({
        ButtonSet: { OK_CANCEL: "OK_CANCEL" },
        Button: { OK: "OK" },
        prompt(title, message, buttons) {
          assert.equal(state.held, false);
          assert.equal(buttons, "OK_CANCEL");
          assert.match(
            message,
            /管理部署|昵称|デプロイ|배포 관리|Manage deployments/,
          );
          state.prompts++;
          const answer = state.answers.shift();
          return {
            getSelectedButton: () => (answer == null ? "CANCEL" : "OK"),
            getResponseText: () => answer,
          };
        },
        alert(text) {
          assert.equal(state.held, false);
          state.alert = text;
        },
        showModalDialog(html) {
          assert.equal(state.held, false);
          state.html = html;
        },
      }),
    },
    HtmlService: { createHtmlOutput: (s) => s },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (s) => ({
        setMimeType(m) {
          assert.equal(m, "json");
          return s;
        },
      }),
    },
  });
  script.runInContext(ctx);
  const send = (body = {}) =>
    JSON.parse(
      ctx.doPost({
        postData: {
          contents: JSON.stringify({
            key: state.props.key,
            login: "alice",
            event: "C109",
            action: "join",
            ...body,
          }),
        },
      }),
    );
  return { ctx, state, get, send, book };
}
function demand(name) {
  return {
    version: 1,
    booths: [
      {
        id: "007",
        day: 1,
        hall: "东1",
        space: "J32a",
        name,
        progress: "queued",
        progressAt: "2026-12-12T00:00:00Z",
      },
    ],
    items: [1, 2].map((i) => ({
      id: String(i),
      boothId: "007",
      name: "新刊" + i,
      price: 500,
      quantity: 2,
    })),
  };
}

test("setup recovers an existing key and only updates the published URL after confirmation", () => {
  const { state, ctx, book } = setup();
  const key = randomUUID().replaceAll("-", "");
  state.props = { book: book.getId(), key };
  state.answers.unshift(null, deployment.replace("/exec", "/dev"));
  ctx.CMCompSetup();
  assert.equal(book.getSheets().length, 0);
  ctx.CMCompSetup();
  assert.match(state.alert, /exec/);
  assert.equal(state.props.url, undefined);
  ctx.CMCompSetup();
  assert.ok(state.html.includes(deployment + "#key=" + key));
  const next = deployment.replace("/test/", "/new-id/");
  state.answers.push(null, " " + next + " ");
  ctx.CMCompUpdateUrl();
  assert.equal(state.props.url, deployment);
  ctx.CMCompUpdateUrl();
  assert.equal(state.props.url, next);
  assert.ok(state.html.includes(next + "#key=" + key));
  ctx.CMCompSetup();
  assert.equal(state.prompts, 5);
  assert.equal(book.getSheets().length, 1);
});

test("menu publishes a stable deployment link, pins the book and reuses the existing Sheets schema", () => {
  const { send, state, ctx, get, book } = setup();
  assert.equal(send().code, "SETUP");
  ctx.CMCompSetup();
  const key = state.props.key;
  assert.match(key, /^[a-f0-9]{32}$/);
  assert.equal(state.props.url, deployment);
  ctx.CMCompSetup();
  assert.equal(state.prompts, 1);
  assert.ok(state.html.includes(deployment + "#key=" + key));
  assert.equal(send({ key: "wrong" }).code, "AUTH");
  assert.equal(send({ action: "read" }).code, "SETUP");
  assert.equal(send({ login: "bad/name" }).code, "INVALID");
  assert.equal(send({ event: "C111" }).code, "INVALID");
  assert.equal(book.getSheets().length, 1);
  assert.equal(send({ book: "other" }).id, book.getId());
  assert.equal(send().members.length, 1);
  const joined = send({ login: "小明" });
  assert.equal(joined.members.length, 2);
  assert.deepEqual(
    get("CM·alice").getRange(1, 1, 1, personalHeaders.length).getValues()[0],
    personalHeaders,
  );
  const summary = get("CMComp 总表");
  assert.deepEqual(
    summary.getRange(1, 1, 1, 11).getValues()[0],
    summaryHeaders,
  );
  const sources = joined.members.map(({ login: id }) => ({
    id,
    title: "CM·" + id,
  }));
  assert.equal(
    summary.getRange(2, 1).getFormula(),
    summaryFormula(sources, ";"),
  );
  assert.equal(send({ event: "C110" }).members.length, 1);
  assert.equal(book.getSheets().length, 5);
  assert.equal(
    get("CMComp 总表 C110").getRange(2, 1).getFormula(),
    summaryFormula([{ title: "CM·C110·alice", id: "alice" }], ";"),
  );
});

test("write handles lost replies, stale revisions, formulas and lock contention; join repairs headers without replacing data", () => {
  const { send, state, ctx, get } = setup();
  ctx.CMCompSetup();
  const expected = send().members[0].sha;
  const sheet = get("CM·alice");
  const rows = encodeRows(demand("=literal"), "alice");
  const write = { action: "write", expected, rows };
  state.held = true;
  assert.equal(send(write).code, "BUSY");
  state.held = false;
  const result = send(write);
  assert.deepEqual(result.members[0].rows, rows);
  const writes = sheet.writes;
  assert.deepEqual(send(write), result);
  assert.equal(sheet.writes, writes);
  assert.equal(send({ ...write, rows: [] }).code, "CONFLICT");
  assert.equal(
    send({ ...write, rows: encodeRows(demand("a"), "bob") }).code,
    "INVALID",
  );
  assert.equal(state.held, false);
  sheet.getRange(1, 1).setValues([["bad"]]);
  sheet.getRange(2, 5).setValues([["修订"]]);
  const after = send().members[0];
  assert.equal(after.rows[0][4], "修订");
  assert.equal(sheet.getRange(1, 1).getValues()[0][0], "天数");
  assert.equal(send(write).code, "CONFLICT");
  sheet.getRange(2, 5).setFormula("=1");
  const sha = send({ action: "read" }).members[0].sha;
  assert.equal(send({ ...write, expected: sha }).code, "CONFLICT");
  sheet.getRange(2, 5).setValues([["修订"]]);
  assert.deepEqual(
    send({ action: "write", expected: after.sha, rows: [] }).members[0].rows,
    [],
  );
  assert.equal(state.held, false);
});

test("interrupted tab creation can resume, but an unrelated occupied tab remains intact", () => {
  const { send, book, ctx } = setup();
  ctx.CMCompSetup();
  const sheet = book.insertSheet("CM·alice");
  sheet.getRange(1, 1).setValues([["existing"]]);
  assert.equal(send().code, "SETUP");
  assert.equal(sheet.getRange(1, 1).getValues()[0][0], "existing");
  sheet.getRange(1, 1).setValues([[""]]);
  assert.equal(send().ok, true);
  assert.equal(sheet.metadata.length, 1);
});

test("real GAS client talks to the VM backend for two members and an isolated event", async (t) => {
  const { ctx, state } = setup();
  ctx.CMCompSetup();
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, deployment);
    return new Response(ctx.doPost({ postData: { contents: init.body } }));
  });
  const join = (id, event = "C109") =>
    gasSession({ url: deployment, key: state.props.key, id, event });
  const a = await join("alice"),
    b = await join("bob");
  await a.client.write(demand("西瓜"), a.records[0].sha);
  const both = await b.client.read();
  assert.equal(both[0].table.items.length, 2);
  assert.equal(both[0].table.booths[0].progress, "queued");
  assert.equal(both[0].table.booths[0].id, "007");
  await b.client.write(demand("苹果"), both[1].sha);
  assert.deepEqual(
    (await a.client.read()).map((m) => m.table.booths[0].name),
    ["西瓜", "苹果"],
  );
  assert.deepEqual((await join("alice", "C110")).records[0].table.items, []);
});

test("direct Sheets edits stamp the actual alias, keep notes, reject stale writes and isolate progress from quantity edits", () => {
  const { state, ctx, get, send } = setup();
  ctx.CMCompSetup();
  const sha = send().members[0].sha;
  const rows = encodeRows(demand("Demo"), "alice");
  const result = send({ action: "write", expected: sha, rows });
  const sheet = get("CM·alice");
  const edit = (i, j, v) => {
    const range = sheet.getRange(i, j, v.length, v[0].length);
    range.setValues(v);
    ctx.onEdit({ range });
  };
  edit(2, 7, [[4]]);
  assert.equal(sheet.getRange(2, 19).getValues()[0][0], rows[0][18]);
  edit(2, 8, [["已购买"], ["在排"]]);
  const first = send({ action: "read" }).members[0];
  assert.match(first.rows[0][25], /^表格用户-abcdefgh$/);
  assert.ok(Date.parse(first.rows[0][18]));
  state.answers.push("EditorB");
  ctx.CMCompEditor();
  edit(3, 18, [["临时排队"]]);
  const second = send({ action: "read" }).members[0];
  assert.equal(second.rows[1][25], "EditorB");
  assert.ok(Date.parse(second.rows[1][18]) > Date.parse(first.rows[1][18]));
  assert.equal(
    send({ action: "write", expected: result.members[0].sha, rows }).code,
    "CONFLICT",
  );
  const joined = send({ login: "bob" });
  edit(2, 8, [["其他"]]);
  assert.equal(
    send({
      action: "write",
      login: "bob",
      expected: joined.members[1].sha,
      rows: encodeRows(demand("Demo"), "bob"),
      progressVersions: { alice: second.sha },
    }).code,
    "CONFLICT",
  );
});

test("menus follow each editor but shared headers retain the captain's language", () => {
  for (const [locale, label, day, actor, total] of [
    ["zh_CN", "初始化并查看连接信息", "天数", "进度修改人", "合计数量"],
    ["zh-Hant", "初始化並查看連線資訊", "天數", "進度修改人", "總數量"],
    ["ko_KR", "초기 설정 및 연결 정보 보기", "참가일", "상태 변경자", "총수량"],
    ["ja_JP", "初期設定と接続情報", "日程", "進捗更新者", "合計数量"],
    [
      "en",
      "Set up and view connection",
      "Day",
      "Status updated by",
      "Total quantity",
    ],
  ]) {
    const { ctx, get, send } = setup();
    const menu = {};
    const ui = ctx.SpreadsheetApp.getUi();
    ctx.SpreadsheetApp.getUi = () => ({
      ...ui,
      createMenu: () => ({
        addItem(title, handler) {
          menu[handler] = title;
          return this;
        },
        addToUi() {},
      }),
    });
    ctx.Session.getActiveUserLocale = () => locale;
    ctx.onOpen();
    assert.equal(menu.CMCompSetup, label);
    ctx.CMCompSetup();
    ctx.Session.getActiveUserLocale = () => (locale === "en" ? "ja" : "en");
    ctx.onOpen();
    assert.notEqual(menu.CMCompSetup, label);
    assert.ok(send().ok);
    ctx.CMCompRefresh();
    const member = get("CM·alice").getRange(1, 1, 1, 26).getValues()[0];
    assert.equal(member[0], day);
    assert.equal(member[25], actor);
    assert.equal(
      get("CMComp 总表").getRange(1, 7, 1, 1).getValues()[0][0],
      total,
    );
  }
});

test("localized dropdowns and summary follow headers while API revisions stay canonical", () => {
  for (const [locale, language, labels] of [
    ["zh_CN", "zh", ["未购买", "在排", "已购买", "其他"]],
    ["zh_TW", "tw", ["未購買", "在排", "已購買", "其他"]],
    ["ko-KR", "ko", ["미구매", "대기 중", "구매 완료", "기타"]],
    ["ja", "ja", ["未購入", "並び中", "購入済み", "その他"]],
    ["en_US", "en", ["Pending", "In line", "Purchased", "Other"]],
  ]) {
    const { ctx, state, get, send } = setup();
    ctx.Session.getActiveUserLocale = () => locale;
    ctx.CMCompSetup();
    ctx.Session.getActiveUserLocale = () => "zh_CN";
    const expected = send().members[0].sha;
    const rows = encodeRows(demand("Demo"), "alice");
    const write = { action: "write", expected, rows };
    const result = send(write);
    const member = get("CM·alice");
    const phase = member.getRange(2, 8);
    assert.deepEqual(member.dropdown, labels);
    assert.equal(phase.getValues()[0][0], labels[1]);
    assert.deepEqual(result.members[0].rows, rows);
    assert.deepEqual(send(write), result);
    const formula = get("CMComp 总表").getRange(2, 1);
    assert.equal(
      formula.getFormula(),
      summaryFormula([{ id: "alice", title: "CM·alice" }], ";", language),
    );
    phase.setValues([["在排"]]);
    formula.setFormula("=OLD()");
    assert.equal(send().members[0].sha, result.members[0].sha);
    assert.equal(phase.getValues()[0][0], labels[1]);
    state.editor = "Editor";
    for (const [input, canonical, index] of [
      [labels[2], "已购买", 2],
      ["その他", "其他", 3],
      ["Pending", "未购买", 0],
    ]) {
      phase.setValues([[input]]);
      ctx.onEdit({ range: phase });
      const after = send({ action: "read" }).members[0].rows[0];
      assert.equal(after[7], canonical);
      assert.equal(phase.getValues()[0][0], labels[index]);
      assert.equal(after[25], "Editor");
      assert.ok(Date.parse(after[18]));
      assert.equal(
        send({ ...write, expected: result.members[0].sha }).code,
        "CONFLICT",
      );
    }
    phase.setFormula('="已购买"');
    ctx.CMCompRefresh();
    assert.equal(phase.getFormula(), '="已购买"');
  }
});

test("GAS rejects malformed rows before changing a member tab, and reads respect the script lock", () => {
  const { send, state, ctx, get } = setup();
  ctx.CMCompSetup();
  const expected = send().members[0].sha;
  assert.equal(send({ login: "ALICE" }).code, "INVALID");
  state.held = true;
  assert.equal(send({ action: "read" }).code, "BUSY");
  state.held = false;
  for (const [col, value] of [
    [4, " "],
    [3, " "],
    [5, -1],
    [6, 1.5],
    [19, 0],
    [21, 9999],
  ]) {
    const rows = encodeRows(demand("book"), "alice");
    rows[0][col] = value;
    assert.equal(send({ action: "write", expected, rows }).code, "INVALID");
  }
  assert.equal(send({ action: "read" }).members[0].sha, expected);
  const sheet = get("CM·alice");
  sheet.getRange(2, 5).setFormula('=""');
  assert.equal(
    send({
      action: "write",
      expected,
      rows: encodeRows(demand("book"), "alice"),
    }).code,
    "CONFLICT",
  );
});

test("editing only R3 inherits the booth phase and survives a read/write cycle", () => {
  const { ctx, get, send } = setup();
  ctx.CMCompSetup();
  const rows = encodeRows(demand("Demo"), "alice");
  rows[0][18] = "2099-01-01T00:00:00.000Z";
  assert.equal(rows[1][7], "");
  assert.ok(
    send({ action: "write", expected: send().members[0].sha, rows }).ok,
  );
  for (const note of ["临时排队", ""]) {
    const range = get("CM·alice").getRange(3, 18);
    range.setValues([[note]]);
    ctx.onEdit({ range });
    const member = send({ action: "read" }).members[0];
    const table = decodeRows(member.rows, "alice");
    const booth = table.booths[0];
    assert.equal(booth.progress, "queued");
    assert.equal(booth.progressNote, note);
    assert.match(booth.progressBy, /^表格用户-/);
    assert.ok(Date.parse(booth.progressAt) > Date.parse(rows[0][18]));
    const written = send({
      action: "write",
      expected: member.sha,
      rows: encodeRows(table, "alice"),
    });
    assert.equal(written.members[0].rows[0][17], note);
  }
});

import "fake-indexeddb/auto";
import { storage, newAction } from "../src/teamBoard.js";
import { sheetQueue } from "../src/sheetQueue.js";
for (const mode of ["reorder", "quantity", "unchanged"])
  test("offline Sheets replay " + mode, async (t) => {
    const { ctx, state, get, send } = setup();
    ctx.CMCompSetup();
    const sha = send().members[0].sha;
    const rows = encodeRows(demand("Demo"), "alice");
    if (mode === "reorder") for (const r of rows) r[15] = "";
    assert.equal(send({ action: "write", expected: sha, rows }).ok, true);
    let offline = false;
    t.mock.method(globalThis, "fetch", async (url, init) => {
      if (offline) return new Response("", { status: 502 });
      return new Response(ctx.doPost({ postData: { contents: init.body } }));
    });
    const join = () =>
      gasSession({ url: deployment, key: state.props.key, id: "alice" });
    const initial = await join(),
      store = storage(["repro", mode]);
    let msg;
    const queue = (initial) =>
      sheetQueue({
        initial,
        store,
        active: () => true,
        receive: () => {},
        report: (m) => (msg = m),
        pending: () => {},
      });
    const q = queue(initial),
      target = initial.team.items[0];
    offline = true;
    await q.send(
      newAction(
        "items/" + target.id,
        mode === "quantity" ? "PATCH" : "DELETE",
        mode === "quantity" ? { quantity: 3 } : {},
      ),
    );
    await q.resume();
    assert.equal((await store.list()).length, 1);
    const sheet = get("CM·alice");
    if (mode === "reorder") {
      const range = sheet.getRange(2, 1, 2, 26);
      range.setValues(range.getValues().reverse());
    }
    if (mode === "quantity") sheet.getRange(2, 7).setValues([[8]]);
    offline = false;
    const next = await join();
    await queue(next).resume();
    const after = (await join()).team.items.map((i) => [i.name, i.quantity]);

    if (mode === "unchanged") assert.equal(after.length, 1);
    else {
      assert.equal(after.length, 2);
      assert.match(msg, /变更/);
      const conflicts = await store.list(true);
      assert.equal(conflicts.length, 1);
      assert.equal(conflicts[0].original.name, target.name);
      await queue(next).dismiss(conflicts[0].id);
      assert.equal((await store.list(true)).length, 0);
    }
    if (mode === "quantity") assert.equal(after[0][1], 8);
    else assert.ok(after.some(([name]) => name === "新刊2"));
  });

test("103 quantity writes exclude progress and notes even if edited during setValues", () => {
  const { ctx, get, send } = setup();
  ctx.CMCompSetup();
  const rows = encodeRows(demand("Demo"), "alice");
  const expected = send({
    action: "write",
    expected: send().members[0].sha,
    rows,
  }).members[0].sha;
  const sheet = get("CM·alice");
  const range = sheet.getRange.bind(sheet);
  const writes = [];
  sheet.getRange = (...args) => {
    const r = range(...args);
    const write = r.setValues;
    r.setValues = (values) => {
      writes.push(args);
      range(2, 8).setValues([["已购买"]]);
      range(2, 14).setValues([["摊位备注"]]);
      range(2, 18).setValues([["进度备注"]]);
      return write.call(r, values);
    };
    return r;
  };
  rows[0][6]++;
  const result = send({ action: "write", expected, rows }).members[0];
  assert.deepEqual(writes, [[2, 7, 1, 1]]);
  assert.equal(result.rows[0][6], 3);
  assert.equal(result.rows[0][7], "已购买");
  assert.equal(result.rows[0][13], "摊位备注");
  assert.equal(result.rows[0][17], "进度备注");
});

test("103 preflight detects an intervening manual edit before deleting rows", () => {
  const { ctx, get, send } = setup();
  ctx.CMCompSetup();
  const rows = encodeRows(demand("Demo"), "alice");
  const expected = send({
    action: "write",
    expected: send().members[0].sha,
    rows,
  }).members[0].sha;
  const sheet = get("CM·alice");
  const flush = ctx.SpreadsheetApp.flush;
  ctx.SpreadsheetApp.flush = () => {
    ctx.SpreadsheetApp.flush = flush;
    sheet.getRange(2, 18).setValues([["现场修改"]]);
    flush();
  };
  assert.equal(send({ action: "write", expected, rows: [] }).code, "CONFLICT");
  assert.equal(sheet.getRange(2, 18).getValues()[0][0], "现场修改");
  assert.equal(sheet.getRange(3, 16).getValues()[0][0], "2");
});

test("103 onEdit follows the booth and product IDs across a locked reorder", () => {
  const { ctx, get, send } = setup();
  ctx.CMCompSetup();
  const rows = encodeRows(demand("Demo"), "alice");
  assert.ok(
    send({ action: "write", expected: send().members[0].sha, rows }).ok,
  );
  const sheet = get("CM·alice");
  const range = sheet.getRange(2, 18);
  range.setValues([["'=现场备注"]]);
  const lock = ctx.LockService.getScriptLock();
  const acquire = lock.tryLock;
  lock.tryLock = () => {
    lock.tryLock = acquire;
    sheet.getRange(2, 1, 2, 26).setValues(rows.slice().reverse());
    return acquire();
  };
  ctx.onEdit({ range });
  const after = send({ action: "read" }).members[0].rows;
  assert.equal(after[0][17], "");
  assert.equal(after[0][25], "");
  assert.equal(after[1][15], "1");
  assert.equal(after[1][17], "=现场备注");
  assert.match(after[1][25], /^表格用户-/);
});

test("102 damaged existing sheet cannot be erased even with the current SHA", () => {
  const { ctx, get, send } = setup();
  ctx.CMCompSetup();
  const rows = encodeRows(demand("Demo"), "alice");
  assert.ok(
    send({ action: "write", expected: send().members[0].sha, rows }).ok,
  );
  const sheet = get("CM·alice");
  sheet.getRange(2, 5).setValues([[""]]);
  const expected = send({ action: "read" }).members[0].sha;
  assert.equal(send({ action: "write", expected, rows: [] }).code, "CONFLICT");
  assert.equal(sheet.getRange(2, 16).getValues()[0][0], "1");
  sheet
    .getRange(2, 1, 2, 26)
    .setValues(
      encodeRows({ ...demand("Demo"), items: [] }, "alice").concat([
        Array(26).fill(""),
      ]),
    );
  assert.ok(
    send({
      action: "write",
      expected: send({ action: "read" }).members[0].sha,
      rows: [],
    }).ok,
  );
});

test("103 manual note survives a simultaneous scripted progress update", () => {
  const { ctx, get, send } = setup();
  ctx.CMCompSetup();
  const rows = encodeRows(demand("Demo"), "alice");
  assert.ok(send({ action: "write", expected: send().members[0].sha, rows }).ok);
  const sheet = get("CM·alice");
  const range = sheet.getRange(2, 18);
  range.setValues([["现场备注"]]);
  const lock = ctx.LockService.getScriptLock();
  const acquire = lock.tryLock;
  lock.tryLock = () => {
    lock.tryLock = acquire;
    sheet.getRange(2, 8).setValues([["已购买"]]);
    sheet.getRange(2, 18, 1, 2).setValues([["脚本备注", "2099-01-01T00:00:00Z"]]);
    return acquire();
  };
  ctx.onEdit({ range });
  const after = send({ action: "read" }).members[0].rows;
  assert.equal(after[0][7], "已购买");
  assert.equal(after[0][17], "现场备注");
  assert.ok(Date.parse(after[0][18]) > Date.parse("2099-01-01T00:00:00Z"));
});
