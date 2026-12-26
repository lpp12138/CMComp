import { cloudEdit, writeCloud } from "./teamCloud.js";
import { refreshed } from "./gitSync.js";
import { offlineError, acknowledge, rejected } from "./teamBoard.js";
import { itemFields } from "./tables.js";

// Row numbers are provisional IDs until the first successful Sheets write.
// Compare the original item as well, including its location and purchase count.
function itemSnapshot(connection, action) {
  if (!action.path.startsWith("items/") || action.method === "POST")
    return null;
  const item = connection.team.items.find((i) => i.id === action.path.slice(6));
  return item && itemFields(item);
}
function replayState(connection, action) {
  const current = itemSnapshot(connection, action);
  if (current === null) return "pending";
  const snapshot = JSON.stringify(current ?? null);
  if (snapshot === JSON.stringify(action.expectedItem)) return "applied";
  if (current && snapshot === JSON.stringify(action.original)) return "pending";
  return "conflict";
}

// A local commit only waits for IndexedDB. Network operations have their own
// lane, so another edit can be saved while Google is processing the first.
function apply(connection, action) {
  const { table, result } = cloudEdit(
    connection,
    action.path,
    action.method,
    action.data,
    action.id,
    action.time,
  );
  const records = connection.records.map((row) =>
    row.login === connection.client.login ? { ...row, table } : row,
  );
  return { next: refreshed(connection, records), result };
}

export function sheetQueue({
  initial,
  store,
  active,
  receive,
  report,
  pending,
  conflicts = () => {},
}) {
  let confirmed = initial,
    preview = initial,
    edits,
    unresolved = [],
    worker,
    manual = false;
  let commits = Promise.resolve();
  function local(fn) {
    const result = commits.then(fn);
    commits = result.catch(() => {});
    return result;
  }
  function draw() {
    preview = confirmed;
    for (const action of edits) {
      try {
        if (replayState(preview, action) !== "pending") continue;
        preview = apply(preview, action).next;
      } catch {
        /* The worker checks conflicts against confirmed data. */
      }
    }
    if (active()) receive(preview);
  }
  async function loadConflicts() {
    unresolved = await store.list(true);
    conflicts(unresolved);
  }
  function shareConflict(source) {
    return unresolved.find(
      (row) => row.path === "share" && row.data.source === source,
    );
  }
  async function init() {
    if (edits) return;
    ({ pending: edits, conflicts: unresolved } = await store.queues());
    conflicts(unresolved);
    if (edits.length) draw();
  }
  async function flush(pull) {
    await local(init);
    if (!active()) return;
    if (!edits.length && pull) {
      const rows = await confirmed.client.read();
      await local(() => {
        // Edits made during the pull were based on the old revision. Keep
        // that revision so a concurrent edit in Sheets still conflicts.
        if (edits.length || rows === confirmed.records) return;
        confirmed = refreshed(confirmed, rows);
        draw();
      });
    }
    let issue = "";
    while (active() && edits.length) {
      const entry = edits[0];
      let updated,
        failed = false;
      try {
        const prior = entry.path === "share" && shareConflict(entry.data.source);
        const state = replayState(confirmed, entry);
        if (prior) {
          // A later offline edit can depend on the same rejected snapshot.
          issue = prior.conflict;
          failed = true;
          updated = confirmed;
        } else if (state === "applied") {
          // The write may have succeeded just before the app quit.
          updated = confirmed;
        } else if (state === "conflict") {
          // Keep a recoverable copy without blocking unrelated queued operations.
          issue = "表格中的物品已变更，离线操作未应用，请核对后重试";
          failed = true;
          updated = confirmed;
        } else ({ updated } = await writeCloud(confirmed, entry));
      } catch (error) {
        if (!rejected(error)) throw error;
        failed = true;
        issue = error.message || String(error.status);
        updated = refreshed(confirmed, confirmed.client.rows());
      }
      await local(async () => {
        // New booths and orders have no original. Keep their payloads for
        // manual recovery, outside the list of operations eligible for replay.
        if (failed) {
          // Keep the last private values as the local diff baseline. Otherwise
          // dismissing the conflict would regenerate it as a new automatic edit.
          // Never opt a previously unshared booth into following on failure.
          if (entry.path === "share") {
            const { previous, ...payload } = entry.data;
            const key = "follow:" + payload.source;
            if (payload.remove) await store.remove(key);
            else if (await store.read(key))
              await store.put(key, JSON.stringify(payload));
          }
          await store.put("op:" + entry.id, {
            ...entry,
            conflict: issue,
          });
        } else await acknowledge(store, entry);
        confirmed = updated;
        edits.shift();
        draw();
        if (failed) await loadConflicts();
      });
    }
    if (active()) report(issue);
  }
  function launch(pull = false) {
    if (worker || manual || !active()) return worker;
    pending(true);
    worker = flush(pull)
      .catch((error) => {
        if (active())
          report(
            offlineError(error) && edits?.length
              ? "离线 · 共享表格更改待同步"
              : error.message,
          );
      })
      .finally(() => {
        worker = null;
        if (active()) pending(false);
      });
    return worker;
  }
  return {
    dismiss(id) {
      return local(async () => {
        const key = "op:" + id;
        if ((await store.read(key))?.conflict) await store.remove(key);
        await loadConflicts();
      });
    },
    refresh: () => launch(true),
    resume: () => launch(),
    async send(action, expectedFollow) {
      const result = await local(async () => {
        await init();
        if (action.path === "share") {
          const source = action.data.source;
          const prior = shareConflict(source);
          if (prior) {
            // Automatic follows wait silently. A manual toggle must not
            // appear successful while its source is blocked.
            if (expectedFollow !== undefined) return;
            throw Error(prior.conflict);
          }
        }
        if (expectedFollow !== undefined) {
          const source = action.data.source;
          const queued = edits.findLast(
            (row) => row.path === "share" && row.data.source === source,
          );
          if (queued) {
            const { previous, ...payload } = queued.data;
            if (payload.remove || JSON.stringify(payload) !== expectedFollow) return;
          } else if ((await store.read("follow:" + source)) !== expectedFollow)
            return;
        }
        const before = itemSnapshot(preview, action);
        const { next, result } = apply(preview, action);
        if (before) {
          action = { ...action, original: before };
          // A provisional row number can identify another product after a sort.
          const source = before.id.slice(preview.client.login.length + 1);
          if (source && !/^row-\d+$/.test(source))
            action.expectedItem = itemSnapshot(next, action) ?? null;
        }
        await store.put("op:" + action.id, action);
        edits.push(action);
        preview = next;
        if (active()) receive(next);
        return result;
      });
      launch();
      return result;
    },
    async exclusive(task) {
      await local(init);
      if (worker) await worker;
      else if (edits.length && !manual) await launch();
      if (manual || worker || edits?.length)
        throw Error("正在同步队伍表格，请稍后重试");
      manual = true;
      try {
        await task(confirmed);
      } finally {
        manual = false;
        if (edits?.length) launch();
      }
    },
    adopt(next, pulling) {
      return local(async () => {
        await init();
        if (pulling && edits.length) return;
        confirmed = next;
        draw();
      }).catch((e) => report(e.message));
    },
  };
}
