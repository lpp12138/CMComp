import {
  boothKey,
  makeTable,
  rowKey,
  itemFields,
  sharedFields,
} from "./tables.js";
import { myRecord, preserveSheetProgress, refreshed } from "./gitSync.js";
import { validateTable } from "./cloudValidation.js";
import { progressLabels } from "./progress.js";

export const uid = () =>
  crypto.randomUUID?.() ||
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
const conflict = "队伍数据已变更，已拉取最新版本，请核对后重试";
const fail = (message) => {
  throw Object.assign(Error(message), { status: 409 });
};
export function cloudEdit(
  connection,
  path,
  method,
  data,
  operationId = uid(),
  operationTime = Date.now(),
) {
  const { team } = connection;
  const mine = myRecord(connection);
  const table = structuredClone(
    mine?.table || { version: 1, booths: [], items: [] },
  );
  function ownBooth(b) {
    const key = boothKey(b);
    let row = table.booths.find((v) => boothKey(v) === key);
    if (!row) {
      row = {
        ...sharedFields(b),
        id: "team-" + operationId,
        progress: "pending",
        progressNote: "",
        progressAt: "",
        note: "",
      };
      table.booths.push(row);
    }
    return row;
  }
  function get(id) {
    return team.booths.find((b) => b.id === id) || fail("未找到摊位");
  }
  if (path === "share" && method === "POST") {
    // Reuse a team-only row when the same location is shared again. Keeping
    // two rows would give Sheets two progress cells for the same member.
    const old =
      table.booths.find((b) => b.id === data.source) ||
      (!data.remove &&
        table.booths.find(
          (b) =>
            b.id?.startsWith("team-") && boothKey(b) === boothKey(data.booth),
        ));
    const baseline = new Map((data.previous || []).map((i) => [i.id, i]));
    let direct = table.items.filter(
      (i) =>
        i.boothId === old?.id &&
        ((data.previous && !baseline.has(i.id)) ||
          i.id?.startsWith("team-") ||
          (connection.kind === "sheets" && /^row-\d+$/.test(i.id))),
    );
    const byId = new Map(table.items.map((i) => [i.id, i]));
    if (old) {
      table.booths = table.booths.filter((b) => b.id !== old.id);
      table.items = table.items.filter((i) => i.boothId !== old.id);
      // Orders entered on the team board belong to the original location.
      // Detach them from the personal share when it is withdrawn or moved.
      if (
        direct.length &&
        (data.remove || boothKey(old) !== boothKey(data.booth))
      ) {
        const detached = { ...old, id: "team-" + operationId, color: 0 };
        table.booths.push(detached);
        table.items.push(
          ...direct.map((i) => ({ ...i, boothId: detached.id })),
        );
        direct = [];
      }
    }
    if (!data.remove) {
      table.booths.push(data.booth);
      // An order moved on the team board may still exist at another booth.
      // Replace its old copy by ID while retaining its team-side location.
      const incoming = new Set(data.items.map((i) => i.id));
      table.items = table.items.filter((i) => !incoming.has(i.id));
      for (const i of data.items) {
        const prior = baseline.get(i.id);
        if (!prior) {
          const existing = byId.get(i.id);
          table.items.push(
            existing && existing.boothId !== old?.id
              ? { ...i, boothId: existing.boothId }
              : i,
          );
          continue;
        }
        if (!byId.has(i.id)) continue;
        // A field not edited in the private list keeps its team-side value.
        const merged = { ...byId.get(i.id) };
        for (const key of [
          "name",
          "price",
          "quantity",
          "limit",
          "bundle",
          "purchased",
        ]) {
          if (prior[key] !== i[key]) merged[key] = i[key];
        }
        // Reducing a private request cannot undo a purchase already recorded
        // by the team while the requester was offline.
        if (
          prior.purchased === i.purchased &&
          Number.isSafeInteger(merged.quantity) &&
          merged.quantity > 0 &&
          merged.purchased > merged.quantity
        )
          merged.quantity = merged.purchased;
        table.items.push(itemFields(merged));
      }
      table.items.push(
        ...direct
          .filter((i) => !incoming.has(i.id))
          .map((i) => ({ ...i, boothId: data.booth.id })),
      );
    }
  } else if (path === "booths" && method === "POST") {
    const row = ownBooth(data);
    row.note = data.note || row.note;
    validateTable(table, connection.client.event, connection.kind === "sheets");
    return { table, result: { ...row, id: boothKey(row) } };
  } else if (
    path.startsWith("booths/") &&
    method === "PATCH" &&
    Object.hasOwn(data, "priorityOverride")
  ) {
    const b = get(path.slice(7));
    const { name, day, hall, space } = b;
    const { priorityOverride } = data;
    if (Object.hasOwn(data, "expectedPriority") &&
        data.expectedPriority !== (b.priorityOverride ?? null) &&
        priorityOverride !== (b.priorityOverride ?? null))
      fail(conflict);
    if (
      priorityOverride !== null &&
      (!Number.isInteger(priorityOverride) ||
        priorityOverride < 0 ||
        priorityOverride > 18)
    )
      throw Object.assign(Error("优先级应为 0–18"), { status: 400 });
    const priorityAt = new Date(
      Math.max(operationTime, (Date.parse(b.priorityAt) || 0) + 1),
    ).toISOString();
    // A reset also needs a timestamp to supersede other members' choices.
    table.priorities = [
      ...(table.priorities || []).filter((v) => boothKey(v) !== b.id),
      { name, day, hall, space, priorityOverride, priorityAt },
    ];
  } else if (path.startsWith("booths/") && method === "PATCH") {
    const b = get(path.slice(7));
    if (!Object.hasOwn(progressLabels, data.progress))
      throw Error("仅支持更新队伍购买进度");
    if ((data.expectedProgressAt ?? "") !== (b.progressAt || ""))
      fail(conflict);
    const { name, day, hall, space } = b;
    const progressAt = new Date(
      Math.max(operationTime, (Date.parse(b.progressAt) || 0) + 1),
    ).toISOString();
    const updates = (table.updates || []).filter(
      (v) =>
        boothKey(v) !== b.id &&
        team.booths.some((row) => row.id === boothKey(v)),
    );
    const patch = {
      progress: data.progress,
      progressNote: data.progressNote || "",
      progressAt,
      progressBy: connection.client.login,
    };
    const own =
      connection.kind === "sheets" &&
      table.booths.find((row) => boothKey(row) === b.id);
    if (own) {
      Object.assign(own, patch);
      table.updates = updates;
    } else {
      table.updates = [...updates, { name, day, hall, space, ...patch }];
    }
  } else if (path === "items/batch" || path === "items") {
    const b = ownBooth(get(data.boothId));
    for (const [n, row] of (data.rows || [data]).entries()) {
      const id = "team-" + operationId + "-" + n;
      if (!table.items.some((i) => i.id === id))
        table.items.push(itemFields({ ...row, id, boothId: b.id }));
    }
  } else if (path.startsWith("items/")) {
    const item = team.items.find((i) => i.id === path.slice(6));
    if (!item || item.requesterId !== connection.client.login)
      fail("请在自己的分页维护购买需求");
    const row = table.items.find((i) => i.id === item.sourceItem);
    if (!row) fail(conflict);
    if (method === "DELETE") table.items = table.items.filter((i) => i !== row);
    else {
      const boothId =
        data.boothId && data.boothId !== item.boothId
          ? ownBooth(get(data.boothId)).id
          : row.boothId;
      table.items[table.items.indexOf(row)] = itemFields({
        ...row,
        ...data,
        boothId,
        id: row.id,
      });
    }
  } else throw Error("共享表格不支持此操作");
  validateTable(table, connection.client.event, connection.kind === "sheets");
  return {
    table: path === "share" ? preserveSheetProgress(connection, table) : table,
    result: { ok: true },
  };
}

export function preserveTeamEdits(connection, action) {
  const { auto } = connection;
  if (!auto || !action.path.startsWith("items/") || action.method === "POST")
    return auto;
  const row = connection.team.items.find((i) => i.id === action.path.slice(6));
  if (!row?.sourceItem || row.sourceItem.startsWith("team-")) return auto;
  return {
    ...auto,
    overrides: [...new Set([...(auto.overrides || []), row.sourceItem])],
  };
}

export async function writeCloud(connection, action) {
  const { client } = connection;
  if (client.offline) throw Error("已离线打开，请重新连接后再发布");
  // Apps Script checks the supplied revisions under its write lock and returns
  // all members. Sending the original snapshot also detects intervening edits.
  const next = client.versionedWrite
    ? connection
    : refreshed(connection, await client.read());
  if ((myRecord(next)?.sha ?? null) !== (myRecord(connection)?.sha ?? null))
    fail(conflict);
  const { table, result } = cloudEdit(
    next,
    action.path,
    action.method,
    action.data,
    action.id,
    action.time,
  );
  await client.write(table, myRecord(next)?.sha || null, next.records);
  const updated = refreshed({ ...next, auto: null }, client.rows());
  const auto = connection.auto;
  if (auto && action.path === "share") {
    const ids = auto.ids.filter((id) => id !== action.data.source);
    updated.auto = ids.length ? { ...auto, ids } : null;
  } else updated.auto = preserveTeamEdits(connection, action);
  return { updated, result };
}

export function shareAction(b, personal, remove = false) {
  const source = b.id;
  if (remove)
    return {
      event: personal.event,
      source,
      remove: true,
      previous: personal.items
        .filter((i) => i.boothId === source)
        .map(itemFields),
    };
  const selected = { ...personal, booths: [b] };
  const { booths, items } = makeTable(selected, new Set([rowKey(b)]));
  return { event: personal.event, source, booth: booths[0], items };
}
