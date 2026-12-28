import { useState, useEffect, useCallback, useRef } from "react";
import {
  currentTag,
  releaseNumber,
  hasUpdate,
  latestRelease,
  checkInterval,
} from "./release.js";

const key = "cmcomp.releaseCheck";
function read() {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

export function useRelease() {
  const [data, setData] = useState(read);
  const [status, setStatus] = useState("idle");
  const busy = useRef(false);
  const [retryAfter, setRetryAfter] = useState(0);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [storageError, setStorageError] = useState(false);
  const days = data.days === 7 ? 7 : 1;
  const auto = data.auto ?? !!releaseNumber(currentTag);
  const latest = releaseNumber(data.latest) ? data.latest : null;
  const checked =
    latest &&
    Number.isSafeInteger(data.checked) &&
    data.checked > 0 &&
    data.checked <= Date.now()
      ? data.checked
      : 0;
  const nextCheck = Math.max(
    checked ? checked + days * checkInterval : 0,
    retryAfter,
  );
  useEffect(() => {
    const refresh = () => setOnline(navigator.onLine);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(data));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [data]);

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setStatus("checking");
    try {
      const tag = await latestRelease();
      setRetryAfter(0);
      setData((old) => ({ ...old, latest: tag, checked: Date.now() }));
      setStatus("idle");
    } catch {
      setRetryAfter(Date.now() + 60 * 60 * 1000);
      setStatus("error");
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!auto || !online || status === "checking") return;
    let timer;
    function schedule() {
      clearTimeout(timer);
      if (document.hidden || !navigator.onLine) return;
      const remaining = nextCheck - Date.now();
      if (remaining > 0) timer = setTimeout(schedule, remaining);
      else check();
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [auto, nextCheck, online, status, check]);

  return {
    auto,
    days,
    online,
    storageError,
    nextCheck,
    setDays: (value) => setData((old) => ({ ...old, days: value })),
    latest,
    checked,
    status,
    check,
    available: hasUpdate(currentTag, latest),
    toggle: (enabled) => setData((old) => ({ ...old, auto: enabled })),
  };
}
