import { cloudEdit, writeCloud } from "./teamCloud.js";
import { refreshed } from "./gitSync.js";
import { offlineError, acknowledge, rejected } from "./teamBoard.js";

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
}) {
  let confirmed = initial,
    preview = initial,
    edits,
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
        preview = apply(preview, action).next;
      } catch {
        /* The worker checks conflicts against confirmed data. */
      }
    }
    if (active()) receive(preview);
  }
  async function init() {
    if (edits) return;
    edits = await store.list();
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
        ({ updated } = await writeCloud(confirmed, entry));
      } catch (error) {
        if (!rejected(error)) throw error;
        failed = true;
        issue = error.message;
        updated = refreshed(confirmed, confirmed.client.rows());
      }
      await local(async () => {
        if (failed) await store.remove("op:" + entry.id);
        else await acknowledge(store, entry);
        confirmed = updated;
        edits.shift();
        draw();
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
    refresh: () => launch(true),
    resume: () => launch(),
    async send(action) {
      const result = await local(async () => {
        await init();
        const { next, result } = apply(preview, action);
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
