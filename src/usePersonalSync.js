import { useState, useEffect, useRef } from "react";
import { api, teamRoot } from "./client.js";
import { personalApi } from "./personal.js";
import { activeEvent, eventKey } from "./events.js";
import { enablePersonalSync, syncIdentity } from "./personalSync.js";

export function usePersonalSync(currentPersonal) {
  const event = activeEvent(),
    root = teamRoot(),
    token = localStorage[eventKey("cmcomp.token")];
  const key = eventKey("cmcomp.personalSync");
  const [notice, setNotice] = useState(null);
  const resolve = useRef(null);
  const retry = useRef(null);
  const [success, setSuccess] = useState(null);
  let scope;
  try {
    if (token) scope = syncIdentity(event, root, token);
  } catch {
    // An obsolete HTTP configuration cannot be used for private purchases.
  }
  const enabled = !!scope && localStorage[key] === scope;
  useEffect(() => {
    // Another tab can opt this device in or out while this one stays open.
    function settingsChanged(e) {
      if (e.key === key || e.key === null) setNotice({ scope, status: "" });
    }
    window.addEventListener("storage", settingsChanged);
    return () => window.removeEventListener("storage", settingsChanged);
  }, [scope, key]);
  useEffect(() => {
    if (!enabled) return;
    const report = (status) => setNotice({ scope, status });
    report("个人清单待同步");
    // Only invalidation signals cross the channel. Data stays in IndexedDB.
    const signalKey = "cmcomp-purchases-" + event;
    let channel;
    try {
      channel = new BroadcastChannel(signalKey);
    } catch {
      // Fall back to storage events for embedded browsers.
    }
    let stopped = false,
      pending = false,
      wakePending = false,
      dirty = true,
      blocked,
      choice,
      instance,
      revision;
    const active = () =>
      !stopped &&
      localStorage[key] === scope &&
      localStorage[eventKey("cmcomp.token")] === token &&
      teamRoot() === root;
    function signal(data) {
      if (!active()) return;
      if (channel) return channel.postMessage(data);
      try {
        localStorage.setItem(signalKey, data);
        localStorage.removeItem(signalKey);
      } catch {
        // Storage may be full. Keep the normal polling loop running.
      }
    }
    async function update() {
      if (!active()) return;
      const full = dirty || revision == null;
      dirty = false;
      const remote = await api(
        full
          ? "personal"
          : "personal?revision=" +
              revision +
              (instance ? "&instance=" + encodeURIComponent(instance) : ""),
        "GET",
        undefined,
        token,
        root,
      );
      if (!active() || (!full && remote.revision === revision && !remote.items))
        return;
      instance = remote.instance;
      const apply = (data) =>
        personalApi(
          "sync-purchases",
          "POST",
          { scope, active, ...data },
          event,
        );
      const { changed, upload, items } = await apply({ remote, choice });
      choice = undefined;
      if (changed && active()) signal("refresh");
      if (
        active() &&
        (changed || (revision != null && remote.revision !== revision))
      )
        await currentPersonal.current?.();
      if (upload && active()) {
        const saved = await api(
          "personal",
          "POST",
          { ...upload, instance },
          token,
          root,
        );
        if (saved.revision !== remote.revision + 1)
          throw Error("个人清单同步失败");
        await apply({
          ack: { revision: saved.revision, version: saved.history?.[0], items },
          parentVersion: upload.version,
        });
        revision = saved.revision;
        signal("refresh");
      } else revision = remote.revision;
      // A conditional poll with an unchanged revision returned early above.
      // Timestamp completed merges and explicit checks, not every heartbeat.
      if (active()) setSuccess({ scope, time: Date.now() });
    }
    async function run() {
      if (pending || blocked || !active()) return;
      pending = true;
      try {
        let retries = 2;
        do {
          wakePending = false;
          try {
            if (navigator.locks)
              await navigator.locks.request(
                "cmcomp-purchases-" + event,
                update,
              );
            else await update();
          } catch (err) {
            if (err.status !== 409 || retries-- <= 0) throw err;
            dirty = true;
          }
        } while (dirty && active());
        if (active()) report("个人购买需求已同步");
      } catch (err) {
        if (err.status === 401 || err.status === 404) {
          blocked = "server";
          if (active())
            report(
              err.status === 401
                ? "个人身份已失效，请重新恢复个人身份。"
                : "服务器不支持个人清单同步，请升级队伍服务。",
            );
          return;
        }
        if (err.code === "PURCHASE_CONFLICT" || err.status === 413) {
          choice = undefined;
          blocked = err.status === 413 ? "size" : "conflict";
          if (active())
            setNotice({
              scope,
              blocked,
              conflicts: err.conflicts,
              status:
                blocked === "size"
                  ? "个人清单超过 8 MiB，减少物品后重试"
                  : err.conflicts?.some((row) => row.revision != null)
                    ? "无法确认服务器清单与上次同步的版本连续。请核对两端记录后选择保留的内容。"
                    : "同一物品在两端不同，请选择保留哪一端的修改",
            });
          return;
        }
        // An edit or reconnect arrived after the failed request started.
        // Consume that wake-up once instead of waiting another poll period.
        if (wakePending && active()) {
          queueMicrotask(run);
          return;
        }
        dirty = true;
        if (active())
          report("个人清单同步失败，将自动重试。请检查网络和服务器版本。");
      } finally {
        pending = false;
      }
    }
    retry.current = () => {
      if (!active() || blocked === "conflict") return;
      blocked = null;
      wake();
    };
    resolve.current = (value) => {
      if (!active() || blocked !== "conflict") return;
      blocked = null;
      choice = value;
      wake();
    };
    function wake() {
      if (!active() || blocked) return;
      dirty = true;
      wakePending = pending;
      report("个人清单待同步");
      void run();
    }
    function edited(e) {
      if (e.detail !== event || !active()) return;
      if (blocked === "size" || blocked === "conflict") blocked = null;
      signal("edited");
      wake();
    }
    function peerChanged(data) {
      if (!active()) return;
      void currentPersonal.current?.();
      if (blocked === "conflict") {
        blocked = null;
        wake();
      } else if (data === "edited") wake();
    }
    function storageChanged(e) {
      if (e.key === signalKey && e.newValue) peerChanged(e.newValue);
    }
    if (channel) channel.onmessage = ({ data }) => peerChanged(data);
    else window.addEventListener("storage", storageChanged);
    function resumed() {
      if (!document.hidden) wake();
    }
    function poll() {
      if (!document.hidden) void run();
    }
    void run();
    const timer = setInterval(poll, 8000);
    window.addEventListener("cmcomp-purchases", edited);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", resumed);
    return () => {
      stopped = true;
      resolve.current = null;
      retry.current = null;
      channel?.close();
      window.removeEventListener("storage", storageChanged);
      clearInterval(timer);
      window.removeEventListener("cmcomp-purchases", edited);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", resumed);
    };
  }, [scope, enabled, token, root, event, key, currentPersonal]);
  return {
    enabled,
    available: !!scope,
    conflict:
      enabled && notice?.scope === scope && notice.blocked === "conflict",
    conflicts:
      enabled && notice?.scope === scope ? notice.conflicts : undefined,
    choose: (side) => resolve.current?.({ side, conflicts: notice?.conflicts }),
    syncNow: () => retry.current?.(),
    lastSuccess: enabled && success?.scope === scope ? success.time : null,
    status: enabled && notice?.scope === scope ? notice.status : "",
    toggle() {
      if (
        !scope ||
        localStorage[eventKey("cmcomp.token")] !== token ||
        teamRoot() !== root
      )
        return;
      enablePersonalSync(event, root, token, !enabled);
      setNotice({ scope, status: enabled ? "" : "个人清单待同步" });
    },
  };
}
