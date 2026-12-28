import { validateTable } from "./cloudValidation.js";
import { language, tr } from "./i18n.js";
import {
  memberId,
  memberTitle,
  memberColumns,
  sheetHeaders,
  labelsByLanguage,
  headerLanguage,
  summaryHeaders,
  initRequests,
  macroScript,
  validatedSheets,
} from "./sheetsMacro.js";
import { boothKey, combined } from "./tables.js";

import { legacyProgress, legacyPurchased, progressLabels } from "./progress.js";

const phases = new Map(
  Object.values(labelsByLanguage).flatMap((labels) =>
    Object.entries(labels).map(([key, value]) => [value, key]),
  ),
);

const legacy = new Map([
  ["待购", "open"],
  ["待认领", "open"],
  ["已认领", "claimed"],
  ["已购", "bought"],
  ["缺货", "soldout"],
  ["完售", "soldout"],
  ...["open", "claimed", "bought", "soldout"].map((v) => [v, v]),
]);
const link = (v) => (/^https?:\/\//i.test(v) && URL.canParse(v) ? v : "");
export function sheetKey(url) {
  const key = url
    .trim()
    .match(
      /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)(?:[/?#]|$)/i,
    )?.[1];
  if (!key) throw Error("请粘贴 Google 表格的完整共享链接");
  return key;
}
export function encodeRows(table, login, lang = "zh") {
  const labels = labelsByLanguage[lang] || progressLabels;
  const byBooth = new Map();
  for (const item of table.items) {
    if (!byBooth.has(item.boothId)) byBooth.set(item.boothId, []);
    byBooth.get(item.boothId).push(item);
  }
  const rows = table.booths.flatMap((b) => {
    const products = byBooth.get(b.id) || [];
    const state = b.progress ? b : legacyProgress(products);
    // A booth has one progress cell, so editing it once updates every product.
    return (products.length ? products : [null]).map((i, index) =>
      [
        b.day,
        b.hall,
        b.space,
        b.name,
        i?.name,
        i?.price,
        i?.quantity,
        index ? "" : labels[state.progress],
        login,
        b.menuUrl,
        link(b.imageUrl),
        b.socialUrl,
        b.circleUrl,
        b.note,
        b.id,
        i?.id,
        b.sourceId,
        index ? "" : state.progressNote,
        index ? "" : b.progressAt,
        i?.limit,
        i?.bundle,
        i && legacyPurchased(i),
        b.socialUrls?.filter(link).join("\n"),
        link(b.thumbnailUrl),
        link(b.secondThumbnailUrl),
        index || (!b.progressAt && state.progress === "pending")
          ? ""
          : b.progressBy || login,
      ].map((v) => v ?? ""),
    );
  });
  // A progress-only row can update another member's stall while leaving their
  // purchases and formulas untouched. No item name means no demand in totals.
  for (const b of table.updates || []) {
    const row = Array(memberColumns).fill("");
    Object.assign(row, {
      0: b.day,
      1: b.hall,
      2: b.space,
      3: b.name,
      7: labels[b.progress],
      8: login,
      14: "@CMComp-progress",
      17: b.progressNote || "",
      18: b.progressAt,
      25: b.progressBy || login,
    });
    rows.push(row);
  }
  // Preserve the deployed 26-column Apps Script contract. These metadata
  // rows have neither items nor progress, so they never affect totals.
  for (const b of [
    ...table.booths.filter((v) => v.color),
    ...(table.priorities || []),
  ]) {
    // Legacy clients treat unknown rows as ordinary booths. Keep IDs distinct
    // and self-contained since those clients can clear both notes and times.
    const id = b.priorityAt
      ? `@CMComp-priority:${b.priorityOverride ?? "auto"}:${Date.parse(b.priorityAt)}:${boothKey(b)}`
      : `@CMComp-color:${b.color}:${b.id}`;
    const row = Array(memberColumns).fill("");
    Object.assign(row, {
      0: b.day,
      1: b.hall,
      2: b.space,
      3: b.name,
      8: login,
      14: id,
      16: id,
    });
    rows.push(row);
  }
  return rows;
}
// Keep invalid tabs in the revision vector but never replace a damaged personal tab.
export function memberRecord(rows, login, sha, event, self) {
  try {
    return { login, sha, table: decodeRows(rows, login, event) };
  } catch (error) {
    if (login === self) throw error;
    return {
      login,
      sha,
      warning: error.message,
      table: { version: 1, booths: [], items: [] },
    };
  }
}
export function decodeRows(rows, login, event = "C109") {
  const updates = [],
    priorities = [],
    colors = new Map();
  const booths = new Map(),
    items = [],
    seen = new Set(),
    states = new Map();
  rows.forEach((row, index) => {
    if (!row.some((v) => String(v).trim())) return;
    const [
      d,
      hall,
      space,
      name,
      itemName,
      p,
      q,
      s,
      ,
      menu,
      image,
      social,
      circle,
      note = "",
      bid,
      iid,
      sourceId,
      progressNote,
      progressAt,
      limit,
      bundle,
      purchased,
      socialUrls,
      thumbnailUrl,
      secondThumbnailUrl,
      progressBy,
    ] = row.map((v) => String(v).trim());
    const day = Number(d),
      price = Number(p || 0),
      quantity = Number(q || 1),
      status = legacy.get(s || "待购");
    const problem = (msg) => {
      throw Error(
        memberTitle(login, event) + " 第 " + (index + 2) + " 行" + msg,
      );
    };
    if (
      !Number.isInteger(day) ||
      day < 1 ||
      day > (event === "C110" ? 2 : 3) ||
      !name ||
      !space ||
      !hall
    )
      problem("请填写本届日期、馆、摊号和摊位名");
    const color = /^@CMComp-color:(\d+):(.+)$/s.exec(bid);
    const priority = /^@CMComp-priority:(auto|\d+):(\d+):.+$/s.exec(bid);
    if (
      !itemName &&
      (color ||
        priority ||
        bid === "@CMComp-color" ||
        bid === "@CMComp-priority")
    ) {
      if (iid || p || q || limit || bundle || purchased)
        problem("请填写物品名");
      const value = color?.[1] ?? priority?.[1] ?? note;
      const level = value === "auto" || value === "" ? null : +value;
      if (
        level !== null &&
        (!Number.isInteger(level) || level < 0 || level > 18)
      )
        problem("优先级应为 0–18");
      if (color || bid === "@CMComp-color")
        colors.set(color?.[2] ?? sourceId, level ?? 0);
      else {
        const time = priority ? +priority[2] : Date.parse(progressAt);
        if (!Number.isFinite(new Date(time).getTime()))
          problem("请检查共享进度和更新时间");
        priorities.push({
          day,
          hall,
          space,
          name,
          priorityOverride: level,
          priorityAt: new Date(time).toISOString(),
        });
      }
      return;
    }
    if (bid === "@CMComp-progress" && !itemName) {
      if (!phases.has(s) || !Date.parse(progressAt))
        problem("请检查共享进度和更新时间");
      updates.push({
        day,
        hall,
        space,
        name,
        progress: phases.get(s),
        progressNote: progressNote || "",
        progressAt,
        progressBy: progressBy || login,
      });
      return;
    }
    // Only an empty set of product cells denotes a booth-only row.
    // Explicit zeros are already strings here.
    if (!itemName && (iid || p || q || limit || bundle || purchased))
      problem("请填写物品名");
    const id = bid || JSON.stringify([day, hall, space, name]);
    const b = {
      id,
      day,
      hall,
      space,
      name,
      note,
      menuUrl: link(menu),
      imageUrl: link(image),
      ...(link(thumbnailUrl) ? { thumbnailUrl } : {}),
      ...(link(secondThumbnailUrl) ? { secondThumbnailUrl } : {}),
      socialUrl: link(social),
      ...(socialUrls
        ? { socialUrls: socialUrls.split(/\s+/).filter(link) }
        : {}),
      circleUrl: link(circle),
      sourceId: sourceId || undefined,
    };
    if (booths.has(id) && JSON.stringify(booths.get(id)) !== JSON.stringify(b))
      problem("同一摊位的资料不一致");
    booths.set(id, b);
    if (!states.has(id)) states.set(id, { previous: [] });
    const state = states.get(id);
    if (s && !status && !phases.has(s)) problem("请检查摊位进度");
    // A manual edit can be on any product row. Keep the winning status,
    // timestamp, editor and note together, including intentionally empty notes.
    // lastEdit ranks non-pending edits first at equal times. Its final key
    // is the tab owner, constant here, so keep the first equal-rank row.
    const next = phases.get(s);
    const time = Date.parse(progressAt) || 0;
    const previous = Date.parse(state.at) || 0;
    if (
      next &&
      (!state.progress ||
        time > previous ||
        (time === previous &&
          state.progress === "pending" &&
          next !== "pending"))
    ) {
      state.progress = next;
      state.note = progressNote;
      state.at = progressAt;
      state.by = progressBy;
    }
    if (!itemName) return;
    state.previous.push({ name: itemName, status });
    if (
      !Number.isSafeInteger(price) ||
      price < 0 ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1
    )
      problem("请检查单价和数量");
    const itemId = iid || "row-" + (index + 2);
    if (seen.has(itemId)) problem("物品编号重复");
    seen.add(itemId);
    if (limit && (!Number.isSafeInteger(+limit) || +limit < 1))
      problem("请检查限购数量");
    if (
      purchased &&
      (!Number.isSafeInteger(+purchased) ||
        +purchased < 0 ||
        +purchased > quantity)
    )
      problem("请检查已购数量");
    const count = legacyPurchased({
      status,
      quantity,
      purchased: purchased ? +purchased : undefined,
    });
    items.push({
      ...(limit ? { limit: +limit } : {}),
      ...(bundle ? { bundle } : {}),
      ...(count != null ? { purchased: count } : {}),
      id: itemId,
      boothId: id,
      name: itemName,
      quantity,
      price,
    });
  });
  for (const [id, booth] of booths) {
    if (colors.has(id)) booth.color = colors.get(id);
    const state = states.get(id);
    const { progress, progressNote } = state.progress
      ? state
      : legacyProgress(state.previous);
    Object.assign(booth, {
      progress,
      progressNote: state.note || progressNote || "",
      progressBy: state.by || login,
      progressAt: state.at || "",
    });
  }
  return {
    version: 1,
    booths: [...booths.values()],
    items,
    ...(updates.length ? { updates } : {}),
    ...(priorities.length ? { priorities } : {}),
  };
}

const macroKey = "cmcomp-macro";
async function installMacro(call, key, batch) {
  const projects = "https://script.googleapis.com/v1/projects";
  const { scriptId } = await call(projects, { parentId: key, title: "CMComp" });
  const manifest = {
    timeZone: "Asia/Tokyo",
    runtimeVersion: "V8",
    sheets: {
      macros: [{ menuName: "合并同类项", functionName: "CMCompRefresh" }],
    },
  };
  // Only populate a project just created here. updateContent replaces every file.
  await call(
    projects + "/" + scriptId + "/content",
    {
      files: [
        { name: "appsscript", type: "JSON", source: JSON.stringify(manifest) },
        { name: "Code", type: "SERVER_JS", source: macroScript },
      ],
    },
    "PUT",
  );
  await batch([
    {
      createDeveloperMetadata: {
        developerMetadata: {
          metadataKey: macroKey,
          metadataValue: "1",
          visibility: "DOCUMENT",
          location: { spreadsheet: true },
        },
      },
    },
  ]);
}

// Inspect only CMComp-owned tabs for this event. Formula rendering lets an
// empty, working summary be distinguished from a missing spill formula.
async function checkFormat(doc, login, event, readRanges) {
  const { summary, members } = validatedSheets(doc.sheets, event);
  const mine = members.find((s) => memberId(s, event) === login);
  // Validate reserved names before offering a setup action that would fail.
  if (!summary || !mine)
    initRequests(doc.sheets, login, doc.properties.locale, 1000, event);
  if (!summary || !members.length) return { setup: "missing" };
  const tabs = [summary, ...members];
  const ranges = tabs.map((s) => {
    const grid = s.properties.gridProperties;
    const cols = Math.min(
      grid.columnCount,
      s === summary ? summaryHeaders.length : memberColumns,
    );
    const endRow = s === summary && grid.rowCount >= 2 ? 2 : 1;
    return (
      "'" +
      s.properties.title +
      "'!A1:" +
      String.fromCharCode(64 + cols) +
      endRow
    );
  });
  const values = await readRanges(ranges, "FORMULA");
  const lang = headerLanguage(values[0]?.[0]?.[0]) || "zh";
  const expected = sheetHeaders(lang);
  let repair = false;
  for (const [i, sheet] of tabs.entries()) {
    const grid = sheet.properties.gridProperties;
    const headers =
      sheet === summary ? expected.summaryHeaders : expected.personalHeaders;
    // Legacy tabs may have unused columns beyond their last header.
    // Only the owner's tab can be upgraded during initialization.
    const actual = values[i]?.[0] || [];
    const legacy = sheet !== summary && sheet !== mine;
    const required = legacy
      ? Math.max(17, Math.min(grid.columnCount, actual.length, headers.length))
      : headers.length;
    if (
      grid.rowCount < 2 ||
      grid.columnCount < required ||
      headers
        .slice(0, required)
        .some(
          (title, col) =>
            actual[col] !== title &&
            !(legacy && col === 18 && actual[col] === "应用更新时间"),
        )
    ) {
      if (sheet !== summary && sheet !== mine)
        throw Error(
          sheet.properties.title +
            " " +
            tr("的表头不匹配，请该成员初始化自己的分页"),
        );
      repair = true;
    }
  }
  const formula = String(values[0]?.[1]?.[0] || "");
  if (
    !/^=IFNA\(\s*LET\(/i.test(formula) ||
    !members.every((s) => formula.includes("'" + s.properties.title + "'!A2:H"))
  )
    repair = true;
  return { lang, setup: repair ? "format" : !mine ? "member" : null };
}

export async function sheetsSession({
  url,
  id,
  token,
  isConfirmedMember,
  native = false,
  mode = "add",
  locale = language,
  event = "C109",
}) {
  const key = sheetKey(url),
    login = id.trim().normalize("NFKC"),
    branch = memberTitle(login, event);
  const base = "https://sheets.googleapis.com/v4/spreadsheets/" + key;
  async function call(endpoint, body, method = body ? "POST" : "GET") {
    const res = await fetch(endpoint, {
      method,
      signal: AbortSignal.timeout(45000),
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }).catch((error) => {
      throw Object.assign(Error("Google 请求失败"), {
        cause: error,
        retryable: true,
      });
    });
    const data = await res.json().catch(() => {
      throw Object.assign(Error("Google 表格读取不完整，请重试"), {
        status: res.status,
        incomplete: true,
        retryable:
          res.ok ||
          res.status === 429 ||
          res.status >= 500 ||
          res.status === 403,
      });
    });
    if (!res.ok)
      throw Object.assign(
        Error(
          res.status === 401
            ? "Google 授权已过期，请重新连接"
            : data.error?.message || "Google 请求失败 " + res.status,
        ),
        {
          status: res.status,
          retryable:
            res.status === 429 ||
            res.status >= 500 ||
            (res.status === 403 &&
              /quota|rateLimit/i.test(JSON.stringify(data))),
        },
      );
    return data;
  }
  const metadata = () =>
    call(
      base +
        "?fields=properties(title,locale),sheets(properties(sheetId,title,gridProperties),developerMetadata(metadataKey,metadataValue)),developerMetadata(metadataKey,metadataValue)",
    );
  const batch = (requests) =>
    requests.length
      ? call(base + ":batchUpdate", { requests })
      : Promise.resolve();
  let doc = await metadata();
  let memberIdentity;
  const identityFor = (sheetId) =>
    JSON.stringify([key, event, login, sheetId]);
  async function checkMember() {
    const mine = validatedSheets(doc.sheets, event).members.find(
      (s) => memberId(s, event) === login,
    );
    if (!mine) return;
    memberIdentity = identityFor(mine.properties.sheetId);
    if (isConfirmedMember?.(memberIdentity) === true) return;
    const [rows] = await values([mine]);
    return {
      setup: "existing",
      repo: doc.properties.title,
      branch,
      memberIdentity,
      rowCount: rows.filter((row) => row.some((v) => v !== "" && v != null))
        .length,
    };
  }
  const preview = await checkMember();
  if (preview) return preview;
  let lang =
    { "zh-CN": "zh", "zh-TW": "tw", en: "en", ja: "ja", ko: "ko" }[locale] ||
    "zh";
  if (mode !== "initialize") {
    const checked = await checkFormat(doc, login, event, readRanges);
    if (checked.setup) return { setup: checked.setup };
    lang = checked.lang;
  }
  // Two users can pick the same unused sheetId. Google applies a batch
  // atomically, so rebuild the failed plan against the winning user's tabs.
  for (let retry = 0; mode === "initialize"; retry++) {
    // Match the existing workbook even when a teammate uses another UI locale.
    const { summary, members } = validatedSheets(doc.sheets, event);
    const existing = summary || members[0];
    if (existing) {
      const [head] = await readRanges(
        ["'" + existing.properties.title + "'!A1:A1"],
        "FORMULA",
      );
      lang = headerLanguage(head[0]?.[0]) || "zh";
    }
    const requests = initRequests(
      doc.sheets,
      login,
      doc.properties.locale,
      1000,
      event,
      lang,
    );
    try {
      await batch(requests);
      const created = requests.find(
        (r) => r.addSheet?.properties.title === branch,
      );
      if (created)
        memberIdentity = identityFor(created.addSheet.properties.sheetId);
      break;
    } catch (error) {
      if (
        retry >= 3 ||
        ![400, 409].includes(error.status) ||
        !requests.some((r) => r.addSheet)
      )
        throw error;
      const latest = await metadata();
      if (JSON.stringify(latest.sheets) === JSON.stringify(doc.sheets))
        throw error;
      doc = latest;
      const preview = await checkMember();
      if (preview) return preview;
    }
  }
  let installed = doc.developerMetadata?.some(
      (m) => m.metadataKey === macroKey,
    ),
    warning = "";
  if (native && !installed) {
    if (mode === "add") return { setup: "macro" };
    try {
      await installMacro(call, key, batch);
      installed = true;
    } catch (e) {
      warning = "实时汇总公式已启用，原生宏未确认安装。" + e.message;
    }
  }
  let records = [];
  async function readRanges(ranges, mode) {
    const result = [];
    for (let n = 0; n < ranges.length; n += 32) {
      const params = new URLSearchParams({ valueRenderOption: mode });
      const chunk = ranges.slice(n, n + 32);
      for (const range of chunk) params.append("ranges", range);
      const data = await call(base + "/values:batchGet?" + params);
      if (data.valueRanges?.length !== chunk.length)
        throw Error("Google 表格读取不完整，请重试");
      result.push(...data.valueRanges.map((r) => r.values || []));
    }
    return result;
  }
  function values(sheets, mode = "UNFORMATTED_VALUE") {
    return readRanges(
      sheets.map(
        (s) =>
          "'" +
          s.properties.title +
          "'!A2:" +
          String.fromCharCode(
            64 +
              Math.min(s.properties.gridProperties.columnCount, memberColumns),
          ),
      ),
      mode,
    );
  }
  async function read() {
    const { members } = validatedSheets((await metadata()).sheets, event);
    const all = await values(members);
    const next = members.map((sheet, i) => {
      const owner = memberId(sheet, event);
      return memberRecord(all[i], owner, JSON.stringify(all[i]), event, login);
    });
    records = next;
    return records;
  }
  async function write(table, expected) {
    validateTable(table, event);
    const current = await metadata();
    const mine = validatedSheets(current.sheets, event).members.find(
      (s) => memberId(s, event) === login,
    );
    if (!mine || identityFor(mine.properties.sheetId) !== memberIdentity)
      throw Object.assign(Error("个人分页已移除，请重新连接"), { status: 401 });
    const [old] = await values([mine], "FORMULA");
    if (JSON.stringify(old) !== expected) {
      await read();
      throw Object.assign(
        Error(
          "个人分页已变更或包含公式，请拉取后核对。个人分页仅支持直接填写的值",
        ),
        { status: 409 },
      );
    }
    // A cached revision may predate the current row validation rules.
    decodeRows(old, login, event);
    const data = encodeRows(table, login, lang);
    const endRowIndex = 1 + Math.max(data.length, old.length, 1);
    const requests = initRequests(
      current.sheets,
      login,
      current.properties.locale,
      endRowIndex,
      event,
    ).filter((r) => r.appendDimension);
    requests.push({
      updateCells: {
        range: {
          sheetId: mine.properties.sheetId,
          startRowIndex: 1,
          endRowIndex,
          startColumnIndex: 0,
          endColumnIndex: memberColumns,
        },
        fields: "userEnteredValue",
        rows: data.map((row) => ({
          values: row.map((v) =>
            v === ""
              ? {}
              : {
                  userEnteredValue:
                    typeof v === "number"
                      ? { numberValue: v }
                      : { stringValue: String(v) },
                },
          ),
        })),
      },
    });
    await batch(requests);
    await read();
  }
  const client = {
    login,
    read,
    write,
    rows: () => records,
    event,
    teamId: "sheets:" + key + (event === "C109" ? "" : ":" + event),
  };
  await read();
  const repo = doc.properties.title;
  return {
    kind: "sheets",
    repo,
    branch,
    memberIdentity,
    client,
    records,
    installed,
    warning: [warning, ...records.map((r) => r.warning)]
      .filter(Boolean)
      .join(" "),
    url: "https://docs.google.com/spreadsheets/d/" + key + "/edit",
    team: combined(repo, login, records, client.teamId, event),
  };
}
