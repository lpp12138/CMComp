import { useEffect, useState, useRef } from "react";
import { personalApi } from "./personal.js";
import {
  changes,
  publishChanges,
  refreshed,
  gitJob,
  gitBusy,
} from "./gitSync.js";

export function useGitSync(connection, setGit, personal, paused) {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [pull, requestPull] = useState(0);
  const [status, report] = useState("");
  const lastPull = useRef(0);
  const lastChecked = useRef(null);
  const auto = connection?.auto;
  useEffect(() => {
    if (!auto) {
      lastChecked.current = null;
      report("");
      return;
    }
    const reconnect = () => {
      setOnline(true);
      requestPull((n) => n + 1);
    };
    const offline = () => setOnline(false);
    const refresh = () => {
      if (!document.hidden && navigator.onLine !== false) reconnect();
    };
    setOnline(navigator.onLine !== false);
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(refresh, 120000);
    return () => {
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, [auto]);
  useEffect(() => {
    if (!auto || paused || !online || connection.syncing) return;
    const refresh = lastPull.current !== pull;
    if (
      lastChecked.current?.auto === auto &&
      lastChecked.current?.personal === personal &&
      !refresh &&
      !connection.delayed
    ) {
      report("");
      return;
    }
    report(refresh ? "GitHub · 等待拉取" : "GitHub · 检查更新");
    const timer = setTimeout(
      () => {
        if (gitBusy(connection.client)) {
          gitJob(connection.client, () => requestPull((n) => n + 1));
          return;
        }
        gitJob(connection.client, async () => {
          lastChecked.current = { auto, personal };
          setGit((current) =>
            current === connection ? { ...current, syncing: true } : current,
          );
          const finish = (patch) => {
            setGit((current) =>
              current?.auto === auto && current.syncing
                ? { ...current, ...patch, syncing: false }
                : current,
            );
            return { published: { ...connection, ...patch, syncing: false } };
          };
          try {
            // Read the actual IndexedDB revision. The map may still show an old
            // render when a request resumes after a visibility or network change.
            const table = changes(
              connection,
              await personalApi(
                "team",
                "GET",
                undefined,
                connection.client.event,
              ),
            );
            const next = table
              ? await publishChanges(connection, table)
              : refresh || connection.delayed
                ? refreshed(connection, await connection.client.read())
                : connection;
            lastPull.current = pull;
            return finish({ ...next, delayed: false });
          } catch (err) {
            if (err.retryable) {
              lastPull.current = pull;
              return finish({ delayed: true });
            } else return finish({ auto: null, warning: err.message });
          }
        });
      },
      connection.delayed && !refresh ? 30000 : refresh ? 200 : 1600,
    );
    return () => clearTimeout(timer);
  }, [auto, connection, paused, online, personal, pull, setGit]);
  if (connection?.kind === "sheets") return "";
  if (connection?.client.offline) return "GitHub · 离线快照";
  if (connection?.warning) return "GitHub · " + connection.warning;
  if (!auto) return "";
  if (connection.syncing) return "GitHub · 同步中";
  if (!online) return "GitHub · 离线，联网后同步";
  if (connection.delayed) return "GitHub · 网络中断，等待重试";
  return status || "GitHub · 自动同步";
}
