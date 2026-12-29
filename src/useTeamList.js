import { useEffect, useMemo, useRef, useState } from "react";
import { api as request, teamRoot, local } from "./client.js";
import { eventKey } from "./events.js";
import { syncIdentity } from "./personalSync.js";
import { personalApi } from "./personal.js";
import { sheetQueue } from "./sheetQueue.js";
import { refreshed, gitJob } from "./gitSync.js";
import {
  shareAction,
  writeCloud,
  cloudEdit,
  preserveTeamEdits,
} from "./teamCloud.js";
import {
  storage,
  createServerBoard,
  enqueue,
  acknowledge,
  rejected,
  newAction,
  offlineError,
  watchTeam,
} from "./teamBoard.js";

// The same member can import a catalog independently on another device.
// Only their own linked product IDs can establish an alias for a server
// share. A matching booth name or table number alone is never consent.
export function serverShareSources(target, personal, known = new Map()) {
  const mine = new Map(
    (target?.shares || [])
      .filter((s) => s.memberId === target.me.id)
      .map((s) => [s.source, s.boothId]),
  );
  const result = new Map();
  if (!mine.size || !personal?.personal) return result;
  const local = new Map(personal.items.map((i) => [i.id, i.boothId]));
  const ids = new Set(personal.booths.map((b) => b.id));
  const candidates = new Map();
  for (const i of target.items) {
    if (
      i.requesterId !== target.me.id ||
      !i.sourceItem ||
      mine.get(i.source) !== i.boothId
    )
      continue;
    const id = local.get(i.sourceItem);
    if (!id || mine.has(id) || ids.has(i.source)) continue;
    if (!candidates.has(i.source)) candidates.set(i.source, new Set());
    candidates.get(i.source).add(id);
  }
  const assigned = new Set();
  for (const source of mine.keys()) {
    const matches = candidates.get(source);
    const id = matches?.size === 1 ? [...matches][0] : known.get(source);
    if (!id || ids.has(source) || mine.has(id) || assigned.has(id)) continue;
    result.set(source, id);
    assigned.add(id);
  }
  return result;
}

// Keep the local booth ID in the follow record, including after deletion of
// the last linked item. The server uses source as the stable share key.
export function linkedShareAction(row, booth, personal, remove = false) {
  const payload = shareAction(booth, personal, remove);
  payload.source = row.source;
  if (payload.booth && payload.booth.color == null && row.color)
    payload.booth.color = row.color;
  return payload;
}

function itemsByBooth(items) {
  const products = new Map();
  for (const item of items) {
    if (!products.has(item.boothId)) products.set(item.boothId, []);
    products.get(item.boothId).push(item);
  }
  return products;
}

// Use a single personal snapshot and the same durable share operation as a
// single toggle. Never overwrite a current share when retrying a partial batch.
export async function updateTeamShares(
  booths,
  personal,
  { shared, send, refresh, active, remove = false, aliases, cloudStore },
) {
  const latest = new Map(personal.booths.map((b) => [b.id, b]));
  const products = itemsByBooth(personal.items);
  const sources = new Map();
  if (remove && aliases)
    for (const [source, id] of aliases) sources.set(id, source);
  const pending = new Map();
  if (remove && cloudStore)
    for (const action of await cloudStore.list())
      if (action.path === "share") pending.set(action.data.source, action.data);
  const sent = new Set();
  let queued = false;
  try {
    for (const b of booths) {
      if (!active()) throw Error("请先连接队伍");
      if (sent.has(b.id) || shared(b) !== remove) continue;
      // Virtual companies have no personal record until their first edit.
      const payload = shareAction(
        latest.get(b.id) || b,
        {
          event: personal.event,
          items: products.get(b.id) || [],
        },
        remove,
      );
      if (remove && cloudStore) {
        const saved =
          pending.get(b.id) ||
          JSON.parse((await cloudStore.read("follow:" + b.id)) || "null");
        if (saved?.items) payload.previous = saved.items;
        if (!active()) throw Error("请先连接队伍");
      } else if (remove) {
        payload.source = sources.get(b.id) || b.id;
        delete payload.previous;
      }
      const result = await send(newAction("share", "POST", payload));
      sent.add(b.id);
      if (result?.queued) queued = true;
    }
  } finally {
    // Show successful server writes even when a later booth was rejected.
    if (sent.size && active()) await refresh?.();
  }
  if (!active()) throw Error("请先连接队伍");
  if (queued) return "离线 · 更改待同步";
  return remove ? "已移出队伍列表" : "已加入队伍列表";
}

// Keep the local library mounted while the team roster follows SSE or table pulls.
// Only members explicitly opting a booth into sharing create a follow record.
export function useTeamList({
  token,
  serverToken,
  isLocal,
  team,
  git,
  setGit,
  viewGit,
  load,
  busy,
  event,
}) {
  const [server, update] = useState(null),
    [status, report] = useState("");
  const [unresolved, setUnresolved] = useState(null);
  const root = teamRoot();
  const auth = isLocal || viewGit || serverToken === token ? serverToken : null;
  const cloud = !!(git && (isLocal || viewGit));
  const active = useRef();
  const connection = useRef(git);
  connection.current = git;
  const later = (task) =>
    gitJob(git.client, (prior) => {
      if (prior?.published?.client === git.client) received(prior.published);
      return task();
    });
  const store = useMemo(() => {
    if (cloud) {
      const client = git.client;
      if (!client.offline)
        return storage([client.teamId, client.login, event], client);
    } else if (auth && auth !== local)
      return storage([root, auth.slice(-16), event]);
  }, [cloud, git?.client, auth, event, root]);
  const board = useMemo(
    () =>
      store && !cloud
        ? createServerBoard({
            store,
            request: (path, method, data, confirmed) =>
              request(path, method, data, auth, root, confirmed),
            report: (value) => {
              if (active.current?.store === store) report(value);
            },
            update: (value) => {
              if (active.current?.store === store) update({ store, value });
            },
            conflicts: (rows) => {
              if (active.current?.store === store)
                setUnresolved(rows.length ? { store, rows } : null);
            },
          })
        : null,
    [store, cloud, auth, root],
  );
  const current = cloud
    ? git.team
    : isLocal
      ? server && server.store === store
        ? server.value
        : null
      : team;
  const target =
    current?.event === event || (!current?.event && current?.id)
      ? current
      : null;
  const [remembered, remember] = useState(null);
  useEffect(() => {
    if (!board || !isLocal) return;
    let stale = false;
    store
      .follows()
      .then((rows) => {
        if (stale) return;
        const ids = new Map();
        for (const [source, saved] of rows) {
          const id = JSON.parse(saved).booth?.id;
          if (id && source !== id) ids.set(source, id);
        }
        remember({ store, ids });
      })
      .catch((error) => {
        if (!stale) report(error.message);
      });
    return () => {
      stale = true;
    };
  }, [board, isLocal, store]);
  const aliases = useMemo(
    () =>
      board && isLocal
        ? serverShareSources(
            target,
            team,
            remembered?.store === store ? remembered.ids : undefined,
          )
        : new Map(),
    [target, team, board, isLocal, remembered, store],
  );
  const sharedBooths = useMemo(() => {
    const index = new Map(target?.booths.map((b) => [b.id, b]));
    return new Map(
      (target?.shares || [])
        .filter((s) => s.memberId === target.me.id)
        .map((s) => [aliases.get(s.source) || s.source, index.get(s.boothId)]),
    );
  }, [target, aliases]);
  const shared = (b) => sharedBooths.has(b.id);
  function received(next) {
    if (connection.current?.client !== next.client) return;
    connection.current = next;
    setGit((old) => (old?.client === next.client ? next : old));
  }
  const [sheetWorking, setSheetWorking] = useState(null);
  const sheets = useMemo(() => {
    if (!cloud || git?.kind !== "sheets" || !store) return null;
    return sheetQueue({
      initial: git,
      store,
      active: () => active.current?.store === store,
      receive: received,
      conflicts: (rows) => {
        if (active.current?.store === store)
          setUnresolved(rows.length ? { store, rows } : null);
      },
      report,
      pending: (value) => setSheetWorking(value ? store : null),
    });
  }, [store, cloud]);
  const syncCloud = createCloudSync({
    store,
    active,
    connection,
    received,
    report,
  });
  const send = (action) =>
    sheets
      ? sheets.send(action)
      : cloud
        ? later(() => syncCloud(action))
        : board.send(action);
  async function api(path, method = "GET", data) {
    if (isLocal) {
      const result = await request(path, method, data, token);
      if (
        store &&
        target &&
        method !== "GET" &&
        /^(items|booths)(\/|$)/.test(path)
      ) {
        try {
          const latest = await personalApi("team", "GET", undefined, event);
          await syncSelections(latest);
        } catch (error) {
          report("个人版已保存，队伍同步提示：" + error.message);
        }
      }
      return result;
    }
    if (method === "GET" && path === "team")
      return cloud ? connection.current.team : board.get();
    const action = newAction(path, method, data);
    if (
      data &&
      Object.hasOwn(data, "priorityOverride") &&
      path.startsWith("booths/")
    ) {
      const b = current.booths.find((row) => row.id === path.slice(7));
      action.data.expectedPriority = b?.priorityOverride ?? null;
    }
    if (data?.progress && path.startsWith("booths/")) {
      const b = current.booths.find((b) => b.id === path.slice(7));
      action.data.expectedProgressAt = b?.progressAt || "";
    }
    return send(action);
  }
  async function shareMany(booths, remove = false) {
    if (!target || !store) throw Error("请先连接队伍");
    const personal = await personalApi("team", "GET", undefined, event);
    return updateTeamShares(booths, personal, {
      remove,
      aliases,
      cloudStore: cloud ? store : null,
      shared,
      send,
      refresh: board ? (isLocal ? board.get : () => load("saved")) : undefined,
      active: () =>
        active.current?.store === store &&
        active.current.targetId === target.id,
    });
  }
  async function setShared(b, include) {
    return shareMany([b], !include);
  }
  async function refresh() {
    if (busy || !store) return;
    try {
      if (cloud) {
        if (connection.current.syncing || connection.current.personal) return;
        if (sheets) await sheets.refresh();
        else await later(() => syncCloud());
      } else if (isLocal) await board.get();
      else await load();
    } catch (e) {
      if (active.current?.store === store) {
        if (e.status === 401) update(null);
        report(e.message);
      }
    }
  }
  active.current = { store, refresh, busy, targetId: target?.id };
  useEffect(() => {
    report("");
  }, [store]);
  useEffect(() => {
    if (!store) return;
    const run = () => {
      if (!document.hidden && active.current?.store === store)
        active.current.refresh();
    };
    const stop = board ? watchTeam(root, auth, run) : null;
    if (isLocal && board)
      board.get().catch((e) => {
        if (active.current?.store !== store) return;
        if (e.status === 401) update(null);
        if (e.code === "TEAM_HTTPS_REQUIRED") report(e.message);
      });
    if (sheets) sheets.resume();
    else if (cloud)
      store
        .list()
        .then((rows) => {
          if (rows.length) run();
        })
        .catch((e) => {
          if (active.current?.store === store) report(e.message);
        });
    const timer =
      cloud || isLocal ? setInterval(run, cloud ? 60000 : 45000) : null;
    // The main workspace already refreshes a server team on reconnect.
    if (cloud || isLocal) window.addEventListener("online", run);
    document.addEventListener("visibilitychange", run);
    return () => {
      stop?.();
      clearInterval(timer);
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", run);
    };
  }, [store, board, isLocal]);
  const selections = useRef(Promise.resolve());
  function syncSelections(personal, cancelled = () => false) {
    const result = selections.current.then(() =>
      syncSelected(personal, cancelled),
    );
    selections.current = result.catch(() => {});
    return result;
  }
  async function syncSelected(personal, cancelled) {
    const pending = new Map();
    for (const { path, data } of await store.list()) {
      if (path !== "share") continue;
      const { previous, ...payload } = data;
      pending.set(
        payload.source,
        payload.remove ? null : JSON.stringify(payload),
      );
    }

    let changed = false;
    const byId = new Map(personal.booths.map((b) => [b.id, b]));
    // Sheets follow records are local JSON. Fetch all of them in a single
    // read transaction instead of waiting once per booth on every local change.
    const follows = sheets || board ? await store.follows() : null;
    const restoring =
      board &&
      localStorage[eventKey("cmcomp.personalSync", event)] &&
      localStorage[eventKey("cmcomp.personalSync", event)] ===
        syncIdentity(event, root, auth);
    const initial = restoring && new Map(team.booths.map((b) => [b.id, b]));
    const products = itemsByBooth(personal.items);
    for (const row of target.shares || []) {
      if (row.memberId !== target.me.id) continue;
      let saved = pending.has(row.source)
        ? pending.get(row.source)
        : follows
          ? follows.get(row.source)
          : await store.read("follow:" + row.source);
      if (cancelled() || active.current.store !== store) return;
      const localId = aliases.get(row.source) || row.source;
      if (!saved && restoring && !pending.has(row.source)) {
        const original = initial.get(localId);
        if (!original || !team.items.some((i) => i.boothId === localId))
          continue;
        // Re-establish the baseline without publishing on login. If an edit
        // already committed, compare it with the previous rendered snapshot.
        saved = JSON.stringify(linkedShareAction(row, original, team));
        await store.exclusive(async () => {
          if (cancelled() || active.current.store !== store) return;
          const key = "follow:" + row.source;
          const existing = await store.read(key);
          if (existing) saved = existing;
          else await store.put(key, saved);
        });
        if (cancelled() || active.current.store !== store) return;
        if (localId !== row.source) remember({ store, ids: aliases });
      }
      if (!saved) continue;
      const prior = JSON.parse(saved);
      const id =
        aliases.get(row.source) ||
        (board && !byId.has(row.source) && prior.booth.id) ||
        row.source;
      const b = byId.get(id);
      // A virtual company has no private record until the first edit.
      if (!b && prior.booth.id.startsWith("corp-") && !prior.items.length)
        continue;
      const selection = { ...personal, items: products.get(id) || [] };
      const payload = board
        ? linkedShareAction(row, b || prior.booth, selection, !b)
        : shareAction(b || prior.booth, selection, !b);
      const signature = JSON.stringify(payload);
      // Earlier server and Sheets shares did not store their favorite colors.
      // Only backfill an acknowledged follow, never duplicate a queued write.
      const needsColor =
        row.color === null && payload.booth?.color && !pending.has(row.source);
      if (signature === saved && !needsColor) continue;
      const action = newAction("share", "POST", {
        ...payload,
        previous: prior.items,
      });
      // The sheet queue checks this snapshot again after any in-flight
      // rejection or dismissal, before accepting an automatic follow edit.
      if (sheets) await sheets.send(action, saved);
      else await send(action);
      changed = true;
    }
    if (changed && board) await board.get();
  }
  useEffect(() => {
    if (
      !isLocal ||
      !store ||
      busy ||
      !team?.personal ||
      !target ||
      git?.syncing
    )
      return;
    let cancelled = false;
    const timer = setTimeout(
      () =>
        syncSelections(team, () => cancelled).catch((error) => {
          if (!cancelled) report(error.message);
        }),
      500,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isLocal, store, team, target, busy, git?.syncing, aliases]);
  return {
    api,
    forgetServer: board?.forget,
    conflicts: unresolved && unresolved.store === store ? unresolved.rows : [],
    dismissConflict: sheets?.dismiss || board?.dismiss,
    target,
    shared,
    sharedBooths,
    setShared,
    shareMany,
    status,
    sheets,
    sheetWorking: !!store && sheetWorking === store,
    canProgress: !viewGit || !git?.client.offline,
  };
}

export function createCloudSync({
  store,
  active,
  connection,
  received,
  report,
}) {
  return async function syncCloud(action) {
    const git = connection.current;
    const isCurrent = () =>
      active.current?.store === store &&
      connection.current?.client === git.client;
    if (!git || git.client.offline || !isCurrent()) return;
    if (git.syncing) throw Error("正在同步队伍表格，请稍后重试");
    let pending, queue;
    try {
      // Never append an edit under a new key to an unreadable outbox.
      if (action && git.client.decryptQueue) {
        await store.list();
        if (!isCurrent()) return;
      }
      pending = action && (await enqueue(store, action));
      queue = await store.list();
    } catch (error) {
      if (!isCurrent()) return;
      if (error.code === "QUEUE_DECRYPTION") report(error.message);
      throw error;
    }
    let result;
    for (const entry of queue) {
      if (!isCurrent()) return;
      try {
        const { updated, result: value } = await writeCloud(
          connection.current,
          entry,
        );
        await acknowledge(store, entry);
        if (!isCurrent()) return;
        received(updated);
        if (pending?.id === entry.id) result = value;
      } catch (error) {
        // Settle the original team's queue even if the user switched teams.
        // Never project an old edit or response onto the new connection.
        const offline = offlineError(error);
        if (!offline && rejected(error)) await store.remove("op:" + entry.id);
        if (!isCurrent()) return;
        if (offline) {
          report("离线 · 共享表格更改待同步");
          if (!action) return;
          const current = connection.current;
          const { result, table } = cloudEdit(
            current,
            action.path,
            action.method,
            action.data,
            action.id,
            action.time,
          );
          const projected = current.records.filter(
            (r) => r.login !== current.client.login,
          );
          projected.push({
            login: current.client.login,
            sha:
              current.records.find((r) => r.login === current.client.login)
                ?.sha || null,
            table,
          });
          received({
            ...refreshed(current, projected),
            auto: preserveTeamEdits(current, action),
          });
          return { ...result, queued: true };
        }
        if (error.status === 409)
          received(refreshed(connection.current, git.client.rows()));
        report(error.message);
        throw error;
      }
    }
    if (!isCurrent()) return;
    if (!action && !queue.length) {
      let rows;
      try {
        rows = await git.client.read();
      } catch (error) {
        if (!isCurrent()) return;
        throw error;
      }
      if (!isCurrent()) return;
      received(refreshed(connection.current, rows));
    }
    report("");
    return result;
  };
}
