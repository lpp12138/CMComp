import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  initRequests,
  memberTitle,
  summaryTitle,
  macroScript,
  validatedSheets,
} from "../src/sheetsMacro.js";

const other = { properties: { sheetId: 0, title: "活动预算" } };
const updates = (requests) => requests.flatMap((r) => r.updateCells || []);
const formula = (requests) =>
  updates(requests).find((r) => r.start.rowIndex === 1).rows[0].values[0]
    .userEnteredValue.formulaValue;

function additions(requests) {
  return requests
    .filter((r) => r.addSheet)
    .map((r) => {
      const properties = r.addSheet.properties;
      const developerMetadata = requests
        .flatMap((r) => r.createDeveloperMetadata?.developerMetadata || [])
        .filter((m) => m.location.sheetId === properties.sheetId);
      return { properties, developerMetadata };
    });
}

test("新建总表和个人页，保留无关分页和已有的个人数据", () => {
  const initial = initRequests([other], " 小熊１ ");
  const created = additions(initial);
  assert.deepEqual(
    created.map((s) => s.properties.title),
    [summaryTitle, "CM·小熊1"],
  );
  assert.deepEqual(
    created.map((s) => s.properties.gridProperties.columnCount),
    [11, 26],
  );
  assert.deepEqual(
    created.map((s) => s.developerMetadata[0].metadataValue),
    ["summary", "member:小熊1"],
  );
  for (const s of created) {
    assert.equal(s.properties.gridProperties.frozenRowCount, 1);
    assert.equal(s.developerMetadata[0].visibility, "DOCUMENT");
  }
  const repeat = initRequests([other, ...created], "小熊1");
  assert.equal(repeat.length, 4);
  const dropdown = repeat.find((r) => r.setDataValidation).setDataValidation;
  assert.equal(dropdown.range.sheetId, created[1].properties.sheetId);
  assert.deepEqual(
    dropdown.rule.condition.values.map((v) => v.userEnteredValue),
    ["未购买", "在排", "已购买", "其他"],
  );
  assert.deepEqual(
    updates(repeat).map((r) => [
      r.start.sheetId,
      r.start.rowIndex,
      r.rows[0].values.length,
    ]),
    [
      [1, 0, 11],
      [2, 0, 26],
      [1, 1, 1],
    ],
  );
  assert.equal(formula(initial), formula(repeat));
  assert.match(formula(repeat), /'CM·小熊1'!A2:H/);
  assert.match(formula(repeat), /'CM·小熊1'!A2:A<>"","小熊1"/);
});

test("并发初始化后依据最新分页重建，扩容且不改已有成员", () => {
  const first = additions(initRequests([other], "alice"));
  const requests = initRequests([other, ...first], "bob", "de_DE", 1100);
  const second = additions(requests);
  assert.deepEqual(
    second.map((s) => s.properties.sheetId),
    [3],
  );
  assert.deepEqual(requests.find((r) => r.appendDimension).appendDimension, {
    sheetId: 1,
    dimension: "ROWS",
    length: 1099,
  });
  assert.ok(updates(requests).every((r) => r.start.sheetId !== 2));
  const fx = formula(requests);
  assert.match(fx, /VSTACK\(HSTACK\('CM·alice'!A2:H;/);
  assert.match(fx, /'CM·bob'!A2:H;/);
  assert.ok(!fx.includes(","));
  assert.match(
    fx,
    /HSTACK\(cleaned\(1\);cleaned\(2\);cleaned\(3\);cleaned\(5\);prices;statuses;cleaned\(13\)\)/,
  );
  assert.ok(fx.includes("unitPrices*counts"));
  assert.ok(fx.includes('person&" × "&SUM('));
  assert.equal(
    formula(initRequests([...first, ...second], "alice", "de_DE")),
    fx,
  );
});

test("拒绝覆盖重名分页、重复标签和改名的个人页", () => {
  assert.throws(() => memberTitle(""), /ID/);
  for (const title of [summaryTitle, "CM·alice", "CM·Alice"]) {
    assert.throws(
      () => initRequests([{ properties: { sheetId: 7, title } }], "Alice"),
      /占用/,
    );
  }
  const sheets = additions(initRequests([], "Alice"));
  assert.throws(() => initRequests(sheets, "alice"), /占用/);
  assert.throws(() => validatedSheets([...sheets, sheets[1]]), /重复/);
  sheets[1].properties.title = "CM·Bob";
  assert.throws(() => validatedSheets(sheets), /改名/);
});

test("可选 Apps Script 菜单以相同公式刷新总表，只写 A2", () => {
  const first = additions(initRequests([], "A"));
  const next = initRequests(first, "B", "zh_CN");
  const sheets = [other, ...first, ...additions(next)];
  const events = [];
  const pages = sheets.map((s) => ({
    getName: () => s.properties.title,
    getDeveloperMetadata: () =>
      (s.developerMetadata || []).map((m) => ({
        getKey: () => m.metadataKey,
        getValue: () => m.metadataValue,
      })),
    getMaxRows: () => s.properties.gridProperties.rowCount,
    getMaxColumns: () => s.properties.gridProperties.columnCount,
    insertRowsAfter: (after, n) => events.push([s.properties.title, after, n]),
    getRange: (cell) => ({
      getValue: () => "天数",
      setFormula: (fx) => events.push([s.properties.title, cell, fx]),
    }),
  }));
  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getSheets: () => pages,
      getSheetByName: (name) => pages.find((p) => p.getName() === name),
      getSpreadsheetLocale: () => "zh_CN",
    }),
    getUi: () => ({
      createMenu: (label) => ({
        addItem: (name, fn) => ({
          addToUi: () => events.push([label, name, fn]),
        }),
      }),
    }),
    flush: () => events.push("flush"),
  };
  vm.runInNewContext(macroScript + "\nonOpen();CMCompRefresh();", {
    SpreadsheetApp,
  });
  assert.deepEqual(events, [
    ["CMComp", "刷新总表", "CMCompRefresh"],
    [summaryTitle, 1000, 999],
    [summaryTitle, "A2", formula(next)],
    "flush",
  ]);
});

test("总表按个人摊位归并进度，保留备注及旧状态兼容", () => {
  const requests = initRequests([], "Alice");
  const [summary, mine] = updates(requests).map((r) =>
    r.rows[0].values.map((c) => c.userEnteredValue.stringValue),
  );
  assert.equal(mine[7], "摊位进度");
  assert.deepEqual(mine.slice(17, 19), ["进度备注", "进度更新时间"]);
  assert.equal(summary[8], "摊位进度");
  assert.match(summary[10], /备注/);
  const fx = formula(requests);
  assert.ok(fx.includes("'CM·Alice'!R2:R"));
  assert.ok(fx.includes("statuses,MAP(itemKeys"));
  assert.ok(fx.includes("完售："));
  assert.ok(fx.includes("缺货|完售|soldout"));
  assert.ok(fx.includes("未购买|在排|已购买|其他"));
  let depth = 0;
  for (const c of fx.replace(/"[^"]*"/g, "")) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    assert.ok(depth >= 0);
  }
  assert.equal(depth, 0);
});

test("套装独立参与分组，既有 19 列个人页只提供空套装，保持总表 11 列", () => {
  const tabs = additions(initRequests([], "Alice"));
  const [summary, alice] = tabs;
  alice.properties.gridProperties.columnCount = 19;
  const initial = initRequests(tabs, "Bob");
  const fx = formula(initial);
  assert.ok(!fx.includes("'CM·Alice'!U2:U"));
  assert.ok(fx.includes("'CM·Bob'!U2:U"));
  assert.ok(
    fx.includes("prices,statuses,cleaned(13)),distinctRows,UNIQUE(fields)"),
  );
  assert.ok(fx.includes("bundles,INDEX(distinctRows,0,7)"));
  assert.ok(fx.includes('IF(bundles="","","【"&bundles&"】")'));
  assert.ok(fx.includes("productNames,unitPrices,counts"));
  assert.equal(summary.properties.gridProperties.columnCount, 11);
  const upgraded = formula(
    initRequests([...tabs, ...additions(initial)], "Alice"),
  );
  for (const id of ["Alice", "Bob"])
    assert.ok(upgraded.includes("'CM·" + id + "'!U2:U"));
});
