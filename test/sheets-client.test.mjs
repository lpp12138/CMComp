import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeRows,
  encodeRows,
  sheetKey,
  sheetsSession,
} from "../src/sheets.js";
import { summaryTitle, macroScript } from "../src/sheetsMacro.js";

const url =
  "https://docs.google.com/spreadsheets/u/0/d/test-123_abc/edit?usp=sharing#gid=0";
const auth = {
  isConfirmedMember: () => true,
  locale: "zh-CN",
  mode: "initialize",
  url,
  id: "Alice",
  token: "test-token",
};
const manual = [1, "东1", "A-01a", "社团甲"];
const data = decodeRows(
  [
    [...manual, "新刊", 600, 2, "已认领"],
    [...manual, "套装", 1200, 1, "待购"],
    [2, "南", "121", "企业乙"],
  ],
  "Alice",
);

// Stateful fake of the parts of Sheets and bound Apps Script used by the client.
// Metadata GETs never return cell data. Empty ranges omit the values property.
function google(
  t,
  { denyScript = false, expired = false, collide = false } = {},
) {
  const doc = {
    properties: { title: "冬展", locale: "ja_JP" },
    sheets: [{ properties: { sheetId: 0, title: "计划" } }],
    developerMetadata: [],
  };
  const rows = new Map([["计划", [["午饭"]]]]);
  const headers = new Map(),
    batches = [];
  const scripts = [],
    writes = [];
  const page = (id) => doc.sheets.find((s) => s.properties.sheetId === id);
  let formula = "";
  function apply(r) {
    if (r.addSheet) {
      const properties = r.addSheet.properties;
      assert.ok(!page(properties.sheetId) && !rows.has(properties.title));
      doc.sheets.push({ properties, developerMetadata: [] });
      rows.set(properties.title, []);
    }
    if (r.createDeveloperMetadata) {
      const m = r.createDeveloperMetadata.developerMetadata;
      const owner = m.location.spreadsheet ? doc : page(m.location.sheetId);
      owner.developerMetadata.push(m);
    }
    if (r.appendDimension) {
      const { dimension, sheetId, length } = r.appendDimension;
      page(sheetId).properties.gridProperties[
        dimension === "ROWS" ? "rowCount" : "columnCount"
      ] += length;
    }
    const update = r.updateCells;
    if (!update) return;
    const title = page((update.start || update.range).sheetId).properties.title;
    assert.notEqual(title, "计划");
    if (update.start?.rowIndex === 0) {
      headers.set(
        title,
        update.rows[0].values.map((v) => v.userEnteredValue.stringValue),
      );
      return;
    }
    if (title.startsWith(summaryTitle)) {
      formula = update.rows[0].values[0].userEnteredValue.formulaValue;
      return;
    }
    const range = update.range;
    assert.equal(range.startRowIndex, 1);
    assert.equal(range.startColumnIndex, 0);
    assert.equal(range.endColumnIndex, 26);
    assert.ok(
      range.endRowIndex >=
        1 + Math.max(rows.get(title).length, update.rows.length),
    );
    writes.push(title);
    rows.set(
      title,
      update.rows.map((row) => {
        const values = row.values.map(
          ({ userEnteredValue: v }) => v?.stringValue ?? v?.numberValue ?? "",
        );
        while (values.at(-1) === "") values.pop();
        return values;
      }),
    );
  }
  t.mock.method(globalThis, "fetch", async (endpoint, opts) => {
    const { origin, pathname, searchParams } = new URL(endpoint);
    const op = opts.method + " " + pathname;
    const body = opts.body && JSON.parse(opts.body);
    assert.equal(opts.headers.Authorization, "Bearer test-token");
    if (expired) return Response.json({ error: {} }, { status: 401 });
    if (origin === "https://script.googleapis.com") {
      scripts.push({ op, body });
      if (denyScript)
        return Response.json(
          { error: { message: "Apps Script API disabled" } },
          { status: 403 },
        );
      return Response.json({ scriptId: "new-macro" });
    }
    assert.equal(origin, "https://sheets.googleapis.com");
    switch (op) {
      case "GET /v4/spreadsheets/test-123_abc":
        assert.match(searchParams.get("fields"), /developerMetadata/);
        return Response.json(doc);
      case "POST /v4/spreadsheets/test-123_abc:batchUpdate":
        if (collide) {
          collide = false;
          doc.sheets.push({ properties: { sheetId: 1, title: "临时页" } });
          return Response.json(
            { error: { message: "already exists" } },
            { status: 400 },
          );
        }
        batches.push(body.requests);
        body.requests.forEach(apply);
        return Response.json({});
      case "GET /v4/spreadsheets/test-123_abc/values:batchGet": {
        const raw = searchParams.get("valueRenderOption") === "FORMULA";
        const valueRanges = searchParams.getAll("ranges").map((range) => {
          if (range.includes("!A1:")) {
            assert.equal(raw, true);
            const title = range.split("'")[1];
            return {
              range,
              values: [
                headers.get(title),
                ...(title.startsWith(summaryTitle) ? [[formula]] : []),
              ],
            };
          }
          const [, name] = range.match(/^'(CM·[^']+)'!A2:[QRSWYZ]$/);
          const values = rows.get(name);
          if (!values.length) return { range };
          return {
            range,
            values: raw
              ? values
              : values.map((row) =>
                  row.map((cell) => (cell === "=1+1" ? 2 : cell)),
                ),
          };
        });
        return Response.json({ valueRanges });
      }
      default:
        assert.fail(op);
    }
  });
  return {
    doc,
    rows,
    scripts,
    writes,
    headers,
    batches,
    formula: () => formula,
    clearFormula: () => {
      formula = "";
    },
  };
}

test("空摊位可保留，缺少物品名的商品行须修复后才能覆盖个人页", async (t) => {
  const g = google(t);
  const { client, records } = await sheetsSession(auth);
  const empty = decodeRows([manual], "Alice");
  await client.write(empty, records[0].sha);
  const [booth] = g.rows.get("CM·Alice");
  assert.equal(decodeRows([booth], "Alice").items.length, 0);
  const error = /Alice.*第 3 行请填写物品名/;
  for (const [column, value] of [
    [5, 0],
    [6, 1],
    [15, "id"],
    [19, 1],
    [20, "特典"],
    [21, 0],
  ]) {
    const damaged = [...booth];
    damaged[4] = "  ";
    damaged[column] = value;
    assert.throws(() => decodeRows([booth, damaged], "Alice"), error);
  }
  const rows = encodeRows(data, "Alice");
  rows[1][4] = "";
  g.rows.set("CM·Alice", structuredClone(rows));
  const previous = client.rows()[0].sha;
  await assert.rejects(client.read(), error);
  await assert.rejects(client.write(empty, previous), error);
  await assert.rejects(client.write(empty, JSON.stringify(rows)), error);
  assert.deepEqual(g.writes, ["CM·Alice"]);
  assert.deepEqual(g.rows.get("CM·Alice"), rows);
  g.rows.get("CM·Alice")[1][4] = "套装";
  const [fixed] = await client.read();
  assert.equal(fixed.table.items.length, 2);
  await client.write(fixed.table, fixed.sha);
  assert.deepEqual(g.writes, ["CM·Alice", "CM·Alice"]);
});

test("识别带账号和锚点的共享链接，拒绝其他文档", () => {
  assert.equal(sheetKey(url), "test-123_abc");
  assert.throws(
    () => sheetKey("https://docs.google.com/document/d/doc/edit"),
    /共享链接/,
  );
});
test("A:Z 多物品、仅标记的摊位和链接往返，手填空行与状态别名", () => {
  const table = structuredClone(data);
  Object.assign(table.booths[0], {
    sourceId: "circle-0123",
    progress: "other",
    progressNote: "只收现金",
    progressAt: "2026-12-15T03:00:00.000Z",
    note: "早上",
    socialUrl: "https://x.com/demo",
    circleUrl: "https://circle.ms/",
    menuUrl: "https://x.com/demo/status/123",
    imageUrl: "https://example.com/image.png",
    thumbnailUrl: "https://example.com/a.png",
    secondThumbnailUrl: "https://example.com/b.png",
  });
  const rows = encodeRows(table, "Alice");
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.length === 26 && r[8] === "Alice"));
  assert.deepEqual(
    rows.map((r) => r[7]),
    ["其他", "", "未购买"],
  );
  assert.deepEqual(
    rows.map((r) => r[17]),
    ["只收现金", "", ""],
  );
  assert.deepEqual(decodeRows(rows, "Alice"), table);
  const { items, booths } = decodeRows(
    [
      [],
      manual,
      [...manual, " 卡片 "],
      [...manual, "旧刊", "300", "3", "完售"],
      [...manual, "贴纸", 0, 2, "待认领"],
    ],
    "猫",
  );
  assert.equal(booths.length, 1);
  assert.ok(items.every((i) => !("status" in i)));
  assert.equal(booths[0].progress, "other");
  assert.equal(booths[0].progressNote, "完售：旧刊");
  assert.equal(booths[0].progressBy, "猫");
  assert.deepEqual(
    items.map((i) => [i.name, i.price, i.quantity]),
    [
      ["卡片", 0, 1],
      ["旧刊", 300, 3],
      ["贴纸", 0, 2],
    ],
  );
  assert.throws(
    () => decodeRows([[], [...manual, "贴纸", 50, -1]], "猫"),
    /CM·猫 第 3 行/,
  );
  assert.throws(() => decodeRows([rows[0], rows[0]], "Alice"), /物品编号重复/);
});
test("初始化绑定原生宏，再次连接沿用已有分页和宏", async (t) => {
  const g = google(t);
  const opts = { ...auth, native: true };
  const first = await sheetsSession(opts);
  assert.equal(first.installed, true);
  assert.equal(first.warning, "");
  assert.equal(first.branch, "CM·Alice");
  assert.equal(first.team.id, "sheets:test-123_abc");
  assert.deepEqual(first.team.items, []);
  assert.equal(g.scripts[0].op, "POST /v1/projects");
  assert.equal(g.scripts[0].body.parentId, "test-123_abc");
  assert.equal(g.scripts[1].op, "PUT /v1/projects/new-macro/content");
  const { files } = g.scripts[1].body;
  assert.equal(files.find((f) => f.type === "SERVER_JS").source, macroScript);
  assert.equal(
    JSON.parse(files.find((f) => f.type === "JSON").source).sheets.macros[0]
      .functionName,
    "CMCompRefresh",
  );
  assert.ok(
    g.doc.developerMetadata.some((m) => m.metadataKey === "cmcomp-macro"),
  );
  const again = await sheetsSession(opts);
  assert.equal(again.installed, true);
  assert.equal(g.scripts.length, 2);
  assert.equal(g.doc.sheets.length, 3);
  assert.match(g.formula(), /'CM·Alice'!A2:H/);
});
test("拉取两人的同名物品，只发布自己的分页，缩短清单时清除旧行", async (t) => {
  const g = google(t);
  const alice = await sheetsSession(auth);
  await alice.client.write(data, alice.records[0].sha);
  const bob = await sheetsSession({ ...auth, id: "Bob" });
  const mine = bob.records.find((r) => r.login === "Bob");
  await bob.client.write(data, mine.sha);
  const all = await sheetsSession(auth);
  assert.deepEqual(
    new Set(all.team.items.map((i) => i.requesterId)),
    new Set(["Alice", "Bob"]),
  );
  assert.equal(new Set(all.team.items.map((i) => i.id)).size, 4);
  assert.match(g.formula(), /'CM·Bob'!A2:H/);
  assert.match(g.formula(), /'CM·Alice'!A2:H/);
  const saved = structuredClone(g.rows.get("CM·Bob"));
  await all.client.write(
    { version: 1, booths: [], items: [] },
    all.records.find((r) => r.login === "Alice").sha,
  );
  assert.deepEqual(g.rows.get("CM·Alice"), []);
  assert.deepEqual(g.rows.get("CM·Bob"), saved);
  assert.deepEqual(g.rows.get("计划"), [["午饭"]]);
  assert.deepEqual(g.writes, ["CM·Alice", "CM·Bob", "CM·Alice"]);
  assert.equal(g.scripts.length, 0);
  assert.equal(
    all.client.rows().find((r) => r.login === "Alice").table.items.length,
    0,
  );
});
test("拉取后人工修改、包含公式或分页移除时不覆盖修改", async (t) => {
  const g = google(t);
  const { client, records } = await sheetsSession(auth);
  g.rows.set("CM·Alice", [[...manual, "新刊", 600, 2]]);
  await assert.rejects(client.write(data, records[0].sha), /已变更/);
  const [latest] = await client.read();
  g.rows.get("CM·Alice")[0][6] = "=1+1";
  await assert.rejects(client.write(data, latest.sha), /公式/);
  g.doc.sheets = g.doc.sheets.filter((s) => s.properties.title !== "CM·Alice");
  await assert.rejects(client.write(data, latest.sha), /移除/);
  assert.deepEqual(g.writes, []);
});
test("原生宏无权限仍使用公式，不写入安装成功标记", async (t) => {
  const g = google(t, { denyScript: true });
  const session = await sheetsSession({ ...auth, native: true });
  assert.ok(!session.installed);
  assert.match(session.warning, /Apps Script API disabled/);
  assert.match(g.formula(), /'CM·Alice'!A2:H/);
  assert.equal(g.doc.developerMetadata.length, 0);
});
test("授权失效提示重新连接", async (t) => {
  google(t, { expired: true });
  await assert.rejects(sheetsSession(auth), /授权已过期/);
});

test("多人同时初始化遇到分页 ID 冲突时重新读取", async (t) => {
  const fake = google(t, { collide: true });
  const session = await sheetsSession(auth);
  assert.equal(session.records.length, 1);
  assert.equal(
    fake.doc.sheets.find((s) => s.properties.sheetId === 1).properties.title,
    "临时页",
  );
});

test("旧版逐件状态转摊位进度，手填只改一行，进度按分页归属", () => {
  for (const [states, progress, note = ""] of [
    [["已认领", "待购"], "queued"],
    [["已购", "bought"], "bought"],
    [["已购", "待购"], "pending"],
    [["claimed", "soldout", "缺货"], "other", "完售：书1、书2"],
    [["在排", "", ""], "queued"],
    [["", "已购买", ""], "bought"],
    [["未购买", "已认领"], "pending"],
  ]) {
    const rows = states.map((s, n) => [
      ...manual,
      "书" + n,
      100,
      1,
      s,
      "别的成员",
    ]);
    const table = decodeRows(rows, "Alice");
    const [booth] = table.booths;
    assert.equal(booth.progress, progress);
    assert.equal(booth.progressNote, note);
    assert.equal(booth.progressBy, "Alice");
    assert.deepEqual(decodeRows(encodeRows(table, "Alice"), "Alice"), table);
  }
  const empty = decodeRows([[...manual, "", "", "", "在排"]], "Alice");
  assert.equal(empty.booths[0].progress, "queued");
  assert.equal(empty.items.length, 0);
  assert.throws(
    () => decodeRows([[...manual, "", "", "", "不明"]], "Alice"),
    /摊位进度/,
  );
});

test("旧版个人页 17 列按原范围读取，本人再连接时扩容并保留旧数据", async (t) => {
  const g = google(t);
  await sheetsSession(auth);
  const alice = g.doc.sheets.find((s) => s.properties.title === "CM·Alice");
  alice.properties.gridProperties.columnCount = 17;
  const original = [[...manual, "旧刊", 600, 1, "缺货"]];
  g.rows.set("CM·Alice", original);
  const bob = await sheetsSession({ ...auth, id: "Bob" });
  assert.equal(alice.properties.gridProperties.columnCount, 17);
  assert.equal(
    bob.records.find((r) => r.login === "Alice").table.booths[0].progressNote,
    "完售：旧刊",
  );
  assert.ok(!g.formula().includes("'CM·Alice'!R2:R"));
  const session = await sheetsSession(auth);
  assert.equal(alice.properties.gridProperties.columnCount, 26);
  assert.deepEqual(g.rows.get("CM·Alice"), original);
  const mine = session.records.find((r) => r.login === "Alice");
  await session.client.write(mine.table, mine.sha);
  assert.equal(g.rows.get("CM·Alice")[0][7], "其他");
  assert.equal(g.rows.get("CM·Alice")[0][17], "完售：旧刊");
});

test("同一共享表格可以独立维护两届及整摊备注、限购、部分购买、社交主页", async (t) => {
  const g = google(t);
  const a = await sheetsSession(auth);
  const table = structuredClone(data);
  table.booths[0].socialUrls = [
    "https://x.com/ExampleCompany",
    "https://www.pixiv.net/users/1",
  ];
  Object.assign(table.items[0], { limit: 3, bundle: "附海报", purchased: 0 });
  table.updates = [
    {
      name: "社团甲",
      day: 1,
      hall: "东1",
      space: "A-01a",
      progress: "other",
      progressNote: "13 点再来",
      progressBy: "Alice",
      progressAt: "2026-12-15T08:00:00.000Z",
    },
  ];
  await a.client.write(table, a.records[0].sha);
  assert.deepEqual(a.client.rows()[0].table, table);
  const next = await sheetsSession({ ...auth, event: "C110" });
  assert.equal(next.team.event, "C110");
  assert.equal(next.team.booths.length, 0);
  assert.notEqual(a.team.id, next.team.id);
  assert.equal(next.branch, "CM·C110·Alice");
  assert.ok(!g.formula().includes("'CM·Alice'!"));
  await next.client.write(data, next.records[0].sha);
  assert.deepEqual((await a.client.read())[0].table, table);
  assert.throws(
    () => decodeRows([[3, "南1", "A-01", "乙"]], "bob", "C110"),
    /本届日期/,
  );
});

test("同名分页须先核对摘要，初始化和安装宏均不可绕过，换页后重新确认", async (t) => {
  const g = google(t);
  const first = await sheetsSession(auth);
  const add = { url, id: "Ａlice", token: auth.token };
  const empty = await sheetsSession(add);
  assert.equal(empty.setup, "existing");
  assert.equal(empty.rowCount, 0);
  await first.client.write(data, first.records[0].sha);
  const before = g.batches.length;
  for (const mode of ["add", "install", "initialize"]) {
    const check = await sheetsSession({ ...add, native: true, mode });
    assert.equal(check.setup, "existing");
    assert.equal(check.repo, "冬展");
    assert.equal(check.branch, "CM·Alice");
    assert.equal(check.rowCount, 3);
    assert.equal(check.memberIdentity, first.memberIdentity);
    assert.equal(check.client, undefined);
  }
  assert.equal(g.batches.length, before);
  assert.equal(g.scripts.length, 0);
  const approved = {
    ...add,
    isConfirmedMember: (value) => value === empty.memberIdentity,
  };
  const session = await sheetsSession(approved);
  assert.equal(session.client.login, "Alice");
  const mine = g.doc.sheets.find((s) => s.properties.title === "CM·Alice");
  mine.properties.sheetId = 42;
  assert.equal((await sheetsSession(approved)).setup, "existing");
  await assert.rejects(
    session.client.write(data, session.records[0].sha),
    /重新连接/,
  );
  assert.equal(g.batches.length, before);
});

test("添加只读检查格式，已确认的分页直接连接，缺页和损坏公式分别提示", async (t) => {
  const g = google(t);
  const add = { ...auth, mode: "add" };
  assert.equal((await sheetsSession(add)).setup, "missing");
  assert.equal(g.batches.length, 0);
  await sheetsSession(auth);
  const existing = await sheetsSession(add);
  assert.equal(existing.branch, "CM·Alice");
  assert.equal((await sheetsSession({ ...add, id: "Bob" })).setup, "member");
  assert.equal(
    (await sheetsSession({ ...add, event: "C110" })).setup,
    "missing",
  );
  assert.equal((await sheetsSession({ ...add, native: true })).setup, "macro");
  assert.equal(g.scripts.length, 0);
  g.headers.get("CM·Alice")[2] = "改名";
  assert.equal((await sheetsSession(add)).setup, "format");
  assert.equal(g.batches.length, 1);
  await sheetsSession(auth);
  g.clearFormula();
  assert.equal((await sheetsSession(add)).setup, "format");
  assert.equal(g.batches.length, 2);
  assert.deepEqual(g.writes, []);
});

test("添加发生授权错误不会触发初始化", async (t) => {
  const g = google(t, { expired: true });
  await assert.rejects(
    sheetsSession({ url, id: "Alice", token: auth.token }),
    /授权已过期/,
  );
  assert.equal(g.batches.length, 0);
});

test("旧版 25 列表头允许其他成员读取，升级本人分页保留原值", async (t) => {
  const g = google(t);
  await sheetsSession(auth);
  await sheetsSession({ ...auth, id: "Bob" });
  const old = g.headers.get("CM·Alice");
  old.pop();
  old[18] = "应用更新时间";
  const original = encodeRows(data, "Alice").map((row) => row.slice(0, 25));
  g.rows.set("CM·Alice", original);
  const add = { ...auth, mode: "add" };
  for (const width of [25, 26]) {
    g.doc.sheets.find(
      (s) => s.properties.title === "CM·Alice",
    ).properties.gridProperties.columnCount = width;
    const other = await sheetsSession({ ...add, id: "Bob" });
    assert.equal(
      other.records.find((r) => r.login === "Alice").table.booths[0].progressBy,
      "Alice",
    );
    assert.equal((await sheetsSession(add)).setup, "format");
  }
  await sheetsSession(auth);
  assert.equal(g.headers.get("CM·Alice")[25], "进度修改人");
  assert.deepEqual(g.rows.get("CM·Alice"), original);
});

for (const [locale, label, values] of [
  ["zh-CN", "摊位进度", ["未购买", "在排", "已购买", "其他"]],
  ["zh-TW", "攤位進度", ["未購買", "在排", "已購買", "其他"]],
  ["ja", "購入状況", ["未購入", "並び中", "購入済み", "その他"]],
  ["ko", "부스 상태", ["미구매", "대기 중", "구매 완료", "기타"]],
  ["en", "Booth status", ["Pending", "In line", "Purchased", "Other"]],
]) {
  test(
    "Sheets " +
      locale +
      " 表头、个人进度和汇总跟随建表语言，跨语言读写保留语义",
    async (t) => {
      const g = google(t);
      await sheetsSession({ ...auth, locale });
      const teammate = {
        ...auth,
        id: "Bob",
        locale: locale === "ja" ? "en" : "ja",
      };
      await sheetsSession(teammate);
      const session = await sheetsSession({ ...teammate, mode: "add" });
      assert.equal(g.headers.get(summaryTitle)[8], label);
      for (const title of ["CM·Alice", "CM·Bob"])
        assert.equal(g.headers.get(title)[7], label);
      const keys = ["pending", "queued", "bought", "other"];
      for (const [i, value] of values.entries()) {
        const rows = [[...manual, "Book", 10, 1, value]];
        g.rows.set("CM·Bob", rows);
        const mine = (await session.client.read()).find(
          (r) => r.login === "Bob",
        );
        assert.equal(mine.table.booths[0].progress, keys[i]);
        await session.client.write(mine.table, mine.sha);
        assert.equal(g.rows.get("CM·Bob")[0][7], value);
        assert.ok(g.formula().includes('"' + value + '"'));
      }
      const table = {
        booths: [],
        items: [],
        updates: [
          {
            ...data.booths[0],
            progress: "bought",
            progressAt: "2026-12-15T08:00:00.000Z",
          },
        ],
      };
      await session.client.write(
        table,
        session.client.rows().find((r) => r.login === "Bob").sha,
      );
      assert.equal(g.rows.get("CM·Bob")[0][7], values[2]);
      assert.equal(
        session.client.rows().find((r) => r.login === "Bob").table.updates[0]
          .progress,
        "bought",
      );
    },
  );
}
test("两人同一摊位的套装、字面括号与已购 0 件保持独立", async (t) => {
  const g = google(t);
  const alice = await sheetsSession(auth);
  const table = decodeRows(
    [
      [...manual, "新刊", 600, 2, "已购买"],
      [...manual, "新刊", 600, 1],
      [...manual, "新刊【海报】", 600, 1],
    ],
    "Alice",
  );
  Object.assign(table.items[0], { bundle: "海报", purchased: 0 });
  table.items[1].bundle = "明信片";
  await alice.client.write(table, alice.records[0].sha);
  const bob = await sheetsSession({ ...auth, id: "Bob" });
  const their = decodeRows([[...manual, "新刊", 600, 3]], "Bob");
  their.items[0].bundle = "海报";
  await bob.client.write(their, bob.records.find((r) => r.login === "Bob").sha);
  const { team } = await sheetsSession(auth);
  assert.equal(team.booths.length, 1);
  assert.deepEqual(
    team.items.map((i) => [
      i.requesterId,
      i.name,
      i.bundle,
      i.quantity,
      i.purchased,
    ]),
    [
      ["Alice", "新刊", "海报", 2, 0],
      ["Alice", "新刊", "明信片", 1, undefined],
      ["Alice", "新刊【海报】", undefined, 1, undefined],
      ["Bob", "新刊", "海报", 3, undefined],
    ],
  );
  assert.equal(g.rows.get("CM·Alice")[0][21], 0);
  assert.equal(g.rows.get("CM·Alice")[1][21] ?? "", "");
});

test("a malformed peer remains in the version vector without blocking valid members", async () => {
  const { memberRecord } = await import("../src/sheets.js");
  const rows = [[1, "东", "A01", "Circle", "Book", 0, -1]];
  const peer = memberRecord(rows, "bob", "v2", "C110", "alice");
  assert.equal(peer.sha, "v2");
  assert.match(peer.warning, /bob.*2 行/);
  assert.deepEqual(peer.table.items, []);
  assert.throws(() => memberRecord(rows, "bob", "v2", "C110", "bob"), /2 行/);
});
