import { boothKey, combined, makeTable, rowKey } from "./tables.js";

export const myRecord = ({ client, records }) =>
  records.find((row) => row.login === client.login);

// Library shares carry a snapshot of the buyer's private status. Republishing
// demand must not supersede a progress edit made on the shared board.
// Match by location even when a re-import has assigned new local IDs.
export function preserveSheetProgress(connection, table) {
  const mine = myRecord(connection)?.table.booths || [];
  const byId = new Map(mine.map((b) => [b.id, b]));
  const byLocation = new Map(mine.map((b) => [boothKey(b), b]));
  const shared = new Set(
    (connection.team?.booths || []).filter((b) => b.progressAt).map(boothKey),
  );
  return {
    ...table,
    booths: table.booths.map((b) => {
      const location = boothKey(b);
      const prior = byId.get(b.id);
      const old =
        prior && boothKey(prior) === location
          ? prior
          : byLocation.get(location);
      if (
        !shared.has(location) &&
        !old?.progressAt &&
        !(connection.kind === "sheets" && old)
      )
        return b;
      return {
        ...b,
        progress: old?.progress || "pending",
        progressNote: old?.progressNote || "",
        progressAt: old?.progressAt || "",
        ...(old?.progressBy ? { progressBy: old.progressBy } : {}),
      };
    }),
  };
}

export function refreshed(connection, records) {
  const { client, repo, auto } = connection;
  const next = {
    ...connection,
    records,
    team: combined(repo, client.login, records, client.teamId, client.event),
  };
  if (
    connection.kind === "sheets" &&
    (records.some((r) => r.warning) ||
      connection.records.some((r) => r.warning))
  )
    next.warning = records
      .map((r) => r.warning)
      .filter(Boolean)
      .join(" ");
  if (auto && myRecord(next)?.sha !== myRecord(connection)?.sha) {
    next.auto = null;
    next.warning =
      "我的仓库表格已在其他位置更改。自动发布已暂停，请核对后重新选择发布范围。";
  }
  return next;
}

// Select only booth IDs explicitly confirmed on this device. A new import with
// the same name or stall number as a repository-only row must remain private.
export function changes(connection, personal) {
  const { auto } = connection;
  if (!auto || !personal?.personal) return null;
  const original = myRecord(connection);
  if (!original) throw Error("仓库中的个人表格已移除，请重新选择发布范围");
  const selected = new Set(auto.ids);
  const booths = personal.booths.filter((b) => selected.has(b.id));
  if (booths.length !== selected.size)
    throw Error("已分享的摊位被移除，请重新选择发布范围");
  const table = makeTable(
    { ...personal, booths },
    new Set(booths.map(rowKey)),
    null,
    auto.notes,
  );
  if (original.table.updates?.length) table.updates = original.table.updates;
  if (original.table.priorities?.length)
    table.priorities = original.table.priorities;
  // Team edits (including deletions) take precedence until the user
  // explicitly republishes their personal selection.
  const overrides = new Set(auto.overrides);
  table.items = table.items.filter((i) => !overrides.has(i.id));
  for (const item of original.table.items) {
    if (
      selected.has(item.boothId) &&
      (item.id?.startsWith("team-") || overrides.has(item.id)) &&
      !table.items.some((i) => i.id === item.id)
    )
      table.items.push(item);
  }
  for (const b of original.table.booths) {
    if (selected.has(b.id)) continue;
    table.booths.push(b);
    table.items.push(...original.table.items.filter((i) => i.boothId === b.id));
  }
  const next = preserveSheetProgress(connection, table);
  return JSON.stringify(next) === JSON.stringify(original.table) ? null : next;
}

export async function publishChanges(connection, table) {
  const { client } = connection;
  await client.write(table, myRecord(connection).sha);
  const records = client.rows();
  return {
    ...connection,
    records,
    team: combined(
      connection.repo,
      client.login,
      records,
      client.teamId,
      client.event,
    ),
    warning: "",
  };
}

// One network lane per live GitHub connection. A manual edit queued behind
// auto-publish must see the new revision before React's next render.
const jobs = new WeakMap();
export function gitJob(client, task) {
  const job = Promise.resolve(jobs.get(client))
    .catch(() => {})
    .then(task);
  jobs.set(client, job);
  const clear = () => {
    if (jobs.get(client) === job) jobs.delete(client);
  };
  job.then(clear, clear);
  return job;
}
export function gitBusy(client) {
  return jobs.has(client);
}
