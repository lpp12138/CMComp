import { teamEndpoint } from "./teamEndpoint.js";
import { uid } from "./teamCloud.js";
import { boothKey } from "./tables.js";
import { tr } from "./i18n.js";

function queueDecryptionError(count) {
  const message = tr(
    "有 {n} 条队伍记录无法解密，本队伍同步已暂停。记录已保留，请使用原队伍密钥重新连接。",
  ).replace("{n}", count);
  return Object.assign(Error(message), { code: "QUEUE_DECRYPTION", count });
}

// Each offline write is durable before transport. All network IO happens outside IDB transactions.
let database,
  sequence = 0;
function openDB() {
  if (!database)
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("cmcomp-team-board", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("entries");
      request.onsuccess = () => {
        const db = request.result;
        db.onclose = () => {
          database = undefined;
        };
        db.onversionchange = () => {
          db.close();
          database = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      database = undefined;
      throw error;
    });
  return database;
}
async function operation(mode, execute) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("entries", mode);
    const result = execute(tx.objectStore("entries"));
    tx.oncomplete = () => resolve(result.result);
    tx.onabort = () => reject(tx.error);
  });
}
export function storage(scope, client) {
  const key = JSON.stringify(scope) + ":";
  return {
    // Serialize a single team's replay across tabs, without holding a database
    // transaction while waiting for a network response.
    exclusive(task) {
      const locks = globalThis.navigator?.locks;
      return locks ? locks.request("cmcomp-team:" + key, task) : task();
    },
    confirm(action) {
      return operation("readwrite", (s) => {
        if (action.path === "share") {
          const { previous, ...payload } = action.data;
          const follow = key + "follow:" + payload.source;
          if (payload.remove) s.delete(follow);
          else s.put(JSON.stringify(payload), follow);
        }
        s.put(action.id, key + "confirmed");
        return s.delete(key + "op:" + action.id);
      });
    },
    async read(name) {
      const saved = await operation("readonly", (s) => s.get(key + name));
      return this.decode(name, saved);
    },
    async decode(name, saved) {
      if (saved === undefined) return;
      if (name.startsWith("op:") && saved?.queueOrder) saved = saved.payload;
      if (!client?.decryptQueue) return saved;
      try {
        return await client.decryptQueue(saved);
      } catch {
        throw queueDecryptionError(1);
      }
    },
    async follows() {
      const prefix = key + "follow:";
      const entries = await operation("readonly", (s) => {
        const range = IDBKeyRange.bound(prefix, prefix + "\uffff");
        const keys = s.getAllKeys(range),
          rows = s.getAll(range);
        return {
          get result() {
            return keys.result.map((k, i) => [
              k.slice(prefix.length),
              rows.result[i],
            ]);
          },
        };
      });
      return new Map(entries);
    },
    async put(name, value) {
      const saved = client?.encryptQueue
        ? await client.encryptQueue(value)
        : value;
      return operation("readwrite", (s) => {
        if (!name.startsWith("op:")) return s.put(saved, key + name);
        // Allocate the position atomically with the write, even across tabs.
        // Rewrites keep the original position, including pre-sequence entries.
        const prior = s.get(key + name);
        const counter = s.get(key + "queueOrder");
        counter.onsuccess = () => {
          let queueOrder = prior.result?.queueOrder;
          if (prior.result === undefined) {
            queueOrder = (counter.result || 0) + 1;
            s.put(queueOrder, key + "queueOrder");
          }
          s.put(queueOrder ? { queueOrder, payload: saved } : saved, key + name);
        };
        return { result: key + name };
      });
    },
    async forgetSnapshot() {
      // A disconnected member can recover pending orders by signing in again.
      // Remove the entire scope only when there is nothing left to replay.
      return operation("readwrite", (s) => {
        const pending = s.count(
          IDBKeyRange.bound(key + "op:", key + "op:\uffff"),
        );
        pending.onsuccess = () =>
          s.delete(
            pending.result
              ? key + "snapshot"
              : IDBKeyRange.bound(key, key + "\uffff"),
          );
        return pending;
      });
    },
    remove: (name) => operation("readwrite", (s) => s.delete(key + name)),
    async queues() {
      const saved = await operation("readonly", (s) =>
        s.getAll(IDBKeyRange.bound(key + "op:", key + "op:\uffff")),
      );
      const decoded = await Promise.allSettled(
        saved.map((entry) => this.decode("op:", entry)),
      );
      const failed = decoded.filter((entry) => entry.status === "rejected");
      for (const { reason } of failed)
        if (reason?.code !== "QUEUE_DECRYPTION") throw reason;
      if (failed.length) throw queueDecryptionError(failed.length);
      // Legacy operations precede new writes and keep their original time order.
      const rows = decoded
        .map(({ value }, i) => ({ value, order: saved[i]?.queueOrder || 0 }))
        .filter(({ value }) => value)
        .sort((a, b) => a.order - b.order || a.value.time - b.value.time);
      const pending = [], conflicts = [];
      for (const { value } of rows)
        (value.conflict ? conflicts : pending).push(value);
      return { pending, conflicts };
    },
    async list(conflicts = false) {
      const queues = await this.queues();
      return conflicts ? queues.conflicts : queues.pending;
    },
  };
}
export function rejected(error) {
  return (
    !error.incomplete &&
    !error.retryable &&
    [400, 409, 422].includes(error.status)
  );
}
// Advance the follow baseline only after the remote write is acknowledged,
// including writes replayed after a restart.
export async function acknowledge(store, action) {
  if (action.path === "share") {
    const { previous, ...payload } = action.data;
    const key = "follow:" + payload.source;
    if (payload.remove) await store.remove(key);
    else await store.put(key, JSON.stringify(payload));
  }
  await store.remove("op:" + action.id);
}
export function offlineError(e) {
  return (
    e.retryable ||
    e.name === "TimeoutError" ||
    e.status === 429 ||
    e.status >= 500 ||
    (!e.status &&
      (e instanceof TypeError ||
        /无法连接队伍服务器|Failed to fetch|网络中断|NetworkError|Load failed/.test(
          e.message,
        )))
  );
}
export function newAction(path, method, input = {}) {
  const data = structuredClone(input);
  const id = uid();
  if (method === "POST" && ["items", "booths"].includes(path))
    data.clientId = id;
  if (path === "items/batch" || path === "booths/batch")
    data.rows = data.rows.map((row) => ({ ...row, clientId: uid() }));
  if (
    path === "booths/batch" &&
    new Blob([JSON.stringify({ ...data, operationId: id })]).size > 256 * 1024
  )
    throw Error("数据过长");
  sequence = Math.max(Date.now(), sequence + 0.01);
  return { id, path, method, data, time: sequence };
}
// Preserve the first server revision when replacing an unsubmitted progress
// edit. The timestamp shown in a disconnected table is only a preview.
export async function enqueue(store, action, server = false) {
  if (action.method === "PATCH" && action.data.progress) {
    const pending = (await store.list()).findLast(
      (a) => a.method === "PATCH" && a.path === action.path && a.data.progress,
    );
    if (pending && (!server || pending.unsent))
      action = {
        ...pending,
        data: {
          ...pending.data,
          ...action.data,
          expectedProgressAt: pending.data.expectedProgressAt,
        },
      };
    else if (server && globalThis.navigator?.onLine === false)
      action = { ...action, unsent: true };
  }
  await store.put("op:" + action.id, action);
  return action;
}
function fallback({ path, data, id }) {
  if (path === "booths/batch")
    return {
      booths: data.rows.map((row) => ({ ...row, id: row.clientId })),
      queued: true,
    };
  if (path === "items/batch")
    return {
      items: data.rows.map((i) => ({
        ...i,
        id: i.clientId,
        boothId: data.boothId,
      })),
    };
  return {
    ...data,
    id: data.clientId || path.split("/")[1] || id,
    queued: true,
  };
}
function reduce(state, action) {
  const { path, method, data } = action;
  if (path === "share") {
    const old = state.shares?.find(
      (s) => s.memberId === state.me.id && s.source === data.source,
    );
    function refreshColor(b) {
      if (!b) return;
      const colors = state.shares.filter((s) => s.boothId === b.id && s.color);
      b.color = colors.length ? Math.min(...colors.map((s) => s.color)) : 0;
      b.priority = b.priorityOverride ?? b.color;
    }
    state.shares = (state.shares || []).filter(
      (s) => s.memberId !== state.me.id || s.source !== data.source,
    );
    if (old) refreshColor(state.booths.find((b) => b.id === old.boothId));
    const prior = new Map();
    state.items = state.items.filter((i) => {
      if (i.requesterId !== state.me.id || i.source !== data.source)
        return true;
      prior.set(i.sourceItem, i.id);
      return false;
    });
    if (!data.remove) {
      const b = state.booths.find(
        (b) => boothKey(b) === boothKey(data.booth),
      ) || { ...data.booth, id: action.id };
      if (!state.booths.includes(b)) state.booths.push(b);
      state.shares.push({
        boothId: b.id,
        memberId: state.me.id,
        source: data.source,
        color: data.booth.color || 0,
      });
      refreshColor(b);
      state.items.push(
        ...data.items.map((i) => ({
          ...i,
          id: prior.get(i.id) || i.id,
          sourceItem: i.id,
          boothId: b.id,
          requesterId: state.me.id,
          source: data.source,
        })),
      );
    }
    return;
  }
  const [kind, id] = path.split("/");
  if (kind === "empty-booths" && method === "DELETE") {
    if (!state.items.some(i => i.boothId === id) &&
        !state.shares?.some(s => s.boothId === id))
      state.booths = state.booths.filter(b => b.id !== id || b.creatorId !== state.me.id);
    return;
  }
  if (!["items", "booths"].includes(kind)) return;
  if (method === "POST") {
    const row = fallback(action);
    for (const item of id === "batch" ? row[kind] : [row]) {
      if (!state[kind].some((i) => i.id === item.id))
        state[kind].push({
          ...item,
          ...(kind === "items" ? { requesterId: state.me.id } : {}),
        });
    }
  } else if (method === "DELETE") {
    state[kind] = state[kind].filter((i) => i.id !== id);
    if (kind === "booths")
      state.items = state.items.filter((i) => i.boothId !== id);
  } else {
    const row = state[kind].find((b) => b.id === id);
    if (row)
      Object.assign(
        row,
        data,
        data.progress ? { progressBy: state.me.name } : null,
        Object.hasOwn(data, "priorityOverride")
          ? { priority: data.priorityOverride ?? row.color ?? 0 }
          : null,
      );
  }
}

export function createServerBoard({
  store,
  request,
  update = () => {},
  report = () => {},
  conflicts = () => {},
}) {
  let serial = Promise.resolve(),
    snapshot;
  function run(task) {
    const result = serial.then(() => store.exclusive(task));
    serial = result.catch(() => {});
    return result;
  }
  async function flush(current, queue) {
    queue ??= await store.list();
    if (globalThis.navigator?.onLine === false) {
      report("离线 · " + queue.length + " 项更改待同步");
      return;
    }
    let confirmed = await store.read("confirmed");
    let result,
      warning = "";
    for (const [index, action] of queue.entries()) {
      const { id, path, method, data } = action;
      if (action.unsent) {
        delete action.unsent;
        await store.put("op:" + id, action);
      }
      try {
        const value = await request(
          path,
          method,
          { ...data, operationId: id },
          confirmed,
        );
        if (method === "PATCH" && Object.hasOwn(data, "priorityOverride") &&
            Object.hasOwn(data, "expectedPriority") && !Object.hasOwn(value, "priorityOverride"))
          throw Object.assign(Error("请升级队伍服务器以设置优先级"), { status: 409 });
        if (id === current?.id) result = value;
        // Only advance our next edit to the version returned by this write.
        // Replaying a receipt must never pick up a teammate's later version.
        if (method === "PATCH" && data.progress && value.progressAt != null) {
          const next = queue
            .slice(index + 1)
            .find(
              (a) => a.path === path && a.method === "PATCH" && a.data.progress,
            );
          if (next && next.data.expectedProgressAt !== value.progressAt) {
            next.data.expectedProgressAt = value.progressAt;
            await store.put("op:" + next.id, next);
          }
        }
        // An offline share uses provisional IDs. Record every dependent
        // rewrite before deleting its parent so retry after interruption is safe.
        if (method === "POST") {
          const boothIds = new Map(),
            itemIds = new Map();
          if (path === "share" && value.id) {
            boothIds.set(id, value.id);
            for (const i of value.itemIds || [])
              itemIds.set(i.sourceItem, i.id);
          }
          for (const [kind, ids] of [
            ["booths", boothIds],
            ["items", itemIds],
          ]) {
            if (path === kind && value.id) ids.set(data.clientId, value.id);
            if (path === kind + "/batch")
              value[kind]?.forEach((row, i) =>
                ids.set(data.rows[i].clientId, row.id),
              );
          }
          for (const next of queue.slice(index + 1)) {
            let changed = false;
            const parent = boothIds.get(next.data.boothId);
            if (parent && next.data.boothId !== parent) {
              next.data.boothId = parent;
              changed = true;
            }
            const booth =
              next.path.startsWith("booths/") &&
              boothIds.get(next.path.slice(7));
            if (
              booth &&
              next.method !== "POST" &&
              next.path !== "booths/" + booth
            ) {
              next.path = "booths/" + booth;
              changed = true;
            }
            if (next.path.startsWith("items/") && next.method !== "POST") {
              const mapped = itemIds.get(next.path.slice(6));
              if (mapped && next.path !== "items/" + mapped) {
                next.path = "items/" + mapped;
                changed = true;
              }
            }
            if (changed) await store.put("op:" + next.id, next);
          }
        }
      } catch (error) {
        if (offlineError(error)) {
          report("离线 · " + queue.length + " 项更改待同步");
          return;
        }
        // A gateway or a wrong server can also answer 404. Only a typed
        // resource error from the team API resolves a queued operation.
        if (
          error.status === 404 &&
          ["missing_booth", "missing_item"].includes(error.reason)
        ) {
          if (method === "DELETE") {
            await store.remove("op:" + id);
            if (current?.id === id) result = { ok: true };
            continue;
          }
          await store.put("op:" + id, { ...action, conflict: error.message });
          conflicts(await store.list(true));
          if (current?.id === id) throw error;
          continue;
        }
        if (!rejected(error)) throw error;
        await store.remove("op:" + id);
        warning = error.message;
        report(warning);
        if (current?.id === id) throw error;
        continue;
      }
      await store.confirm(action);
      confirmed = id;
    }
    if (queue.length) report(warning);
    return result;
  }
  async function get() {
    const { pending: queue, conflicts: unresolved } = await store.queues();
    conflicts(unresolved);
    if (queue.length) await flush(undefined, queue);
    try {
      snapshot = await request("team", "GET");
      await store.put("snapshot", snapshot);
      if (!queue.length) report("");
    } catch (error) {
      if (!offlineError(error)) throw error;
      snapshot ??= await store.read("snapshot");
      if (!snapshot) throw error;
      if (!queue.length) report("离线 · 显示上次的队伍列表");
    }
    const result = structuredClone(snapshot);
    for (const action of await store.list()) reduce(result, action);
    update(result);
    return result;
  }
  async function send(action) {
    // Only edits known never to have left this device may reuse an ID.
    action = await enqueue(store, action, true);
    const result = await flush(action);
    return result || fallback(action);
  }
  return {
    dismiss: (id) =>
      run(async () => {
        const row = await store.read("op:" + id);
        if (row?.conflict) await store.remove("op:" + id);
        conflicts(await store.list(true));
      }),
    forget: () => run(() => store.forgetSnapshot()),
    get: () => run(get),
    send: (action) => run(() => send(action)),
  };
}

// Native EventSource cannot use the Authorization header. Stream fetch keeps
// recovery tokens out of URLs and lets switching a team cancel immediately.
export function watchTeam(root, token, refresh) {
  try {
    root = teamEndpoint(root);
  } catch {
    // The regular team request reports configuration errors to the UI.
    return () => {};
  }
  const abort = new AbortController();
  let timer, debounce;
  async function connect() {
    try {
      const response = await fetch(root + "/api/stream", {
        signal: abort.signal,
        cache: "no-store",
        headers: {
          Authorization: "Bearer " + token,
          Accept: "text/event-stream",
        },
      });
      if (!response.ok) throw Error("SSE " + response.status);
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = "";
      while (!abort.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop();
        if (frames.some((line) => /^data:/m.test(line))) {
          clearTimeout(debounce);
          debounce = setTimeout(refresh, 100);
        }
      }
    } catch {
      /* A timed polling fallback remains active when SSE is unavailable. */
    }
    if (!abort.signal.aborted) timer = setTimeout(connect, 5000);
  }
  connect();
  return () => {
    abort.abort();
    clearTimeout(debounce);
    clearTimeout(timer);
  };
}
